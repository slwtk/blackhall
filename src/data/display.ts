export function displayName(name: string) {
  switch (name.trim().replace(/®$/, "").trim().toLowerCase()) {
    case "black hall":
      return "Black Hall®";
    case "furmatur":
      return "FURMATUR®";
    default:
      return name;
  }
}

const plurals = new Intl.PluralRules("ru");
const nouns = {
  products: ["товар", "товара", "товаров"],
  brands: ["бренд", "бренда", "брендов"],
  stores: ["магазин", "магазина", "магазинов"],
};

export function countLabel(
  count: number,
  noun: keyof typeof nouns = "products",
) {
  const form = plurals.select(count);
  return `${count} ${nouns[noun][form === "one" ? 0 : form === "few" ? 1 : 2]}`;
}
