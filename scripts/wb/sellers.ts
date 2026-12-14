import { z } from "zod";

const seller = z.strictObject({
  sellerId: z.int().positive().optional(),
  sid: z.uuid().toLowerCase(),
  tokenEnv: z.string().regex(/^[A-Z_][A-Z0-9_]*$/),
});
export type Seller = z.infer<typeof seller>;

export const sellerList = z
  .array(seller)
  .min(1)
  .refine(
    (sellers) =>
      (["sid", "tokenEnv"] as const).every(
        (key) =>
          new Set(sellers.map((entry) => entry[key])).size === sellers.length,
      ) &&
      new Set(sellers.flatMap((entry) => entry.sellerId ?? [])).size ===
        sellers.filter((entry) => entry.sellerId !== undefined).length,
    "Each seller must have a distinct profile, token variable and configured storefront ID.",
  );

export function configuredSellers(env = process.env): Seller[] {
  try {
    const profiles = sellerList.parse(JSON.parse(env.WB_SELLERS ?? ""));
    if (
      profiles.every(({ tokenEnv }) => /^WB_[A-Z0-9_]+_TOKEN$/.test(tokenEnv))
    )
      return profiles;
  } catch {
    // Never echo JSON excerpts or untrusted configuration values.
  }
  throw new Error(
    "Invalid WB_SELLERS. Check UUIDs, optional numeric sellerId and unique WB_*_TOKEN names.",
  );
}
