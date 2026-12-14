import { test } from "node:test";
import assert from "node:assert/strict";
import { selectPage } from "../../src/data/catalog-filters.ts";

const item = {
  id: "123",
  title: "Тёплые варежки",
  category: "Варежки",
  brand: "Furmatur",
  store: "A",
  direction: "fashion",
};
const items = [
  item,
  { ...item, id: "124", title: "Ботинки", category: "Обувь" },
  { ...item, id: "125", brand: "Baby Hall" },
  { ...item, id: "126", store: "B" },
];
test("OR in each group and AND across groups, including search", () => {
  const params = new URLSearchParams(
    "category=Варежки&category=Обувь&brand=Furmatur&store=A",
  );
  const ids = () => selectPage(items, params).items.map((p) => p.id);
  assert.deepEqual(ids(), ["123", "124"]);
  params.append("store", "B");
  params.append("brand", "Baby Hall");
  assert.deepEqual(ids(), ["123", "124", "125", "126"]);
  params.set("q", "  ТЕПЛЫЕ  варежки ");
  assert.deepEqual(ids(), ["123", "125", "126"]);
  params.set("q", "furmatur®");
  assert.deepEqual(ids(), ["123", "124", "126"]);
  params.set("q", "124");
  assert.deepEqual(ids(), ["124"]);
  params.set("direction", "kids");
  assert.deepEqual(ids(), []);
});
test("stable sorting before pagination without mutating input", () => {
  const order = (sort: string) =>
    selectPage(items, new URLSearchParams({ sort })).items.map(
      (item) => item.id,
    );
  assert.deepEqual(order("name-asc"), ["124", "123", "125", "126"]);
  assert.deepEqual(order("name-desc"), ["123", "125", "126", "124"]);
  assert.deepEqual(order("unknown"), ["123", "124", "125", "126"]);
});
test("page bounds, empty catalogues, full and partial pages", () => {
  for (const size of [0, 1, 24, 25, 48, 49]) {
    const cards = Array.from({ length: size }, (_, i) => ({
      ...item,
      id: String(i),
    }));
    const select = (page: string) =>
      selectPage(cards, new URLSearchParams({ page }));
    for (const bad of ["0", "-1", "1.5", "x", "Infinity"])
      assert.equal(select(bad).page, 1);
    assert.equal(select("1").items.length, Math.min(24, size));
    assert.equal(select("999").page, Math.max(1, Math.ceil(size / 24)));
    assert.equal(select("999").items.length, size ? size % 24 || 24 : 0);
    assert.equal(select("1").total, size);
  }
});
