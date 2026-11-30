import { readFile, readdir, stat, writeFile } from "node:fs/promises";
import { editorial } from "../src/data/editorial.ts";
import { parseSnapshot } from "../src/data/snapshot.ts";
import { buildPublicCatalog } from "../src/data/public-catalog.ts";
import { snapshotPath } from "./wb/snapshot.ts";

const production = process.env.BLACKHALL_MODE === "production";
const snapshot = parseSnapshot(
  JSON.parse(await readFile(snapshotPath, "utf8")),
);
const expected = buildPublicCatalog(
  snapshot,
  editorial,
  (_nmID, photo) => photo,
);
const expectedIds = expected.map(({ id }) => id).sort();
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
if (production) {
  if (!expectedIds.length && process.env.BLACKHALL_ALLOW_EMPTY !== "true")
    throw new Error("A production catalogue requires publishable products.");
  await writeFile(
    "dist/product-pages.txt",
    expectedIds.map((id) => id + "\n").join(""),
  );
}
console.log(`Verified ${expectedIds.length} generated product pages.`);

if (production) {
  const { createHash } = await import("node:crypto");
  const { join } = await import("node:path");
  const release = createHash("sha256");
  async function digest(directory: string) {
    for (const entry of (
      await readdir(directory, { withFileTypes: true })
    ).sort((a, b) => a.name.localeCompare(b.name, "en"))) {
      const path = join(directory, entry.name);
      if (entry.isDirectory()) await digest(path);
      else if (entry.name !== "release.sha256")
        release
          .update(path.slice(5))
          .update("\0")
          .update(await readFile(path));
    }
  }
  await digest("dist");
  await writeFile("dist/release.sha256", release.digest("hex") + "\n");
}
