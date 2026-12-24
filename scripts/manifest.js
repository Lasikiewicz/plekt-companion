// The manifest for each browser. Chrome and Firefox share everything except how
// the background worker is declared and Firefox's own settings.
import fs from "node:fs";

export const BROWSERS = ["chrome", "firefox"];
const { version } = JSON.parse(fs.readFileSync(new URL("../package.json", import.meta.url), "utf8"));
const ICON_SIZES = [16, 32, 48, 96, 128];
const WORKER = "background/worker.js";

export function manifestFor(browser) {
  if (!BROWSERS.includes(browser)) throw new Error(`Unknown browser: ${browser}`);
  const icons = Object.fromEntries(ICON_SIZES.map((size) => [size, `icons/icon-${size}.png`]));
  const shared = {
    manifest_version: 3,
    name: "Plekt Companion",
    short_name: "Companion",
    version,
    description: "Connects this browser to your own Plekt server.",
    homepage_url: "https://github.com/Lasikiewicz/plekt-companion",
    icons,
    action: { default_title: "Plekt Companion", default_popup: "popup/popup.html", default_icon: icons },
    options_ui: { page: "options/options.html", open_in_tab: true },
    // Firefox's default policy rewrites http:// to https://, which breaks a Plekt
    // server on a home network. This policy leaves that out, in both browsers.
    content_security_policy: { extension_pages: "default-src 'self'; connect-src https: http:; object-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'" },
  };
  if (browser === "chrome") return { ...shared, minimum_chrome_version: "120", background: { service_worker: WORKER, type: "module" } };
  return {
    ...shared,
    background: { scripts: [WORKER], type: "module" },
    browser_specific_settings: {
      gecko: { id: "plekt-companion@plekt.net", strict_min_version: "142.0", data_collection_permissions: { required: ["none"] } },
    },
  };
}
