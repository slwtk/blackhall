export const pageSize = 24;
export const groups = ["category", "brand", "store", "direction"] as const;
export type Group = (typeof groups)[number];

export interface CatalogItem extends Record<Group, string> {
  id: string;
  title: string;
}

const collator = new Intl.Collator("ru", {
  numeric: true,
  sensitivity: "base",
});
function normalize(value: string) {
  return value
    .trim()
    .toLowerCase()
    .replaceAll("ё", "е")
    .replaceAll("®", "")
    .replace(/\s+/g, " ");
}

export function selectPage<T extends CatalogItem>(
  items: readonly T[],
  params: URLSearchParams,
) {
  const filters = groups
    .map((group) => ({ group, selected: new Set(params.getAll(group)) }))
    .filter((f) => f.selected.size);
  const query = normalize(params.get("q") ?? "");
  const matches = items.filter(
    (item) =>
      filters.every(({ group, selected }) => selected.has(item[group])) &&
      (!query ||
        item.id.includes(query) ||
        normalize(item.title).includes(query) ||
        normalize(item.brand).includes(query)),
  );
  const sort = params.get("sort");
  if (sort === "name-asc" || sort === "name-desc") {
    const sign = sort === "name-asc" ? 1 : -1;
    matches.sort((a, b) => sign * collator.compare(a.title, b.title));
  }
  const pages = Math.ceil(matches.length / pageSize);
  const requested = Number(params.get("page"));
  const page =
    Number.isSafeInteger(requested) && requested > 0 && pages
      ? Math.min(requested, pages)
      : 1;
  const start = (page - 1) * pageSize;
  return {
    total: matches.length,
    page,
    pages,
    items: matches.slice(start, start + pageSize),
  };
}
