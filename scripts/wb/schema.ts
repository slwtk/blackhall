export function object(value: unknown): Record<string, unknown> {
  if (value === null || typeof value !== "object" || Array.isArray(value))
    throw new Error("Expected an object");
  return value as Record<string, unknown>;
}

export function array<T>(value: unknown, parse: (value: unknown) => T): T[] {
  if (!Array.isArray(value)) throw new Error("Expected an array");
  return value.map(parse);
}

export function string(value: unknown): string {
  if (typeof value !== "string") throw new Error("Expected text");
  return value;
}

export function number(value: unknown, min = 0, max = Infinity): number {
  if (
    typeof value !== "number" ||
    !Number.isFinite(value) ||
    value < min ||
    value > max
  )
    throw new Error("Invalid number");
  return value;
}

export function integer(
  value: unknown,
  min = 0,
  max = Number.MAX_SAFE_INTEGER,
): number {
  const result = number(value, min, max);
  if (!Number.isSafeInteger(result)) throw new Error("Expected an integer");
  return result;
}

export function data(value: unknown) {
  const body = object(value);
  if (body.error !== undefined && body.error !== false)
    throw new Error("WB reported an application error");
  return object(body.data);
}

export function unique<T>(
  values: Iterable<T>,
  key: (value: T) => string | number,
) {
  const seen = new Set<string | number>();
  for (const value of values) {
    const id = key(value);
    if (seen.has(id)) throw new Error("WB returned a duplicate identifier");
    seen.add(id);
  }
  return seen;
}

export const photoSizes = ["big", "c516x688", "hq", "c246x328"] as const;
// Keep all public WB sizes in source data; download preference stays unchanged.
export const photoFields = [...photoSizes, "square", "tm"] as const;
export type PhotoSources = Partial<
  Record<(typeof photoFields)[number], string>
>;

function parsePhoto(value: unknown): PhotoSources {
  const input = object(value);
  return Object.fromEntries(
    photoFields
      .filter((size) => input[size] !== undefined)
      .map((size) => [size, string(input[size])]),
  );
}

export function parseCard(value: unknown) {
  const item = object(value);
  if (!string(item.title).trim() || !string(item.subjectName).trim())
    throw new Error("Empty required card text");
  return {
    nmID: integer(item.nmID, 1),
    imtID: integer(item.imtID, 1),
    brand: string(item.brand),
    subjectName: string(item.subjectName),
    title: string(item.title),
    description: string(item.description ?? ""),
    characteristics: array(item.characteristics ?? [], (entry) => {
      const field = object(entry);
      return {
        ...(field.id === undefined ? {} : { id: integer(field.id, 1) }),
        name: string(field.name),
        value:
          typeof field.value === "number"
            ? number(field.value, -Infinity)
            : array(field.value, string),
      };
    }),
    photos: array(item.photos ?? [], parsePhoto),
  };
}

export type Card = ReturnType<typeof parseCard>;

export function parseCardsPage(value: unknown) {
  const body = object(value);
  if (body.error !== undefined && body.error !== false)
    throw new Error("WB application error");
  const cards = array(body.cards, parseCard);
  const cursor = object(body.cursor);
  const total = integer(cursor.total);
  if (total !== cards.length)
    throw new Error("WB card count does not match the page");
  return { cards, cursor, total };
}

export function parseRatings(value: unknown) {
  return array(data(value).items, (value) => {
    const item = object(value);
    const metric = item.feedbackRating;
    if (metric === undefined) throw new Error("Missing feedback rating");
    return {
      nmID: integer(item.nmId, 1),
      rating:
        metric == null ? null : number(object(metric).current, 0, 5) || null,
    };
  });
}

export function parseRatingReport(value: unknown) {
  const body = data(value);
  return {
    items: parseRatings(value),
    rating: number(object(body.sellerRating).current, 0, 5) || null,
    // The official schema calls total «Всего оценок». current is only the period increase.
    totalEvaluations: integer(object(body.feedbackIncrease).total),
  };
}
