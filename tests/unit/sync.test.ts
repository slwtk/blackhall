import assert from "node:assert/strict";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { fetchCatalog } from "../../scripts/wb/client.ts";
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

test("fetches every active brand, follows the cursor through an exact multiple and exposes only public fields", async () => {
  const pages = [page(firstPage), page([])];
  const calls: RequestInit[] = [];
  const waits: number[] = [];
  const { products } = await fetchCatalog("test-token", 88, {
    send: async (url, init) => {
      assert.equal(
        String(url),
        "https://content-api.wildberries.ru/content/v2/get/cards/list",
      );
      calls.push(init!);
      return Response.json(pages.shift());
    },
    sleep: async (ms) => {
      waits.push(ms);
    },
  });
  assert.equal(products.length, 100);
  assert.deepEqual(products[0], {
    id: 1,
    sellerId: 88,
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
  await fetchCatalog("test", 88, {
    sleep: async (ms) => {
      waits.push(ms);
    },
    send: async () => {
      count++;
      if (count === 1) throw new Error("temporary disconnect");
      if (count === 2)
        return new Response(null, {
          status: 429,
          headers: { "X-Ratelimit-Retry": "4" },
        });
      return Response.json(page([]));
    },
  });
  assert.deepEqual(waits, [600, 4000]);
});

test("a successful sync replaces the previous catalogue, including cards without photos", async (t) => {
  const dir = await mkdtemp(join(tmpdir(), "blackhall-sync-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const path = join(dir, "catalog.json");
  await writeFile(path, JSON.stringify({ products: [] }));
  const withoutPhoto = { ...card(2), photos: [] };
  await syncCatalog("test", path, {
    sleep,
    send: async () => Response.json(page([withoutPhoto])),
  });
  const result = catalogSchema.parse(JSON.parse(await readFile(path, "utf8")));
  assert.deepEqual(
    result.products.map(({ id, photos }) => [id, photos]),
    [[2, []]],
  );
  await syncCatalog("test", path, {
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
    await syncCatalog("test", path, {
      sleep,
      send: async () => Response.json(page([card(1)])),
    });
    const previous = await readFile(path);
    let count = 0;
    await assert.rejects(
      syncCatalog("test", path, {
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
  const first = syncCatalog("test", path, {
    send: async () => {
      started.resolve();
      return finish.promise;
    },
  });
  await started.promise;
  try {
    await assert.rejects(syncCatalog("test", path), { code: "EEXIST" });
  } finally {
    finish.resolve(Response.json(page([card(1)])));
    await first;
  }
  assert.equal(JSON.parse(await readFile(path, "utf8")).products[0].id, 1);
});

test("the public contract rejects private fields, duplicate routes and unsafe IDs", async () => {
  const { products } = await fetchCatalog("test", 88, {
    send: async () => Response.json(page([card(1)])),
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
