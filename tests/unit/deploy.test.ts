import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import {
  mkdir,
  mkdtemp,
  readFile,
  realpath,
  rm,
  symlink,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";

test("deployment cleanup only removes pages tracked by the previous manifests", async (t) => {
  const temp = await realpath(
    await mkdtemp(join(tmpdir(), "blackhall-deploy-")),
  );
  t.after(() => rm(temp, { recursive: true, force: true }));
  const root = join(temp, "public_html");
  await mkdir(root);
  const run = (mode: string, ...ids: string[]) =>
    execFileSync(
      "bash",
      ["scripts/reconcile-product-pages.sh", mode, root, ...ids],
      { stdio: "pipe" },
    );
  const add = async (id: string, file = "index.html") => {
    const directory = join(root, "products", id);
    await mkdir(directory, { recursive: true });
    await writeFile(join(directory, file), id);
  };

  run("prepare", "101", "102");
  await add("101");
  await add("102");
  await add("102", "editor-note.txt");
  await add("999");
  await writeFile(join(root, "index.html"), "home");
  run("finish", "101", "102");
  run("prepare", "101", "103");
  await add("103");
  // An interrupted deploy leaves the union recorded before uploads.
  assert.equal(
    await readFile(join(temp, ".blackhall-product-pages"), "utf8"),
    "101\n102\n103\n",
  );
  run("prepare", "101");
  run("finish", "101");

  assert.equal(await readFile(join(root, "index.html"), "utf8"), "home");
  assert.equal(
    await readFile(join(root, "products/999/index.html"), "utf8"),
    "999",
  );
  assert.equal(
    await readFile(join(root, "products/102/editor-note.txt"), "utf8"),
    "102",
  );
  for (const id of ["102", "103"]) {
    await assert.rejects(readFile(join(root, "products", id, "index.html")), {
      code: "ENOENT",
    });
  }
  assert.throws(() => run("prepare", "999"), /unmanaged/);
  assert.throws(() => run("prepare", "../elsewhere"));
  run("prepare");
  run("finish");
  await assert.rejects(readFile(join(root, "products/101/index.html")), {
    code: "ENOENT",
  });
  assert.equal(
    await readFile(join(temp, ".blackhall-product-pages"), "utf8"),
    "",
  );
  await symlink(join(root, "products/999"), join(root, "products/105"));
  assert.throws(() => run("prepare", "105"), /symbolic link/);
});

test("manifest cleanup is repeatable after interruption and can restore a previously removed release", async (t) => {
  const temp = await realpath(
    await mkdtemp(join(tmpdir(), "blackhall-rollback-")),
  );
  t.after(() => rm(temp, { recursive: true, force: true }));
  const root = join(temp, "public_html");
  await mkdir(root);
  const run = (mode: string, ...ids: string[]) =>
    execFileSync(
      "bash",
      ["scripts/reconcile-product-pages.sh", mode, root, ...ids],
      { stdio: "pipe" },
    );
  const upload = async (id: string, text: string) => {
    await mkdir(join(root, "products", id), { recursive: true });
    await writeFile(join(root, "products", id, "index.html"), text);
  };
  run("prepare", "101");
  await upload("101", "release A");
  run("finish", "101");
  run("finish", "101"); // Retry after a successful finish is harmless.
  run("prepare", "102");
  assert.throws(() => run("finish", "102"), /prepared and uploaded/);
  assert.equal(
    await readFile(join(root, "products/101/index.html"), "utf8"),
    "release A",
  );
  run("prepare", "102"); // Retry after an interrupted upload.
  await upload("102", "release B");
  run("finish", "102");
  await assert.rejects(readFile(join(root, "products/101/index.html")), {
    code: "ENOENT",
  });
  run("prepare", "101"); // Rollback recreates an already deleted managed route.
  await upload("101", "release A");
  run("finish", "101");
  assert.equal(
    await readFile(join(root, "products/101/index.html"), "utf8"),
    "release A",
  );
  await assert.rejects(readFile(join(root, "products/102/index.html")), {
    code: "ENOENT",
  });
  assert.equal(
    await readFile(join(temp, ".blackhall-product-pages"), "utf8"),
    "101\n",
  );
});
