import type { Category, ProductOverride } from "./editorial.ts";
import type { CatalogItem } from "./snapshot.ts";

// Display-only whitespace normalization. Source fields are stored unchanged.
export function normalizeText(value: string): string {
  return value.replace(/\s+/gu, " ").trim();
}

export function publicationCategory(
  item: CatalogItem,
  override?: ProductOverride,
): Category | undefined {
  if (override?.hidden) return;
  return override?.category ?? item.source?.category ?? "nursery";
}
