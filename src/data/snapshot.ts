import {
  array,
  integer,
  number,
  object,
  string,
  unique,
  photoFields,
} from "../../scripts/wb/schema.ts";

export interface CatalogDetails {
  characteristics: { label: string; value: string }[];
  packageContents: string[];
  care: string[];
}
export interface SellerPrice {
  amount: number;
  currency: "RUB";
  observedAt: string;
}
export interface CatalogPhoto {
  key: string;
  sha256: string;
}
export interface ShopMetrics {
  rating: number | null;
  totalEvaluations: number;
  observedAt: string;
  reportEnd: string;
}
export interface CatalogSource {
  title: string;
  description: string;
  category?: import("./editorial.ts").Category;
  subjectName?: string;
  characteristics?: import("../../scripts/wb/schema.ts").Card["characteristics"];
  photos?: import("../../scripts/wb/schema.ts").Card["photos"];
}
export interface CatalogItem {
  nmID: number;
  imtID: number;
  contentHash: string;
  source?: CatalogSource;
  rating: number | null;
  ratingObservedAt?: string;
  details?: CatalogDetails;
  photos?: CatalogPhoto[];
}
export interface CatalogSnapshot {
  version: 2;
  emptyConfirmed?: true;
  shop?: ShopMetrics;
  items: CatalogItem[];
}
export function keys(
  value: Record<string, unknown>,
  allowed: readonly string[],
) {
  if (Object.keys(value).some((key) => !allowed.includes(key)))
    throw new Error("Unexpected field in public catalogue");
}
export function hash(value: unknown) {
  const result = string(value);
  if (!/^[a-f0-9]{64}$/.test(result)) throw new Error("Invalid catalogue hash");
  return result;
}
export function date(value: unknown) {
  const result = string(value);
  if (
    !/^\d{4}-\d{2}-\d{2}(?:T\d{2}:\d{2}:\d{2}\.\d{3}Z)?$/.test(result) ||
    !Number.isFinite(Date.parse(result))
  )
    throw new Error("Invalid observation date");
  return result;
}
export function parseDetails(value: unknown): CatalogDetails {
  const details = object(value);
  keys(details, ["characteristics", "packageContents", "care"]);
  return {
    characteristics: array(details.characteristics, (value) => {
      const field = object(value);
      keys(field, ["label", "value"]);
      return { label: string(field.label), value: string(field.value) };
    }),
    packageContents: array(details.packageContents, string),
    care: array(details.care, string),
  };
}
export function parseShopMetrics(value: unknown): ShopMetrics {
  const shop = object(value);
  keys(shop, ["rating", "totalEvaluations", "observedAt", "reportEnd"]);
  return {
    rating: shop.rating === null ? null : number(shop.rating, 0, 5) || null,
    totalEvaluations: integer(shop.totalEvaluations),
    observedAt: date(shop.observedAt),
    reportEnd: date(shop.reportEnd),
  };
}
export function parseSource(value: unknown): CatalogSource {
  const source = object(value);
  keys(source, [
    "title",
    "description",
    "category",
    "subjectName",
    "characteristics",
    "photos",
  ]);
  const category = source.category;
  if (
    category !== undefined &&
    category !== "nursery" &&
    category !== "mattresses" &&
    category !== "pillows"
  )
    throw new Error("Invalid category");
  return {
    title: string(source.title),
    description: string(source.description),
    ...(category === undefined ? {} : { category }),
    ...(source.subjectName === undefined
      ? {}
      : { subjectName: string(source.subjectName) }),
    ...(source.characteristics === undefined
      ? {}
      : {
          characteristics: array(source.characteristics, (value) => {
            const field = object(value);
            keys(field, ["id", "name", "value"]);
            return {
              ...(field.id === undefined ? {} : { id: integer(field.id, 1) }),
              name: string(field.name),
              value:
                typeof field.value === "number"
                  ? number(field.value, -Infinity)
                  : array(field.value, string),
            };
          }),
        }),
    ...(source.photos === undefined
      ? {}
      : {
          photos: array(source.photos, (value) => {
            const photo = object(value);
            keys(photo, photoFields);
            return Object.fromEntries(
              photoFields
                .filter((size) => photo[size] !== undefined)
                .map((size) => [size, string(photo[size])]),
            );
          }),
        }),
  };
}
export function parseSnapshot(value: unknown): CatalogSnapshot {
  const snapshot = object(value);
  if (snapshot.version !== 2)
    throw new Error(
      "Unsupported catalogue snapshot; migrate/recover with current code",
    );
  keys(snapshot, ["version", "shop", "items", "emptyConfirmed"]);
  const items = array(snapshot.items, (value) => {
    const item = object(value);
    keys(item, [
      "nmID",
      "imtID",
      "contentHash",
      "source",
      "safetyHash", // Legacy v2 input only; discarded on the next write.
      "rating",
      "ratingObservedAt",
      "details",
      "photos",
    ]);
    if (item.safetyHash !== undefined) hash(item.safetyHash);
    return {
      nmID: integer(item.nmID, 1),
      imtID: integer(item.imtID, 1),
      contentHash: hash(item.contentHash),
      rating: item.rating === null ? null : number(item.rating, 0, 5) || null,
      ...(item.source === undefined
        ? {}
        : { source: parseSource(item.source) }),
      ...(item.ratingObservedAt === undefined
        ? {}
        : { ratingObservedAt: date(item.ratingObservedAt) }),
      ...(item.details === undefined
        ? {}
        : { details: parseDetails(item.details) }),
      ...(item.photos === undefined
        ? {}
        : {
            photos: array(item.photos, (value) => {
              const photo = object(value);
              keys(photo, ["key", "sha256"]);
              const key = string(photo.key);
              if (!/^(?:[a-f0-9]{20}|[a-f0-9]{64})\.webp$/.test(key))
                throw new Error("Invalid photo cache key");
              return { key, sha256: hash(photo.sha256) };
            }),
          }),
    };
  });
  unique(items, (item) => item.nmID);
  if (
    snapshot.emptyConfirmed !== undefined &&
    (snapshot.emptyConfirmed !== true || items.length !== 0)
  )
    throw new Error("Invalid empty catalogue confirmation");
  if (!items.length && snapshot.emptyConfirmed !== true)
    throw new Error("An empty catalogue snapshot is invalid");
  return {
    version: 2,
    ...(snapshot.emptyConfirmed === true && { emptyConfirmed: true as const }),
    ...(snapshot.shop === undefined
      ? {}
      : { shop: parseShopMetrics(snapshot.shop) }),
    items,
  };
}
