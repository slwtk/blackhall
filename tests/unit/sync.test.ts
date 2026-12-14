import assert from "node:assert/strict";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { fetchCatalog, type RequestOptions } from "../../scripts/wb/client.ts";
import {
  configuredSellers,
  sellerList,
  type Seller,
} from "../../scripts/wb/sellers.ts";
import { syncCatalog } from "../../scripts/wb/sync.ts";
import { catalogSchema } from "../../src/data/catalog.ts";

const photo = "https://basket-01.wbbasket.ru/vol0/part0/1/images/big/1.webp";
const card = (nmID: number) => ({
  nmID,
  subjectName: "Новый предмет",
  title: `Название ${nmID}`,
  brand: "Другой бренд",
  description: "Исходный текст.\nЕщё строка.",
  vendorCode: "internal",
  photos: [{ big: photo }],
  characteristics: [{ id: 2, name: "Размер", value: [1, "два"] }],
  tags: [{ name: "private" }],
  wholesale: { quantum: 1 },
});
const firstPage = Array.from({ length: 100 }, (_, index) => card(index + 1));
const page = (cards: ReturnType<typeof card>[]) => ({
  cards,
  cursor: {
    total: cards.length,
    updatedAt: "2026-01-01T10:00:00Z",
    nmID: cards.at(-1)?.nmID ?? 0,
  },
});
const sleep = async () => {};

const seller: Seller = {
  sellerId: 88,
  sid: "ca16e7a1-9254-4c62-9aa4-68f217b8f906",
  tokenEnv: "FIRST_TOKEN",
};
const second: Seller = {
  sid: "fa1563c8-3460-41f0-a2dc-7a26372ad2cd",
  tokenEnv: "SECOND_TOKEN",
};
const env = { FIRST_TOKEN: "test-token", SECOND_TOKEN: "second-token" };
const infoUrl = "https://common-api.wildberries.ru/api/v1/seller-info";
const cardsUrl = "https://content-api.wildberries.ru/content/v2/get/cards/list";

function withProfile(sendCards: typeof fetch): typeof fetch {
  return async (url, init) => {
    if (url === infoUrl) {
      assert.equal(init?.method, "GET");
      assert.equal(
        new Headers(init.headers).get("Authorization"),
        env.FIRST_TOKEN,
      );
      return Response.json({
        sid: seller.sid,
        tradeMark: "Первый магазин",
        tin: "private",
      });
    }
    assert.equal(url, cardsUrl);
    return sendCards(url, init);
  };
}

function syncOne(
  path: string,
  options: RequestOptions & { send: typeof fetch },
) {
  return syncCatalog([seller], {
    path,
    env,
    ...options,
    send: withProfile(options.send),
  });
}

test("fetches every active brand, follows the cursor through an exact multiple and exposes only public fields", async () => {
  const pages = [page(firstPage), page([])];
  const calls: RequestInit[] = [];
  const waits: number[] = [];
  const products = await fetchCatalog(env.FIRST_TOKEN, seller, {
    send: withProfile(async (_url, init) => {
      calls.push(init!);
      return Response.json(pages.shift());
    }),
    sleep: async (ms) => {
      waits.push(ms);
    },
  });
  assert.equal(products.length, 100);
  assert.deepEqual(products[0], {
    id: 1,
    sellerId: 88,
    sellerSid: seller.sid,
    sellerName: "Первый магазин",
    brand: "Другой бренд",
    category: "Новый предмет",
    title: "Название 1",
    description: card(1).description,
    characteristics: [{ name: "Размер", values: [1, "два"] }],
    photos: [{ url: photo, thumbnailUrl: undefined }],
  });
  assert.equal(
    new Headers(calls[0].headers).get("Authorization"),
    "test-token",
  );
  assert.deepEqual(JSON.parse(String(calls[0].body)).settings, {
    sort: { ascending: true },
    cursor: { limit: 100 },
    filter: { withPhoto: -1 },
  });
  assert.deepEqual(JSON.parse(String(calls[1].body)).settings.cursor, {
    limit: 100,
    updatedAt: page(firstPage).cursor.updatedAt,
    nmID: 100,
  });
  assert.deepEqual(waits, [600]);
});

