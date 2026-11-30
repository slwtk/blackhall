import type { ProductOverride, EditorialPhoto } from "./editorial.ts";
import type { CatalogSnapshot } from "./snapshot.ts";
import { publicationCategory, normalizeText } from "./product-copy.ts";

export function buildPublicCatalog<T>(
  snapshot: CatalogSnapshot,
  overrides: Readonly<Record<number, ProductOverride>>,
  resolvePhoto: (nmID: number, photo: EditorialPhoto) => T,
) {
  return snapshot.items
    .flatMap((item) => {
      const entry = overrides[item.nmID] ?? {};
      const category = publicationCategory(item, entry);
      if (!category) return [];
      const title =
        normalizeText(entry.title ?? item.source?.title ?? "") ||
        "Изделие Baby Hall";
      const selected = entry.mainPhoto
        ? [entry.mainPhoto, ...(entry.gallery ?? [])]
        : (item.photos ?? []).map(({ sha256 }, index) => ({
            file: `${sha256}.webp`,
            alt: `${title} — фото ${index + 1}`,
          }));
      // Never publish a new card before its first complete usable gallery.
      if (!selected.length) return [];
      const characteristics = (
        entry.characteristics ??
        item.details?.characteristics ??
        []
      )
        .filter(({ label }) => !entry.excludeCharacteristics?.includes(label))
        .map(({ label, value }) => ({
          label: normalizeText(label),
          value: normalizeText(value),
        }))
        .filter(({ label, value }) => label && value);
      const description =
        normalizeText(entry.description ?? item.source?.description ?? "") ||
        characteristics
          .map(({ label, value }) => `${label}: ${value}.`)
          .join(" ");
      return [
        {
          id: String(item.nmID),
          nmId: item.nmID,
          wbUrl: productWbUrl(item.nmID),
          title,
          category,
          description: description || undefined,
          summary:
            characteristics
              .slice(0, 2)
              .map(({ value }) => value)
              .join(" · ") ||
            description ||
            undefined,
          characteristics,
          packageContents: (
            entry.packageContents ??
            item.details?.packageContents ??
            []
          )
            .map(normalizeText)
            .filter(Boolean),
          care: entry.omitCare
            ? undefined
            : (item.details?.care ?? []).map(normalizeText).filter(Boolean),
          images: selected.map((photo) =>
            resolvePhoto(item.nmID, {
              ...photo,
              alt: normalizeText(photo.alt) || title,
            }),
          ),
          order: entry.order ?? 1000,
          rating: item.rating || undefined,
        },
      ];
    })
    .sort((a, b) => a.order - b.order || a.nmId - b.nmId)
    .map(({ order: _, ...product }) => product);
}
export function productWbUrl(
  nmID: number,
): `https://www.wildberries.ru/${string}` {
  return `https://www.wildberries.ru/catalog/${nmID}/detail.aspx`;
}
