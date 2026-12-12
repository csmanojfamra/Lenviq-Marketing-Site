/**
 * Write the IndexNow key file into `public/`, so the export serves it at the site root.
 *
 * IndexNow proves that whoever submits a URL controls the site by asking for a text file, named
 * after the key and containing it, at the root of the host. `public/` is generated and gitignored
 * here, so the key lives in `indexnow.json` — committed, and not a secret: the protocol publishes
 * it at a public URL by design — and this copies it into place on every build.
 */
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { join } from "node:path";

const { key } = JSON.parse(readFileSync(join(process.cwd(), "indexnow.json"), "utf8"));
if (!/^[a-f0-9]{8,128}$/.test(key)) throw new Error("indexnow.json: the key must be 8-128 hexadecimal characters");
mkdirSync(join(process.cwd(), "public"), { recursive: true });
writeFileSync(join(process.cwd(), "public", `${key}.txt`), key);
console.log(`[indexnow] key file public/${key}.txt`);
