import { test as base } from "@playwright/test";
import { photoUrl } from "../src/data/catalog";

export { expect } from "@playwright/test";

// Keep the original URL, lazy loading and browser decoding, without contacting WB.
export const test = base.extend({
  context: async ({ context }, use) => {
    await context.route(
      (url) => photoUrl.safeParse(url.href).success,
      (route) =>
        route.fulfill({
          contentType: "image/svg+xml",
          body: '<svg xmlns="http://www.w3.org/2000/svg" width="900" height="1200"><rect width="100%" height="100%" fill="#ddd"/></svg>',
        }),
    );
    await use(context);
  },
});
