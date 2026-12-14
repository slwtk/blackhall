import {
  catalogPath,
  brandKey,
  listings,
  shopName,
  storeKey,
} from "./products.ts";
import { displayName } from "./display.ts";
import type { Product } from "./catalog.ts";

export const directories = { stores: "Магазины", brands: "Бренды" };
export type Directory = keyof typeof directories;

function group(directory: Directory, key: (product: Product) => string) {
  const general = Map.groupBy(listings["/catalog/"] ?? [], key);
  const adult = Map.groupBy(listings["/adult/"] ?? [], key);
  const groups = new Map<string, Collection>();
  for (const value of new Set([...general.keys(), ...adult.keys()])) {
    if (!value.trim()) continue;
    const items = general.get(value) ?? [];
    const restricted = adult.get(value) ?? [];
    const id = directory === "stores" ? value : brandKey(value);
    const href = `/${directory}/${id}/`;
    groups.set(value, {
      directory,
      id,
      href,
      name:
        directory === "stores"
          ? shopName(items[0] ?? restricted[0])
          : displayName(value),
      items,
      restricted,
    });
  }
  return groups;
}

export interface Collection {
  directory: Directory;
  id: string;
  name: string;
  href: string;
  items: Product[];
  restricted: Product[];
}

export const stores = group("stores", storeKey);
export const brandPages = group("brands", (p) => p.brand);

// A mixed selection has two static routes. A single section uses the base URL.
function routeKey(group: Collection, adult: boolean) {
  return adult && group.items.length ? group.id + "/adult" : group.id;
}

export function collectionPath(group: Collection, adult: boolean) {
  return `/${group.directory}/${routeKey(group, adult)}/`;
}

export const collections = [...stores.values(), ...brandPages.values()].flatMap(
  (group) =>
    [false, true]
      .filter((adult) => (adult ? group.restricted : group.items).length > 0)
      .map((adult) => ({
        group,
        adult,
        key: routeKey(group, adult),
        path: collectionPath(group, adult),
      })),
);

export function productLinks(product: Product) {
  const adult = catalogPath(product) === "/adult/";
  const brand = brandPages.get(product.brand);
  return {
    brand: brand ? collectionPath(brand, adult) : undefined,
    store: collectionPath(stores.get(storeKey(product))!, adult),
  };
}
