import { readFile, readdir, stat } from "node:fs/promises";
import { products, review } from "../src/data/products.ts";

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

const home = await readFile("dist/index.html", "utf8");
const urls = [
  ...new Set(
    [...home.matchAll(/href="\/products\/(\d+)\/"/g)].map((match) => match[1]),
  ),
].sort();
if (JSON.stringify(urls) !== JSON.stringify(expectedIds)) {
  throw new Error("Homepage links do not match generated product routes.");
}
const sitemap = await readFile("dist/sitemap.xml", "utf8");
for (const path of [
  "index.html",
  ...expectedIds.map((id) => `products/${id}/index.html`),
]) {
  const page = await readFile(`dist/${path}`, "utf8");
  if (page.includes('content="noindex, nofollow"') === production) {
    throw new Error("Unexpected indexing policy in the generated site.");
  }
  for (const match of page.matchAll(/(?:src|href)="(\/_astro\/[^"]+)"/g)) {
    if (!(await stat(`dist${match[1]}`)).isFile())
      throw new Error("Missing built asset.");
  }
}
const sitemapIds = [...sitemap.matchAll(/\/products\/(\d+)\/<\/loc>/g)]
  .map((match) => match[1])
  .sort();
if (
  JSON.stringify(sitemapIds) !== JSON.stringify(production ? expectedIds : [])
) {
  throw new Error("Sitemap does not match the indexing policy.");
}
console.log(`Verified ${expectedIds.length} generated product pages.`);
