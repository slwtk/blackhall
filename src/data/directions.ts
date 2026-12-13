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
    "Лубриканты",
    "Наручники эротик",
    "Мастурбаторы мужские",
    "Вибраторы",
    "Гартеры эротик",
    "Презервативы",
  ],
};

// Temporary presentation policy. Keep mixed categories out of general listings
// until reviewed, even if a particular title contains no explicit wording.
export const pendingReview = [
  "Гигиенические изделия",
  "Комплекты белья",
  "Боди",
  "Пижамы",
  "Настольные игры для взрослых",
];
const byCategory = new Map(
  (Object.keys(groups) as Direction[]).flatMap((key) =>
    groups[key].map((name) => [name, key] as const),
  ),
);
const restricted =
  /18\s*\+|эротич|эротик|интимн|бдсм|секс[- ]?игр|презерватив|лубрикант|мастурбатор|вибратор/i;

export function directionOf({
  category,
  title,
  description,
}: Pick<Product, "category" | "title" | "description">) {
  if (
    /для взрослых/i.test(category + " " + title) ||
    pendingReview.includes(category.trim()) ||
    restricted.test([category, title, description].join(" "))
  )
    return "adult";
  return byCategory.get(category.trim()) ?? "other";
}
