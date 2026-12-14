import { execFileSync } from "node:child_process";
import assert from "node:assert/strict";
import { mkdtemp, readFile, rm, writeFile, copyFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { test, type TestContext } from "node:test";
import { assemble, compareCatalogs } from "../../scripts/wb/automation.ts";
import { configuredSellers } from "../../scripts/wb/sellers.ts";
import { syncCatalog } from "../../scripts/wb/sync.ts";
import type { Product } from "../../src/data/catalog.ts";

const sellers = configuredSellers({
  WB_SELLERS: JSON.stringify(
    [1, 2, 3, 4].map((number) => ({
      sid: `10000000-0000-4000-8000-00000000000${number}`,
      tokenEnv: `WB_STORE_${number}_TOKEN`,
    })),
  ),
});

async function fixture(t: TestContext) {
  const dir = await mkdtemp(join(tmpdir(), "blackhall-automation-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const baseline = join(dir, "published.json");
  const output = join(dir, "candidate.json");
  const part = (index: number) => join(dir, sellers[index].sid + ".json");
  const reports: string[] = [];
  const run = () =>
    assemble(sellers, dir, baseline, output, 20, async (text) => {
      reports.push(text);
    });
  for (const [index, seller] of sellers.entries()) {
    const token = "test-" + index;
    await syncCatalog([seller], {
      path: part(index),
      env: { [seller.tokenEnv]: token },
      send: async (url, init) => {
        assert.equal(new Headers(init?.headers).get("Authorization"), token);
        if (String(url).includes("seller-info"))
          return Response.json({ sid: seller.sid, name: "Shop " + index });
        return Response.json({
          cards: Array.from({ length: 10 }, (_, i) => ({
            nmID: index * 10 + i + 1,
            title: "Shared name",
            brand: "Shared brand",
            subjectName: "Item",
            vendorCode: "private",
          })),
          cursor: {
            total: 10,
            updatedAt: "2026-01-01T10:00:00Z",
            nmID: index * 10 + 10,
          },
        });
      },
    });
  }
  const products: Product[] = [];
  for (let i = 0; i < 4; i++)
    products.push(...JSON.parse(await readFile(part(i), "utf8")).products);
  await writeFile(
    baseline,
    JSON.stringify({ products: products.slice(0, 30) }),
  );
  return { baseline, output, products, part, run, reports };
}

test("fourth shop, unchanged run, changed fields and retry after failed publication", async (t) => {
  const { baseline, output, products, run, reports } = await fixture(t);
  assert.equal(await run(), true);
  assert.match(reports[0], /\| 0 \| 10 \| 10 \| 0 \|/);
  const first = await readFile(output, "utf8");
  assert.doesNotMatch(first, /private|test-\d/);
  assert.deepEqual(JSON.parse(first).products, products);
  // Failed CI or deployment: candidate already exists, release marker has not moved.
  assert.equal(await run(), true);
  assert.equal(await readFile(output, "utf8"), first);
  await copyFile(output, baseline);
  await rm(output);
  assert.equal(await run(), false);
  await assert.rejects(readFile(output), { code: "ENOENT" });
  await writeFile(
    baseline,
    JSON.stringify({ products: [...products].reverse() }),
  );
  assert.equal(await run(), false);
  products[0].title = "Old title";
  await writeFile(baseline, JSON.stringify({ products }));
  assert.equal(await run(), true);
});

test("per-seller threshold counts removed IDs even with offsetting additions", async (t) => {
  const { baseline, output, products, part, run } = await fixture(t);
  const original = await readFile(baseline, "utf8");
  const modified = products.slice(2, 10).concat([
    { ...products[0], id: 501 },
    { ...products[1], id: 502 },
  ]);
  await writeFile(part(0), JSON.stringify({ products: modified }));
  await assert.rejects(run(), /20%/);
  assert.equal(await readFile(baseline, "utf8"), original);
  await assert.rejects(readFile(output), { code: "ENOENT" });
  assert.equal(compareCatalogs(products, products.slice(1)).blocked, false);
  assert.equal(compareCatalogs(products, products.slice(2)).blocked, true);
  assert.equal(
    compareCatalogs(products, products.slice(10), 100).blocked,
    true,
  );
  assert.equal(compareCatalogs(products, []).blocked, true);
  for (const threshold of [0, -1, 1.5, NaN, 101])
    assert.throws(() => compareCatalogs(products, products, threshold));
});

test("missing, empty, wrong or overlapping exports never replace an existing candidate", async (t) => {
  const { output, products, part, run } = await fixture(t);
  await run();
  const previous = await readFile(output, "utf8");
  await rm(part(3));
  await assert.rejects(run(), /invalid public catalogue/);
  for (const items of [
    [],
    [products[0]],
    [{ ...products[30], id: 1 }],
    [{ ...products[30], private: true }],
  ]) {
    await writeFile(part(3), JSON.stringify({ products: items }));
    await assert.rejects(run());
    assert.equal(await readFile(output, "utf8"), previous);
    await assert.rejects(readFile(output + ".tmp"), { code: "ENOENT" });
  }
});

test("baseline selects the last release, fails closed before bootstrap and blocks unrelated changes", async (t) => {
  const dir = await mkdtemp(join(tmpdir(), "blackhall-baseline-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  // Exercise the real read-only baseline script without creating commits or tags.
  const fakeGit = join(dir, "git");
  await writeFile(
    fakeGit,
    `#!/usr/bin/env bash
case "$1" in
  show-ref) test "$MARKER" = present ;;
  diff) test "$SOURCE" = same ;;
  show) echo "$2" ;;
  rev-parse) echo test-revision ;;
  *) exit 99 ;;
esac
`,
    { mode: 0o755 },
  );
  const run = (publish: boolean, marker: string, source = "same") =>
    execFileSync("bash", [resolve("scripts/wb/baseline.sh")], {
      cwd: dir,
      stdio: "pipe",
      env: {
        PATH: dir + ":" + process.env.PATH,
        PUBLISH: String(publish),
        MARKER: marker,
        SOURCE: source,
        GITHUB_OUTPUT: join(dir, "output"),
        GITHUB_STEP_SUMMARY: join(dir, "summary"),
      },
    });
  assert.throws(() => run(true, "missing"));
  assert.throws(() => run(true, "present", "different"));
  run(false, "missing");
  assert.equal(
    (await readFile(join(dir, "baseline.json"), "utf8")).trim(),
    "HEAD:src/data/catalog.json",
  );
  await rm(join(dir, "candidate"), { recursive: true });
  run(true, "present");
  assert.equal(
    (await readFile(join(dir, "baseline.json"), "utf8")).trim(),
    "refs/tags/blackhall-production:src/data/catalog.json",
  );
});

test("comparison ignores WB permutations without mutating either catalogue", async (t) => {
  const { products } = await fixture(t);
  const item: Product = {
    ...products[0],
    characteristics: [
      { name: "Размер", values: [2, "2", 1, 2] },
      { name: "Цвет", values: ["синий", "белый"] },
      { name: "Размер", values: [3] },
    ],
    photos: [
      { url: "https://basket-01.wb.ru/2.webp" },
      { url: "https://basket-01.wb.ru/1.webp" },
    ],
  };
  const before = [item, products[1]];
  const after = structuredClone(before).reverse();
  const candidate = after[1];
  candidate.characteristics.reverse();
  for (const field of candidate.characteristics) field.values.reverse();
  const snapshot = structuredClone([before, after]);
  assert.equal(compareCatalogs(before, after).changed, false);
  assert.deepEqual([before, after], snapshot);

  for (const change of [
    (p: Product) => (p.characteristics[0].name = "Длина"),
    (p: Product) => (p.characteristics[0].values[0] = 4),
    (p: Product) => (p.characteristics[0].values[0] = "3"),
    (p: Product) => p.characteristics[2].values.pop(),
    (p: Product) => p.characteristics.push(p.characteristics[0]),
    (p: Product) => p.characteristics.pop(),
    (p: Product) => p.photos.reverse(),
    (p: Product) =>
      (p.photos[0].thumbnailUrl = "https://basket-01.wb.ru/thumb.webp"),
  ]) {
    const changed = structuredClone(after);
    change(changed[1]);
    assert.equal(
      compareCatalogs(before, changed).changed,
      true,
      change.toString(),
    );
  }
});

test("reordered WB fields skip the candidate, a real change preserves WB order on disk", async (t) => {
  const { products, baseline, output, part, run } = await fixture(t);
  const fields = [
    { name: "Цвет", values: ["синий", "белый"] },
    { name: "Вес", values: [30, 20] },
  ];
  products[0].characteristics = fields;
  await writeFile(baseline, JSON.stringify({ products }));
  products[0].characteristics = [
    { name: "Вес", values: [20, 30] },
    { name: "Цвет", values: ["белый", "синий"] },
  ];
  const savePart = () =>
    writeFile(part(0), JSON.stringify({ products: products.slice(0, 10) }));
  await savePart();
  assert.equal(await run(), false);
  await assert.rejects(readFile(output), { code: "ENOENT" });
  products[0].characteristics[0].values = [40, 20];
  await savePart();
  assert.equal(await run(), true);
  assert.deepEqual(
    JSON.parse(await readFile(output, "utf8")).products,
    products,
  );
});
