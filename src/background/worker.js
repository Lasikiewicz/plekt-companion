// The background worker: the only part that talks to Plekt and Netflix. Browsers stop it at any
// time, so nothing is kept in memory alone.
import { NETFLIX_PATTERN, createNetflix } from "./netflix.js";
import { readStatus } from "./plekt.js";
import { DEFAULT_SETTINGS, INTERVALS, createState, scopeKey } from "./state.js";
import { createSync } from "./sync.js";
import { watchSwitches } from "./switches.js";
import { parseAddress } from "../lib/address.js";
import { summary } from "../lib/summary.js";
import { PROBLEMS, Problem } from "../lib/problems.js";

const api = globalThis.browser ?? globalThis.chrome;
const ownOrigin = new URL(api.runtime.getURL("")).origin;
const { version } = api.runtime.getManifest();
const browserName = ownOrigin.startsWith("moz-") ? "firefox" : "chrome";
const TIMER = "sync";
const RESUME = "resume"; // set while a sync runs, so one that was cut off carries on
const RETRY = "retry";

let stopped = new AbortController();
const requests = { stop: () => stopped.abort(), start: () => { stopped = new AbortController(); } };
const doFetch = (url, init) => fetch(url, { ...init, signal: AbortSignal.any([init.signal, stopped.signal]) });
// Ends early when the sync is stopped, so the user does not wait for it.
const sleep = (ms) => new Promise((resolve) => {
  if (stopped.signal.aborted) { resolve(); return; }
  setTimeout(resolve, ms);
  stopped.signal.addEventListener("abort", resolve, { once: true });
});
const now = () => Date.now();
const hasPermission = (pattern) => api.permissions.contains({ origins: [pattern] });
const client = () => ({ version, browser: browserName, timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone });

const state = createState(api.storage.local);
// Chrome only: keeps the token away from content scripts, should there ever be any.
api.storage.local.setAccessLevel?.({ accessLevel: "TRUSTED_CONTEXTS" })?.catch(() => {});

const netflix = createNetflix({ fetch: doFetch, sleep, now, watchSwitches: () => watchSwitches(api.webRequest, ownOrigin) });
const notifyPages = () => { api.runtime.sendMessage({ type: "changed" }).catch(() => {}); };
const engine = createSync({ state, fetch: doFetch, hasPermission, netflix, now, client, requests, onChange: notifyPages });

async function markIcon() {
  const { problem } = await state.run();
  const attention = Boolean(problem && PROBLEMS[problem.code]?.attention);
  await api.action.setBadgeText({ text: attention ? "!" : "" });
  await api.action.setBadgeBackgroundColor({ color: "#b3261e" });
}

/** Runs a sync and keeps the worker awake until it ends. */
async function whileAwake(work) {
  await api.alarms.create(RESUME, { periodInMinutes: 1 });
  const awake = setInterval(() => { api.runtime.getPlatformInfo(); }, 20_000);
  try {
    return await work();
  } finally {
    clearInterval(awake);
    if (!engine.isRunning()) {
      await api.alarms.clear(RESUME);
      const { nextAt } = await state.run();
      if (nextAt) await api.alarms.create(RETRY, { when: nextAt });
      else await api.alarms.clear(RETRY);
      await markIcon();
      notifyPages();
    }
  }
}

const sync = (alone = false) => whileAwake(() => engine.sync({ alone }));

async function setTimer() {
  const { interval } = await state.settings();
  const current = await api.alarms.get(TIMER);
  if (current?.periodInMinutes !== interval) await api.alarms.create(TIMER, { delayInMinutes: Math.min(interval, 1), periodInMinutes: interval });
}

/** Saves new settings, stops a sync that still uses the old ones, and forgets the old problem. */
async function changeSettings(change) {
  await state.saveSettings({ ...(await state.settings()), ...change });
  await engine.cancel();
  await state.saveRun({});
  await setTimer();
  await markIcon();
}

