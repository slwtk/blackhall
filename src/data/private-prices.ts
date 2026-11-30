import { date, keys, type SellerPrice } from "./snapshot.ts";
import { integer, number, object } from "../../scripts/wb/schema.ts";

// Kept outside the snapshot; this module is used only during a local opt-in build.
export function parsePrivatePrices(value: unknown): Map<number, SellerPrice> {
  return new Map(
    Object.entries(object(value)).map(([id, value]) => {
      const price = object(value);
      keys(price, ["amount", "currency", "observedAt"]);
      if (price.currency !== "RUB")
        throw new Error("Unsupported seller currency");
      return [
        integer(Number(id), 1),
        {
          amount: number(price.amount, 0.01),
          currency: "RUB",
          observedAt: date(price.observedAt),
        },
      ];
    }),
  );
}
