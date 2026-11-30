import type { ImageMetadata } from "astro";
import pillowBears from "../../assets/images/product1.png";
import bag from "../../assets/images/product2.png";
import mattress from "../../assets/images/product3.png";
import cradle from "../../assets/images/product4.png";
import thinMattress from "../../assets/images/product5.png";
import pillowPattern from "../../assets/images/product6.png";

export const categories = [
  { id: "nursery", title: "Люлька и матрасики" },
  { id: "pillows", title: "Подушки" },
  { id: "accessories", title: "Аксессуары" },
] as const;

export type Category = (typeof categories)[number]["id"];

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
  images: readonly ProductImage[];
  nmId?: number;
  wbUrl?: `https://www.wildberries.ru/${string}`;
}

// Preliminary local catalogue. Names and visual descriptions are not specifications.
// Add nmId and wbUrl only after verification by the brand owner.
export const products: readonly Product[] = [
  {
    id: "cradle",
    title: "Плетёная люлька",
    category: "nursery",
    description: "Светлая люлька с ручками на деревянной подставке.",
    images: [
      {
        kind: "local",
        src: cradle,
        alt: "Светлая плетёная люлька на подставке. Исходное фото с инфографикой.",
      },
    ],
  },
  {
    id: "mattress",
    title: "Матрасик с мишками",
    category: "nursery",
    description: "Овальная форма и рисунок в тёплых оттенках.",
    images: [
      {
        kind: "local",
        src: mattress,
        alt: "Овальный светлый матрасик с рисунком мишек. Исходное фото с инфографикой.",
      },
    ],
  },
  {
    id: "thin-mattress",
    title: "Тонкий матрасик",
    category: "nursery",
    description: "Лаконичный матрасик в светлом текстиле.",
    images: [
      {
        kind: "local",
        src: thinMattress,
        alt: "Тонкий светлый матрасик на деревянном кресле. Исходное фото с инфографикой.",
      },
    ],
  },
  {
    id: "pillow-bears",
    title: "Подушка с мишками",
    category: "pillows",
    description: "Кремовый фон и небольшой рисунок с мишками.",
    images: [
      {
        kind: "local",
        src: pillowBears,
        alt: "Кремовая подушка с рисунком мишек. Исходное фото с инфографикой.",
      },
    ],
  },
  {
    id: "pillow-pattern",
    title: "Подушка с рисунком",
    category: "pillows",
    description: "Светлая подушка с разноцветными деталями.",
    images: [
      {
        kind: "local",
        src: pillowPattern,
        alt: "Светлая подушка с разноцветным рисунком. Исходное фото с инфографикой.",
      },
    ],
  },
  {
    id: "bag",
    title: "Сумка для мамы и малыша",
    category: "accessories",
    description: "Светлая текстильная сумка с ручками и рисунком.",
    images: [
      {
        kind: "local",
        src: bag,
        alt: "Светлая текстильная сумка с рисунком и ручками. Исходное фото с инфографикой.",
      },
    ],
  },
];

export const shop: { wbUrl?: `https://www.wildberries.ru/${string}` } = {};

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
