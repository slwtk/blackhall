import { readFileSync } from "node:fs";
import { categories, editorial } from "../src/data/editorial";
import { buildPublicCatalog } from "../src/data/public-catalog";
import { parseSnapshot } from "../src/data/snapshot";

export const snapshot = parseSnapshot(
  JSON.parse(readFileSync("src/data/catalog.snapshot.json", "utf8")),
);
export const products = buildPublicCatalog(
  snapshot,
  editorial,
  (_nmID, photo) => photo,
);
export const populated = categories.filter(({ id }) =>
  products.some((product) => product.category === id),
);