async function view() {
  const settings = await state.settings();
  const { profile, on } = settings.netflix;
  const connected = Boolean(settings.base && settings.token);
  const scope = connected && profile ? await state.scope(scopeKey(settings.base, "netflix", profile.id)) : null;
  const run = await state.run();
  return {
    version,
    connected,
    base: settings.base,
    interval: settings.interval,
    intervals: INTERVALS,
    running: engine.isRunning(),
    problem: run.problem ?? null,
    nextAt: run.nextAt ?? null,
    netflix: {
      on,
      profileName: profile ? profile.name || "Unnamed profile" : "",
      firstSync: scope?.firstSync ?? null,
      importing: Boolean(scope?.importId),
      read: scope?.pass?.read ?? 0,
      queued: scope?.queue.length ?? 0,
      gaps: scope?.gaps.map((gap) => gap.at) ?? [],
      totals: scope?.totals ?? null,
      waitingForReview: scope?.waitingForReview ?? 0,
      lastSyncAt: scope?.lastSyncAt ?? 0,
    },
  };
}

const actions = {
  view,
  async connect({ address, token }) {
    const parsed = parseAddress(address);
    if (parsed.error) return { error: parsed.error };
    // The saved token is only ever used again for the address it was saved with.
    const saved = await state.settings();
    const secret = String(token || "").trim() || (saved.base === parsed.base ? saved.token : "");
    if (!secret) return { error: "Paste the token from Plekt." };
    if (!(await hasPermission(parsed.pattern))) throw new Problem("plekt_permission");
    await readStatus(doFetch, { base: parsed.base, token: secret }, version);
    await changeSettings({ base: parsed.base, token: secret });
    if (saved.netflix.on) void sync();
  },
  async disconnect() {
    await engine.cancel();
    await state.clear();
    await changeSettings(DEFAULT_SETTINGS);
  },
  async readProfile() {
    if (!(await hasPermission(NETFLIX_PATTERN))) throw new Problem("service_permission");
    return { profile: await netflix.readOpenProfile() };
  },
  async chooseProfile({ profile }) {
    // Read again, so the profile that is pinned is the one that is open now.
    const open = await netflix.readOpenProfile();
    if (open.id !== profile?.id) return { error: "Netflix has moved to another profile. Check it again." };
    await changeSettings({ netflix: { on: true, profile: open } });
    void sync();
  },
  async stopNetflix() {
    await changeSettings({ netflix: { on: false, profile: null } });
  },
  async setInterval({ interval }) {
    if (!INTERVALS.includes(interval)) return { error: "Choose one of the listed times." };
    await state.saveSettings({ ...(await state.settings()), interval });
    await setTimer();
  },
  async sync() { void sync(); },
  async firstSync({ action, takeover }) {
    void whileAwake(() => engine.chooseFirstSync(action === "skip" ? "skip" : "start", takeover === true));
  },
  /** Brings the review count up to date when the popup opens. */
  async refresh() {
    const settings = await state.settings();
    const { profile } = settings.netflix;
    if (!settings.base || !profile || engine.isRunning() || (await state.run()).problem) return;
    const key = scopeKey(settings.base, "netflix", profile.id);
    const status = await readStatus(doFetch, settings, version).catch(() => null);
    const scope = await state.scope(key);
    if (!status || !scope || engine.isRunning() || scope.historyId !== status.historyId) return;
    await state.saveScope(key, { ...scope, waitingForReview: status.review?.total ?? 0 });
  },
  async summary() {
    const settings = await state.settings();
    const { profile } = settings.netflix;
    const scope = profile ? await state.scope(scopeKey(settings.base, "netflix", profile.id)) : null;
    return { text: summary({ version, userAgent: navigator.userAgent, settings, run: await state.run(), scope, now: now() }) };
  },
};

api.runtime.onMessage.addListener((message, sender, respond) => {
  if (sender.id !== api.runtime.id || !sender.url?.startsWith(ownOrigin) || !Object.hasOwn(actions, message?.type)) return false;
  actions[message.type](message)
    .then(async (result) => respond({ ...result, view: await view() }))
    .catch(async (error) => {
      const problem = error instanceof Problem ? error : new Problem("unexpected");
      respond({ error: problem.message, code: problem.code, view: await view() });
    });
  return true;
});

api.alarms.onAlarm.addListener(({ name }) => { if ([TIMER, RESUME, RETRY].includes(name)) void sync(true); });
api.runtime.onInstalled.addListener(() => { void setTimer(); });
api.runtime.onStartup.addListener(() => { void setTimer(); });
void setTimer(); // Firefox forgets alarms when it closes
// Said at once, even during a sync or while an earlier problem is being waited out.
api.permissions.onRemoved.addListener(async () => {
  await engine.cancel();
  await state.saveRun({});
  await sync(true);
});
