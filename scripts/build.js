// Copies src/ into dist/<browser>/ and writes that browser's manifest.
// There is no bundler: what is in src/ is what the browser runs.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { BROWSERS, manifestFor } from "./manifest.js";

const root = path.resolve(import.meta.dirname, "..");

export function build(outDir = path.join(root, "dist")) {
  for (const browser of BROWSERS) {
    const target = path.join(outDir, browser);
    fs.rmSync(target, { recursive: true, force: true });
    fs.cpSync(path.join(root, "src"), target, { recursive: true });
    fs.writeFileSync(path.join(target, "manifest.json"), `${JSON.stringify(manifestFor(browser), null, 2)}\n`);
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  build();
  console.log(`Built ${BROWSERS.map((browser) => `dist/${browser}`).join(" and ")}`);
}
