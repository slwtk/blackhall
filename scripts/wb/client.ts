import { setTimeout as delay } from "node:timers/promises";
import {
  array,
  data,
  integer,
  number,
  object,
  parseCardsPage,
  parseRatings,
  parseRatingReport,
  string,
  unique,
  type Card,
} from "./schema.ts";

const endpoints = {
  content: "https://content-api.wildberries.ru/content/v2/get/cards/list",
  analytics:
    "https://seller-analytics-api.wildberries.ru/api/analytics/v2/item-rating",
  prices:
    "https://discounts-prices-api.wildberries.ru/api/v2/list/goods/filter",
  feedbacks: "https://feedbacks-api.wildberries.ru/api/v1/feedbacks/archive",
};

type Scope = keyof typeof endpoints;
export type WbTokens = Partial<Record<Scope | "all", string>>;
const maximumPages = 200;

export class WbError extends Error {
  readonly status?: number;

  constructor(scope: Scope, message: string, status?: number) {
    super(`WB ${scope}: ${message}`);
    this.status = status;
  }
}

function seconds(value: string | null) {
  return value && /^\d+(?:\.\d+)?$/.test(value) ? Number(value) * 1000 : 0;
}

function retryAfter(headers: Headers, now: number) {
  const after = headers.get("Retry-After");
  if (after && !/^\d+$/.test(after)) {
    return Math.max(0, Date.parse(after) - now) || 0;
  }
  return seconds(after);
}

export class WbClient {
  private readonly nextRequest = new Map<Scope, number>();

  private readonly tokens: WbTokens;
  private readonly options: {
    fetch?: typeof fetch;
    sleep?: (milliseconds: number) => Promise<void>;
    now?: () => number;
    timeoutMs?: number;
  };

  constructor(tokens: WbTokens, options: WbClient["options"] = {}) {
    this.tokens = tokens;
    this.options = options;
  }

  private async request<T>(
    scope: Scope,
    parse: (value: unknown) => T,
    request: {
      body?: object;
      query?: URLSearchParams;
      interval: number;
      path?: string;
    },
  ): Promise<T> {
    const token = (this.tokens[scope] || this.tokens.all)?.trim();
    if (!token) throw new WbError(scope, "missing API token");
    const now = this.options.now ?? Date.now;
    const sleep = this.options.sleep ?? delay;
    const send = this.options.fetch ?? fetch;
    const url = new URL(endpoints[scope]);
    if (request.path) url.pathname = request.path;
    if (request.query) url.search = request.query.toString();
    const timeoutMs = this.options.timeoutMs ?? 12_000;
    const maxWait = 60_000;

    for (let attempt = 0; attempt < 3; attempt++) {
      const wait = (this.nextRequest.get(scope) ?? 0) - now();
      if (wait > maxWait)
        throw new WbError(scope, "rate-limit wait exceeds 60 seconds", 429);
      if (wait > 0) await sleep(wait);

      const started = now();
      const signal = AbortSignal.timeout(timeoutMs);
      let response: Response | undefined;
      try {
        response = await send(url, {
          method: request.body ? "POST" : "GET",
          headers: {
            Accept: "application/json",
            Authorization: token,
            ...(request.body ? { "Content-Type": "application/json" } : {}),
          },
          body: request.body ? JSON.stringify(request.body) : undefined,
          redirect: "error",
          signal,
        });
      } catch {
        if (attempt === 2)
          throw new WbError(
            scope,
            signal.aborted ? "request timed out" : "network failure",
          );
      }

      if (response?.ok) {
        const exhausted = response.headers.get("X-Ratelimit-Remaining") === "0";
        this.nextRequest.set(
          scope,
          Math.max(
            started + request.interval,
            exhausted
              ? now() + seconds(response.headers.get("X-Ratelimit-Reset"))
              : 0,
          ),
        );
        try {
          return parse(await response.json());
        } catch {
          if (!signal.aborted)
            throw new WbError(scope, "invalid response format");
          if (attempt === 2) throw new WbError(scope, "response timed out");
        }
      } else if (response) {
        const { status, headers } = response;
        await response.body?.cancel().catch(() => undefined);
        if (status === 401)
          throw new WbError(scope, "invalid or expired API token", status);
        if (status === 403)
          throw new WbError(
            scope,
            "API token has no access to this endpoint",
            status,
          );
        if ((status !== 429 && status < 500) || attempt === 2)
          throw new WbError(scope, `HTTP ${status}`, status);
        const retry = seconds(headers.get("X-Ratelimit-Retry"));
        const reset = seconds(headers.get("X-Ratelimit-Reset"));
        const after = retryAfter(headers, now());
        const backoff = Math.max(
          request.interval,
          500 * 2 ** attempt,
          after,
          retry || reset,
        );
        this.nextRequest.set(scope, now() + backoff);
        continue;
      }

      this.nextRequest.set(
        scope,
        Math.max(
          this.nextRequest.get(scope) ?? 0,
          now() + Math.max(request.interval, 500 * 2 ** attempt),
        ),
      );
    }
    throw new WbError(scope, "retry budget exhausted");
  }

