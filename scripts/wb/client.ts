import { setTimeout as delay } from "node:timers/promises";
import { z } from "zod";
import {
  catalogSchema,
  photoUrl,
  publicId,
  type Product,
} from "../../src/data/catalog.ts";

const endpoint = "https://content-api.wildberries.ru/content/v2/get/cards/list";
const limit = 100;
const intervalMs = 600;
const maxWaitMs = 60000;

const card = z.object({
  nmID: publicId,
  brand: z.string(),
  subjectName: z.string().regex(/\S/),
  title: z.string().regex(/\S/),
  description: z.string().nullish(),
  characteristics: z
    .array(
      z.object({
        name: z.string(),
        value: z.union([
          z.number(),
          z.string(),
          z.array(z.union([z.string(), z.number()])),
        ]),
      }),
    )
    .nullish(),
  photos: z
    .array(
      z.object({
        big: photoUrl.optional(),
        hq: photoUrl.optional(),
        c516x688: photoUrl.optional(),
        c246x328: photoUrl.optional(),
        tm: photoUrl.optional(),
        square: photoUrl.optional(),
      }),
    )
    .nullish(),
});
const pageSchema = z.object({
  error: z.literal(false).optional(),
  cards: z.array(card).max(limit),
  cursor: z.object({
    total: z.int().min(0).max(limit),
    updatedAt: z.iso.datetime({ offset: true }).nullish(),
    nmID: z.int().nullish(),
  }),
});

function toProduct(input: z.infer<typeof card>, sellerId: number): Product {
  return {
    id: input.nmID,
    sellerId,
    category: input.subjectName,
    brand: input.brand,
    title: input.title,
    description: input.description ?? "",
    characteristics: (input.characteristics ?? []).map(({ name, value }) => ({
      name,
      values: Array.isArray(value) ? value : [value],
    })),
    photos: (input.photos ?? []).map((photo) => {
      const url =
        photo.big ??
        photo.hq ??
        photo.c516x688 ??
        photo.c246x328 ??
        photo.tm ??
        photo.square;
      if (!url) throw new Error("WB photo has no usable URL.");
      return { url, thumbnailUrl: photo.c246x328 ?? photo.tm };
    }),
  };
}

function seconds(value: string | null) {
  return value && /^\d+(?:\.\d+)?$/.test(value) ? Number(value) * 1000 : 0;
}

function retryDelay(headers: Headers) {
  const after = headers.get("Retry-After");
  const retryAfter =
    after && !/^\d+$/.test(after)
      ? Date.parse(after) - Date.now()
      : seconds(after);
  return Math.max(
    retryAfter || 0,
    seconds(headers.get("X-Ratelimit-Retry")),
    seconds(headers.get("X-Ratelimit-Reset")),
  );
}

export async function fetchCatalog(
  token: string,
  sellerId: number,
  {
    send = fetch,
    sleep = delay,
  }: { send?: typeof fetch; sleep?: (ms: number) => Promise<void> } = {},
) {
  if (!token.trim())
    throw new Error("Set WB_CONTENT_TOKEN for synchronization.");
  const products: Product[] = [];
  const seenIds = new Set<number>();
  const cursors = new Set<string>();
  let cursor: { updatedAt: string; nmID: number } | undefined;
  let waitMs = 0;

  async function requestPage() {
    for (let attempt = 0; attempt < 3; attempt++) {
      if (waitMs > maxWaitMs)
        throw new Error("WB rate limit exceeds the retry window.");
      if (waitMs) await sleep(waitMs);
      waitMs = Math.max(intervalMs, 500 * 2 ** attempt);
      let response: Response;
      let body: string;
      try {
        response = await send(endpoint, {
          method: "POST",
          headers: { Authorization: token, "Content-Type": "application/json" },
          redirect: "error",
          signal: AbortSignal.timeout(15000),
          body: JSON.stringify({
            settings: {
              sort: { ascending: true },
              cursor: { limit, ...cursor },
              filter: { withPhoto: -1 },
            },
          }),
        });
        body = response.ok ? await response.text() : "";
      } catch {
        if (attempt === 2) throw new Error("WB network request failed.");
        continue;
      }
      if (!response.ok) {
        await response.body?.cancel();
        if ((response.status !== 429 && response.status < 500) || attempt === 2)
          throw new Error(`WB Content API returned HTTP ${response.status}.`);
        waitMs = Math.max(waitMs, retryDelay(response.headers));
        continue;
      }
      waitMs = Math.max(
        intervalMs,
        response.headers.get("X-Ratelimit-Remaining") === "0"
          ? seconds(response.headers.get("X-Ratelimit-Reset"))
          : 0,
      );
      try {
        return pageSchema.parse(JSON.parse(body));
      } catch {
        throw new Error("Invalid WB card page.");
      }
    }
    throw new Error("WB retry budget exhausted.");
  }

  while (true) {
    const page = await requestPage();
    if (page.cursor.total !== page.cards.length)
      throw new Error("WB page count does not match the returned cards.");
    if (page.cards.length) {
      const { updatedAt, nmID } = page.cursor;
      if (!updatedAt || !nmID || nmID < 1)
        throw new Error("Invalid WB pagination cursor.");
      if (cursor && Date.parse(updatedAt) < Date.parse(cursor.updatedAt))
        throw new Error("WB pagination cursor moved backwards.");
      const key = JSON.stringify([updatedAt, nmID]);
      if (cursors.has(key)) throw new Error("Repeated WB pagination cursor.");
      cursors.add(key);
      cursor = { updatedAt, nmID };
    }
    for (const card of page.cards) {
      if (seenIds.has(card.nmID))
        throw new Error("Duplicate WB article in pagination.");
      seenIds.add(card.nmID);
      products.push(toProduct(card, sellerId));
    }
    if (page.cards.length < limit) break;
  }
  return catalogSchema.parse({
    products: products.sort((a, b) => a.id - b.id),
  });
}
