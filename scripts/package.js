// Zips each build into artifacts/.
import { spawnSync } from "node:child_process";
import path from "node:path";
import { BROWSERS, manifestFor } from "./manifest.js";

const root = path.resolve(import.meta.dirname, "..");
const webExt = path.join(root, "node_modules", "web-ext", "bin", "web-ext.js");
for (const browser of BROWSERS) {
  const name = `plekt-companion-${browser}-${manifestFor(browser).version}.zip`;
  const { status } = spawnSync(process.execPath, [webExt, "build", "--source-dir", `dist/${browser}`, "--artifacts-dir", "artifacts", "--filename", name, "--overwrite-dest"], { cwd: root, stdio: "inherit" });
  if (status !== 0) process.exit(status ?? 1);
}
