import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { build } from "../scripts/build.js";
import { BROWSERS, manifestFor } from "../scripts/manifest.js";

const outDir = fs.mkdtempSync(path.join(os.tmpdir(), "plekt-companion-build-"));
test.after(() => fs.rmSync(outDir, { recursive: true, force: true }));
build(outDir);
const { version } = JSON.parse(fs.readFileSync(new URL("../package.json", import.meta.url), "utf8"));

function filesNamed(value) {
  if (typeof value === "string") return /^[a-z-]+\/[\w./-]+\.(?:js|html|png)$/.test(value) ? [value] : [];
  return value && typeof value === "object" ? Object.values(value).flatMap(filesNamed) : [];
}

for (const browser of BROWSERS) {
  test(`${browser}: every file the manifest names is in the build`, () => {
    const manifest = JSON.parse(fs.readFileSync(path.join(outDir, browser, "manifest.json"), "utf8"));
    assert.equal(manifest.version, version);
    const files = filesNamed(manifest);
    assert.ok(files.length >= 8);
    for (const file of files) assert.ok(fs.existsSync(path.join(outDir, browser, file)), file);
  });

  test(`${browser}: asks for no permissions and allows a plain HTTP server on a home network`, () => {
    const manifest = manifestFor(browser);
    for (const key of ["permissions", "optional_permissions", "host_permissions", "optional_host_permissions", "content_scripts"]) assert.equal(manifest[key], undefined, key);
    const policy = manifest.content_security_policy.extension_pages;
    assert.match(policy, /connect-src https: http:/);
    assert.doesNotMatch(policy, /upgrade-insecure-requests|unsafe/);
  });
}

test("each browser gets the background form it supports", () => {
  assert.deepEqual(manifestFor("chrome").background, { service_worker: "background/worker.js", type: "module" });
  assert.deepEqual(manifestFor("firefox").background, { scripts: ["background/worker.js"], type: "module" });
  assert.equal(manifestFor("chrome").browser_specific_settings, undefined);
  assert.throws(() => manifestFor("safari"), /Unknown browser/);
});
