import { z } from "zod";

const seller = z.object({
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
  function required(key: string) {
    const value = env[key]?.trim();
    if (!value) throw new Error(`Set ${key} for synchronization.`);
    return value;
  }
  return [
    {
      sellerId: 4274032,
      sid: required("WB_BABY_HALL_SID"),
      tokenEnv: "WB_BABY_HALL_TOKEN",
    },
    {
      sellerId: env.WB_FIRE_DESIRE_SELLER_ID
        ? Number(env.WB_FIRE_DESIRE_SELLER_ID)
        : undefined,
      sid: required("WB_FIRE_DESIRE_SID"),
      tokenEnv: "WB_FIRE_DESIRE_TOKEN",
    },
    {
      sid: required("WB_MARUSKINA_SID"),
      tokenEnv: "WB_MARUSKINA_TOKEN",
    },
  ];
}
