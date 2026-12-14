import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "./fixtures";
import {
  listings,
  productLabel,
  storeKey,
  shopName,
} from "../src/data/products";
import { countLabel, displayName } from "../src/data/display";
import type { Page } from "@playwright/test";

const products = listings["/catalog/"] ?? [];
const adult = listings["/adult/"] ?? [];
const urls = (page: Page) =>
  page
    .locator(".card-link")
    .evaluateAll((links) => links.map((link) => link.getAttribute("href")));
const path = (product: { id: number }) => `/products/${product.id}/`;

for (const [url, items] of [
  ["/catalog/", products],
  ["/adult/", adult],
] as const) {
  test(`${url} pagination covers exactly this listing in default order`, async ({
    page,
  }) => {
    await page.goto(url);
    if (url === "/adult/") await page.locator("#age-notice button").click();
    if (!items.length) {
      await expect(page.locator(".empty")).toBeVisible();
      return;
    }
    await expect(page.getByRole("status")).toHaveText(countLabel(items.length));
    for (let start = 0; start < items.length; start += 24) {
      if (start)
        await page.getByRole("link", { name: "Следующая страница" }).click();
      await expect(page.getByRole("article")).toHaveCount(
        Math.min(24, items.length - start),
      );
      expect(await urls(page)).toEqual(
        items.slice(start, start + 24).map(path),
      );
      if (start)
        expect(new URL(page.url()).searchParams.get("page")).toBe(
          String(start / 24 + 1),
        );
    }
    await expect(
      page.getByRole("link", { name: "Следующая страница" }),
    ).toHaveCount(0);
    if (items.length > 24) {
      await page.getByRole("link", { name: "Предыдущая страница" }).click();
      await page.goBack();
      await expect(page.locator(".card-link").last()).toHaveAttribute(
        "href",
        path(items.at(-1)!),
      );
    }
  });
}
test("combine all three groups, sort, search and restore browser history", async ({
  page,
}) => {
  const sample = products.find((p) => p.brand.trim() && p.category.trim());
  if (!sample) {
    test.skip();
    return;
  }
  const second = products.find(
    (p) =>
      p.category.trim() &&
      p.category !== sample.category &&
      p.brand === sample.brand &&
      storeKey(p) === storeKey(sample),
  );
  await page.goto("/catalog/");
  for (const more of await page.locator("#filters .more").all())
    await more.click();
  const select = (name: string) =>
    page.getByRole("checkbox", { name, exact: true }).first();
  const categories = [sample.category, ...(second ? [second.category] : [])];
  for (const category of categories) await select(category).check();
  await select(displayName(sample.brand)).check();
  await page
    .locator('input[name="store"][value="' + storeKey(sample) + '"]')
    .check();
  const params = new URL(page.url()).searchParams;
  expect(params.getAll("category").sort()).toEqual([...categories].sort());
  expect(params.get("brand")).toBe(sample.brand);
  expect(params.get("store")).toBe(storeKey(sample));
  const chosen = products.filter(
    (p) =>
      categories.includes(p.category) &&
      p.brand === sample.brand &&
      storeKey(p) === storeKey(sample),
  );
  await expect(page.getByRole("status")).toHaveText(countLabel(chosen.length));
  const collator = new Intl.Collator("ru", {
    numeric: true,
    sensitivity: "base",
  });
  for (const sort of ["name-asc", "name-desc"]) {
    await page.getByRole("combobox").selectOption(sort);
    const sorted = [...chosen].sort(
      (a, b) =>
        (sort === "name-asc" ? 1 : -1) *
        collator.compare(productLabel(a), productLabel(b)),
    );
    expect(await urls(page)).toEqual(sorted.slice(0, 24).map(path));
  }
  if (chosen.length > 24)
    await page.getByRole("link", { name: "Следующая страница" }).click();
  const saved = page.url();
  const expected = await urls(page);
  await page.reload();
  expect(await urls(page)).toEqual(expected);
  const search = page.getByRole("searchbox");
  await search.fill(String(sample.id));
  await search.press("Enter");
  expect(new URL(page.url()).searchParams.has("page")).toBe(false);
  await expect(page.locator(".card-link").first()).toHaveAttribute(
    "href",
    path(sample),
  );
  await page.goBack();
  await expect(page).toHaveURL(saved);
  await expect(search).toHaveValue("");
  expect(await urls(page)).toEqual(expected);
  await page.goForward();
  await expect(search).toHaveValue(String(sample.id));
  await page
    .getByRole("button", { name: "Убрать: " + shopName(sample), exact: true })
    .click();
  await expect(page.locator("input[name=store]:checked")).toHaveCount(0);
  await page.goBack();
  await expect(page.locator("input[name=store]:checked")).toHaveCount(1);
  await page.getByRole("button", { name: "Сбросить всё" }).click();
  await expect(page).toHaveURL("/catalog/");
  await expect(page.locator("input:checked")).toHaveCount(0);
  await expect(page.getByRole("combobox")).toHaveValue("");
});
test("empty search results, reset, invalid page and section isolation", async ({
  page,
}) => {
  if (!products.length) {
    test.skip();
    return;
  }
  await page.goto("/catalog/?page=99999&sort=unknown");
  await expect(page.locator(".card-link").last()).toHaveAttribute(
    "href",
    path(products.at(-1)!),
  );
  await page.getByRole("searchbox").fill("Несуществующий товар 7a875!");
  await page.getByRole("searchbox").press("Enter");
  await expect(page.getByText("Ничего не найдено")).toBeVisible();
  await expect(page.getByRole("article")).toHaveCount(0);
  await expect(page.getByRole("status")).toHaveText("0 товаров");
  await page.locator("[data-empty] button").click();
  await expect(page).toHaveURL("/catalog/");
  if (adult.length) {
    await page.goto("/catalog/?q=" + adult[0].id);
    await expect(page.locator(`a[href="${path(adult[0])}"]`)).toHaveCount(0);
    await page.goto("/adult/?q=" + adult[0].id);
    await page.locator("#age-notice button").click();
    await expect(page.locator(`a[href="${path(adult[0])}"]`)).toBeVisible();
  }
});
for (const width of [390, 1440]) {
  test(`catalogue keyboard and WCAG at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 844 });
    await page.goto("/catalog/");
    if (width < 1024 && products.length) {
      const button = page.locator(".toggle");
      await button.press("Enter");
      await expect(page.locator("#filters")).toBeVisible();
      await page.locator("#filters summary").first().press("Escape");
      await expect(button).toBeFocused();
      await button.click();
    }
    const audit = await new AxeBuilder({ page })
      .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"])
      .analyze();
    expect(audit.violations).toEqual([]);
  });
}

test("brand search and clearing the field survive history changes", async ({
  page,
}) => {
  const brand = products.find((product) => product.brand.trim())?.brand;
  if (!brand) {
    test.skip();
    return;
  }
  await page.goto("/catalog/");
  const search = page.getByRole("searchbox");
  await search.fill(displayName(brand).toUpperCase());
  await search.press("Enter");
  const example = products.find((product) => product.brand === brand)!;
  await expect(page.locator(".card-link").first()).toBeVisible();
  expect((await urls(page)).includes(path(example))).toBe(true);
  await search.clear();
  await expect(page).toHaveURL("/catalog/");
  await expect(page.getByRole("status")).toHaveText(
    countLabel(products.length),
  );
  await page.goBack();
  await expect(search).toHaveValue(displayName(brand).toUpperCase());
});

test("cold navigation requests photos only from the selected page", async ({
  page,
}) => {
  const requested = new Set<string>();
  page.on("request", (request) => {
    if (request.resourceType() === "image") requested.add(request.url());
  });
  const start = products.length > 24 ? 24 : 0;
  await page.goto(start ? "/catalog/?page=2" : "/catalog/");
  const photos = products
    .slice(start, start + 24)
    .flatMap((p) => p.photos.slice(0, 1).map((photo) => photo.url));
  for (const image of await page.locator(".product-grid img").all()) {
    await image.scrollIntoViewIfNeeded();
    await image.evaluate((img: HTMLImageElement) => img.decode());
  }
  expect(requested).toEqual(new Set(photos));
});

test("a shared brand can be narrowed to either seller and category", async ({
  page,
}) => {
  const shared = [...Map.groupBy(products, (p) => p.brand)].find(
    ([name, items]) => name.trim() && new Set(items.map(storeKey)).size > 1,
  );
  if (!shared) return test.skip(true, "No shared brand");
  const [brand, items] = shared;
  await page.goto("/");
  await page
    .locator(".brands a")
    .filter({ hasText: displayName(brand) })
    .first()
    .click();
  await expect(page.getByRole("status")).toHaveText(countLabel(items.length));
  for (const [store, inventory] of Map.groupBy(items, storeKey)) {
    const category = inventory[0].category;
    const params = new URLSearchParams({ brand, store });
    if (category.trim()) params.set("category", category);
    await page.goto("/catalog/?" + params);
    const expected = inventory.filter(
      (p) => !category.trim() || p.category === category,
    );
    await expect(page.getByRole("status")).toHaveText(
      countLabel(expected.length),
    );
    expect(await urls(page)).toEqual(expected.slice(0, 24).map(path));
  }
});

test("multiline card decoration stays on the heading for hover and keyboard", async ({
  page,
}) => {
  await page.goto("/catalog/");
  const cards = page.locator(".card-link");
  const index = await cards
    .locator("h3")
    .evaluateAll((nodes) =>
      nodes.findIndex(
        (node) =>
          node.clientHeight >
          parseFloat(getComputedStyle(node).lineHeight) * 1.5,
      ),
    );
  if (index < 0) return test.skip(true, "No multiline title");
  const link = cards.nth(index);
  const title = link.locator("h3");
  await link.hover();
  await expect(link).toHaveCSS("text-decoration-line", "none");
  await expect(title).toHaveCSS("text-decoration-line", "underline");
  await page.mouse.move(0, 0);
  await link.focus();
  await page.keyboard.press("Tab");
  await page.keyboard.press("Shift+Tab");
  await expect(link).toBeFocused();
  await expect(title).toHaveCSS("text-decoration-line", "underline");
});
