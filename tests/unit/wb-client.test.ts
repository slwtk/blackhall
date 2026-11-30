import assert from "node:assert/strict";
import { test } from "node:test";
import { WbClient, WbError } from "../../scripts/wb/client.ts";

function fixtureCard(nmID: number) {
  return {
    nmID,
    imtID: 91000,
    brand: "Example",
    subjectName: "Example item",
    title: "Test card",
  };
}

function mockClient(
  responses: Array<Response | Error>,
  options: { timeoutMs?: number } = {},
) {
  const calls: { url: URL; init?: RequestInit }[] = [];
  const sleeps: number[] = [];
  let now = Date.parse("2026-11-30T00:00:00Z");
  const client = new WbClient(
    {
      all: "fixture-shared",
      analytics: "fixture-analytics",
    },
    {
      now: () => now,
      sleep: async (time) => {
        sleeps.push(time);
        now += time;
      },
      fetch: async (url, init) => {
        calls.push({ url: new URL(String(url)), init });
        const response = responses.shift();
        if (response instanceof Error) throw response;
        assert.ok(response, "no matching fixture response");
        return response;
      },
      ...options,
    },
  );
  return { client, calls, sleeps };
}

const emptyCards = () => Response.json({ cards: [], cursor: { total: 0 } });

test("Content API follows the documented cursor and keeps distinct nmIDs within an imtID", async () => {
  const first = Array.from({ length: 100 }, (_, index) =>
    fixtureCard(index + 1),
  );
  const updatedAt = "2026-11-01T10:00:00.001Z";
  const { client, calls, sleeps } = mockClient([
    Response.json(
      { cards: first, cursor: { total: 100, nmID: 100, updatedAt } },
      {
        headers: { "X-Ratelimit-Remaining": "0", "X-Ratelimit-Reset": "2" },
      },
    ),
    Response.json({ cards: [fixtureCard(101)], cursor: { total: 1 } }),
  ]);
  assert.equal((await client.listCards()).length, 101);
  assert.deepEqual(JSON.parse(String(calls[0].init?.body)).settings, {
    sort: { ascending: true },
    cursor: { limit: 100 },
    filter: { withPhoto: -1 },
  });
  assert.deepEqual(JSON.parse(String(calls[1].init?.body)).settings.cursor, {
    limit: 100,
    updatedAt,
    nmID: 100,
  });
  assert.equal(calls[0].url.pathname, "/content/v2/get/cards/list");
  assert.equal(
    new Headers(calls[0].init?.headers).get("authorization"),
    "fixture-shared",
  );
  assert.equal(calls[0].init?.redirect, "error");
  assert.deepEqual(sleeps, [2000]);
});

test("Content API rejects malformed records, duplicate IDs, truncated pages and repeated cursors", async () => {
  const first = Array.from({ length: 100 }, (_, index) =>
    fixtureCard(index + 1),
  );
  const cursor = { total: 100, nmID: 100, updatedAt: "2026-11-01T00:00:00Z" };
  const full = () => Response.json({ cards: first, cursor });
  await assert.rejects(
    mockClient([full(), full()]).client.listCards(),
    /pagination cursor/,
  );
  await assert.rejects(
    mockClient([
      Response.json({ cards: [], cursor: { total: 100 } }),
    ]).client.listCards(),
    /invalid response/,
  );
  await assert.rejects(
    mockClient([
      Response.json({
        cards: [fixtureCard(1), fixtureCard(1)],
        cursor: { total: 2 },
      }),
    ]).client.listCards(),
    /duplicate/,
  );
  await assert.rejects(
    mockClient([
      Response.json({
        cards: [{ ...fixtureCard(1), nmID: "1" }],
        cursor: { total: 1 },
      }),
    ]).client.listCards(),
    /invalid response/,
  );
  await assert.rejects(
    mockClient([new Response("fixture-invalid-body")]).client.listCards(),
    (error: Error) =>
      error instanceof WbError &&
      !error.message.includes("fixture-invalid-body"),
  );
});

test("401 and 403 terminate without retry or exposing response bodies", async () => {
  for (const status of [401, 403]) {
    const { client, calls } = mockClient([
      new Response("fixture-private-value", { status }),
    ]);
    await assert.rejects(
      client.listCards(),
      (error: Error) =>
        error instanceof WbError &&
        error.status === status &&
        !error.message.includes("fixture-private-value"),
    );
    assert.equal(calls.length, 1);
  }
  await assert.rejects(new WbClient({}).listCards(), /missing API token/);
});

