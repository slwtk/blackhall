import assert from "node:assert/strict";
import { mkdtemp, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { buildPublicCatalog } from "../../src/data/public-catalog.ts";
import {
  parseSnapshot,
  type CatalogSnapshot,
} from "../../src/data/snapshot.ts";
import { normalizeText } from "../../src/data/product-copy.ts";
import { parseCard } from "../../scripts/wb/schema.ts";
import { extractDetails, extractSource } from "../../scripts/wb/details.ts";
import {
  contentHash,
  reconcile,
  updateSnapshot,
} from "../../scripts/wb/snapshot.ts";

const card = (nmID: number) =>
  parseCard({
    nmID,
    imtID: 700,
    title: "Корзина Baby Hall",
    brand: "Baby Hall",
    subjectName: "Корзины для хранения",
    description: "Плетёная корзина. Для хранения вещей.",
    characteristics: [{ name: "Цвет", value: ["белый"] }],
    vendorCode: "internal value",
  });
const first = card(51),
  second = card(52);
const photo = { key: `${"a".repeat(64)}.webp`, sha256: "a".repeat(64) };
const previous: CatalogSnapshot = {
  version: 2,
  items: [first, second].map((item) => ({
    nmID: item.nmID,
    imtID: item.imtID,
    contentHash: contentHash(item),
    rating: 4.8,
    source: extractSource(item),
    details: extractDetails(item),
    photos: [photo],
  })),
};
const resolve = (nmID: number, { file }: { file: string }) => `${nmID}/${file}`;

test("new Baby Hall cards publish automatically regardless of purpose; other brands do not", () => {
  const next = reconcile(previous, [
    first,
    second,
    card(53),
    { ...card(54), brand: "Other" },
    { ...card(55), subjectName: "Unknown" },
  ]);
  // New cards wait only for a usable gallery, not an editorial decision.
  assert.equal(buildPublicCatalog(next, {}, resolve).length, 2);
  next.items.find((item) => item.nmID === 53)!.photos = [photo];
  next.items.find((item) => item.nmID === 55)!.photos = [photo];
  assert.deepEqual(
    buildPublicCatalog(next, {}, resolve).map((item) => item.nmId),
    [51, 52, 53, 55],
  );
  assert.equal(
    next.items.some((item) => item.nmID === 54),
    false,
  );
  assert.equal(
    buildPublicCatalog(next, { 55: { category: "nursery" } }, resolve).length,
    4,
  );
});

test("ordinary text, facts, photos and ratings update without reapproval; overrides affect only chosen fields", () => {
  const changed = {
    ...first,
    title: "Новая корзина",
    description: "Новое описание.",
    characteristics: [{ name: "Цвет", value: ["серый"] }],
  };
  const next = reconcile(
    previous,
    [second, changed],
    new Set(),
    new Map([
      [51, 4.9],
      [52, 0],
    ]),
  );
  next.items[0].photos = [
    { key: `${"b".repeat(64)}.webp`, sha256: "b".repeat(64) },
    photo,
  ];
  const product = buildPublicCatalog(next, {}, resolve)[0];
  assert.equal(product.title, changed.title);
  assert.equal(product.description, changed.description);
  assert.deepEqual(product.characteristics, [
    { label: "Цвет", value: "серый" },
  ]);
  assert.equal(product.rating, 4.9);
  assert.equal(product.images[0], `51/${"b".repeat(64)}.webp`);
  assert.equal(buildPublicCatalog(next, {}, resolve)[1].rating, undefined);
  assert.deepEqual(
    buildPublicCatalog(next, { 51: { hidden: true } }, resolve).map(
      (item) => item.nmId,
    ),
    [52],
  );
  const overridden = buildPublicCatalog(
    next,
    {
      51: {
        title: "Ручной заголовок",
        description: "Ручной текст",
        category: "pillows",
        order: -1,
        mainPhoto: { file: "01.webp", alt: "Выбранное фото" },
        gallery: [{ file: "02.webp", alt: "Деталь" }],
        excludeCharacteristics: ["Цвет"],
        omitCare: true,
      },
    },
    resolve,
  )[0];
  assert.equal(overridden.title, "Ручной заголовок");
  assert.equal(overridden.description, "Ручной текст");
  assert.equal(overridden.category, "pillows");
  assert.deepEqual(overridden.characteristics, []);
  assert.deepEqual(overridden.images, ["51/01.webp", "51/02.webp"]);
  assert.equal(overridden.care, undefined);
});

test("infant and unknown purposes publish without approval or automatic text moderation", () => {
  for (const subjectName of [
    "Подушки",
    "Матрасы",
    "Люльки",
    "Позиционеры",
    "Unknown",
  ]) {
    const source = {
      ...first,
      subjectName,
      title: "Изделие для младенца",
      description:
        "Для сна новорожденного. Хлопковый чехол. Предотвращает удушье.",
      characteristics: [
        { name: "Возрастная категория", value: ["0+"] },
        { name: "Цвет", value: ["белый"] },
      ],
    };
    const next = reconcile(previous, [source, second]);
    const product = buildPublicCatalog(next, {}, resolve)[0];
    assert.equal(buildPublicCatalog(next, {}, resolve).length, 2);
    assert.ok(product.title);
    assert.equal(product.description, source.description);
    assert.deepEqual(product.characteristics, [
      { label: "Цвет", value: "белый" },
    ]);
    assert.deepEqual(Object.keys(next.items[0].source!).sort(), [
      "category",
      "characteristics",
      "description",
      "photos",
      "subjectName",
      "title",
    ]);
    const changed = reconcile(next, [
      { ...source, characteristics: [{ name: "Цвет", value: ["голубой"] }] },
      second,
    ]);
    assert.equal(buildPublicCatalog(changed, {}, resolve).length, 2);
  }
});

test("original WB text, characteristics and photo references survive sync; overrides affect display only", () => {
  const raw = parseCard({
    ...first,
    title: "  Исходное название WB  ",
    description:
      "Хлопковый чехол. Предотвращает удушье.\nСпать на животе всю ночь.",
    characteristics: [
      { id: 1, name: "Материал чехла", value: ["хлопок; лечит заболевания"] },
      {
        id: 2,
        name: "Комплектация",
        value: ["чехол", "ортопедическая вставка"],
      },
      {
        id: 3,
        name: "Уход за вещами",
        value: ["ручная стирка", "Ребенок может спать без присмотра"],
      },
    ],
    photos: [
      {
        big: "https://basket-01.wbbasket.ru/vol0/part0/51/images/big/1.webp",
        square:
          "https://basket-01.wbbasket.ru/vol0/part0/51/images/square/1.webp",
        tm: "https://basket-01.wbbasket.ru/vol0/part0/51/images/tm/1.webp",
      },
    ],
  });
  const next = parseSnapshot(reconcile(previous, [raw, second]));
  const saved = structuredClone(next.items[0].source);
  assert.equal(saved!.title, raw.title);
  assert.equal(saved!.description, raw.description);
  assert.deepEqual(saved!.characteristics, raw.characteristics);
  assert.deepEqual(saved!.photos, raw.photos);
  assert.equal(
    buildPublicCatalog(next, {}, resolve)[0].description,
    normalizeText(raw.description),
  );
  const product = buildPublicCatalog(
    next,
    {
      51: {
        title: "Корзина",
        description: "Хлопковый чехол.",
        characteristics: [{ label: "Материал чехла", value: "хлопок" }],
        packageContents: ["чехол"],
        omitCare: true,
      },
    },
    resolve,
  )[0];
  assert.equal(product.description, "Хлопковый чехол.");
  assert.deepEqual(product.characteristics, [
    { label: "Материал чехла", value: "хлопок" },
  ]);
  assert.deepEqual(product.packageContents, ["чехол"]);
  assert.equal(product.care, undefined);
  assert.deepEqual(next.items[0].source, saved);
  assert.deepEqual(reconcile(next, [raw, second]).items[0].source, saved);
  assert.equal(
    normalizeText("  WB text.\n  Medical wording stays in source.  "),
    "WB text. Medical wording stays in source.",
  );
});

test("deletion needs WB trash evidence, brand withdrawal is explicit, empty and partial API preserve state", () => {
  assert.throws(() => reconcile(previous, []), /Incomplete/);
  assert.throws(() => reconcile(previous, [first]), /Incomplete.*52/);
  assert.throws(() => reconcile(previous, [first, card(53)]), /Incomplete.*52/);
  assert.throws(
    () => reconcile(previous, [first], new Set([51])),
    /Conflicting/,
  );
  assert.deepEqual(
    reconcile(previous, [first], new Set([52])).items.map((item) => item.nmID),
    [51],
  );
  assert.deepEqual(
    reconcile(previous, [first, { ...second, brand: "Other" }]).items.map(
      (item) => item.nmID,
    ),
    [51],
  );
  const empty = reconcile(previous, [], new Set([51, 52]));
  assert.equal(empty.emptyConfirmed, true);
  assert.deepEqual(parseSnapshot(empty).items, []);
  assert.throws(() => parseSnapshot({ version: 2, items: [] }), /empty/);
  assert.equal(reconcile(empty, [first]).emptyConfirmed, undefined);
  assert.deepEqual(reconcile(empty, []).items, []);
});

test("public schema rejects private fields, bad nested data, duplicates and incompatible versions", () => {
  for (const value of [
    {
      ...previous,
      items: [{ ...previous.items[0], sellerPrice: { amount: 100 } }],
    },
    {
      ...previous,
      items: [
        {
          ...previous.items[0],
          details: { ...previous.items[0].details, vendorCode: "private" },
        },
      ],
    },
    {
      ...previous,
      items: [
        {
          ...previous.items[0],
          source: { ...previous.items[0].source, vendorCode: "private" },
        },
      ],
    },
    {
      ...previous,
      items: [
        {
          ...previous.items[0],
          source: { ...previous.items[0].source, category: "invalid" },
        },
      ],
    },
    { ...previous, items: [previous.items[0], previous.items[0]] },
    { ...previous, version: 99 },
    { ...previous, emptyConfirmed: true },
  ])
    assert.throws(() => parseSnapshot(value));
  const legacy = {
    ...previous.items[0],
    source: undefined,
    safetyHash: "b".repeat(64),
  };
  const parsed = parseSnapshot({ version: 2, items: [legacy] });
  assert.equal("safetyHash" in parsed.items[0], false);
  const legacyProducts = buildPublicCatalog(parsed, {}, resolve);
  assert.equal(legacyProducts.length, 1);
  assert.equal(legacyProducts[0].title, "Изделие Baby Hall");
  assert.equal(legacyProducts[0].description, "Цвет: белый.");
});

test("missing selected photo fails instead of producing a broken URL", () => {
  assert.throws(
    () =>
      buildPublicCatalog(previous, {}, () => {
        throw new Error("Missing image");
      }),
    /Missing image/,
  );
});

test("atomic updates, invalid responses and concurrent writers preserve the last correct snapshot", async (t) => {
  const dir = await mkdtemp(join(tmpdir(), "blackhall-snapshot-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const path = join(dir, "snapshot.json"),
    original = JSON.stringify(previous);
  await assert.rejects(
    updateSnapshot(path, async (saved) => saved),
    { code: "ENOENT" },
  );
  await writeFile(path, original);
  for (const update of [
    async () => {
      throw new Error("API failed");
    },
    async () => ({ version: 99 }) as unknown as CatalogSnapshot,
    async (saved: CatalogSnapshot) => reconcile(saved, []),
  ]) {
    await assert.rejects(updateSnapshot(path, update));
    assert.equal(await readFile(path, "utf8"), original);
    assert.deepEqual(await readdir(dir), ["snapshot.json"]);
  }
  const started = Promise.withResolvers<void>(),
    resume = Promise.withResolvers<void>();
  const successful = updateSnapshot(path, async (saved) => {
    started.resolve();
    await resume.promise;
    return reconcile(saved, [first, second, card(53)]);
  });
  await started.promise;
  try {
    await assert.rejects(
      updateSnapshot(path, async (saved) => saved),
      { code: "EEXIST" },
    );
  } finally {
    resume.resolve();
  }
  await successful;
  assert.equal(
    parseSnapshot(JSON.parse(await readFile(path, "utf8"))).items.length,
    3,
  );
  assert.deepEqual(await readdir(dir), ["snapshot.json"]);
  await writeFile(path, '{"version":99,"items":[]}');
  await assert.rejects(
    updateSnapshot(path, async (saved) => saved),
    /invalid/,
  );
  assert.equal(await readFile(path, "utf8"), '{"version":99,"items":[]}');
});

test("the supplied catalogue publishes every non-hidden item with factual copy and available selected photos", async () => {
  const { editorial } = await import("../../src/data/editorial.ts");
  const snapshot = parseSnapshot(
    JSON.parse(await readFile("src/data/catalog.snapshot.json", "utf8")),
  );
  const products = buildPublicCatalog(
    snapshot,
    editorial,
    (nmID, photo) => `assets/catalog/${nmID}/${photo.file}`,
  );
  assert.deepEqual(
    products.map((item) => item.nmId).sort((a, b) => a - b),
    snapshot.items
      .filter((item) => !editorial[item.nmID]?.hidden)
      .map((item) => item.nmID)
      .sort((a, b) => a - b),
  );
  for (const product of products) {
    assert.ok(product.title);
    assert.ok(product.description);
    for (const image of product.images)
      assert.ok((await readFile(image)).length);
    assert.equal(normalizeText(product.description!), product.description);
  }
});
