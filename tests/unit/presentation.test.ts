import { test } from "node:test";
import assert from "node:assert/strict";
import { directionOf } from "../../src/data/directions.ts";
import { displayName, countLabel } from "../../src/data/display.ts";
import {
  brandKey,
  categoryId,
  storeKey,
  shopName,
} from "../../src/data/products.ts";

test("format only exact marks and never change product copy", () => {
  for (const [input, expected] of [
    ["BLACK HALL", "Black Hall®"],
    ["Furmatur", "FURMATUR®"],
    ["Baby Hall", "Baby Hall"],
    ["Одежда Furmatur", "Одежда Furmatur"],
  ]) {
    assert.equal(displayName(input), expected);
    assert.equal(displayName(displayName(input)), expected);
  }
  assert.deepEqual(
    [1, 2, 11, 21, 114].map((n) => countLabel(n)),
    ["1 товар", "2 товара", "11 товаров", "21 товар", "114 товаров"],
  );
});
test("separate mixed and flagged products independently of the seller", () => {
  const product = {
    category: "Переноски для детей",
    title: "",
    description: "",
    sellerName: "Fire&Desire",
  };
  assert.equal(directionOf(product), "kids");
  for (const category of [
    "Комплекты белья",
    "Нижнее бельё",
    "Бюстгальтеры",
    "Трусы",
    "Презервативы",
    "Лубриканты",
  ])
    assert.equal(directionOf({ ...product, category }), "adult");
  const games = { ...product, category: "Настольные игры для взрослых" };
  assert.equal(directionOf({ ...games, title: "Магнитные шахматы" }), "toys");
  assert.equal(directionOf({ ...games, title: "Шахматы 18+" }), "adult");
  assert.equal(directionOf({ ...product, title: "Набор для покера" }), "adult");
  assert.equal(
    directionOf({
      ...product,
      category: "Гигиенические изделия",
      title: "Презервативы",
    }),
    "adult",
  );
  for (const category of ["Пижамы", "Халаты"]) {
    assert.equal(
      directionOf({ ...product, category, description: "Для взрослых женщин" }),
      "fashion",
    );
    for (const description of [
      "18+",
      "Эротический халат",
      "Комплект нижнего белья",
    ])
      assert.equal(directionOf({ ...product, category, description }), "adult");
  }
  assert.equal(directionOf({ ...product, description: "Товар 18+" }), "adult");
  assert.equal(directionOf({ ...product, title: "Интимная смазка" }), "adult");
  assert.equal(
    directionOf({
      ...product,
      category: "Фигурки-игрушки",
      description: "и для взрослых любителей франшизы",
    }),
    "toys",
  );
  assert.equal(
    directionOf({ ...product, category: "Новая категория" }),
    "other",
  );
});
test("identifiers are stable across renames and preserve legacy links", () => {
  const product = {
    id: 1,
    title: "",
    category: "",
    brand: "",
    photos: [],
    description: "",
    characteristics: [],
    sellerId: 123,
  };
  assert.equal(storeKey(product), "123");
  assert.equal(shopName(product), "Магазин №123");
  const seller = {
    ...product,
    sellerSid: "2991340c-ba0f-429e-80f2-6832ce1e1ea3",
    sellerName: "Black Hall",
  };
  assert.equal(storeKey(seller), storeKey({ ...seller, sellerName: "Другой" }));
  assert.equal(shopName(seller), "Black Hall®");
  assert.notEqual(brandKey("Бренд & Co"), brandKey("Бренд / Co"));
  assert.match(brandKey("Бренд & Co"), /^[\w-]+$/);
  assert.equal(categoryId("Переноски для детей"), "nursery");
});
