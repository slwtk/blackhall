import { z } from "zod";

export const publicId = z.int().positive();
export const photoUrl = z
  .string()
  .regex(
    /^https:\/\/basket-\d+\.(?:wbbasket\.ru|wb\.ru)\/[\w./-]+\.(?:webp|jpe?g|png)$/,
    "Expected a public Wildberries image URL",
  );

const product = z.strictObject({
  id: publicId,
  sellerId: publicId,
  brand: z.string(),
  category: z.string().regex(/\S/),
  title: z.string().regex(/\S/),
  description: z.string(),
  characteristics: z.array(
    z.strictObject({
      name: z.string(),
      values: z.array(z.union([z.string(), z.number()])),
    }),
  ),
  photos: z.array(
    z.strictObject({ url: photoUrl, thumbnailUrl: photoUrl.optional() }),
  ),
});

export const catalogSchema = z.strictObject({
  products: z
    .array(product)
    .refine(
      (products) =>
        new Set(products.map(({ id }) => id)).size === products.length,
      "Duplicate product ID",
    ),
});

export type Product = z.infer<typeof product>;
