import assert from "node:assert/strict";
import { mkdtemp, readFile, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import sharp from "sharp";
import { downloadPhoto } from "../../scripts/wb/photos.ts";

const url = (size: string) =>
  `https://basket-01.wbbasket.ru/vol1/part111/111222/images/${size}/1.webp`;
const sources = { big: url("big"), c516x688: url("c516x688"), hq: url("hq") };

test("CDN importer tries big first, validates status and decodes fallback bytes, then reuses cache", async (t) => {
  const dir = await mkdtemp(join(tmpdir(), "blackhall-photos-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const png = await sharp({
    create: { width: 40, height: 60, channels: 3, background: "wheat" },
  })
    .png()
    .toBuffer();
  const requests: string[] = [];
  const file = await downloadPhoto(
    111222,
    sources,
    dir,
    async (input, init) => {
      requests.push(String(input));
      assert.equal(new Headers(init?.headers).has("Authorization"), false);
      assert.equal(init?.redirect, "error");
      if (requests.length === 1) return new Response(null, { status: 404 });
      if (requests.length === 2)
        return new Response("invalid", {
          headers: { "Content-Type": "image/webp" },
        });
      return new Response(new Uint8Array(png), {
        headers: { "Content-Type": "image/png" },
      });
    },
  );
  assert.deepEqual(requests, [sources.big, sources.c516x688, sources.hq]);
  assert.equal((await sharp(await readFile(file)).metadata()).format, "webp");
  const cached = await downloadPhoto(111222, sources, dir, async () =>
    assert.fail("cache did not prevent a request"),
  );
  assert.equal(cached, file);
});

test("unavailable photos and foreign origins fail without creating incomplete cache files", async (t) => {
  const dir = await mkdtemp(join(tmpdir(), "blackhall-photos-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  await assert.rejects(
    downloadPhoto(
      111222,
      sources,
      dir,
      async () => new Response(null, { status: 503 }),
    ),
    /No usable/,
  );
  await assert.rejects(
    downloadPhoto(
      111222,
      { big: "https://other.invalid/file.webp" },
      dir,
      async () => {
        assert.fail("unexpected network request");
      },
    ),
    /Invalid Wildberries CDN/,
  );
  assert.deepEqual(await readdir(dir), []);
});

test("same-URL photos revalidate with conditional headers; CDN failure keeps previous decoded bytes", async (t) => {
  const dir = await mkdtemp(join(tmpdir(), "blackhall-revalidate-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const bytes = await sharp({
    create: { width: 20, height: 30, channels: 3, background: "white" },
  })
    .png()
    .toBuffer();
  const file = await downloadPhoto(
    111222,
    sources,
    dir,
    async () =>
      new Response(new Uint8Array(bytes), {
        headers: { "content-type": "image/png", etag: '"v1"' },
      }),
    { now: 1000 },
  );
  const original = await readFile(file);
  await downloadPhoto(
    111222,
    sources,
    dir,
    async (_url, init) => {
      assert.equal(new Headers(init?.headers).get("if-none-match"), '"v1"');
      assert.equal(new Headers(init?.headers).has("authorization"), false);
      return new Response(null, { status: 304 });
    },
    { now: 2000, revalidateAfterMs: 1 },
  );
  await downloadPhoto(
    111222,
    sources,
    dir,
    async () => new Response(null, { status: 503 }),
    { now: 3000, revalidateAfterMs: 1 },
  );
  assert.deepEqual(await readFile(file), original);
});

test("changed and partial galleries stay in quarantine; incomplete CDN updates preserve prior photo references", async (t) => {
  const { syncPhotos } = await import("../../scripts/wb/photos.ts");
  const { parseCard } = await import("../../scripts/wb/schema.ts");
  const dir = await mkdtemp(join(tmpdir(), "blackhall-gallery-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const old = [{ key: "a".repeat(20) + ".webp", sha256: "b".repeat(64) }];
  const previous = new Map([[111222, old]]);
  const card = parseCard({
    nmID: 111222,
    imtID: 10,
    title: "test",
    brand: "Baby Hall",
    subjectName: "test",
    photos: [sources, { big: sources.big.replace("1.webp", "2.webp") }],
  });
  const bytes = await sharp({
    create: { width: 20, height: 30, channels: 3, background: "white" },
  })
    .webp()
    .toBuffer();
  const next = await syncPhotos([card], previous, dir, async (input) =>
    String(input).endsWith("2.webp")
      ? new Response(null, { status: 503 })
      : new Response(new Uint8Array(bytes), {
          headers: { "content-type": "image/webp" },
        }),
  );
  assert.deepEqual(next.get(111222), old);
  const complete = await syncPhotos(
    [{ ...card, photos: [sources] }],
    previous,
    dir,
    async () => assert.fail("already cached"),
  );
  assert.notDeepEqual(complete.get(111222), old);
  assert.deepEqual(previous.get(111222), old);
});

test("photo cache can cross runners only as authenticated ciphertext", async (t) => {
  const { seal, unseal, savePhotoCache, restorePhotoCache } =
    await import("../../scripts/wb/photo-cache.ts");
  const { mkdir, writeFile } = await import("node:fs/promises");
  const dir = await mkdtemp(join(tmpdir(), "blackhall-encrypted-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const secret = "1".repeat(64);
  const bytes = Buffer.from("unreviewed-photo-fixture");
  const encrypted = seal(bytes, secret);
  assert.equal(encrypted.includes(bytes), false);
  assert.deepEqual(unseal(encrypted, secret), bytes);
  assert.throws(() => unseal(encrypted, "2".repeat(64)));
  encrypted[40] ^= 1;
  assert.throws(() => unseal(encrypted, secret));
  assert.throws(() => seal(bytes, undefined), /WB_PHOTO_CACHE_KEY/);
  const file = `111222/${"a".repeat(20)}.webp`;
  await mkdir(join(dir, "cache/111222"), { recursive: true });
  await writeFile(join(dir, "cache", file), bytes);
  await savePhotoCache(join(dir, "cache"), join(dir, "photos.enc"), secret);
  await restorePhotoCache(
    join(dir, "photos.enc"),
    join(dir, "restored"),
    secret,
  );
  assert.deepEqual(await readFile(join(dir, "restored", file)), bytes);
});

test("same URL replacement retains immutable previous bytes when a later CDN image fails", async (t) => {
  const { syncPhotos } = await import("../../scripts/wb/photos.ts");
  const { parseCard } = await import("../../scripts/wb/schema.ts");
  const dir = await mkdtemp(join(tmpdir(), "blackhall-immutable-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const card = parseCard({
    nmID: 111222,
    imtID: 10,
    title: "test",
    brand: "Baby Hall",
    subjectName: "test",
    photos: [sources],
  });
  const image = async (background: string) =>
    new Uint8Array(
      await sharp({
        create: { width: 20, height: 30, channels: 3, background },
      })
        .png()
        .toBuffer(),
    );
  const oldBytes = await image("white");
  const nextBytes = await image("black");
  const old = await syncPhotos(
    [card],
    new Map(),
    dir,
    async () =>
      new Response(oldBytes, { headers: { "content-type": "image/png" } }),
    { now: 1000 },
  );
  const oldFile = join(dir, "111222", old.get(111222)![0].key);
  const original = await readFile(oldFile);
  const changed = {
    ...card,
    photos: [sources, { big: sources.big.replace("1.webp", "2.webp") }],
  };
  const next = await syncPhotos(
    [changed],
    old,
    dir,
    async (input) =>
      String(input).endsWith("2.webp")
        ? new Response(null, { status: 503 })
        : new Response(nextBytes, { headers: { "content-type": "image/png" } }),
    { now: 2000, revalidateAfterMs: 1 },
  );
  assert.deepEqual(next.get(111222), old.get(111222));
  assert.deepEqual(await readFile(oldFile), original);
  const accepted = await syncPhotos(
    [card],
    next,
    dir,
    async () => assert.fail("already cached"),
    { now: 2001 },
  );
  assert.notDeepEqual(accepted.get(111222), old.get(111222));
});

test("eligible photos materialize automatically, preserve pins and support a cold cache", async (t) => {
  const { materializePhotos, syncPhotos } =
    await import("../../scripts/wb/photos.ts");
  const { parseCard } = await import("../../scripts/wb/schema.ts");
  const { extractSource } = await import("../../scripts/wb/details.ts");
  const { writeFile } = await import("node:fs/promises");
  const { buildPublicCatalog } =
    await import("../../src/data/public-catalog.ts");
  const dir = await mkdtemp(join(tmpdir(), "blackhall-auto-photos-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const card = parseCard({
    nmID: 111222,
    imtID: 10,
    title: "Корзина",
    brand: "Baby Hall",
    subjectName: "Корзины для хранения",
    photos: [sources],
  });
  const bytes = await sharp({
    create: { width: 20, height: 30, channels: 3, background: "white" },
  })
    .png()
    .toBuffer();
  const cache = join(dir, "cache"),
    assets = join(dir, "assets");
  const photos = (
    await syncPhotos(
      [card],
      new Map(),
      cache,
      async () =>
        new Response(new Uint8Array(bytes), {
          headers: { "content-type": "image/png" },
        }),
    )
  ).get(card.nmID)!;
  const item = {
    nmID: card.nmID,
    imtID: card.imtID,
    rating: 4.7,
    contentHash: "a".repeat(64),
    source: extractSource(card),
    photos,
  };
  const snapshot = { version: 2 as const, items: [item] };
  await materializePhotos(snapshot, {}, cache, assets);
  const file = join(assets, String(card.nmID), `${photos[0].sha256}.webp`);
  const original = await readFile(file);
  assert.equal((await sharp(original).metadata()).format, "webp");
  const product = buildPublicCatalog(snapshot, {}, (_nmID, photo) => photo)[0];
  assert.equal(product.images[0].file, `${photos[0].sha256}.webp`);
  await rm(cache, { recursive: true });
  await materializePhotos(snapshot, {}, cache, assets);
  assert.deepEqual(await readFile(file), original);
  await assert.rejects(
    materializePhotos(snapshot, {}, cache, join(dir, "missing")),
  );
  await materializePhotos(
    snapshot,
    { 111222: { hidden: true } },
    cache,
    join(dir, "hidden"),
  );
  await materializePhotos(
    snapshot,
    { 111222: { mainPhoto: { file: "01.webp", alt: "Pinned" } } },
    cache,
    join(dir, "pinned"),
  );
  await writeFile(file, "corrupt bytes");
  await assert.rejects(
    materializePhotos(snapshot, {}, cache, assets),
    /digest mismatch/,
  );
});
