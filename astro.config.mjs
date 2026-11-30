import { defineConfig } from "astro/config";
import tailwindcss from "@tailwindcss/vite";

export default defineConfig({
  output: "static",
  site: "https://black-hall.ru",
  devToolbar: { enabled: false },
  vite: { plugins: [tailwindcss()] },
});
