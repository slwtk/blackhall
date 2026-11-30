import { verifyPublic } from "../verify-public.ts";
import {
  copyFile,
  mkdir,
  readFile,
  access,
  readdir,
  writeFile,
  rm,
} from "node:fs/promises";
import { parseSnapshot } from "../../src/data/snapshot.ts";
import { createHash } from "node:crypto";
import { dirname } from "node:path";
import { editorial } from "../../src/data/editorial.ts";
import { publicationCategory } from "../../src/data/product-copy.ts";
import { snapshotPath } from "./snapshot.ts";

// Public transport includes only sanitized metadata, eligible images and the encrypted private cache.
const [mode, directory = "output/wb-package"] = process.argv.slice(2);
if (mode !== "pack" && mode !== "restore" && mode !== "check")
  throw new Error(
    "Usage: node scripts/wb/state.ts <pack|restore|check> [directory]",
  );
const source =
  mode === "restore" ? `${directory}/catalog.snapshot.json` : snapshotPath;
const snapshot = parseSnapshot(JSON.parse(await readFile(source, "utf8")));
const photoFiles = [
  ...new Set(
    snapshot.items.flatMap((item) =>
      publicationCategory(item, editorial[item.nmID]) &&
      !editorial[item.nmID]?.mainPhoto
        ? (item.photos ?? []).map(
            (photo) => `${item.nmID}/${photo.sha256}.webp`,
          )
        : [],
    ),
  ),
].sort();
const packageNames = [
  "catalog.snapshot.json",
  "photo-cache.enc",
  ...(photoFiles.length ? ["photos"] : []),
].sort();
async function photoBytes(path: string, file: string) {
  const bytes = await readFile(path);
  if (
    bytes.length > 10 * 1024 * 1024 ||
    createHash("sha256").update(bytes).digest("hex") !==
      file.split("/")[1].slice(0, -5)
  )
    throw new Error("Public photo digest mismatch");
  return bytes;
}
if (mode === "restore") {
  if (
    JSON.stringify((await readdir(directory)).sort()) !==
    JSON.stringify(
      [
        "catalog.snapshot.json",
        "photo-cache.enc",
        ...((await readdir(directory)).includes("photos") ? ["photos"] : []),
      ].sort(),
    )
  )
    throw new Error("Unexpected public WB package contents");
  await verifyPublic(directory);
  const encrypted = `${directory}/photo-cache.enc`;
  if ((await readFile(encrypted)).subarray(0, 5).toString() !== "BHPC1")
    throw new Error("Missing encrypted photo state; recover a complete backup");
  if ((await readdir(directory)).includes("photos")) {
    const files = (
      await readdir(`${directory}/photos`, {
        recursive: true,
        withFileTypes: true,
      })
    )
      .filter((entry) => !entry.isDirectory())
      .map((entry) =>
        `${entry.parentPath}/${entry.name}`.slice(
          `${directory}/photos/`.length,
        ),
      )
      .sort();
    const allowed = new Set(
      snapshot.items.flatMap((item) =>
        (item.photos ?? []).map((photo) => `${item.nmID}/${photo.sha256}.webp`),
      ),
    );
    if (files.some((file) => !allowed.has(file)))
      throw new Error("Unexpected public photo package");
    // Validate every file before replacing any accepted catalogue state.
    const images = await Promise.all(
      files.map((file) => photoBytes(`${directory}/photos/${file}`, file)),
    );
    for (const [index, file] of files.entries()) {
      const target = `assets/catalog/${file}`;
      await mkdir(dirname(target), { recursive: true });
      await writeFile(target, images[index]);
    }
  }
  await mkdir("output", { recursive: true });
  await copyFile(encrypted, "output/photo-cache.enc");
  await copyFile(source, snapshotPath);
} else if (mode === "pack") {
  await mkdir(directory, { recursive: true });
  await rm(`${directory}/photos`, { recursive: true, force: true });
  if ((await readdir(directory)).some((name) => !packageNames.includes(name)))
    throw new Error("Unexpected public WB package contents");
  await access("output/photo-cache.enc");
  await writeFile(
    `${directory}/catalog.snapshot.json`,
    JSON.stringify(snapshot, null, 2) + "\n",
  );
  await copyFile("output/photo-cache.enc", `${directory}/photo-cache.enc`);
  for (const file of photoFiles) {
    const bytes = await photoBytes(`assets/catalog/${file}`, file);
    const target = `${directory}/photos/${file}`;
    await mkdir(dirname(target), { recursive: true });
    await writeFile(target, bytes);
  }
  await verifyPublic(directory);
}
console.log(
  `Public snapshot v${snapshot.version}: ${snapshot.items.length} articles validated.`,
);