test("429 and 5xx back off according to header precedence and stop after three attempts", async () => {
  const { client, sleeps } = mockClient([
    new Response(null, {
      status: 429,
      headers: {
        "Retry-After": "2",
        "X-Ratelimit-Retry": "3",
        "X-Ratelimit-Reset": "29",
        "X-Ratelimit-Limit": "10",
      },
    }),
    new Response(null, {
      status: 503,
      headers: { "Retry-After": "Mon, 30 Nov 2026 00:00:07 GMT" },
    }),
    emptyCards(),
  ]);
  assert.deepEqual(await client.listCards(), []);
  assert.deepEqual(sleeps, [3000, 4000]);
  const exhausted = mockClient(
    Array.from({ length: 3 }, () => new Response(null, { status: 500 })),
  );
  await assert.rejects(exhausted.client.listCards(), /HTTP 500/);
  assert.equal(exhausted.calls.length, 3);

  const long = mockClient([
    new Response(null, {
      status: 429,
      headers: { "X-Ratelimit-Retry": "300" },
    }),
  ]);
  await assert.rejects(long.client.listCards(), /exceeds 60 seconds/);
  assert.equal(long.calls.length, 1);
});

test("network failure and timed-out response bodies are retried; malformed JSON is not", async () => {
  const recovered = mockClient([
    new TypeError("fixture failure"),
    emptyCards(),
  ]);
  assert.deepEqual(await recovered.client.listCards(), []);
  assert.equal(recovered.calls.length, 2);

  let attempts = 0;
  const client = new WbClient(
    { content: "fixture-content" },
    {
      timeoutMs: 5,
      sleep: async () => {},
      fetch: async (_url, init) => {
        attempts++;
        return new Response(
          new ReadableStream({
            start(controller) {
              const timer = setTimeout(
                () => controller.error(new Error("Fixture safeguard")),
                100,
              );
              init?.signal?.addEventListener(
                "abort",
                () => {
                  clearTimeout(timer);
                  controller.error(new DOMException("Aborted", "AbortError"));
                },
                { once: true },
              );
            },
          }),
        );
      },
    },
  );
  await assert.rejects(client.listCards(), /response timed out/);
  assert.equal(attempts, 3);
  const malformed = mockClient([new Response("not JSON")]);
  await assert.rejects(malformed.client.listCards(), /invalid response format/);
  assert.equal(malformed.calls.length, 1);
});

test("analytics filters by brand and reads current feedbackRating even above signed int32 IDs", async () => {
  const high = 2246000000;
  const first = Array.from({ length: 1000 }, (_, index) => ({
    nmId: index + 1,
    feedbackRating: { current: index ? 4.7 : 0 },
    feedbackCount: { current: 23 },
  }));
  const { client, calls, sleeps } = mockClient([
    Response.json({ data: { items: first } }),
    Response.json({
      data: {
        items: [
          { nmId: high, feedbackRating: { current: 4.2 }, rating: 10 },
          { nmId: high + 1, feedbackRating: { current: 0 } },
        ],
      },
    }),
  ]);
  const period = { start: "2026-11-01", end: "2026-11-29" };
  const ratings = await client.listRatings("Example", period);
  assert.equal(ratings.get(1), null);
  assert.equal(ratings.get(high), 4.2);
  assert.equal(ratings.get(high + 1), null);
  assert.equal(ratings.has(high + 2), false);
  assert.equal(calls[1].url.pathname, "/api/analytics/v2/item-rating");
  assert.equal(
    new Headers(calls[1].init?.headers).get("authorization"),
    "fixture-analytics",
  );
  assert.deepEqual(JSON.parse(String(calls[1].init?.body)), {
    currentPeriod: period,
    brandNames: ["Example"],
    orderBy: { field: "feedbackCount", mode: "desc" },
    limit: 1000,
    offset: 1000,
  });
  assert.deepEqual(sleeps, [20_000]);
  await assert.rejects(
    mockClient([
      Response.json({
        data: { items: [{ nmId: 1, feedbackRating: { current: 6 } }] },
      }),
    ]).client.listRatings("Example", period),
    /invalid response/,
  );
});

test("optional price API follows offsets up to an empty page", async () => {
  const { client, calls } = mockClient([
    Response.json({
      data: {
        listGoods: [
          {
            nmID: 51,
            currencyIsoCode4217: "RUB",
            sizes: [{ sizeID: 7, price: 600, discountedPrice: 540 }],
          },
        ],
      },
      error: false,
    }),
    Response.json({ data: { listGoods: [] }, error: false }),
  ]);
  assert.deepEqual(await client.listSellerPrices(), [
    {
      nmID: 51,
      currency: "RUB",
      sizes: [{ sizeID: 7, price: 600, discountedPrice: 540 }],
    },
  ]);
  assert.deepEqual(
    calls.map(({ url }) => url.searchParams.get("offset")),
    ["0", "1000"],
  );
  assert.equal(calls[0].url.pathname, "/api/v2/list/goods/filter");
  await assert.rejects(
    mockClient([
      Response.json({ error: true, data: { listGoods: [] } }),
    ]).client.listSellerPrices(),
    /invalid response/,
  );
});

