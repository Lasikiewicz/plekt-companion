// Packs each build into artifacts/ and prints the checksums. The same source always gives the same files.
//   chrome   what people download, unpack and load. Everything is in one folder.
//   firefox  what is uploaded to Mozilla for signing. Mozilla gives back the .xpi that people install.
import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { manifestFor } from "./manifest.js";
import { zipFolder } from "./zip.js";

const root = path.resolve(import.meta.dirname, "..");
const outDir = path.join(root, "artifacts");
const PACKAGES = [["chrome", "plekt-companion-chrome", ""], ["firefox", "", "-unsigned"]];

fs.mkdirSync(outDir, { recursive: true });
for (const [browser, folder, suffix] of PACKAGES) {
  const name = `plekt-companion-${browser}-${manifestFor(browser).version}${suffix}.zip`;
  const zip = zipFolder(path.join(root, "dist", browser), folder);
  fs.writeFileSync(path.join(outDir, name), zip);
  console.log(`${createHash("sha256").update(zip).digest("hex")}  artifacts/${name}`);
}
