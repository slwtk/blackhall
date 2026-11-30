import { restorePhotoCache } from "./photo-cache.ts";
if (!process.argv[2])
  throw new Error("Usage: npm run photos:restore -- <photo-cache.enc>");
await restorePhotoCache(
  process.argv[2],
  "output/wb-photos",
  process.env.WB_PHOTO_CACHE_KEY,
);
console.log(
  "Restored the private photo cache to output/wb-photos. Eligible photos are published by sync automatically.",
);
