import type { Card } from "./schema.ts";
import type { CatalogDetails, CatalogSource } from "../../src/data/snapshot.ts";
import { normalizeText } from "../../src/data/product-copy.ts";

// Existing presentation fields; the complete original characteristics remain in source.
const fields = [
  ["Размер матраса", "Размер"],
  ["Размер подушки", "Размер"],
  ["Состав", "Материал"],
  ["Материал чехла", "Материал чехла"],
  ["Наполнитель", "Наполнитель"],
  ["Цвет", "Цвет"],
  ["Страна производства", "Страна производства"],
] as const;

export function extractSource(card: Card): CatalogSource {
  const subject = card.subjectName.trim().toLowerCase();
  const category = /корзин|люльк|колыбел/iu.test(subject)
    ? "nursery"
    : /матрас/iu.test(subject)
      ? "mattresses"
      : /подуш|наволоч|позиционер/iu.test(subject)
        ? "pillows"
        : undefined;
  return {
    title: card.title,
    description: card.description,
    subjectName: card.subjectName,
    characteristics: structuredClone(card.characteristics),
    photos: structuredClone(card.photos),
    category: category ?? "nursery",
  };
}

export function extractDetails(card: Card): CatalogDetails {
  const values = new Map(
    card.characteristics.map(({ name, value }) => [name, value]),
  );
  const text = (name: string) => {
    const value = values.get(name);
    return typeof value === "number" ? String(value) : value?.join(", ");
  };
  const characteristics: CatalogDetails["characteristics"] = fields.flatMap(
    ([name, label]) => {
      const value = normalizeText(text(name) ?? "");
      if (!value) return [];
      return [
        {
          label,
          value: name.startsWith("Размер")
            ? value.replace(/\s*(см)?\s*$/u, "").replace(/[xх*]/gu, " × ") +
              " см"
            : value,
        },
      ];
    },
  );
  const dimensions = [
    "Длина предмета",
    "Ширина предмета",
    "Глубина предмета",
  ].map((name) => values.get(name));
  if (dimensions.every((value) => typeof value === "number" && value > 0))
    characteristics.unshift({
      label: "Длина × ширина × глубина",
      value: dimensions.join(" × ") + " см",
    });
  const height = values.get("Высота предмета");
  if (
    typeof height === "number" &&
    height > 0 &&
    !text("Размер подушки")?.match(/[xх*].*[xх*]/u)
  )
    characteristics.push({ label: "Высота", value: `${height} см` });
  const contents = values.get("Комплектация");
  const care = values.get("Уход за вещами");
  return {
    characteristics,
    packageContents: Array.isArray(contents)
      ? contents.map(normalizeText).filter(Boolean)
      : [],
    care: Array.isArray(care) ? care.map(normalizeText).filter(Boolean) : [],
  };
}
