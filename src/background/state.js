// What is kept in storage.local. Never storage.sync, which would upload the token to the browser's maker.
//   settings               address, token, interval, for each service its site and pinned profile, and
//                          which version of the warning the user accepted for it
//   run|service            how the last sync went, and when the timer may try again
//   review                 how many items wait for review in Plekt, from all services together
//   scope|address|service|profile
//                          queue and checkpoints. The address names the Plekt user, so changing the
//                          address, user, service or profile never sends an old queue somewhere else.
import { SERVICES, SERVICE_IDS } from "../lib/services.js";

export const INTERVALS = [60, 180, 360, 1440];
const serviceDefaults = Object.fromEntries(SERVICE_IDS.map((id) => [id, { on: false, profile: null, site: SERVICES[id].sites[0] }]));
export const DEFAULT_SETTINGS = { base: "", token: "", interval: 180, accepted: {}, ...serviceDefaults };

export const scopeKey = (base, service, profileId) => `scope|${base}|${service}|${profileId}`;

export const newScope = (historyId) => ({
  historyId,
  importId: null, // set while this browser runs the first sync
  queue: [], // read, not yet accepted by Plekt: { historyId, importId, item }
  pass: null, // where reading has got to: { cursor, until, newest }
  newestSeen: 0, // everything older than this is stored
  sent: {}, // what was last sent for recent plays, so that only changes are sent again
  gaps: [], // broken entries that were stepped past: { at, to, triedAt }
  failures: {}, // titles whose progress request keeps failing
  totals: { accepted: 0, below_threshold: 0, duplicate: 0, ignored: 0, rejected: 0, unreadable: 0 },
  rejectedReasons: {},
  firstSync: null,
  lastSyncAt: 0,
});

export function createState(area) {
  return {
    async settings() {
      const { settings } = await area.get("settings");
      const services = SERVICE_IDS.map((id) => [id, { ...DEFAULT_SETTINGS[id], ...settings?.[id] }]);
      return { ...DEFAULT_SETTINGS, ...settings, ...Object.fromEntries(services) };
    },
    saveSettings: (settings) => area.set({ settings }),
    run: async (service) => (await area.get(`run|${service}`))[`run|${service}`] ?? {},
    saveRun: (service, run) => area.set({ [`run|${service}`]: run }),
    review: async () => (await area.get("review")).review ?? 0,
    saveReview: (review) => area.set({ review }),
    scope: async (key) => (await area.get(key))[key] ?? null,
    saveScope: (key, scope) => area.set({ [key]: scope }),
    clear: () => area.clear(),
  };
}
