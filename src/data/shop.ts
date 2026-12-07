// Public Wildberries storefront used by this single-seller installation.
export const sellerId = 4274032;
export const shopUrl = `https://www.wildberries.ru/seller/${sellerId}`;

export function productUrl(id: number) {
  return `https://www.wildberries.ru/catalog/${id}/detail.aspx`;
}
