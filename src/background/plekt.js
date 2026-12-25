// The three calls Companion makes to Plekt. The contract is docs/companion.md in the Plekt repository.
import { Problem } from "../lib/problems.js";

export const CONTRACT = 1;
export const MAX_ITEMS = 50;
const TIMEOUT_MS = 30_000;

const CODES = {
  COMPANION_TOKEN_INVALID: "plekt_token",
  TENANT_NOT_FOUND: "plekt_user",
  DEMO_DISABLED: "plekt_demo",
  CLAIM_REQUIRED: "plekt_unclaimed",
  RESTORE_ACTIVE: "plekt_restore",
  UPGRADE_IN_PROGRESS: "plekt_upgrade",
  RATE_LIMITED: "plekt_busy",
  COMPANION_FIRST_SYNC_REQUIRED: "first_sync_choice",
  COMPANION_IMPORT_ACTIVE: "import_active",
  COMPANION_IMPORT_REPLACED: "import_replaced",
};

/** The stored history was replaced: everything read for the old one must go. Handled inside the sync. */
export class HistoryChanged extends Error {}
/** The upload must be sent in smaller pieces. Handled inside the sync. */
export class TooLarge extends Error {}

function refusal(response, body) {
  if (body?.code === "COMPANION_HISTORY_CHANGED") return new HistoryChanged();
  if (response.status === 413 || body?.code === "COMPANION_TOO_LARGE") return new TooLarge();
  if (body?.code === "COMPANION_CONTRACT_UNSUPPORTED") return new Problem(body.contract < CONTRACT ? "update_plekt" : "update_companion");
  const detail = `${response.status} ${/^[A-Z_]{1,60}$/.test(body?.code) ? body.code : ""}`.trim();
  const retryAfterMs = Math.min(Number(response.headers.get("retry-after")) || 0, 3600) * 1000;
  if (CODES[body?.code]) return new Problem(CODES[body.code], { detail, retryAfterMs });
  if (response.status === 429) return new Problem("plekt_busy", { detail, retryAfterMs });
  if (response.status >= 500) return new Problem("plekt_error", { detail, retryAfterMs });
  // An answer with one of Plekt's own error codes comes from Plekt. Anything else is a proxy or another site.
  return new Problem(body?.code ? "unexpected" : "not_plekt", { detail });
}

/** target is { base, token }. Cookies are never sent and redirects are refused. */
export async function callPlekt(fetch, target, path, body) {
  let response;
  try {
    response = await fetch(`${target.base}/api/companion/${path}`, {
      method: body ? "POST" : "GET",
      headers: { Authorization: `Bearer ${target.token}`, Accept: "application/json", ...(body ? { "Content-Type": "application/json" } : {}) },
      body: body ? JSON.stringify(body) : undefined,
      credentials: "omit",
      redirect: "error",
      cache: "no-store",
      referrerPolicy: "no-referrer",
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
  } catch {
    throw new Problem("plekt_unreachable");
  }
  const answer = await response.json().catch(() => null);
  if (!response.ok) throw refusal(response, answer);
  if (answer?.ok !== true) throw new Problem("not_plekt", { detail: String(response.status) });
  return answer;
}

/**
 * What Plekt is told about this browser: the version and browser, shown in its settings, and the time zone,
 * which places a play on the right day. In Firefox this is the user's choice. Without it Plekt
 * uses its own time zone. The check for an outdated version does not need it: readStatus() makes that here.
 */
export async function clientDetails(permissions, version, browser) {
  if (browser === "firefox" && !(await permissions.contains({ data_collection: ["technicalAndInteraction"] }))) return {};
  return { version, browser, timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone };
}

const versionParts = (version) => String(version).split(".").map((part) => Number.parseInt(part, 10) || 0);

export function isOlderVersion(version, minimum) {
  const [have, need] = [versionParts(version), versionParts(minimum)];
  for (let index = 0; index < 3; index += 1) {
    if ((have[index] || 0) !== (need[index] || 0)) return (have[index] || 0) < (need[index] || 0);
  }
  return false;
}

export async function readStatus(fetch, target, version) {
  const status = await callPlekt(fetch, target, "status");
  if (typeof status.historyId !== "string" || !Array.isArray(status.firstSyncs)) throw new Problem("not_plekt", { detail: "status shape" });
  if (status.contract !== CONTRACT) throw new Problem(status.contract < CONTRACT ? "update_plekt" : "update_companion");
  if (isOlderVersion(version, status.minimumExtensionVersion)) throw new Problem("update_companion");
  return status;
}
