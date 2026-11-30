import { mkdir, access } from "node:fs/promises";
import { editorial } from "../../src/data/editorial.ts";
import { WbClient } from "./client.ts";
import {
  snapshotPath,
  updateSnapshot,
  reconcile,
  isBrandCard,
} from "./snapshot.ts";
import { syncPhotos, materializePhotos } from "./photos.ts";
import { restorePhotoCache, savePhotoCache } from "./photo-cache.ts";

const env = process.env;
try {
  const cache = "output/wb-photos";
  const encrypted = "output/photo-cache.enc";
  await mkdir("output", { recursive: true });
  const restored = await access(encrypted).then(
    () => true,
    () => false,
  );
  if (restored)
    await restorePhotoCache(encrypted, cache, env.WB_PHOTO_CACHE_KEY);
  if (env.CI && !env.WB_PHOTO_CACHE_KEY)
    throw new Error(
      "CI requires WB_PHOTO_CACHE_KEY to transport the quarantined photo cache",
    );
  const client = new WbClient({
    all: env.WB_TOKEN,
    content: env.WB_CONTENT_TOKEN,
    analytics: env.WB_ANALYTICS_TOKEN,
  });
  const result = await updateSnapshot(snapshotPath, async (previous) => {
    const cards = await client.listCards();
    const selectedIds = new Set(cards.map((card) => card.nmID));
    const hasMissing = previous.items.some(
      (item) => !selectedIds.has(item.nmID),
    );
    const trashed = hasMissing
      ? await client.listTrashedIds()
      : new Set<number>();
    const next = reconcile(previous, cards, trashed);
    if (env.WB_SYNC_RATINGS !== "false") {
      const now = new Date();
      const today = new Date(now.getTime() + 3 * 60 * 60 * 1000)
        .toISOString()
        .slice(0, 10);
      const date = (days: number) =>
        new Date(Date.parse(today) - days * 86_400_000)
          .toISOString()
          .slice(0, 10);
      const report = await client.ratingReport({
        start: date(30),
        end: date(1),
      });
      if (next.items.some((item) => !report.ratings.has(item.nmID)))
        throw new Error(
          "Incomplete Analytics report; previous snapshot retained",
        );
      next.shop = {
        rating: report.rating,
        totalEvaluations: report.totalEvaluations,
        observedAt: now.toISOString(),
        reportEnd: date(1),
      };
      for (const item of next.items) {
        item.rating = report.ratings.get(item.nmID)!;
        item.ratingObservedAt = now.toISOString();
      }
    }
    const photos = await syncPhotos(
      cards.filter(isBrandCard),
      new Map(previous.items.map((item) => [item.nmID, item.photos ?? []])),
      cache,
    );
    for (const item of next.items) {
      const selected = photos.get(item.nmID);
      if (selected) item.photos = selected;
    }
    // Cache is persisted before accepting a snapshot that references it.
    if (env.WB_PHOTO_CACHE_KEY)
      await savePhotoCache(cache, encrypted, env.WB_PHOTO_CACHE_KEY);
    await materializePhotos(next, editorial, cache);
    return next;
  });
  console.log(
    `Validated ${result.items.length} Baby Hall cards. Cards update automatically using neutral public content.`,
  );
} catch (error) {
  console.error(
    error instanceof Error
      ? error.message
      : "Catalogue synchronization failed.",
  );
  process.exitCode = 1;
}