test("retries network failures and honors the server retry window", async () => {
  const waits: number[] = [];
  let count = 0;
  await fetchCatalog(env.FIRST_TOKEN, seller, {
    sleep: async (ms) => {
      waits.push(ms);
    },
    send: withProfile(async () => {
      count++;
      if (count === 1) throw new Error("temporary disconnect");
      if (count === 2)
        return new Response(null, {
          status: 429,
          headers: { "X-Ratelimit-Retry": "4" },
        });
      return Response.json(page([]));
    }),
  });
  assert.deepEqual(waits, [600, 4000]);
});

test("a successful sync replaces the previous catalogue, including cards without photos", async (t) => {
  const dir = await mkdtemp(join(tmpdir(), "blackhall-sync-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const path = join(dir, "catalog.json");
  await writeFile(path, JSON.stringify({ products: [] }));
  const withoutPhoto = { ...card(2), photos: [] };
  await syncOne(path, {
    sleep,
    send: async () => Response.json(page([withoutPhoto])),
  });
  const result = catalogSchema.parse(JSON.parse(await readFile(path, "utf8")));
  assert.deepEqual(
    result.products.map(({ id, photos }) => [id, photos]),
    [[2, []]],
  );
  await syncOne(path, {
    sleep,
    send: async () => Response.json(page([])),
  });
  assert.deepEqual(JSON.parse(await readFile(path, "utf8")), { products: [] });
});

for (const [reason, badResponse] of Object.entries({
  authorization: () => new Response(null, { status: 401 }),
  "rate-limit exhaustion": () => new Response(null, { status: 429 }),
  "server failure": () => new Response(null, { status: 503 }),
  disconnect: () => {
    throw new Error("offline");
  },
  "invalid JSON": () => new Response("{"),
  "application error": () => Response.json({ ...page([]), error: true }),
  "card count": () => Response.json({ ...page([]), cursor: { total: 1 } }),
  "duplicate article": () =>
    Response.json({
      ...page([card(99)]),
      cursor: { ...page([card(99)]).cursor, nmID: 99 },
    }),
  "repeated cursor": () =>
    Response.json({
      ...page([card(101)]),
      cursor: { ...page(firstPage).cursor, total: 1 },
    }),
  "backwards cursor": () =>
    Response.json({
      ...page([card(101)]),
      cursor: { total: 1, updatedAt: "2025-01-01T10:00:00Z", nmID: 101 },
    }),
  "missing cursor": () =>
    Response.json({ ...page([card(101)]), cursor: { total: 1 } }),
  "malformed card": () =>
    Response.json({
      ...page([card(101)]),
      cards: [{ ...card(101), title: null }],
    }),
  "private photo URL": () =>
    Response.json({
      ...page([card(101)]),
      cards: [{ ...card(101), photos: [{ big: photo + "?token=private" }] }],
    }),
})) {
  test(`retains the previous file after a valid full page followed by ${reason}`, async (t) => {
    const dir = await mkdtemp(join(tmpdir(), "blackhall-sync-"));
    t.after(() => rm(dir, { recursive: true, force: true }));
    const path = join(dir, "catalog.json");
    await syncOne(path, {
      sleep,
      send: async () => Response.json(page([card(1)])),
    });
    const previous = await readFile(path);
    let count = 0;
    await assert.rejects(
      syncOne(path, {
        sleep,
        send: async () =>
          ++count === 1 ? Response.json(page(firstPage)) : badResponse(),
      }),
    );
    assert.deepEqual(await readFile(path), previous);
    await assert.rejects(readFile(path + ".tmp"), { code: "ENOENT" });
  });
}

test("a second writer cannot disturb an in-progress sync", async (t) => {
  const dir = await mkdtemp(join(tmpdir(), "blackhall-sync-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const path = join(dir, "catalog.json");
  const started = Promise.withResolvers<void>();
  const finish = Promise.withResolvers<Response>();
  const first = syncOne(path, {
    send: async () => {
      started.resolve();
      return finish.promise;
    },
  });
  await started.promise;
  try {
    await assert.rejects(syncCatalog([seller], { env, path }), {
      code: "EEXIST",
    });
  } finally {
    finish.resolve(Response.json(page([card(1)])));
    await first;
  }
  assert.equal(JSON.parse(await readFile(path, "utf8")).products[0].id, 1);
});

test("the public contract rejects private fields, duplicate routes and unsafe IDs", async () => {
  const products = await fetchCatalog(env.FIRST_TOKEN, seller, {
    send: withProfile(async () => Response.json(page([card(1)]))),
  });
  const product = products[0];
  for (const invalid of [
    { products, raw: {} },
    { products: [product, product] },
    { products: [{ ...product, id: -1 }] },
    { products: [{ ...product, sellerId: Number.MAX_SAFE_INTEGER + 1 }] },
    { products: [{ ...product, vendorCode: "internal" }] },
    { products: [{ ...product, photos: [{ url: photo, token: "internal" }] }] },
    {
      products: [
        {
          ...product,
          characteristics: [{ name: "Поле", values: [{ internal: true }] }],
        },
      ],
    },
  ])
    assert.equal(catalogSchema.safeParse(invalid).success, false);
});

const maruskina = {
  sid: "586f55f6-f974-440f-82dd-d4a653a7026a",
  tokenEnv: "WB_MARUSKINA_TOKEN",
};
const profiles = [
  { sid: seller.sid, sellerId: 4274032, tokenEnv: "WB_BABY_HALL_TOKEN" },
  { sid: second.sid, tokenEnv: "WB_FIRE_DESIRE_TOKEN" },
  maruskina,
];
const tokens = {
  WB_BABY_HALL_TOKEN: env.FIRST_TOKEN,
  WB_FIRE_DESIRE_TOKEN: env.SECOND_TOKEN,
  WB_MARUSKINA_TOKEN: "third-token",
};
const configured = configuredSellers({ WB_SELLERS: JSON.stringify(profiles) });
const [firstShop, secondShop, thirdShop] = configured;

test("configuration adds a fourth seller without code changes and rejects unsafe entries", () => {
  const fourth = {
    sid: "10757557-b125-41da-a552-8989050e36dc",
    tokenEnv: "WB_FOURTH_TOKEN",
  };
  assert.deepEqual(
    configuredSellers({ WB_SELLERS: JSON.stringify([...profiles, fourth]) }),
    [...profiles, fourth],
  );
  for (const WB_SELLERS of [
    undefined,
    "{private",
    "[]",
    ...[
      maruskina,
      { ...fourth, sid: " " },
      { ...fourth, tokenEnv: "GITHUB_TOKEN" },
      { ...fourth, token: "private" },
      { ...fourth, sellerId: 0 },
    ].map((x) => JSON.stringify([...profiles, x])),
  ])
    assert.throws(
      () => configuredSellers({ WB_SELLERS }),
      (error) =>
        error instanceof Error &&
        error.message.includes("WB_SELLERS") &&
        !error.message.includes("private"),
    );
});

test("all sellers use their own token, profile, cursor and public ID", async (t) => {
  const dir = await mkdtemp(join(tmpdir(), "blackhall-sync-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const path = join(dir, "catalog.json");
  const similar = { ...card(201), nmID: 101 };
  const inventories = new Map([
    [env.FIRST_TOKEN, { profile: firstShop, pages: [page([card(201)])] }],
    [
      env.SECOND_TOKEN,
      { profile: secondShop, pages: [page(firstPage), page([card(200)])] },
    ],
    ["third-token", { profile: thirdShop, pages: [page([similar])] }],
  ]);
  const verified = new Set<string>();
  await syncCatalog(configured, {
    path,
    env: tokens,
    sleep,
    send: async (url, init) => {
      const token = new Headers(init?.headers).get("Authorization")!;
      const { profile, pages } = inventories.get(token)!;
      if (url === infoUrl) {
        assert.equal(verified.has(token), false);
        verified.add(token);
        return Response.json({
          sid: profile.sid.toUpperCase(),
          name: "Название от WB",
          tin: "private",
        });
      }
      assert.equal(url, cardsUrl);
      assert.ok(verified.has(token));
      const next = pages.shift()!;
      assert.deepEqual(
        JSON.parse(String(init?.body)).settings.cursor,
        next.cards[0].nmID === 200
          ? {
              limit: 100,
              updatedAt: page(firstPage).cursor.updatedAt,
              nmID: 100,
            }
          : { limit: 100 },
      );
      return Response.json(next);
    },
  });
  const result = catalogSchema.parse(JSON.parse(await readFile(path, "utf8")));
  assert.deepEqual(
    result.products.map(({ id }) => id),
    [...firstPage.map((c) => c.nmID), 101, 200, 201],
  );
  const stores = result.products.map(({ sellerId, sellerName, sellerSid }) => [
    sellerSid,
    sellerId,
    sellerName,
  ]);
  assert.deepEqual(stores, [
    ...firstPage.map(() => [second.sid, undefined, "Название от WB"]),
    [maruskina.sid, undefined, "Название от WB"],
    [second.sid, undefined, "Название от WB"],
    [seller.sid, 4274032, "Название от WB"],
  ]);
});

for (const reason of [
  "wrong profile",
  "missing profile",
  "missing token",
  "card fetch fails",
  "shared article",
]) {
  test(`a third seller with ${reason} preserves the previous catalogue`, async (t) => {
    const dir = await mkdtemp(join(tmpdir(), "blackhall-sync-"));
    t.after(() => rm(dir, { recursive: true, force: true }));
    const path = join(dir, "catalog.json");
    await syncOne(path, { send: async () => Response.json(page([card(98)])) });
    const previous = await readFile(path);
    const completed: number[] = [];
    let thirdCardRequests = 0;
    await assert.rejects(
      syncCatalog(configured, {
        path,
        env:
          reason === "missing token"
            ? { ...tokens, WB_MARUSKINA_TOKEN: "" }
            : tokens,
        sleep,
        send: async (url, init) => {
          const token = new Headers(init?.headers).get("Authorization");
          if (token === env.FIRST_TOKEN || token === env.SECOND_TOKEN) {
            const first = token === env.FIRST_TOKEN;
            if (url === infoUrl)
              return Response.json({
                sid: first ? seller.sid : second.sid,
                tradeMark: "Магазин",
              });
            const id = first ? 1 : 2;
            completed.push(id);
            return Response.json(page([card(id)]));
          }
          if (url === infoUrl) {
            if (reason === "missing profile") return Response.json({});
            return Response.json({
              sid: reason === "wrong profile" ? seller.sid : maruskina.sid,
              tradeMark: "MARUSKINA",
            });
          }
          thirdCardRequests++;
          if (reason === "card fetch fails")
            return new Response(null, { status: 403 });
          return Response.json(page([card(1)]));
        },
      }),
    );
    assert.deepEqual(completed, [1, 2]);
    assert.equal(
      thirdCardRequests,
      ["card fetch fails", "shared article"].includes(reason) ? 1 : 0,
    );
    assert.deepEqual(await readFile(path), previous);
    await assert.rejects(readFile(path + ".tmp"), { code: "ENOENT" });
  });
}

test("rejects empty or ambiguous seller configuration", () => {
  for (const list of [
    [],
    [seller, { ...second, sid: seller.sid.toUpperCase() }],
    [seller, { ...second, sellerId: seller.sellerId }],
    [seller, { ...second, tokenEnv: seller.tokenEnv }],
    [{ ...seller, sid: "88" }],
    [{ ...seller, sellerId: 0 }],
  ]) {
    assert.equal(sellerList.safeParse(list).success, false);
  }
});

test("reports JSON syntax errors without echoing the parser's response excerpt", async () => {
  await assert.rejects(
    fetchCatalog(env.FIRST_TOKEN, seller, {
      send: withProfile(
        async () => new Response("private response " + env.FIRST_TOKEN),
      ),
    }),
    { message: "Invalid JSON from /content/v2/get/cards/list page 1." },
  );
});

test("identifies a nested schema mismatch on the second page without exposing field values", async () => {
  const invalidCard = {
    ...card(102),
    characteristics: [
      { name: "private-name", value: [1, { private: env.FIRST_TOKEN }] },
    ],
  };
  const responses = [
    page(firstPage),
    { ...page([card(101), card(102)]), cards: [card(101), invalidCard] },
  ];
  await assert.rejects(
    fetchCatalog(env.FIRST_TOKEN, seller, {
      sleep,
      send: withProfile(async () => Response.json(responses.shift())),
    }),
    {
      message:
        "WB schema validation failed for /content/v2/get/cards/list page 2: $.cards[1].characteristics[0].value[1] (nmID=102): invalid_union, expected string | number, received object",
    },
  );
});

test("omits untrusted article identifiers and isolates seller-info diagnostics", async () => {
  await assert.rejects(
    fetchCatalog(env.FIRST_TOKEN, seller, {
      send: withProfile(async () =>
        Response.json({
          ...page([card(1)]),
          cards: [{ ...card(1), nmID: "private-id" }],
        }),
      ),
    }),
    {
      message:
        "WB schema validation failed for /content/v2/get/cards/list page 1: $.cards[0].nmID: invalid_type, expected number, received string",
    },
  );
  await assert.rejects(
    fetchCatalog(env.FIRST_TOKEN, seller, {
      send: async () =>
        Response.json({ sid: env.FIRST_TOKEN, name: "private-name" }),
    }),
    (error: Error) => {
      assert.match(
        error.message,
        /seller-info: \$\.sid: invalid_format, expected string/,
      );
      assert.doesNotMatch(error.message, /test-token|private-name|nmID|page 1/);
      return true;
    },
  );
});

test("sync preserves empty and whitespace-only WB product text verbatim", async (t) => {
  const dir = await mkdtemp(join(tmpdir(), "blackhall-sync-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const path = join(dir, "catalog.json");
  const cards = ["", " \t\n ", " Название WB "].map((title, i) => ({
    ...card(103089240 + i),
    title,
    subjectName: " ",
    brand: "",
    description: "\n",
    characteristics: [{ name: "", value: [0, " "] }],
  }));
  await syncCatalog([seller], {
    path,
    env,
    sleep,
    send: async (url) =>
      Response.json(
        url === infoUrl
          ? { sid: seller.sid, tradeMark: " " }
          : {
              ...page([]),
              cards,
              cursor: {
                total: cards.length,
                updatedAt: page([]).cursor.updatedAt,
                nmID: cards.at(-1)!.nmID,
              },
            },
      ),
  });
  const { products } = catalogSchema.parse(
    JSON.parse(await readFile(path, "utf8")),
  );
  assert.deepEqual(
    products.map((p) => p.title),
    cards.map((c) => c.title),
  );
  for (const p of products) {
    assert.equal(p.category, " ");
    assert.equal(p.brand, "");
    assert.equal(p.description, "\n");
    assert.equal(p.sellerName, " ");
    assert.deepEqual(p.characteristics, [{ name: "", values: [0, " "] }]);
  }
});
