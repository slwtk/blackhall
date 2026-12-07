import { open, rename, rm } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { fetchCatalog } from "./client.ts";
import { sellerId } from "../../src/data/shop.ts";

const catalogPath = fileURLToPath(
  new URL("../../src/data/catalog.json", import.meta.url),
);

export async function syncCatalog(
  token: string,
  path = catalogPath,
  options?: Parameters<typeof fetchCatalog>[2],
) {
  const temporary = `${path}.tmp`;
  // Exclusive creation also serializes writers from the first request to rename.
  const file = await open(temporary, "wx");
  try {
    try {
      const catalog = await fetchCatalog(token, sellerId, options);
      await file.writeFile(JSON.stringify(catalog, null, 2) + "\n");
      await file.sync();
    } finally {
      await file.close();
    }
    await rename(temporary, path);
  } catch (error) {
    await rm(temporary, { force: true });
    throw error;
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  try {
    await syncCatalog(process.env.WB_CONTENT_TOKEN ?? "");
    console.log("Updated src/data/catalog.json.");
  } catch (error) {
    console.error(
      error instanceof Error ? error.message : "WB synchronization failed.",
    );
    process.exitCode = 1;
  }
}
