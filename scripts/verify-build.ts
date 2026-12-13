import { readFile, readdir, stat } from "node:fs/promises";
import assert from "node:assert/strict";
import { parse, type HTMLElement } from "node-html-parser";
import type { Product } from "../src/data/catalog.ts";
import {
  products,
  review,
  categories,
  categoryId,
  productLabel,
  shopName,
  shops,
} from "../src/data/products.ts";

const production = !review;
const expectedIds = products.map(({ id }) => String(id)).sort();
let directory = await readdir("dist/products").catch(
  (error: NodeJS.ErrnoException) => {
    if (error.code === "ENOENT") return [];
    throw error;
  },
);
directory = directory.sort();
if (JSON.stringify(directory) !== JSON.stringify(expectedIds)) {
  throw new Error(
    "Generated product routes do not match the public catalogue.",
  );
}

const normalize = (text: string) => text.replace(/\s+/g, " ").trim();

function texts(root: HTMLElement, selector: string) {
  return root.querySelectorAll(selector).map((node) => normalize(node.text));
}

function attributes(root: HTMLElement, selector: string, name = "href") {
  return root.querySelectorAll(selector).map((node) => node.getAttribute(name));
}

function checkWB(root: HTMLElement, selector: string, id: number) {
  assert.deepEqual(attributes(root, selector), [
    `https://www.wildberries.ru/catalog/${id}/detail.aspx`,
  ]);
  assert.deepEqual(attributes(root, selector, "target"), ["_blank"]);
  assert.deepEqual(attributes(root, selector, "rel"), ["noopener noreferrer"]);
}

function checkCard(card: HTMLElement, product: Product) {
  const path = `/products/${product.id}/`;
  const label = normalize(productLabel(product));
  assert.deepEqual(attributes(card, "a.card-link"), [path]);
  assert.deepEqual(attributes(card, "a.details-link"), [path]);
  assert.deepEqual(texts(card, ".card-link h3"), [label]);
  assert.deepEqual(texts(card, ".card-link .card-photo"), [
    product.photos.length ? "" : "Фото пока нет",
  ]);
  assert.deepEqual(
    attributes(card, ".card-link img", "alt"),
    product.photos.length ? [""] : [],
  );
  assert.deepEqual(
    attributes(card, ".card-link img", "src"),
    product.photos.slice(0, 1).map((photo) => photo.url),
  );
  assert.deepEqual(texts(card, ".card-description"), [
    normalize(
      [product.brand, product.category]
        .filter((value) => value.trim())
        .join(" · "),
    ),
  ]);
  checkWB(card, "a.wb-button", product.id);
}

function checkProduct(page: HTMLElement, product: Product) {
  const { id, photos, description, sellerId } = product;
  const title = productLabel(product);
  const summary = [product.brand, product.category]
    .filter((value) => value.trim())
    .join(" · ");
  assert.deepEqual(
    texts(page, ".product-intro .eyebrow"),
    summary ? [normalize(summary)] : [],
  );
  assert.deepEqual(texts(page, "h1"), [normalize(title)]);
  assert.deepEqual(attributes(page, 'link[rel="canonical"]'), [
    `https://black-hall.ru/products/${id}/`,
  ]);
  assert.deepEqual(
    texts(page, ".description"),
    description.trim() ? [normalize(description)] : [],
  );
  const fields = product.characteristics
    .map(({ name, values }) => ({
      name,
      values: values.filter((value) => String(value).trim()),
    }))
    .filter((field) => field.name.trim() && field.values.length);
  assert.deepEqual(
    texts(page, ".product-info dt"),
    fields.map((field) => normalize(field.name)),
  );
  assert.deepEqual(
    texts(page, ".product-info dd"),
    fields.map((field) => normalize(field.values.join(", "))),
  );
  checkWB(page, "a.purchase-button", id);
  const seller = shopName(product);
  assert.deepEqual(texts(page, ".product-intro .article-id"), [
    ...(product.title.trim() ? [`Артикул WB ${id}`] : []),
    ...(seller ? [normalize(`Продавец · ${seller}`)] : []),
  ]);
  assert.deepEqual(
    attributes(page, 'a[href^="https://www.wildberries.ru/seller/"]'),
    sellerId ? [`https://www.wildberries.ru/seller/${sellerId}`] : [],
  );
  assert.deepEqual(
    attributes(page, 'meta[property="og:image"]', "content"),
    photos.slice(0, 1).map((photo) => photo.url),
  );
  assert.deepEqual(
    attributes(page, "figure img", "src"),
    photos.map((photo) => photo.url),
  );
  assert.deepEqual(
    attributes(page, "figure img", "alt"),
    photos.map((_, i) => `${title} — фото ${i + 1}`),
  );
  assert.deepEqual(
    attributes(page, "figure", "id"),
    photos.map((_, i) => `photo-${i + 1}`),
  );
  const thumbnails = photos.length > 1 ? photos : [];
  assert.deepEqual(
    attributes(page, ".thumbnails a"),
    thumbnails.map((_, i) => `#photo-${i + 1}`),
  );
  assert.deepEqual(
    attributes(page, ".thumbnails img", "src"),
    thumbnails.map((photo) => photo.thumbnailUrl ?? photo.url),
  );
  if (!photos.length)
    assert.deepEqual(texts(page, ".gallery"), ["Фото пока нет"]);
}