  async listCards(): Promise<Card[]> {
    const limit = 100;
    let cursor: { updatedAt?: string; nmID?: number } = {};
    const cursors = new Set<string>();
    const cards: Card[] = [];
    for (let page = 0; page < maximumPages; page++) {
      const response = await this.request("content", parseCardsPage, {
        interval: 600,
        body: {
          settings: {
            sort: { ascending: true },
            cursor: { limit, ...cursor },
            filter: { withPhoto: -1 },
          },
        },
      });
      if (response.total > limit)
        throw new WbError("content", "oversized card page");
      cards.push(...response.cards);
      if (response.total < limit) {
        unique(cards, (card) => card.nmID);
        return cards;
      }
      const updatedAt = string(response.cursor.updatedAt);
      const nmID = integer(response.cursor.nmID, 1);
      const cursorKey = JSON.stringify([updatedAt, nmID]);
      if (!Number.isFinite(Date.parse(updatedAt)) || cursors.has(cursorKey))
        throw new WbError("content", "invalid or repeated pagination cursor");
      cursors.add(cursorKey);
      cursor = { updatedAt, nmID };
    }
    throw new WbError("content", "pagination limit exceeded");
  }

  // Official Content API trash is positive evidence of deletion; absence from listCards is not.
  async listTrashedIds(): Promise<Set<number>> {
    const limit = 100;
    let cursor: { trashedAt?: string; nmID?: number } = {};
    const cursors = new Set<string>();
    const ids: number[] = [];
    for (let page = 0; page < maximumPages; page++) {
      const response = await this.request(
        "content",
        (value) => {
          const body = object(value);
          if (body.error !== undefined && body.error !== false)
            throw new Error("WB application error");
          const cards = array(body.cards, (value) =>
            integer(object(value).nmID, 1),
          );
          const cursor = object(body.cursor);
          const total = integer(cursor.total);
          if (total !== cards.length) throw new Error("Invalid trash count");
          return { cards, cursor, total };
        },
        {
          path: "/content/v2/get/cards/trash",
          interval: 600,
          body: {
            settings: {
              sort: { ascending: true },
              cursor: { limit, ...cursor },
            },
          },
        },
      );
      if (response.total > limit)
        throw new WbError("content", "oversized trash page");
      ids.push(...response.cards);
      unique(ids, (id) => id);
      if (response.total < limit) return new Set(ids);
      const trashedAt = string(response.cursor.trashedAt);
      const nmID = integer(response.cursor.nmID, 1);
      const key = JSON.stringify([trashedAt, nmID]);
      if (!Number.isFinite(Date.parse(trashedAt)) || cursors.has(key))
        throw new WbError("content", "invalid or repeated trash cursor");
      cursors.add(key);
      cursor = { trashedAt, nmID };
    }
    throw new WbError("content", "trash pagination limit exceeded");
  }

