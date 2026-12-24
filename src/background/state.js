// What is kept in storage.local. Never storage.sync, which would upload the token to the browser's maker.
//   settings               address, token, interval and the pinned profile
//   run                    how the last sync went, and when the timer may try again
//   scope|address|service|profile
//                          queue and checkpoints. The address names the Plekt user, so changing the
//                          address, user, service or profile never sends an old queue somewhere else.
export const INTERVALS = [60, 180, 360, 1440];
export const DEFAULT_SETTINGS = { base: "", token: "", interval: 180, netflix: { on: false, profile: null } };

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
  waitingForReview: 0,
  lastSyncAt: 0,
});

export function createState(area) {
  return {
    async settings() {
      const { settings } = await area.get("settings");
      return { ...DEFAULT_SETTINGS, ...settings, netflix: { ...DEFAULT_SETTINGS.netflix, ...settings?.netflix } };
    },
    saveSettings: (settings) => area.set({ settings }),
    run: async () => (await area.get("run")).run ?? {},
    saveRun: (run) => area.set({ run }),
    scope: async (key) => (await area.get(key))[key] ?? null,
    saveScope: (key, scope) => area.set({ [key]: scope }),
    clear: () => area.clear(),
  };
}
