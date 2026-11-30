// Offline import of the owner's supplied research. Never reads tokens or reviews.
import { readFile, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import {
  array,
  integer,
  number,
  object,
  parseCard,
  string,
  unique,
} from "./schema.ts";
import { extractDetails, extractSource } from "./details.ts";
import { contentHash, snapshotPath } from "./snapshot.ts";
import { parseSnapshot } from "../../src/data/snapshot.ts";

const directory = process.argv[2];
const observedAt = process.argv[3];
if (!directory || !/^\d{4}-\d{2}-\d{2}$/.test(observedAt ?? ""))
  throw new Error(
    "Usage: node scripts/wb/import-research.ts <directory> <YYYY-MM-DD price observation date>",
  );
const read = async (name: string): Promise<unknown> =>
  JSON.parse(await readFile(resolve(directory, name), "utf8"));
const cards = array(await read("products.json"), parseCard);
unique(cards, ({ nmID }) => nmID);
const ratings = new Map(
  array(object(await read("ratings.json")).products, (value) => {
    const row = object(value);
    return [
      integer(row.nmID, 1),
      row.rating === null ? null : number(row.rating, 0, 5) || null,
    ] as const;
  }),
);
const prices = new Map(
  array(await read("prices.json"), (value) => {
    const row = object(value);
    const currency = string(row.currency);
    const amounts = array(row.prices, (price) =>
      number(object(price).discountedPrice, 0),
    );
    // Avoid guessing one price when sizes/variants have different seller prices.
    const amount = new Set(amounts).size === 1 ? amounts[0] : undefined;
    return [
      integer(row.nmID, 1),
      currency === "RUB" && amount
        ? { amount, currency: "RUB" as const, observedAt }
        : undefined,
    ] as const;
  }),
);
const previous = parseSnapshot(
  JSON.parse(await readFile(snapshotPath, "utf8")),
);
const byId = new Map(cards.map((card) => [card.nmID, card]));
const next = parseSnapshot({
  version: 2,
  ...(previous.shop && { shop: previous.shop }),
  items: previous.items.map((item) => {
    const card = byId.get(item.nmID);
    if (
      !card ||
      card.brand !== "Baby Hall" ||
      contentHash(card) !== item.contentHash
    )
      throw new Error(
        `Research differs from the saved content for ${item.nmID}`,
      );
    return {
      ...item,
      source: extractSource(card),
      details: extractDetails(card),
      rating: ratings.get(item.nmID) ?? null,
    };
  }),
});
await writeFile(
  "output/private-prices.json",
  JSON.stringify(
    Object.fromEntries([...prices].filter(([, price]) => price)),
    null,
    2,
  ) + "\n",
  { mode: 0o600 },
);
await writeFile(snapshotPath, JSON.stringify(next, null, 2) + "\n");
console.log(
  `Imported verified facts and optional seller prices for ${next.items.length} articles.`,
);
