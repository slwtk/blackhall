import type { Product } from "./catalog.ts";

export const directions = {
  kids: "Детские товары",
  fashion: "Мода и обувь",
  home: "Дом и быт",
  toys: "Игрушки и коллекционирование",
  tech: "Электроника",
  other: "Другие товары",
  adult: "Товары 18+",
};

type Direction = keyof typeof directions;
const groups: Record<Direction, string[]> = {
  kids: ["Переноски для детей", "Матрасы в коляску", "Подушки для малышей"],
  fashion: [
    "Пижамы",
    "Халаты",
    "Тапочки",
    "Варежки",
    "Угги",
    "Сабо",
    "Дутики",
    "Пуховики",
    "Сумки",
    "Капоры",
    "Куртки",
    "Мюли",
    "Босоножки",
    "Цепочки",
    "Брелоки",
    "Часы наручные",
  ],
  home: [
    "Электрические зубные щетки",
    "Сумки хозяйственные",
    "Дозаторы для ванной",
    "Губки для посуды",
    "Ночники",
    "Губки меламиновые",
    "Коврики для ванной",
    "Полотенца банные",
  ],
  toys: [
    "Фигурки-игрушки",
    "Фигурки и статуэтки",
    "Игрушки интерактивные",
    "Алмазная мозаика",
    "Мягкие игрушки",
  ],
  tech: ["Flash-накопители"],
  other: [],
  adult: [
    "Комплекты белья",
    "Лубриканты",
    "Наручники эротик",
    "Мастурбаторы мужские",
    "Вибраторы",
    "Гартеры эротик",
    "Презервативы",
  ],
};

const byCategory = new Map(
  (Object.keys(groups) as Direction[]).flatMap((key) =>
    groups[key].map((name) => [name, key] as const),
  ),
);
const restricted =
  /18\s*\+|эротич|эротик|интимн|бдсм|секс[- ]?игр|презерватив|лубрикант|мастурбатор|вибратор|покер|нижн[а-яё]*\s+бель[а-яё]+|бюстгальтер|трус(?:ы|ики|ов)(?![а-яё])|стринги/i;

export function directionOf({
  category,
  title,
  description,
}: Pick<Product, "category" | "title" | "description">) {
  const text = [category, title, description].join(" ");
  const group = byCategory.get(category.trim());
  if (group === "adult" || restricted.test(text)) return "adult";
  // WB groups chess and poker sets under the same adult board-game subject.
  if (/шахмат/i.test(category + " " + title)) return "toys";
  if (
    !/пижам|халат/i.test(category + " " + title) &&
    /для взрослых/i.test(category + " " + title)
  )
    return "adult";
  return group ?? "other";
}
