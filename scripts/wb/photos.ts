import { createHash, randomUUID } from "node:crypto";
import {
  copyFile,
  mkdir,
  readFile,
  rename,
  rm,
  writeFile,
} from "node:fs/promises";
import { dirname, join } from "node:path";
import sharp from "sharp";
import { photoSizes, type Card, type PhotoSources } from "./schema.ts";

const maxBytes = 10 * 1024 * 1024;
const inputOptions = {
  limitInputPixels: 24_000_000,
  failOn: "warning",
} as const;

export function photoUrl(input: string, nmID: number) {
  const url = new URL(input);
  const album = `/vol${Math.floor(nmID / 100_000)}/part${Math.floor(nmID / 1000)}/${nmID}/images/`;
  const image = url.pathname.slice(album.length);
  if (
    url.protocol !== "https:" ||
    url.port ||
    url.username ||
    url.password ||
    url.search ||
    url.hash ||
    !/^basket-\d+\.(wbbasket\.ru|wb\.ru)$/.test(url.hostname) ||
    !url.pathname.startsWith(album) ||
    !/^(?:big|c516x688|hq|c246x328)\/[1-9]\d*\.(?:webp|jpg|jpeg|png)$/.test(
      image,
    )
  ) {
    throw new Error("Invalid Wildberries CDN photo URL");
  }
  return url;
}

async function boundedImage(response: Response) {
  if (
    !response.ok ||
    !/^image\/(webp|jpeg|png)\b/i.test(
      response.headers.get("content-type") ?? "",
    ) ||
    Number(response.headers.get("content-length")) > maxBytes ||
    !response.body
  ) {
    await response.body?.cancel().catch(() => undefined);
    throw new Error("CDN photo response rejected");
  }
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) return Buffer.concat(chunks, size);
      size += value.byteLength;
      if (size > maxBytes) throw new Error("CDN photo exceeds size limit");
      chunks.push(value);
    }
  } finally {
    await reader.cancel().catch(() => undefined);
    reader.releaseLock();
  }
}

async function optimizePhoto(input: Buffer) {
  const image = sharp(input, inputOptions);
  const { format, width, height, pages } = await image.metadata();
  if (
    !format ||
    !["jpeg", "png", "webp"].includes(format) ||
    !width ||
    !height ||
    (pages ?? 1) !== 1
  )
    throw new Error("Unsupported CDN image");
  return image
    .rotate()
    .resize({
      width: 1200,
      height: 1600,
      fit: "inside",
      withoutEnlargement: true,
    })
    .webp({ quality: 87 })
    .toBuffer();
}

