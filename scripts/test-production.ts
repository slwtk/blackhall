// Isolated safe WB fixture; never changes the real catalogue or its purpose checks.
import { cp, mkdir, readFile, rm, symlink, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { spawnSync } from "node:child_process";
import { parseCard } from "./wb/schema.ts";
import { extractDetails, extractSource } from "./wb/details.ts";
import { contentHash } from "./wb/snapshot.ts";
import { createHash } from "node:crypto";

const root = resolve("output/production-fixture");
await rm(root, { recursive: true, force: true });
await mkdir(root, { recursive: true });
for (const path of [
  "src",
  "scripts",
  "assets",
  "public",
  "tests",
  "astro.config.mjs",
  "playwright.config.ts",
  "tsconfig.json",
  "package.json",
])
  await cp(path, `${root}/${path}`, { recursive: true });
await symlink(resolve("node_modules"), `${root}/node_modules`, "dir");
const snapshotPath = `${root}/src/data/catalog.snapshot.json`;
// Keep browser coverage independent of the current live assortment (including an empty one).
const fixtures = [
  { nmID: 51, files: ["273988837/06.webp", "273988837/05.webp"] },
  { nmID: 52, files: ["273988839/05.webp", "273988839/08.webp"] },
];
const items = await Promise.all(
  fixtures.map(async ({ nmID, files }) => {
    const card = parseCard({
      nmID,
      imtID: nmID,
      brand: "Baby Hall",
      subjectName: "Корзины для хранения",
      title: `Корзина ${nmID}`,
      description: "Корзина для хранения вещей.",
      characteristics: [
        { name: "Цвет", value: ["белый"] },
        { name: "Комплектация", value: ["корзина"] },
      ],
    });
    await mkdir(`${root}/assets/catalog/${nmID}`, { recursive: true });
    const photos = await Promise.all(
      files.map(async (file) => {
        const bytes = await readFile(`${root}/assets/catalog/${file}`);
        const sha256 = createHash("sha256").update(bytes).digest("hex");
        await writeFile(`${root}/assets/catalog/${nmID}/${sha256}.webp`, bytes);
        return { key: `${sha256}.webp`, sha256 };
      }),
    );
    return {
      nmID,
      imtID: nmID,
      contentHash: contentHash(card),
      rating: 4.5,
      source: extractSource(card),
      details: extractDetails(card),
      photos,
    };
  }),
);
const snapshot = { version: 2, items };
await writeFile(snapshotPath, JSON.stringify(snapshot));
const path = `${root}/src/data/editorial.ts`;
const source = await readFile(path, "utf8");
await writeFile(
  path,
  source.slice(0, source.indexOf("export const editorial:")) +
    `export const editorial: Readonly<Record<number, ProductOverride>> = {};\nexport const shop = { wbUrl: "https://www.wildberries.ru/seller/4274032" };\n`,
);
const env = {
  ...process.env,
  BLACKHALL_MODE: "production",
  BLACKHALL_SHOW_PRICES: "false",
  ASTRO_TELEMETRY_DISABLED: "1",
};
// A public runner must fail closed even if someone explicitly enables local prices.
for (const guard of [
  { BLACKHALL_MODE: "production" },
  { BLACKHALL_MODE: "review", CI: "true" },
  { BLACKHALL_MODE: "review", NETLIFY: "true" },
]) {
  const result = spawnSync("npm", ["run", "build"], {
    cwd: root,
    env: { ...env, ...guard, BLACKHALL_SHOW_PRICES: "true" },
    encoding: "utf8",
  });
  if (
    result.status === 0 ||
    !`${result.stdout}${result.stderr}`.includes(
      "Seller prices are permitted only in a local preview",
    )
  )
    throw new Error("Public runner accepted a private-price build");
}
for (const args of [
  ["run", "build"],
  ["exec", "--", "node", "scripts/verify-build.ts"],
  ["run", "verify:public"],
  ["test", "--", "tests/generated.spec.ts", "tests/product.spec.ts"],
]) {
  const result = spawnSync("npm", args, { cwd: root, env, stdio: "inherit" });
  if (result.status !== 0) process.exit(result.status ?? 1);
}
console.log(
  "Production fixture: two safe WB cards published automatically; real catalogue unchanged.",
);
