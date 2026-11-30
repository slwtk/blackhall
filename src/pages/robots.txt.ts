import type { APIRoute } from "astro";
import { review } from "../data/products";

export const GET: APIRoute = ({ site }) =>
  new Response(
    `User-agent: *\nAllow: /\n${review ? "" : `Sitemap: ${new URL("/sitemap.xml", site)}\n`}`,
    { headers: { "Content-Type": "text/plain; charset=utf-8" } },
  );