test("optional archive API returns anonymized stars only and validates the nmID", async () => {
  const review = (nmId: number) => ({
    id: "synthetic-review",
    text: "Synthetic body",
    productValuation: 5,
    productDetails: { nmId },
  });
  const result = (feedbacks: unknown[]) =>
    Response.json({ data: { feedbacks }, error: false });
  const { client, calls } = mockClient([result([review(31)]), result([])]);
  assert.deepEqual(await client.getArchivedRatings(31, 1), [5]);
  assert.deepEqual(
    calls.map(({ url }) => url.searchParams.get("skip")),
    ["0", "1"],
  );
  assert.equal(calls[0].url.pathname, "/api/v1/feedbacks/archive");
  await assert.rejects(
    mockClient([result([review(32)])]).client.getArchivedRatings(31),
    /invalid response/,
  );
});

test("seller Analytics report uses total evaluations, never period growth or content rating", async () => {
  const { client, calls } = mockClient([
    Response.json({
      data: {
        sellerRating: { current: 4.86 },
        feedbackIncrease: { current: -2, total: 4489 },
        items: [
          {
            nmId: 51,
            feedbackRating: { current: 4.7 },
            feedbackCount: { current: 9 },
            rating: 10,
          },
        ],
      },
    }),
  ]);
  const report = await client.ratingReport({
    start: "2026-11-01",
    end: "2026-11-29",
  });
  assert.equal(report.rating, 4.86);
  assert.equal(report.totalEvaluations, 4489);
  assert.equal(report.ratings.get(51), 4.7);
  const body = JSON.parse(String(calls[0].init?.body));
  assert.equal(
    body.brandNames,
    undefined,
    "shop aggregate must not be restricted to one brand",
  );
  assert.equal(body.isNotIncludeNmsWithoutSales, false);
  for (const data of [
    { items: [] },
    {
      sellerRating: { current: 4 },
      feedbackIncrease: { total: 4489 },
      items: [{ nmId: 51 }],
    },
    {
      sellerRating: { current: 6 },
      feedbackIncrease: { total: 4489 },
      items: [],
    },
    {
      sellerRating: { current: 4 },
      feedbackIncrease: { current: 4489 },
      items: [],
    },
    {
      sellerRating: { current: 4 },
      feedbackIncrease: { total: -1 },
      items: [],
    },
  ])
    await assert.rejects(
      mockClient([Response.json({ data })]).client.ratingReport({
        start: "2026-11-01",
        end: "2026-11-29",
      }),
      /invalid response/,
    );
});

test("trash uses the documented trashedAt cursor and strips private fields", async () => {
  const ids = Array.from({ length: 100 }, (_, i) => ({
    nmID: i + 1,
    vendorCode: "private",
  }));
  const trashedAt = "2026-11-30T12:00:00Z";
  const { client, calls } = mockClient([
    Response.json({ cards: ids, cursor: { total: 100, nmID: 100, trashedAt } }),
    Response.json({ cards: [{ nmID: 101 }], cursor: { total: 1 } }),
  ]);
  assert.deepEqual(
    [...(await client.listTrashedIds())],
    Array.from({ length: 101 }, (_, i) => i + 1),
  );
  assert.equal(calls[0].url.pathname, "/content/v2/get/cards/trash");
  assert.deepEqual(JSON.parse(String(calls[0].init?.body)), {
    settings: { sort: { ascending: true }, cursor: { limit: 100 } },
  });
  assert.deepEqual(JSON.parse(String(calls[1].init?.body)).settings.cursor, {
    limit: 100,
    trashedAt,
    nmID: 100,
  });
  for (const body of [
    { cards: [], cursor: { total: 1 } },
    { cards: [{ nmID: "1" }], cursor: { total: 1 } },
    { cards: [{ nmID: 1 }, { nmID: 1 }], cursor: { total: 2 } },
    { cards: [], cursor: { total: 0 }, error: true },
  ])
    await assert.rejects(
      mockClient([Response.json(body)]).client.listTrashedIds(),
    );
  const page = () =>
    Response.json({ cards: ids, cursor: { total: 100, nmID: 100, trashedAt } });
  await assert.rejects(
    mockClient([page(), page()]).client.listTrashedIds(),
    /duplicate|cursor/,
  );
  await assert.rejects(
    mockClient([new Response(null, { status: 403 })]).client.listTrashedIds(),
    /no access/,
  );
  await assert.rejects(
    mockClient([
      Response.json({ error: true, cards: [], cursor: { total: 0 } }),
    ]).client.listCards(),
    /invalid response/,
  );
});