export async function downloadPhoto(
  nmID: number,
  sources: PhotoSources,
  cacheDirectory: string,
  send: typeof fetch = fetch,
  options: { now?: number; revalidateAfterMs?: number } = {},
) {
  const urls = photoSizes.flatMap((size) =>
    sources[size] ? [photoUrl(sources[size], nmID)] : [],
  );
  if (!urls.length) throw new Error("No Wildberries CDN photo sources");
  const key = createHash("sha256")
    .update(JSON.stringify(urls))
    .digest("hex")
    .slice(0, 20);
  const path = join(cacheDirectory, String(nmID), `${key}.webp`);
  const now = options.now ?? Date.now();
  let cached = false;
  let metadata:
    | { checkedAt: number; url: string; etag?: string; modified?: string }
    | undefined;
  try {
    await optimizePhoto(await readFile(path));
    cached = true;
    metadata = JSON.parse(await readFile(`${path}.json`, "utf8"));
    if (
      metadata &&
      now - metadata.checkedAt < (options.revalidateAfterMs ?? 7 * 86_400_000)
    )
      return path;
  } catch {
    /* Missing or old cache: validate before replacing. */
  }

  for (const url of urls) {
    let optimized: Buffer;
    let nextMetadata: typeof metadata;
    try {
      const response = await send(url, {
        redirect: "error",
        signal: AbortSignal.timeout(12_000),
        headers: {
          Accept: "image/webp,image/jpeg,image/png",
          ...(cached && metadata?.url === url.href && metadata.etag
            ? { "If-None-Match": metadata.etag }
            : {}),
          ...(cached && metadata?.url === url.href && metadata.modified
            ? { "If-Modified-Since": metadata.modified }
            : {}),
        },
      });
      nextMetadata = {
        checkedAt: now,
        url: url.href,
        etag: response.headers.get("etag") ?? undefined,
        modified: response.headers.get("last-modified") ?? undefined,
      };
      if (response.status === 304 && cached && metadata?.url === url.href) {
        await writeFile(
          `${path}.json`,
          JSON.stringify({ ...metadata, checkedAt: now }),
          { mode: 0o600 },
        );
        return path;
      }
      optimized = await optimizePhoto(await boundedImage(response));
    } catch {
      continue;
    }
    await mkdir(dirname(path), { recursive: true });
    const temporary = `${path}.${randomUUID()}.tmp`;
    try {
      await writeFile(temporary, optimized, { flag: "wx" });
      await rename(temporary, path);
      await writeFile(`${path}.json`, JSON.stringify(nextMetadata), {
        mode: 0o600,
      });
    } finally {
      await rm(temporary, { force: true });
    }
    return path;
  }
  if (cached) return path;
  throw new Error(`No usable CDN photo for article ${nmID}`);
}

// Cache updates are immutable; selected overrides are never overwritten by synchronization.
export async function syncPhotos(
  cards: readonly Card[],
  previous: ReadonlyMap<
    number,
    import("../../src/data/snapshot.ts").CatalogPhoto[]
  >,
  directory: string,
  send: typeof fetch = fetch,
  options: { now?: number; revalidateAfterMs?: number } = {},
) {
  const result = new Map(previous);
  for (const card of cards) {
    try {
      if (!card.photos.length) continue;
      const photos = [];
      for (const sources of card.photos) {
        const path = await downloadPhoto(
          card.nmID,
          sources,
          directory,
          send,
          options,
        );
        const sha256 = createHash("sha256")
          .update(await readFile(path))
          .digest("hex");
        // Immutable copies preserve previous revisions even if a later image in this gallery fails.
        const key = `${sha256}.webp`;
        await copyFile(path, join(directory, String(card.nmID), key));
        photos.push({ key, sha256 });
      }
      result.set(card.nmID, photos);
    } catch {
      // A partial gallery must not replace the previous known-good selection.
      console.warn(
        `Photo update deferred for article ${card.nmID}; previous photos retained.`,
      );
    }
  }
  return result;
}

// Make eligible normalized images available to Astro without a per-photo Git edit.
export async function materializePhotos(
  snapshot: import("../../src/data/snapshot.ts").CatalogSnapshot,
  overrides: Readonly<
    Record<number, import("../../src/data/editorial.ts").ProductOverride>
  >,
  cache: string,
  assets = "assets/catalog",
) {
  const { publicationCategory } =
    await import("../../src/data/product-copy.ts");
  for (const item of snapshot.items) {
    if (
      !publicationCategory(item, overrides[item.nmID]) ||
      overrides[item.nmID]?.mainPhoto
    )
      continue;
    for (const photo of item.photos ?? []) {
      const target = join(assets, String(item.nmID), `${photo.sha256}.webp`);
      let bytes: Buffer;
      try {
        bytes = await readFile(join(cache, String(item.nmID), photo.key));
      } catch {
        // A cold runner may only have the previously accepted public assets.
        bytes = await readFile(target);
      }
      if (createHash("sha256").update(bytes).digest("hex") !== photo.sha256)
        throw new Error(`Photo digest mismatch for article ${item.nmID}`);
      await mkdir(dirname(target), { recursive: true });
      await writeFile(target, bytes);
    }
  }
}
