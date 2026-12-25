import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { build } from "../scripts/build.js";
import { BROWSERS, manifestFor } from "../scripts/manifest.js";
import { SERVICE_IDS } from "../src/lib/services.js";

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

  test(`${browser}: asks for no address up front and allows a plain HTTP server on a home network`, () => {
    const manifest = manifestFor(browser);
    assert.deepEqual(manifest.permissions, ["alarms", "storage", "webRequest"]);
    for (const key of ["host_permissions", "content_scripts", "externally_connectable", "web_accessible_resources"]) assert.equal(manifest[key], undefined, key);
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

test("Firefox keeps its add-on id and says what is sent", () => {
  const { gecko } = manifestFor("firefox").browser_specific_settings;
  assert.equal(gecko.id, "plekt-companion@plekt.net");
  assert.deepEqual(gecko.data_collection_permissions, { required: ["authenticationInfo", "websiteContent"] });
});

test("every id and part the page scripts look up exists in their page", () => {
  const read = (file) => fs.readFileSync(new URL(`../src/${file}`, import.meta.url), "utf8");
  const named = (html, attribute) => new Set([...html.matchAll(new RegExp(` ${attribute}="(\\w+)"`, "g"))].map((match) => match[1]));
  for (const [page, files] of [["options", ["options/options.js", "options/service.js", "lib/page.js"]], ["popup", ["popup/popup.js", "lib/page.js"]]]) {
    const ids = named(read(`${page}/${page}.html`), "id");
    for (const file of files) {
      for (const [, id] of read(file).matchAll(/(?:byId|setText|send)\((?:event\.currentTarget, |button, |byId\("\w+"\), )?"(\w+)"/g)) assert.ok(ids.has(id), `${file}: ${id}`);
    }
  }
  const parts = named(read("options/options.html"), "data-part");
  const script = read("options/service.js");
  const used = [...script.matchAll(/parts\.(\w+)|(?:click|show)\("(\w+)"/g)].map((match) => match[1] ?? match[2]);
  assert.ok(used.length > 30);
  for (const part of used) assert.ok(parts.has(part), part);
});

test("every service has its icon", () => {
  for (const service of SERVICE_IDS) assert.ok(fs.existsSync(new URL(`../src/icons/${service}.svg`, import.meta.url)), service);
});
