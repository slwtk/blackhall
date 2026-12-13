import { setTimeout as delay } from "node:timers/promises";
import { z } from "zod";
import { photoUrl, publicId, type Product } from "../../src/data/catalog.ts";
import type { Seller } from "./sellers.ts";

const sellerInfoEndpoint =
  "https://common-api.wildberries.ru/api/v1/seller-info";
const sellerInfo = z.object({
  sid: z.uuid().toLowerCase(),
  tradeMark: z.string().nullish(),
  name: z.string().nullish(),
});
const endpoint = "https://content-api.wildberries.ru/content/v2/get/cards/list";
const limit = 100;
const intervalMs = 600;
const maxWaitMs = 60000;

const card = z.object({
  nmID: publicId,
  brand: z.string(),
  subjectName: z.string(),
  title: z.string(),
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

function toProduct(
  input: z.infer<typeof card>,
  seller: Seller,
  sellerName: string | null | undefined,
): Product {
  return {
    id: input.nmID,
    ...(seller.sellerId ? { sellerId: seller.sellerId } : {}),
    sellerSid: seller.sid,
    ...(sellerName != null ? { sellerName } : {}),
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

export interface RequestOptions {
  send?: typeof fetch;
  sleep?: (ms: number) => Promise<void>;
}

function fieldAt(input: unknown, path: PropertyKey[]): unknown {
  let value = input;
  for (const key of path) {
    if (!value || typeof value !== "object" || !Object.hasOwn(value, key))
      return undefined;
    value = (value as Record<PropertyKey, unknown>)[key];
  }
  return value;
}

function validationDetail(issue: z.core.$ZodIssue, input: unknown) {
  let path = issue.path;
  // A union may fail inside an array element. Report that element's alternatives.
  while (issue.code === "invalid_union") {
    const nested = issue.errors.flat().find((error) => error.path.length);
    if (!nested) break;
    path = [...path, ...nested.path];
    issue = nested;
  }
  let expected: string;
  switch (issue.code) {
    case "invalid_type":
      expected = issue.expected;
      break;
    case "invalid_union":
      expected = issue.errors
        .flat()
        .map((error) =>
          error.code === "invalid_type" ? error.expected : error.code,
        )
        .join(" | ");
      break;
    case "invalid_format":
      expected = `string (${issue.pattern ?? issue.format})`;
      break;
    case "too_small":
      expected = `${issue.origin} ${issue.inclusive ? ">=" : ">"} ${issue.minimum}`;
      break;
    case "too_big":
      expected = `${issue.origin} ${issue.inclusive ? "<=" : "<"} ${issue.maximum}`;
      break;
    case "invalid_value":
      expected = issue.values.map(String).join(" | ");
      break;
    default:
      expected = "value matching schema";
  }
  // Paths here contain only fixed schema keys and array indices.
  const field = path
    .map((key) => (typeof key === "number" ? `[${key}]` : `.${String(key)}`))
    .join("");
  const value = fieldAt(input, path);
  const received =
    value === null ? "null" : Array.isArray(value) ? "array" : typeof value;
  const article =
    path[0] === "cards" && typeof path[1] === "number"
      ? publicId.safeParse(fieldAt(input, ["cards", path[1], "nmID"])).data
      : undefined;
  return `$${field}${article ? ` (nmID=${article})` : ""}: ${issue.code}, expected ${expected}, received ${received}`;
}

async function request<T>(
  url: string,
  init: RequestInit,
  schema: z.ZodType<T>,
  { send = fetch, sleep = delay }: RequestOptions,
  waitMs = 0,
  pageNumber?: number,
) {
  for (let attempt = 0; attempt < 3; attempt++) {
    if (waitMs > maxWaitMs)
      throw new Error("WB rate limit exceeds the retry window.");
    if (waitMs) await sleep(waitMs);
    waitMs = Math.max(intervalMs, 500 * 2 ** attempt);
    let response: Response;
    let body: string;
    try {
      response = await send(url, {
        ...init,
        redirect: "error",
        signal: AbortSignal.timeout(15000),
      });
      body = response.ok ? await response.text() : "";
    } catch {
      if (attempt === 2) throw new Error("WB network request failed.");
      continue;
    }
    if (!response.ok) {
      await response.body?.cancel();
      if ((response.status !== 429 && response.status < 500) || attempt === 2)
        throw new Error(`WB API returned HTTP ${response.status}.`);
      waitMs = Math.max(waitMs, retryDelay(response.headers));
      continue;
    }
    const nextWaitMs = Math.max(
      intervalMs,
      response.headers.get("X-Ratelimit-Remaining") === "0"
        ? seconds(response.headers.get("X-Ratelimit-Reset"))
        : 0,
    );
    const source =
      new URL(url).pathname + (pageNumber ? ` page ${pageNumber}` : "");
    let input: unknown;
    try {
      input = JSON.parse(body);
    } catch {
      throw new Error(`Invalid JSON from ${source}.`);
    }
    const result = schema.safeParse(input);
    if (!result.success) {
      const first = result.error.issues[0];
      throw new Error(
        `WB schema validation failed for ${source}: ${validationDetail(first, input)}`,
      );
    }
    return { data: result.data, nextWaitMs };
  }
  throw new Error("WB retry budget exhausted.");
}

export async function fetchCatalog(
  token: string,
  seller: Seller,
  options: RequestOptions = {},
) {
  const headers = { Authorization: token };
  const { data: profile } = await request(
    sellerInfoEndpoint,
    { method: "GET", headers },
    sellerInfo,
    options,
  );
  if (profile.sid !== seller.sid)
    throw new Error("WB token belongs to a different seller profile.");
  const shopName = profile.tradeMark?.trim()
    ? profile.tradeMark
    : (profile.name ?? profile.tradeMark);

  const products: Product[] = [];
  const seenIds = new Set<number>();
  const cursors = new Set<string>();
  let cursor: { updatedAt: string; nmID: number } | undefined;
  let waitMs = 0;

  for (let pageNumber = 1; ; pageNumber++) {
    const { data: page, nextWaitMs } = await request(
      endpoint,
      {
        method: "POST",
        headers: { ...headers, "Content-Type": "application/json" },
        body: JSON.stringify({
          settings: {
            sort: { ascending: true },
            cursor: { limit, ...cursor },
            filter: { withPhoto: -1 },
          },
        }),
      },
      pageSchema,
      options,
      waitMs,
      pageNumber,
    );
    waitMs = nextWaitMs;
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
      products.push(toProduct(card, seller, shopName));
    }
    if (page.cards.length < limit) break;
  }
  return products;
}
