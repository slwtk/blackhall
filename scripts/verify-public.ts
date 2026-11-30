import { readFile, readdir } from "node:fs/promises";
import { parseSnapshot } from "../src/data/snapshot.ts";

export async function verifyPublic(directory: string) {
  for (const entry of await readdir(directory, { withFileTypes: true })) {
    const path = `${directory}/${entry.name}`;
    if (entry.isSymbolicLink())
      throw new Error("Public package contains a symlink");
    if (entry.isDirectory()) {
      await verifyPublic(path);
      continue;
    }
    if (/\.(json|html|js|css|xml|txt|map)$/i.test(entry.name)) {
      const text = await readFile(path, "utf8");
      if (
        /(?:sellerPrice|discountedPrice|currencyIsoCode4217|vendorCode|WB_(?:TOKEN|CONTENT_TOKEN|ANALYTICS_TOKEN|PHOTO_CACHE_KEY)|Authorization|private-prices|productValuation|nmUUID)/i.test(
          text,
        ) ||
        /Цена продавца|<[^>]+class="[^"]*\bseller-price\b/i.test(text)
      )
        throw new Error(`Private seller field in public package: ${path}`);
    }
  }
}
if (process.argv[1]?.endsWith("verify-public.ts")) {
  parseSnapshot(
    JSON.parse(await readFile("src/data/catalog.snapshot.json", "utf8")),
  );
  if (process.env.BLACKHALL_SHOW_PRICES === "true")
    throw new Error("Public verification forbids seller prices");
  await verifyPublic(process.argv[2] ?? "dist");
  console.log("Public package contains no prohibited seller fields.");
}
