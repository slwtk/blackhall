import type { ImageMetadata } from "astro";
import pillowBears from "../../assets/images/product1.png";
import bag from "../../assets/images/product2.png";
import mattress from "../../assets/images/product3.png";
import cradle from "../../assets/images/product4.png";
import thinMattress from "../../assets/images/product5.png";
import pillowPattern from "../../assets/images/product6.png";

export type Category = "nursery" | "pillows" | "accessories";

export interface Product {
  id: string;
  title: string;
  category: Category;
  description?: string;
  images: readonly { src: ImageMetadata; alt: string }[];
  nmId?: number;
  wbUrl?: `https://www.wildberries.ru/${string}`;
}

// Preliminary local catalogue. Names and visual descriptions are not specifications.
// Add nmId and wbUrl only after verification by the brand owner.
export const categories = [
  { id: "nursery", title: "Люлька и матрасики", anchor: "cradle" },
  { id: "pillows", title: "Подушки", anchor: "pillow-bears" },
  { id: "accessories", title: "Аксессуары", anchor: "bag" },
] as const;

export const products: readonly Product[] = [
  {
    id: "cradle",
    title: "Плетёная люлька",
    category: "nursery",
    description: "Светлая люлька с ручками на деревянной подставке.",
    images: [
      {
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
        src: bag,
        alt: "Светлая текстильная сумка с рисунком и ручками. Исходное фото с инфографикой.",
      },
    ],
  },
];

export const shop: { wbUrl?: `https://www.wildberries.ru/${string}` } = {};
