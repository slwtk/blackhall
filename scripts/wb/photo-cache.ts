import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";
import { mkdir, readFile, readdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { object, string } from "./schema.ts";

// AES-GCM keeps unreviewed imagery and CDN validators out of public Actions artifacts.
function key(input: string | undefined) {
  if (!input || !/^[a-f0-9]{64}$/i.test(input))
    throw new Error(
      "WB_PHOTO_CACHE_KEY must be 32 random bytes encoded as hex",
    );
  return Buffer.from(input, "hex");
}
export function seal(input: Buffer, secret: string | undefined) {
  const nonce = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key(secret), nonce);
  const encrypted = Buffer.concat([cipher.update(input), cipher.final()]);
  return Buffer.concat([
    Buffer.from("BHPC1"),
    nonce,
    cipher.getAuthTag(),
    encrypted,
  ]);
}
export function unseal(input: Buffer, secret: string | undefined) {
  if (input.subarray(0, 5).toString() !== "BHPC1")
    throw new Error("Unsupported photo cache");
  const cipher = createDecipheriv(
    "aes-256-gcm",
    key(secret),
    input.subarray(5, 17),
  );
  cipher.setAuthTag(input.subarray(17, 33));
  return Buffer.concat([cipher.update(input.subarray(33)), cipher.final()]);
}
export async function savePhotoCache(
  directory: string,
  target: string,
  secret: string | undefined,
) {
  const files: Record<string, string> = {};
  for (const entry of await readdir(directory, { recursive: true }).catch(
    () => [],
  )) {
    if (
      !/^[1-9]\d*\/(?:[a-f0-9]{20}|[a-f0-9]{64})\.webp(?:\.json)?$/.test(entry)
    )
      continue;
    files[entry] = (await readFile(join(directory, entry))).toString("base64");
  }
  await writeFile(target, seal(Buffer.from(JSON.stringify(files)), secret), {
    mode: 0o600,
  });
}
export async function restorePhotoCache(
  source: string,
  directory: string,
  secret: string | undefined,
) {
  const files = object(
    JSON.parse(unseal(await readFile(source), secret).toString()),
  );
  for (const [name, value] of Object.entries(files)) {
    if (
      !/^[1-9]\d*\/(?:[a-f0-9]{20}|[a-f0-9]{64})\.webp(?:\.json)?$/.test(name)
    )
      throw new Error("Invalid photo cache path");
    await mkdir(join(directory, name.split("/")[0]), { recursive: true });
    await writeFile(
      join(directory, name),
      Buffer.from(string(value), "base64"),
      { mode: 0o600 },
    );
  }
}