async function readPage(path: string) {
  const page = parse(await readFile(`dist/${path}`, "utf8"));
  assert.deepEqual(
    attributes(page, 'meta[name="robots"]', "content"),
    production ? [] : ["noindex, nofollow"],
    path,
  );
  for (const asset of [
    ...attributes(page, "[src]", "src"),
    ...attributes(page, "[href]"),
  ]) {
    if (asset?.startsWith("/_astro/"))
      assert.ok((await stat(`dist${asset}`)).isFile(), asset);
  }
  for (const image of page.querySelectorAll("img")) {
    assert.ok(image.hasAttribute("alt"), path);
    for (const dimension of ["width", "height"])
      assert.match(image.getAttribute(dimension) ?? "", /^[1-9]\d*$/, path);
    assert.ok(image.getAttribute("src"), path);
  }
  return page;
}

const home = await readPage("index.html");
assert.deepEqual(
  new Set(attributes(home, 'a[href^="/products/"]')),
  new Set(expectedIds.map((id) => `/products/${id}/`)),
);
assert.deepEqual(
  attributes(home, "#sellers a"),
  [...shops.values()].flatMap(({ sellerId }) =>
    sellerId ? [`https://www.wildberries.ru/seller/${sellerId}`] : [],
  ),
);
assert.deepEqual(
  texts(home, "#sellers li"),
  [...shops.values()].map((shop) => normalize(shopName(shop)!)),
);
const byId = new Map(
  products.map((product) => [`product-${product.id}`, product]),
);
const covers = new Map<string, string>();
for (const { category, photos } of products) {
  if (photos.length && !covers.has(category))
    covers.set(category, photos[0].url);
}
assert.deepEqual(
  attributes(home, ".hero-photo img", "src"),
  [...covers.values()].slice(0, 1),
);
assert.deepEqual(
  attributes(home, ".collection img", "src"),
  categories.flatMap((name) => covers.get(name) ?? []),
);
assert.deepEqual(
  attributes(home, ".filters a", "data-category"),
  categories.length ? ["all", ...categories.map(categoryId)] : [],
);
const cards = home.querySelectorAll("#catalog article");
assert.equal(cards.length, products.length);
assert.deepEqual(
  attributes(home, ".filters a"),
  categories.length
    ? ["#catalog", ...categories.map((name) => `#category-${categoryId(name)}`)]
    : [],
);
assert.deepEqual(
  attributes(home, ".collection"),
  categories.map((name) => `#category-${categoryId(name)}`),
);
for (const [index, product] of products.entries()) {
  try {
    const card = cards[index];
    checkCard(card, product);
    assert.equal(
      card.parentNode?.getAttribute("data-product-category"),
      categoryId(product.category),
    );
    const detail = await readPage(`products/${product.id}/index.html`);
    checkProduct(detail, product);
    for (const related of detail.querySelectorAll(".related article")) {
      const item = byId.get(related.getAttribute("aria-labelledby") ?? "");
      assert.ok(item);
      assert.equal(item.category, product.category);
      assert.notEqual(item.id, product.id);
      checkCard(related, item);
    }
  } catch (cause) {
    throw new Error(`Catalogue mismatch for product ${product.id}`, { cause });
  }
}

const sitemap = await readFile("dist/sitemap.xml", "utf8");
const sitemapIds = [...sitemap.matchAll(/\/products\/(\d+)\/<\/loc>/g)]
  .map((match) => match[1])
  .sort();
if (
  JSON.stringify(sitemapIds) !== JSON.stringify(production ? expectedIds : [])
) {
  throw new Error("Sitemap does not match the indexing policy.");
}
console.log(`Verified ${expectedIds.length} generated product pages.`);
