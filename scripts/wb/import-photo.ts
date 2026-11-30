import { downloadPhoto, photoUrl } from "./photos.ts";
import { integer, photoSizes } from "./schema.ts";

try {
  const [article, input] = process.argv.slice(2);
  if (!article || !input)
    throw new Error("Usage: npm run photos:wb -- <nmID> <WB CDN URL>");
  const nmID = integer(Number(article), 1);
  const url = photoUrl(input, nmID);
  const sources = Object.fromEntries(
    photoSizes.map((size) => [
      size,
      new URL(
        url.pathname.replace(/\/images\/[^/]+\//, `/images/${size}/`),
        url,
      ).href,
    ]),
  );
  console.log(await downloadPhoto(nmID, sources, "output/wb-photos"));
} catch (error) {
  console.error(
    error instanceof Error ? error.message : "Photo import failed.",
  );
  process.exitCode = 1;
}
