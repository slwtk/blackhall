import { appendFile, readFile } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { isDeepStrictEqual } from "node:util";
import { catalogSchema, type Product } from "../../src/data/catalog.ts";
import { configuredSellers, type Seller } from "./sellers.ts";
import { syncCatalog, writeCatalog } from "./sync.ts";

async function readProducts(path: string) {
  try {
    const data = catalogSchema.parse(JSON.parse(await readFile(path, "utf8")));
    return data.products;
  } catch {
    throw new Error("Missing or invalid public catalogue: " + path);
  }
}

// Only comparison ignores WB ordering. Keep duplicates, types and photo order.
function comparableCatalog(products: Product[]) {
  return products
    .map(({ characteristics, ...product }) => ({
      ...product,
      characteristics: characteristics
        .map(({ name, values }) => {
          // Sort the entire entry, since names can repeat with different values.
          const keys = values.map((value) => JSON.stringify(value)).sort();
          return JSON.stringify([name, keys]);
        })
        .sort(),
    }))
    .sort((a, b) => a.id - b.id);
}

// Count removed IDs, not the net drop: additions must not hide a withdrawal.
export function compareCatalogs(
  previous: Product[],
  next: Product[],
  threshold = 20,
) {
  if (!Number.isInteger(threshold) || threshold < 1 || threshold > 100)
    throw new Error("WB_MAX_REMOVAL_PERCENT must be an integer from 1 to 100.");
  const byShop = (items: Product[]) =>
    Map.groupBy(items, (p) => p.sellerSid ?? String(p.sellerId));
  const before = byShop(previous);
  const after = byShop(next);
  const rows = [
    "| Seller SID | Before | After | Added | Removed |",
    "|---|---:|---:|---:|---:|",
  ];
  let blocked = !next.length;
  for (const sid of new Set([...before.keys(), ...after.keys()])) {
    const old = before.get(sid) ?? [];
    const current = after.get(sid) ?? [];
    const ids = new Set(current.map((p) => p.id));
    const removed = old.filter((p) => !ids.has(p.id)).length;
    if (
      !current.length ||
      (removed > 0 && removed * 100 >= old.length * threshold)
    )
      blocked = true;
    rows.push(
      `| ${sid} | ${old.length} | ${current.length} | ${current.length - old.length + removed} | ${removed} |`,
    );
  }
  return {
    blocked,
    changed: !isDeepStrictEqual(
      comparableCatalog(previous),
      comparableCatalog(next),
    ),
    summary: rows.join("\n"),
  };
}

export async function assemble(
  sellers: Seller[],
  directory: string,
  baseline: string,
  output: string,
  threshold: number,
  report: (text: string) => Promise<void>,
) {
  const previous = await readProducts(baseline);
  const next: Product[] = [];
  for (const seller of sellers) {
    const products = await readProducts(join(directory, seller.sid + ".json"));
    if (
      !products.length ||
      products.some(
        (item) =>
          item.sellerSid !== seller.sid || item.sellerId !== seller.sellerId,
      )
    )
      throw new Error(
        `${seller.sid}: empty or mismatched seller export. Review required.`,
      );
    next.push(...products);
  }
  const { blocked, changed, summary } = compareCatalogs(
    previous,
    next,
    threshold,
  );
  await report(summary);
  if (blocked)
    throw new Error(
      `Seller missing or at least ${threshold}% of its products removed. Manual review required.`,
    );
  if (changed) await writeCatalog(output, async () => next);
  return changed;
}

async function run() {
  const env = process.env;
  const sellers = configuredSellers();
  switch (process.argv[2]) {
    case "profiles":
      await appendFile(
        env.GITHUB_OUTPUT!,
        `profiles=${JSON.stringify(sellers)}\n`,
      );
      break;
    case "fetch": {
      const seller = sellers.find((s) => s.sid === env.WB_SID);
      if (!seller) throw new Error("Unknown profile.");
      await syncCatalog([seller], {
        path: seller.sid + ".json",
        env: { [seller.tokenEnv]: env.WB_TOKEN },
      });
      break;
    }
    case "compare": {
      const changed = await assemble(
        sellers,
        "parts",
        "baseline.json",
        "candidate/catalog.json",
        Number(env.WB_MAX_REMOVAL_PERCENT || 20),
        (text) => appendFile(env.GITHUB_STEP_SUMMARY!, text + "\n"),
      );
      await appendFile(env.GITHUB_OUTPUT!, `changed=${changed}\n`);
      await appendFile(
        env.GITHUB_STEP_SUMMARY!,
        changed
          ? "\nCatalogue changed.\n"
          : "\nNo changes. Build and publication skipped.\n",
      );
      break;
    }
    default:
      throw new Error("Expected profiles, fetch or compare.");
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  run().catch((error) => {
    console.error(
      error instanceof Error ? error.message : "WB automation failed.",
    );
    process.exitCode = 1;
  });
}
