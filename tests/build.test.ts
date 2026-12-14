import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import {
  cp,
  mkdtemp,
  readFile,
  rm,
  symlink,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { test } from "node:test";
import { brandKey } from "../src/data/products.ts";
import type { Product } from "../src/data/catalog.ts";

test("rebuilding the same site adds, updates and removes routes from catalog.json", async (t) => {
  const root = await mkdtemp(join(tmpdir(), "blackhall-ssg-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  for (const path of [
    "src",
    "design/content/partners.md",
    "scripts/verify-build.ts",
    "public",
    "astro.config.mjs",
    "package.json",
    "tsconfig.json",
  ])
    await cp(path, join(root, path), { recursive: true });
  await symlink(resolve("node_modules"), join(root, "node_modules"), "dir");
  const build = async (products: Product[]) => {
    await writeFile(
      join(root, "src/data/catalog.json"),
      JSON.stringify({ products }),
    );
    const options = {
      cwd: root,
      env: {
        ...process.env,
        ASTRO_TELEMETRY_DISABLED: "1",
        BLACKHALL_MODE: "production",
      },
    };
    execFileSync(
      process.execPath,
      [resolve("node_modules/astro/bin/astro.mjs"), "build"],
      options,
    );
    execFileSync(process.execPath, ["scripts/verify-build.ts"], options);
  };
  const page = (path: string) => readFile(join(root, "dist", path), "utf8");
  const item: Product = {
    id: 101,
    sellerId: 4274032,
    title: "Товар для проверки",
    brand: "Тестовый бренд",
    category: "Новая категория",
    description: "Исходное описание",
    characteristics: [{ name: "Поле", values: ["Значение"] }],
    photos: [],
  };
  const another = {
    ...item,
    id: 102,
    sellerId: undefined,
    sellerSid: "2991340c-ba0f-429e-80f2-6832ce1e1ea3",
    sellerName: "Второй магазин",
    title: " ",
    photos: [
      {
        url: "https://basket-01.wbbasket.ru/big/2.webp",
        thumbnailUrl: "https://basket-01.wbbasket.ru/small/2.webp",
      },
      { url: "https://basket-01.wbbasket.ru/big/1.webp" },
    ],
    characteristics: [{ name: "Размер & цвет", values: ["", 0, "A < B"] }],
    brand: "Второй бренд",
    category: "Другой предмет",
  };
  await build([item]);
  await assert.rejects(page("products/102/index.html"), { code: "ENOENT" });
  const banner = `/images/editorial/stores/${another.sellerSid}.webp`;
  assert.ok(!(await page("index.html")).includes(banner));
  await cp("public/images/editorial/home.webp", join(root, "public", banner));
  // One brand across two sellers and a restricted item in an otherwise general category.
  const shared = { ...another, id: 103, brand: item.brand };
  const restricted = { ...item, id: 104, title: "Товар 18+" };
  const third = {
    ...item,
    id: 105,
    sellerId: undefined,
    sellerSid: "586f55f6-f974-440f-82dd-d4a653a7026a",
    sellerName: "MARUSKINA",
    brand: "Creative Things",
    category: "Третий предмет",
  };
  await build([item, another, shared, restricted, third]);
  const catalogue = await page("catalog/index.html");
  const home = await page("index.html");
  assert.ok(home.includes(banner));
  const adult = await page("adult/index.html");
  assert.ok(adult.includes("/products/104/"));
  assert.ok(!adult.includes("/products/101/"));
  assert.ok(!catalogue.includes("/products/104/"));
  assert.ok(catalogue.includes("/products/103/"));
  assert.equal((catalogue.match(/name="brand"/g) ?? []).length, 3);
  assert.equal((catalogue.match(/name="store"/g) ?? []).length, 3);
  for (const [name, value] of [
    ["store", third.sellerSid],
    ["brand", third.brand],
    ["category", third.category],
  ])
    assert.ok(catalogue.includes(`name="${name}" value="${value}"`), value);
  const brandRoute = "brands/" + brandKey(item.brand) + "/";
  const storeRoute = "stores/" + third.sellerSid + "/";
  const bothSellers = await page(brandRoute + "index.html");
  for (const id of [101, 103])
    assert.ok(bothSellers.includes(`/products/${id}/`));
  assert.ok(!bothSellers.includes("/products/104/"));
  assert.ok(
    (await page(brandRoute + "adult/index.html")).includes("/products/104/"),
  );
  assert.ok((await page(storeRoute + "index.html")).includes("/products/105/"));
  const thirdDetail = await page("products/105/index.html");
  assert.ok(thirdDetail.includes(third.sellerName));
  assert.doesNotMatch(thirdDetail, /wildberries\.ru\/seller\//);
  await rm(join(root, "public", banner));
  for (const value of [
    item.brand,
    item.category,
    another.brand,
    another.category,
    another.sellerName,
    third.sellerName,
    third.brand,
    third.category,
  ])
    assert.ok(home.includes(value), value);
  for (const value of [item.title, "/products/101/", "/products/102/"])
    assert.ok(catalogue.includes(value));
  const detail = await page("products/101/index.html");
  assert.ok(
    detail.includes(`https://www.wildberries.ru/seller/${item.sellerId}`),
  );
  for (const value of [item.description, "Поле", "Значение", "Фото пока нет"])
    assert.ok(detail.includes(value), value);
  const secondDetail = await page("products/102/index.html");
  assert.match(secondDetail, /Артикул WB 102/);
  assert.doesNotMatch(secondDetail, /wildberries\.ru\/seller\//);
  assert.ok(secondDetail.includes("Второй магазин"));
  assert.ok(!secondDetail.includes("Магазин №"));
  await build([
    {
      ...another,
      title: "Обновлённое название",
      description: "Изменённый текст",
    },
  ]);
  assert.ok(!(await page("index.html")).includes(banner));
  for (const route of [brandRoute, brandRoute + "adult/", storeRoute]) {
    await assert.rejects(page(route + "index.html"), { code: "ENOENT" });
    assert.ok(!(await page("sitemap.xml")).includes(route));
  }
  assert.match(await page("adult/index.html"), /В каталоге пока нет товаров/);
  assert.doesNotMatch(
    await page("catalog/index.html"),
    /Тестовый бренд|products\/103\//,
  );
  assert.match(await page("products/102/index.html"), /Изменённый текст/);
  assert.match(await page("catalog/index.html"), /Обновлённое название/);
  assert.doesNotMatch(
    await page("index.html"),
    /Тестовый бренд|\/products\/101\/|\/seller\/4274032/,
  );
  assert.doesNotMatch(await page("sitemap.xml"), /\/products\/101\//);
  assert.match(await page("sitemap.xml"), /\/products\/102\//);
  await assert.rejects(page("products/101/index.html"), { code: "ENOENT" });
  await build([
    {
      ...item,
      title: " \t",
      brand: " ",
      category: "",
      description: " ",
      characteristics: [],
    },
  ]);
  assert.match(await page("products/101/index.html"), /Артикул WB 101/);
  assert.doesNotMatch(
    await page("products/101/index.html"),
    /href="\/#category-|id="description-title"|id="properties-title"/,
  );
  assert.match(await page("catalog/index.html"), /Артикул WB 101/);
  assert.doesNotMatch(
    await page("catalog/index.html"),
    /aria-label="Категории каталога"/,
  );
  await build([]);
  assert.match(await page("index.html"), /В каталоге пока нет товаров/);
  await assert.rejects(page("products/102/index.html"), { code: "ENOENT" });
});
