import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  symlinkSync,
  writeFileSync,
  existsSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { test, type TestContext } from "node:test";

const fixed = [
  "index.html",
  "robots.txt",
  "sitemap.xml",
  ...["catalog", "adult", "stores", "brands"].map((x) => x + "/index.html"),
];
const routes = [
  "products/101",
  "stores/42",
  "stores/42/adult",
  "brands/QQ",
  "brands/QQ/adult",
].map((x) => x + "/index.html");
const next = "products/102/index.html";
const revision = "a".repeat(40);
function fixture(t: TestContext) {
  const temp = realpathSync(mkdtempSync(join(tmpdir(), "blackhall-release-")));
  t.after(() => rmSync(temp, { recursive: true, force: true }));
  const root = join(temp, "public_html");
  const state = join(temp, ".blackhall-releases");
  function put(file: string, text: string) {
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, text, { mode: 0o755 });
  }
  const add = (path: string, text = "foreign") => put(join(root, path), text);
  const read = (path: string) => readFileSync(join(root, path), "utf8");
  add("index.html", "original");
  function run(mode: string, id: string, ...args: string[]) {
    execFileSync(
      "bash",
      ["scripts/reconcile-product-pages.sh", mode, root, id, ...args],
      {
        stdio: "pipe",
        env: { ...process.env, PATH: temp + ":" + process.env.PATH },
      },
    );
  }
  function stage(id: string, paths: string[]) {
    run("stage", id);
    const site = join(state, id, "site");
    for (const file of [...fixed, ...paths]) put(join(site, file), id);
    const digest = execFileSync(
      "bash",
      [
        "-c",
        "find . -type f -print0 | LC_ALL=C sort -z | xargs -0 sha256sum | sha256sum",
      ],
      { cwd: site, encoding: "utf8" },
    ).split(" ")[0];
    return (expected = "none", empty = false) =>
      run("apply", id, revision, expected, digest, String(empty));
  }
  return { root, state, temp, put, read, add, run, stage };
}

test("only previously managed product, store, brand and adult routes disappear after verification", (t) => {
  const { add, read, run, stage, put, temp } = fixture(t);
  put(join(temp, ".blackhall-product-pages"), "99\n");
  add("products/99/index.html");
  add("products/999/index.html");
  add("brands/QQ/note");
  add(".htaccess");
  stage("1", routes)();
  assert.equal(read("products/99/index.html"), "foreign");
  run("finish", "1");
  assert.throws(() => read("products/99/index.html"));
  const apply = stage("2", [next]);
  assert.throws(() => apply("b".repeat(40)), /tag differs/);
  apply(revision);
  for (const path of routes) assert.equal(read(path), "1");
  run("finish", "2");
  run("finish", "2");
  for (const path of routes) assert.throws(() => read(path));
  add("extra");
  run("restore", "2");
  for (const path of routes) assert.equal(read(path), "1");
  assert.throws(() => read(next));
  for (const path of [
    "products/999/index.html",
    "brands/QQ/note",
    ".htaccess",
    "extra",
  ])
    assert.equal(read(path), "foreign");
  stage("3", [next])(revision);
  run("finish", "3");
  assert.throws(() => run("restore", "2"));
});

test("interrupted rsync blocks publication until recovery, including a retry after partial cleanup", (t) => {
  const { stage, run, temp, read, put, root } = fixture(t);
  stage("1", routes)();
  run("finish", "1");
  const apply = stage("2", [next]);
  const stub = join(temp, "rsync");
  put(stub, '#!/bin/bash\ncp "$5/robots.txt" "$6/robots.txt"\nexit 23\n');
  assert.throws(() => apply(revision));
  rmSync(stub);
  assert.equal(read("robots.txt"), "2");
  assert.throws(() => run("stage", "3"), /pending/);
  assert.throws(() => run("finish", "2"));
  run("restore", "2");
  assert.equal(read("robots.txt"), "1");
  stage("3", [next])(revision);
  rmSync(join(root, routes[0]));
  run("restore", "3");
  assert.equal(read(routes[0]), "1");
  assert.throws(() => read(next));
});

test("refuse untracked collisions, unsafe paths, symlinks, empty builds and incomplete uploads", (t) => {
  const { state, root, temp, stage, run, read, put, add } = fixture(t);
  add(next);
  assert.throws(stage("1", [next]), /unmanaged/);
  assert.throws(stage("2", ["brands/QQ/notes.txt"]), /unexpected/);
  assert.throws(stage("3", []), /empty/);
  const apply = stage("4", routes);
  rmSync(join(state, "4/site/robots.txt"));
  assert.throws(apply, /incomplete/);
  symlinkSync(temp, join(root, "stores"));
  assert.throws(() => run("stage", "5"), /links/);
  rmSync(join(root, "stores"));
  put(join(temp, ".blackhall-product-pages"), "../other");
  assert.throws(stage("6", routes), /legacy/);
  assert.equal(read(next), "foreign");
  assert.equal(read("index.html"), "original");
  assert.ok(!existsSync(join(state, "pending")));
});

test("do not remove a changed obsolete route or restore from a damaged backup", (t) => {
  const { stage, run, add, put, state, read } = fixture(t);
  stage("1", routes)();
  run("finish", "1");
  add(routes[1]);
  assert.throws(() => stage("2", [next])(revision), /modified/);
  add(routes[1], "1");
  stage("3", [])(revision, true);
  run("finish", "3");
  put(join(state, "3/backup/index.html"), "corrupt");
  assert.throws(() => run("restore", "3"));
  assert.equal(read("index.html"), "3");
});

test("rotation keeps two restore points and never purges the current public files", (t) => {
  const { stage, run, read, state } = fixture(t);
  for (const id of ["1", "2", "3"]) {
    stage(id, routes)(id === "1" ? "none" : revision);
    run("finish", id);
  }
  assert.equal(read("index.html"), "3");
  assert.ok(!existsSync(join(state, "1/backup")));
  for (const id of ["2", "3"])
    assert.ok(existsSync(join(state, id, "backup/index.html")));
  run("restore", "3");
  assert.equal(read("index.html"), "2");
  run("restore", "2");
  assert.equal(read("index.html"), "1");
});
