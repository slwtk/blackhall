import { open, rename, rm } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { fetchCatalog, type RequestOptions } from "./client.ts";
import { configuredSellers, sellerList, type Seller } from "./sellers.ts";
import { catalogSchema, type Product } from "../../src/data/catalog.ts";

const catalogPath = fileURLToPath(
  new URL("../../src/data/catalog.json", import.meta.url),
);

export async function syncCatalog(
  sellers: Seller[],
  {
    path = catalogPath,
    env = process.env,
    ...options
  }: { path?: string; env?: NodeJS.ProcessEnv } & RequestOptions = {},
) {
  const configured = sellerList.parse(sellers);
  return writeCatalog(path, async () => {
    const products: Product[] = [];
    for (const seller of configured) {
      const token = env[seller.tokenEnv]?.trim();
      if (!token)
        throw new Error(`Set ${seller.tokenEnv} for synchronization.`);
      try {
        for (const product of await fetchCatalog(token, seller, options))
          products.push(product);
      } catch (error) {
        throw new Error(
          `${seller.tokenEnv}: ${error instanceof Error ? error.message : "WB synchronization failed."}`,
        );
      }
    }
    return products;
  });
}

// The lock covers fetching, validation and the atomic replacement.
export async function writeCatalog(
  path: string,
  load: () => Promise<Product[]>,
) {
  const temporary = `${path}.tmp`;
  const file = await open(temporary, "wx");
  try {
    try {
      const products = await load();
      const catalog = catalogSchema.parse({
        products: products.sort((a, b) => a.id - b.id),
      });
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
    await syncCatalog(configuredSellers());
    console.log("Updated src/data/catalog.json.");
  } catch (error) {
    console.error(
      error instanceof Error ? error.message : "WB synchronization failed.",
    );
    process.exitCode = 1;
  }
}
