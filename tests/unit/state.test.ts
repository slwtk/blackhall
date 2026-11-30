import assert from "node:assert/strict";
import { test } from "node:test";
import { mkdtemp, writeFile, rm, readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { spawnSync } from "node:child_process";
import { verifyPublic } from "../../scripts/verify-public.ts";

// Exercise the real restoration policy with a fake gh executable, no GitHub credentials.
test("restore accepts only successful source workflows, fails closed on expired/missing accepted state", async (t) => {
  const dir = await mkdtemp(join(tmpdir(), "blackhall-state-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  await writeFile(
    join(dir, "gh"),
    `#!/usr/bin/env node
const path = process.argv.find(arg => arg.startsWith("repos/"));
const config = JSON.parse(process.env.FIXTURE);
if (path.endsWith('/workflows/wb-sync.yml')) console.log(7);
else if (path.includes('/artifacts?')) for (const artifact of config.artifacts) console.log(JSON.stringify(artifact));
else if (path.includes('/runs?')) console.log(config.previous ?? '');
else console.log(JSON.stringify(config.runs[path.split('/').pop()]));
`,
    { mode: 0o700 },
  );
  const artifact = (id: number, expired = false) => ({
    id,
    created_at: `2026-11-${id}`,
    expired,
    workflow_run: { id, head_branch: "master", head_repository_id: 1 },
  });
  const run = (conclusion = "success", status = "completed") => ({
    workflow_id: 7,
    conclusion,
    status,
    event: "workflow_dispatch",
    head_branch: "master",
    head_repository: { id: 1 },
  });
  async function check(fixture: object) {
    const output = join(dir, "result");
    await writeFile(output, "");
    const result = spawnSync("bash", [resolve("scripts/wb/find-state.sh")], {
      env: {
        ...process.env,
        PATH: `${dir}:${process.env.PATH}`,
        FIXTURE: JSON.stringify(fixture),
        GITHUB_REPOSITORY: "example/site",
        GITHUB_REPOSITORY_ID: "1",
        GITHUB_OUTPUT: output,
      },
      encoding: "utf8",
    });
    return { ...result, saved: await readFile(output, "utf8") };
  }
  const good = await check({
    artifacts: [artifact(3), artifact(2), artifact(1)],
    previous: 1,
    runs: { 3: run("failure"), 2: run("success", "in_progress"), 1: run() },
  });
  assert.equal(good.status, 0, good.stderr);
  assert.match(good.saved, /artifact_id=1/);
  const expired = await check({
    artifacts: [artifact(2, true), artifact(1)],
    previous: 2,
    runs: { 2: run(), 1: run() },
  });
  assert.equal(expired.status, 1);
  assert.match(expired.stdout, /expired/);
  assert.equal(
    (await check({ artifacts: [], previous: 1, runs: { 1: run() } })).status,
    1,
  );
  assert.equal(
    (
      await check({
        artifacts: [artifact(1)],
        previous: 2,
        runs: { 2: run(), 1: run() },
      })
    ).status,
    1,
    "a deleted latest successful artifact must not silently restore an older one",
  );
  for (const invalid of [
    run("failure"),
    run("cancelled"),
    run("success", "in_progress"),
  ])
    assert.equal(
      (
        await check({
          artifacts: [artifact(1)],
          previous: 1,
          runs: { 1: invalid },
        })
      ).status,
      1,
    );
  assert.equal((await check({ artifacts: [], previous: "" })).status, 0);
  assert.equal(
    (
      await check({
        artifacts: [artifact(1)],
        runs: { 1: { ...run(), workflow_id: 8 } },
        previous: 1,
      })
    ).status,
    1,
  );
});

test("public artifact audit rejects internal seller fields", async (t) => {
  const dir = await mkdtemp(join(tmpdir(), "blackhall-public-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  await writeFile(join(dir, "index.html"), "<p>Baby Hall</p>");
  await verifyPublic(dir);
  for (const data of [
    '{"sellerPrice":{"amount":9876.54}}',
    '{"vendorCode":"internal"}',
    '{"WB_TOKEN":"fixture-only"}',
    "<p hidden>Цена продавца: 1234.56</p>",
    '<div style="display:none" class="seller-price">1234.56</div>',
  ]) {
    await writeFile(join(dir, "leak.json"), data);
    await assert.rejects(verifyPublic(dir), /Private seller field/);
  }
});

test("artifact restore validates version and complete encrypted package before replacing source state", async (t) => {
  const { mkdir, cp } = await import("node:fs/promises");
  const dir = await mkdtemp(join(tmpdir(), "blackhall-package-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  await mkdir(join(dir, "src/data"), { recursive: true });
  await cp("scripts", join(dir, "scripts"), { recursive: true });
  for (const name of ["snapshot.ts", "editorial.ts", "product-copy.ts"])
    await cp(`src/data/${name}`, join(dir, "src/data", name));
  await writeFile(join(dir, "package.json"), '{"type":"module"}');
  const original = await readFile("src/data/catalog.snapshot.json", "utf8");
  const snapshot = join(dir, "src/data/catalog.snapshot.json");
  const packageDir = join(dir, "package");
  await writeFile(snapshot, original);
  await mkdir(packageDir);
  await writeFile(join(packageDir, "catalog.snapshot.json"), original);
  const restore = () =>
    spawnSync(
      process.execPath,
      ["scripts/wb/state.ts", "restore", packageDir],
      { cwd: dir, encoding: "utf8" },
    );
  assert.notEqual(restore().status, 0, "missing cache must block restore");
  assert.equal(await readFile(snapshot, "utf8"), original);
  const { seal } = await import("../../scripts/wb/photo-cache.ts");
  await writeFile(
    join(packageDir, "photo-cache.enc"),
    seal(Buffer.from("{}"), "a".repeat(64)),
  );
  assert.equal(restore().status, 0);
  await writeFile(
    join(packageDir, "catalog.snapshot.json"),
    original.replace('"version": 2', '"version": 99'),
  );
  assert.notEqual(restore().status, 0);
  assert.equal(await readFile(snapshot, "utf8"), original);
});

test("automatic photos cross runners without secrets; invalid files fail restore and missing assets fail generation", async (t) => {
  const { mkdir, cp } = await import("node:fs/promises");
  const { createHash } = await import("node:crypto");
  const dir = await mkdtemp(join(tmpdir(), "blackhall-auto-package-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  await mkdir(join(dir, "src/data"), { recursive: true });
  await mkdir(join(dir, "output"));
  await cp("scripts", join(dir, "scripts"), { recursive: true });
  for (const name of ["snapshot.ts", "editorial.ts", "product-copy.ts"])
    await cp(`src/data/${name}`, join(dir, "src/data", name));
  await writeFile(join(dir, "package.json"), '{"type":"module"}');
  const bytes = await readFile("assets/catalog/273988837/06.webp");
  const sha256 = createHash("sha256").update(bytes).digest("hex");
  const photo = `51/${sha256}.webp`;
  await mkdir(join(dir, "assets/catalog/51"), { recursive: true });
  await writeFile(join(dir, "assets/catalog", photo), bytes);
  const original = JSON.stringify({
    version: 2,
    items: [
      {
        nmID: 51,
        imtID: 10,
        contentHash: "a".repeat(64),
        rating: 4.5,
        source: {
          title: "Корзина",
          description: "Для хранения",
          category: "nursery",
        },
        photos: [{ key: `${sha256}.webp`, sha256 }],
      },
    ],
  });
  const snapshot = join(dir, "src/data/catalog.snapshot.json");
  await writeFile(snapshot, original);
  const { seal } = await import("../../scripts/wb/photo-cache.ts");
  await writeFile(
    join(dir, "output/photo-cache.enc"),
    seal(Buffer.from("{}"), "a".repeat(64)),
  );
  const state = (mode: string) =>
    spawnSync(
      process.execPath,
      ["scripts/wb/state.ts", mode, "output/package"],
      { cwd: dir, encoding: "utf8" },
    );
  const packed = state("pack");
  assert.equal(packed.status, 0, packed.stderr);
  await rm(join(dir, "assets"), { recursive: true });
  const restored = state("restore");
  assert.equal(restored.status, 0, restored.stderr);
  assert.deepEqual(await readFile(join(dir, "assets/catalog", photo)), bytes);
  const accepted = await readFile(snapshot, "utf8");
  const publicPhoto = join(dir, "output/package/photos", photo);
  await writeFile(publicPhoto, "corrupt");
  assert.notEqual(state("restore").status, 0);
  assert.equal(await readFile(snapshot, "utf8"), accepted);
  await writeFile(publicPhoto, bytes);
  await writeFile(join(dir, "output/package/photos/extra.txt"), "private");
  assert.notEqual(state("restore").status, 0);
  await rm(join(dir, "output/package/photos/extra.txt"));
  await rm(publicPhoto);
  // Missing bytes cannot produce a complete build on a cold runner.
  await rm(join(dir, "assets"), { recursive: true });
  assert.equal(state("restore").status, 0);
  const { buildPublicCatalog } =
    await import("../../src/data/public-catalog.ts");
  const { readFileSync } = await import("node:fs");
  assert.throws(
    () =>
      buildPublicCatalog(JSON.parse(accepted), {}, (nmID, photo) =>
        readFileSync(join(dir, "assets/catalog", String(nmID), photo.file)),
      ),
    { code: "ENOENT" },
  );
});