  async listRatings(
    brand: string,
    currentPeriod: { start: string; end: string },
  ) {
    const limit = 1000;
    const rows = await this.offsetPages("analytics", limit, (offset) =>
      this.request("analytics", parseRatings, {
        interval: 20_000,
        body: {
          currentPeriod,
          brandNames: [brand],
          orderBy: { field: "feedbackCount", mode: "desc" },
          limit,
          offset,
        },
      }),
    );
    unique(rows, (item) => item.nmID);
    return new Map(rows.map(({ nmID, rating }) => [nmID, rating]));
  }

  async ratingReport(currentPeriod: { start: string; end: string }) {
    const limit = 1000;
    const items: { nmID: number; rating: number | null }[] = [];
    let aggregate:
      { rating: number | null; totalEvaluations: number } | undefined;
    for (let page = 0; page < maximumPages; page++) {
      const report = await this.request("analytics", parseRatingReport, {
        interval: 20_000,
        body: {
          currentPeriod,
          isNotIncludeNmsWithoutSales: false,
          orderBy: { field: "feedbackCount", mode: "desc" },
          limit,
          offset: page * limit,
        },
      });
      const current = {
        rating: report.rating,
        totalEvaluations: report.totalEvaluations,
      };
      if (aggregate && JSON.stringify(aggregate) !== JSON.stringify(current))
        throw new WbError(
          "analytics",
          "aggregate changed during pagination; retry a fresh sync",
        );
      aggregate = current;
      if (report.items.length > limit)
        throw new WbError("analytics", "oversized rating page");
      items.push(...report.items);
      unique(items, (item) => item.nmID);
      if (report.items.length < limit)
        return {
          ...aggregate,
          ratings: new Map(items.map((item) => [item.nmID, item.rating])),
        };
    }
    throw new WbError("analytics", "pagination limit exceeded");
  }

  async listSellerPrices() {
    const limit = 1000;
    const rows = await this.offsetPages(
      "prices",
      limit,
      (offset) =>
        this.request(
          "prices",
          (body) =>
            array(data(body).listGoods, (value) => {
              const item = object(value);
              return {
                nmID: integer(item.nmID, 1),
                currency: string(item.currencyIsoCode4217),
                sizes: array(item.sizes, (value) => {
                  const size = object(value);
                  return {
                    sizeID: integer(size.sizeID, 1),
                    price: number(size.price),
                    discountedPrice: number(size.discountedPrice),
                  };
                }),
              };
            }),
          {
            interval: 600,
            query: new URLSearchParams({
              limit: String(limit),
              offset: String(offset),
            }),
          },
        ),
      true,
    );
    unique(rows, (item) => item.nmID);
    return rows;
  }

  // Optional diagnostic. Raw review text and customer data never leave the parser.
  async getArchivedRatings(nmID: number, take = 100) {
    integer(nmID, 1);
    integer(take, 1, 5000);
    const rows = await this.offsetPages("feedbacks", take, (skip) =>
      this.request(
        "feedbacks",
        (body) =>
          array(data(body).feedbacks, (value) => {
            const item = object(value);
            const article = integer(object(item.productDetails).nmId, 1);
            if (article !== nmID) throw new Error("Feedback article mismatch");
            const id = string(item.id);
            if (!id) throw new Error("Empty feedback identifier");
            return { id, rating: integer(item.productValuation, 1, 5) };
          }),
        {
          interval: 334,
          query: new URLSearchParams({
            nmId: String(nmID),
            take: String(take),
            skip: String(skip),
            order: "dateAsc",
          }),
        },
      ),
    );
    unique(rows, (row) => row.id);
    return rows.map(({ rating }) => rating);
  }

  private async offsetPages<T>(
    scope: Scope,
    limit: number,
    getPage: (offset: number) => Promise<T[]>,
    untilEmpty = false,
  ) {
    const rows: T[] = [];
    for (let page = 0; page < maximumPages; page++) {
      const items = await getPage(page * limit);
      if (items.length > limit) throw new WbError(scope, "oversized page");
      rows.push(...items);
      if (items.length === 0 || (!untilEmpty && items.length < limit))
        return rows;
    }
    throw new WbError(scope, "pagination limit exceeded");
  }
}
