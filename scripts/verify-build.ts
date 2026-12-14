import { readFile, readdir, stat } from "node:fs/promises";
import assert from "node:assert/strict";
import { parse, type HTMLElement } from "node-html-parser";
import { displayName, countLabel } from "../src/data/display.ts";
import { collections, productLinks } from "../src/data/collections.ts";
import type { Product } from "../src/data/catalog.ts";
import {
  products,
  review,
  brands,
  brandKey,
  listings,
  catalogPath,
  categoryId,
  storeKey,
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
  const links = productLinks(product);
  assert.deepEqual(attributes(card, ".card-description a"), [
    ...(links.brand ? [links.brand] : []),
    links.store,
  ]);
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
      [displayName(product.brand), shopName(product)]
        .filter((value) => value.trim())
        .join(" · "),
    ),
  ]);
}

function checkProduct(page: HTMLElement, product: Product) {
  const { id, photos, description, sellerId } = product;
  assert.equal(page.querySelectorAll(".product-info details[open]").length, 0);
  const title = productLabel(product);
  const links = productLinks(product);
  assert.deepEqual(
    texts(page, ".product-intro .brand"),
    links.brand ? [normalize(displayName(product.brand))] : [],
  );
  assert.deepEqual(attributes(page, ".product-intro a"), [
    ...(links.brand ? [links.brand] : []),
    links.store,
  ]);
  assert.deepEqual(texts(page, "h1"), [normalize(title)]);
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
    ...(seller ? [normalize(`Магазин · ${seller}`)] : []),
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

const routes = new Set<string>();
async function readPage(path: string) {
  const page = parse(await readFile(`dist/${path}`, "utf8"));
  const url = "https://black-hall.ru/" + path.replace(/index\.html$/, "");
  routes.add(url);
  assert.deepEqual(attributes(page, 'link[rel="canonical"]'), [url], path);
  const title = texts(page, "title");
  const description = attributes(page, 'meta[name="description"]', "content");
  assert.ok(
    title.length === 1 &&
      title[0] &&
      description.length === 1 &&
      description[0]?.trim(),
    path,
  );
  for (const [name, value] of [
    ["url", url],
    ["title", title[0]],
    ["description", description[0]],
  ] as const) {
    assert.deepEqual(
      attributes(page, `meta[property="og:${name}"]`, "content").map((v) =>
        normalize(v ?? ""),
      ),
      [normalize(value!)],
      path,
    );
  }
  assert.deepEqual(
    attributes(page, 'meta[name="robots"]', "content"),
    production ? [] : ["noindex, nofollow"],
    path,
  );
  for (const link of page.querySelectorAll('a[href="/partners/"]'))
    assert.equal(normalize(link.text), "Партнёрам");
  for (const asset of [
    ...attributes(page, "[src]", "src"),
    ...attributes(page, "[href]"),
  ]) {
    if (asset?.startsWith("/") && !asset.split("#")[0].endsWith("/"))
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

assert.equal(home.querySelectorAll("article").length, 0);
assert.deepEqual(
  texts(home, ".stats li"),
  products.length
    ? [
        countLabel(products.length),
        countLabel(brands.length, "brands"),
        countLabel(shops.size, "stores"),
      ]
    : [],
);
assert.deepEqual(
  texts(home, "#brands a span"),
  brands.map((b) => normalize(displayName(b))),
);
assert.deepEqual(
  texts(home, "#sellers .store-name").sort(),
  [...shops.values()].map((s) => normalize(shopName(s))).sort(),
);
assert.deepEqual(attributes(home, ".hero img", "src"), [
  "/images/editorial/hero.webp",
]);
assert.deepEqual(attributes(home, ".hero img", "fetchpriority"), ["high"]);
for (const img of home.querySelectorAll("img")) {
  const src = img.getAttribute("src")!;
  assert.ok(src.startsWith("/images/editorial/"));
  assert.ok((await stat("dist" + src)).isFile());
}
const byId = new Map(
  products.map((product) => ["product-" + product.id, product]),
);
const pages = new Map([["/", home]]);
for (const path of ["/partners/", "/about/", "/stores/", "/brands/"]) {
  const page = await readPage(path.slice(1) + "index.html");
  pages.set(path, page);
}
for (const { path, adult, group } of [
  { path: "/catalog/", adult: false, group: undefined },
  { path: "/adult/", adult: true, group: undefined },
  ...collections,
]) {
  const page = await readPage(path.slice(1) + "index.html");
  assert.equal(!!page.querySelector("#age-notice"), adult);
  pages.set(path, page);
  const items = (listings[adult ? "/adult/" : "/catalog/"] ?? []).filter(
    (item) =>
      !group ||
      (group.directory === "stores"
        ? storeKey(item) === group.id
        : brandKey(item.brand) === group.id),
  );
  const categories = [
    ...new Set(items.map((item) => item.category).filter((c) => c.trim())),
  ];
  assert.deepEqual(
    attributes(page, ".fallback a"),
    categories.length
      ? [...categories.map((name) => "#category-" + categoryId(name))]
      : [],
  );
  for (const [key, expected] of [
    ["category", categories],
    ["brand", items.map((item) => item.brand).filter((name) => name.trim())],
    ["store", items.map(storeKey)],
  ] as const) {
    assert.deepEqual(
      attributes(page, `#filters input[name="${key}"]`, "value").sort(),
      group?.directory === key + "s" ? [] : [...new Set(expected)].sort(),
    );
  }
  const cards = page.querySelectorAll("#catalog article");
  assert.equal(cards.length, items.length);
  items.forEach((product, i) => checkCard(cards[i], product));
}
function checkLinks(page: HTMLElement) {
  for (const href of attributes(page, "a")) {
    assert.ok(href);
    if (
      href.startsWith("mailto:") ||
      href.startsWith("https://www.wildberries.ru/")
    )
      continue;
    const [path, fragment] = href.split("#");
    const target = path ? pages.get(path) : page;
    assert.ok(
      target || byId.has("product-" + path.match(/^\/products\/(\d+)\/$/)?.[1]),
      href,
    );
    if (fragment) assert.ok(target?.querySelector("#" + fragment), href);
  }
}
for (const page of pages.values()) checkLinks(page);
for (const product of products) {
  try {
    const detail = await readPage(`products/${product.id}/index.html`);
    assert.equal(
      !!detail.querySelector("#age-notice"),
      catalogPath(product) === "/adult/",
    );
    checkLinks(detail);
    checkProduct(detail, product);
    for (const related of detail.querySelectorAll(".related article")) {
      const item = byId.get(related.getAttribute("aria-labelledby") ?? "");
      assert.ok(item);
      assert.equal(item.category, product.category);
      assert.notEqual(item.id, product.id);
      assert.equal(catalogPath(item), catalogPath(product));
      checkCard(related, item);
    }
  } catch (cause) {
    throw new Error(`Catalogue mismatch for product ${product.id}`, { cause });
  }
}

const sitemap = await readFile("dist/sitemap.xml", "utf8");
const robots = await readFile("dist/robots.txt", "utf8");
assert.equal(
  robots,
  "User-agent: *\nAllow: /\n" +
    (production ? "Sitemap: https://black-hall.ru/sitemap.xml\n" : ""),
);
assert.deepEqual(
  [...sitemap.matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => m[1]).sort(),
  production ? [...routes].sort() : [],
);
const files = await readdir("dist", { recursive: true });
assert.deepEqual(
  files.filter((f) => f.endsWith(".html")).sort(),
  [...routes]
    .map((url) => new URL(url).pathname.slice(1) + "index.html")
    .sort(),
);
console.log(
  `Verified ${routes.size} routes including ${expectedIds.length} product pages.`,
);
