import { createHash, randomUUID } from "node:crypto";
import { open, readFile, rename, rm, writeFile } from "node:fs/promises";
import {
  parseSnapshot,
  type CatalogSnapshot,
} from "../../src/data/snapshot.ts";
import { unique, type Card } from "./schema.ts";
import { extractDetails, extractSource } from "./details.ts";

export const brand = "Baby Hall";
export const snapshotPath = "src/data/catalog.snapshot.json";

export function isBrandCard(card: Card) {
  return card.brand.trim().toLowerCase() === brand.toLowerCase();
}

export function contentHash(card: Card): string {
  const characteristics = card.characteristics
    .map((field) => JSON.stringify(field))
    .sort();
  const content = [
    card.brand.trim().toLowerCase(),
    card.subjectName,
    card.title,
    card.description,
    characteristics,
    card.photos,
  ];
  return createHash("sha256").update(JSON.stringify(content)).digest("hex");
}

export function reconcile(
  previous: CatalogSnapshot,
  cards: readonly Card[],
  trashed: ReadonlySet<number> = new Set(),
  ratings?: ReadonlyMap<number, number | null>,
): CatalogSnapshot {
  unique(cards, (card) => card.nmID);
  const selected = cards.filter(isBrandCard);
  const ids = unique(selected, (card) => card.nmID);
  if (cards.some((card) => trashed.has(card.nmID)))
    throw new Error(
      "Conflicting active and trashed cards. Previous snapshot retained.",
    );
  const byId = new Map(previous.items.map((row) => [row.nmID, row]));
  const otherBrands = new Set(
    cards.filter((card) => !isBrandCard(card)).map((card) => card.nmID),
  );
  const missing = previous.items.filter(
    ({ nmID }) =>
      !ids.has(nmID) && !trashed.has(nmID) && !otherBrands.has(nmID),
  );
  if (missing.length) {
    throw new Error(
      `Incomplete Baby Hall catalogue. Missing articles are not confirmed in WB trash: ${missing.map(({ nmID }) => nmID).join(", ")}`,
    );
  }
  if (ids.size === 0 && !previous.emptyConfirmed && previous.items.length === 0)
    throw new Error("Empty Baby Hall catalogue. Previous snapshot retained.");
  return {
    version: 2,
    ...(ids.size === 0 && { emptyConfirmed: true as const }),
    ...(previous.shop && { shop: previous.shop }),
    items: selected
      .map((card) => ({
        nmID: card.nmID,
        imtID: card.imtID,
        contentHash: contentHash(card),
        source: extractSource(card),
        rating:
          (ratings === undefined
            ? byId.get(card.nmID)?.rating
            : ratings.get(card.nmID)) ?? null,
        details: extractDetails(card),
        ...(byId.get(card.nmID)?.photos && {
          photos: byId.get(card.nmID)!.photos,
        }),
        ...(byId.get(card.nmID)?.ratingObservedAt && {
          ratingObservedAt: byId.get(card.nmID)!.ratingObservedAt,
        }),
      }))
      .sort((a, b) => a.nmID - b.nmID),
  };
}

export async function updateSnapshot(
  path: string,
  update: (previous: CatalogSnapshot) => Promise<CatalogSnapshot>,
) {
  const lockPath = `${path}.lock`;
  const lock = await open(lockPath, "wx", 0o600);
  const temporary = `${path}.${randomUUID()}.tmp`;
  try {
    const saved = await readFile(path, "utf8");
    let previous: CatalogSnapshot;
    try {
      previous = parseSnapshot(JSON.parse(saved));
    } catch {
      throw new Error("Stored catalogue snapshot is invalid.");
    }
    const next = parseSnapshot(await update(previous));
    const output = JSON.stringify(next, null, 2) + "\n";
    await writeFile(temporary, output, { flag: "wx" });
    await rename(temporary, path);
    return next;
  } finally {
    await Promise.all([lock.close(), rm(temporary, { force: true })]);
    await rm(lockPath, { force: true });
  }
}
