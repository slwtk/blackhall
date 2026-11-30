export const categories = [
  { id: "nursery", title: "Люльки и комплекты" },
  { id: "mattresses", title: "Матрасы" },
  { id: "pillows", title: "Подушки и позиционеры" },
] as const;
export type Category = (typeof categories)[number]["id"];
export interface EditorialPhoto {
  file: string;
  alt: string;
}

// Optional exceptions only. WB owns all fields that are not overridden here.
export interface ProductOverride {
  hidden?: boolean;
  category?: Category;
  order?: number;
  title?: string;
  // An explicit empty description uses the factual summary instead of WB sales copy.
  description?: string;
  mainPhoto?: EditorialPhoto;
  gallery?: readonly EditorialPhoto[];
  characteristics?: readonly { label: string; value: string }[];
  packageContents?: readonly string[];
  excludeCharacteristics?: readonly string[];
  omitCare?: boolean;
}
export const editorial: Readonly<Record<number, ProductOverride>> = {
  "273738679": {
    category: "mattresses",
    order: 20,
    title: "Белый матрас",
    description: "",
    mainPhoto: {
      file: "40bc25b3b69314ff2f4e2b073b975d8fde41e0557dbb5ffabe23683afbf41091.webp",
      alt: "Белый матрас — фото 1",
    },
    gallery: [
      {
        file: "76b9115b27616ba50e61363e2a7126a9d1c9cb9ea8ef2cabb33269a7d18d7981.webp",
        alt: "Белый матрас — фото 2",
      },
      {
        file: "2b6969ebe66756146f3ee0ef710df3b3a12f6e1d3df1c29b3993bcf1f14bd530.webp",
        alt: "Белый матрас — фото 3",
      },
    ],
  },
  "273936609": {
    category: "pillows",
    order: 70,
    title: "Подушка «Мишки»",
    omitCare: true,
    description: "",
    mainPhoto: {
      file: "8f7338eab98ddd0894be0c3428b0ded61602b1a26e2b42aa814d8145331eac4a.webp",
      alt: "Подушка «Мишки» — фото 1",
    },
    gallery: [
      {
        file: "a8b050fa9272a97dc5aa5ecead7da014fa17a8cf3b9f6395269f011ee29a84f9.webp",
        alt: "Подушка «Мишки» — фото 2",
      },
    ],
  },
  "273988837": {
    category: "nursery",
    order: 10,
    title: "Плетёная корзина",
    description: "",
    mainPhoto: {
      file: "7819d976d77ac2ac25327b01a82efe228c5d6197d1f6df52253fd3929755873f.webp",
      alt: "Плетёная корзина — фото 1",
    },
    gallery: [
      {
        file: "500dd18e8943137325fd54e78195656cb684aab781b460eb9e048be8e29d3044.webp",
        alt: "Плетёная корзина — фото 2",
      },
    ],
  },
  "273988839": {
    category: "nursery",
    order: 30,
    title: "Корзина с мишкой",
    description: "",
    mainPhoto: {
      file: "7edf7877168fdb2cacb8386f76d4b8ef6a6ea5fdbe7b23303817511f8302b05d.webp",
      alt: "Корзина с мишкой — фото 1",
    },
    gallery: [
      {
        file: "02247a0350528c56ec6d4ac180adb31af576860f0eccd17108f0fea1f3f754e1.webp",
        alt: "Корзина с мишкой — фото 2",
      },
      {
        file: "599bf9cd1f0cc701d6ca868356dbf311997f25e4836144f98d6a66a83c2823da.webp",
        alt: "Корзина с мишкой — фото 3",
      },
    ],
  },
  "364252781": {
    category: "nursery",
    order: 40,
    title: "Комплект с корзиной",
    description: "",
    mainPhoto: {
      file: "4e8b124f9a118ab31993b38275cd4eb90b57208f99c5b927f87f9d25b8b4289e.webp",
      alt: "Комплект с корзиной — фото 1",
    },
    gallery: [
      {
        file: "9572043d996fce15df7fdf9f099e5356bf52e9e55155c536340479edc251a4e1.webp",
        alt: "Комплект с корзиной — фото 2",
      },
      {
        file: "76b9115b27616ba50e61363e2a7126a9d1c9cb9ea8ef2cabb33269a7d18d7981.webp",
        alt: "Комплект с корзиной — фото 3",
      },
    ],
  },
  "437152782": {
    category: "pillows",
    order: 90,
    title: "Подушка «Киты и радуги»",
    omitCare: true,
    description: "",
    mainPhoto: {
      file: "e74d8f76bb4a717bea440d4ae08877c390395daaeef82fd5525f6db39212f19a.webp",
      alt: "Подушка «Киты и радуги» — фото 1",
    },
    gallery: [
      {
        file: "84208f7a1054695afce1ac7da12e871f654e7a06faf2db20dfebda3a3091c4fc.webp",
        alt: "Подушка «Киты и радуги» — фото 2",
      },
    ],
  },
  "657620283": {
    category: "pillows",
    order: 80,
    title: "Муслиновая подушка «Мишки»",
    omitCare: true,
    description: "",
    mainPhoto: {
      file: "80169575e5b550b3dd92109e0193f06dd209895c635e9b0aabc56398d78ae6c2.webp",
      alt: "Муслиновая подушка «Мишки» — фото 1",
    },
    gallery: [
      {
        file: "77f73ff103190df44a1dbc82597a191f5384c000ece6b7c76c560a532546a93e.webp",
        alt: "Муслиновая подушка «Мишки» — фото 2",
      },
    ],
  },
  "657668354": {
    category: "pillows",
    order: 110,
    title: "Прямоугольная подушка «Мишки»",
    description: "",
    mainPhoto: {
      file: "aaeed64d9d461e392468268a1e62a4a63b8f36e475fb24c215d1e8b2412d264f.webp",
      alt: "Прямоугольная подушка «Мишки» — фото 1",
    },
    gallery: [
      {
        file: "c9c4ff93bdef574a7c1620fb93d914d303ca9fb47482c116edcbb5ec21d6ae91.webp",
        alt: "Прямоугольная подушка «Мишки» — фото 2",
      },
    ],
  },
  "659238556": {
    category: "mattresses",
    order: 50,
    title: "Матрас «Мишки»",
    description: "",
    mainPhoto: {
      file: "b6d51d35fd5854c8def672001177eac29c00a0888680c35df4a72e0f450a0ed7.webp",
      alt: "Матрас «Мишки» — фото 1",
    },
    gallery: [
      {
        file: "2d4b537f878ca6b8d6633bab4a92644060d99cf7d2f2af3317ef7470219f32a3.webp",
        alt: "Матрас «Мишки» — фото 2",
      },
    ],
  },
  "659285279": {
    category: "pillows",
    order: 120,
    title: "Белый позиционер",
    description: "",
    mainPhoto: {
      file: "4ee0c1b3dd127a8dad6da156e05b3dff18f8f3e9725e11d8b162938963d40ff8.webp",
      alt: "Белый позиционер — фото 1",
    },
    gallery: [
      {
        file: "7655cb076199c270d19cb27c20b1ea455a663ebe69a8973bb6e8cec43c61f5d9.webp",
        alt: "Белый позиционер — фото 2",
      },
    ],
  },
  "871762817": {
    category: "pillows",
    order: 100,
    title: "Голубая подушка",
    omitCare: true,
    description: "",
    mainPhoto: {
      file: "6f62efd74967e68d3ae5759abee76e91d628f3a86762837466f344601e06230b.webp",
      alt: "Голубая подушка — фото 1",
    },
    gallery: [
      {
        file: "d03e3382cb00fcd6bc64cd15305c6a925f089647463e2968560c68cf6809f730.webp",
        alt: "Голубая подушка — фото 2",
      },
    ],
  },
  "2246731031": {
    category: "pillows",
    order: 60,
    title: "Подушка с ушками «Мишки»",
    description: "",
    mainPhoto: {
      file: "8becb3dc0b983799493be15c43a3073d94061073ed1bd1b48422a4419f5740a6.webp",
      alt: "Подушка с ушками «Мишки» — фото 1",
    },
    gallery: [
      {
        file: "42ee301f7137c649c1b65744a99b74a5bbeb5a5adfc29fed6bf0f77875436bc6.webp",
        alt: "Подушка с ушками «Мишки» — фото 2",
      },
    ],
  },
};
export const shop = {
  wbUrl: "https://www.wildberries.ru/seller/4274032",
} as const;
