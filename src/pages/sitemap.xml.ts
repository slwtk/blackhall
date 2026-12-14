import type { APIRoute } from "astro";
import { collections } from "../data/collections";
import { products, review } from "../data/products";

export const GET: APIRoute = ({ site }) => {
  const routes = review
    ? []
    : [
        "/",
        "/catalog/",
        "/adult/",
        "/partners/",
        "/about/",
        "/stores/",
        "/brands/",
        ...collections.map((page) => page.path),
        ...products.map(({ id }) => `/products/${id}/`),
      ];
  const entries = routes.map(
    (path) => `<url><loc>${new URL(path, site)}</loc></url>`,
  );
  return new Response(
    `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${entries.join("\n")}\n</urlset>\n`,
    { headers: { "Content-Type": "application/xml; charset=utf-8" } },
  );
};
