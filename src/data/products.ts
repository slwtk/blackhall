import { readFileSync } from "node:fs";
import { parsePrivatePrices } from "./private-prices.ts";
import type { ImageMetadata } from "astro";
import { editorial, type Category, type EditorialPhoto } from "./editorial";
import { buildPublicCatalog } from "./public-catalog";
import { parseSnapshot } from "./snapshot";
import snapshot from "./catalog.snapshot.json";
import type { SellerPrice } from "./snapshot";

import { shop as shopLinks } from "./editorial";
export { categories } from "./editorial";
const catalogSnapshot = parseSnapshot(snapshot);
export const shop = { ...shopLinks, metrics: catalogSnapshot.shop };

export type ProductImage =
  | { kind: "local"; src: ImageMetadata; alt: string }
  | {
      kind: "remote";
      src: `https://${string}`;
      alt: string;
      width: number;
      height: number;
    };

export interface Product {
  id: string;
  title: string;
  category: Category;
  description?: string;
  summary?: string;
  sellerPrice?: SellerPrice;
  images: readonly ProductImage[];
  nmId?: number;
  wbUrl?: `https://www.wildberries.ru/${string}`;
  rating?: number;
}

const photos = import.meta.glob<ImageMetadata>(
  "../../assets/catalog/*/*.webp",
  {
    eager: true,
    import: "default",
  },
);

export const review = process.env.BLACKHALL_MODE !== "production";
export const showPrices =
  review && process.env.BLACKHALL_SHOW_PRICES === "true";
if (
  process.env.BLACKHALL_SHOW_PRICES === "true" &&
  (!review || process.env.CI || process.env.NETLIFY)
)
  throw new Error("Seller prices are permitted only in a local preview.");
const privatePrices = showPrices
  ? parsePrivatePrices(
      JSON.parse(readFileSync("output/private-prices.json", "utf8")),
    )
  : new Map<number, SellerPrice>();

export function getPhoto(nmID: number, { file, alt }: EditorialPhoto) {
  const src =
    /^(?:\d{2}|[a-f0-9]{64})\.webp$/.test(file) &&
    photos[`../../assets/catalog/${nmID}/${file}`];
  if (!src || !alt.trim())
    throw new Error(`Missing catalogue image or alt text for article ${nmID}`);
  return { kind: "local", src, alt } as const;
}

export const products = buildPublicCatalog(
  catalogSnapshot,
  editorial,
  getPhoto,
).map((product) => ({
  ...product,
  sellerPrice: privatePrices.get(product.nmId),
}));

if (
  !review &&
  products.length === 0 &&
  process.env.BLACKHALL_ALLOW_EMPTY !== "true"
) {
  throw new Error(
    "Production requires at least one publishable catalogue card.",
  );
}

export function getProductWbUrl({ nmId, wbUrl }: Product) {
  const article = wbUrl?.match(
    /^https:\/\/www\.wildberries\.ru\/catalog\/([1-9]\d*)\/detail\.aspx$/,
  )?.[1];
  const articleNumber = Number(article);
  if (
    article &&
    Number.isSafeInteger(articleNumber) &&
    (nmId === undefined || nmId === articleNumber)
  ) {
    return wbUrl;
  }
}
