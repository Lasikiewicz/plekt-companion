// The background worker: the only part that talks to Plekt and the services. Browsers stop it at any
// time, so nothing is kept in memory alone.
import { createNetflix } from "./netflix.js";
import { clientDetails, readStatus } from "./plekt.js";
import { createPrimeVideo } from "./primevideo.js";
import { DEFAULT_SETTINGS, INTERVALS, createState, scopeKey } from "./state.js";
import { createSync } from "./sync.js";
import { watchSignIn, watchSwitches } from "./switches.js";
import { parseAddress } from "../lib/address.js";
import { summary } from "../lib/summary.js";
import { PROBLEMS, Problem, isServiceWait, messageFor } from "../lib/problems.js";
import { SERVICES, SERVICE_IDS, WARNING_VERSION, hasAccepted, sitePattern } from "../lib/services.js";

const api = globalThis.browser ?? globalThis.chrome;
const ownOrigin = new URL(api.runtime.getURL("")).origin;
const { version } = api.runtime.getManifest();
const browserName = ownOrigin.startsWith("moz-") ? "firefox" : "chrome";
const TIMER = "sync";
const resumeAlarm = (service) => `resume|${service}`; // set while a sync runs, so one that was cut off carries on
const retryAlarm = (service) => `retry|${service}`;

const now = () => Date.now();
const hasPermission = (pattern) => api.permissions.contains({ origins: [pattern] });
const client = () => clientDetails(api.permissions, version, browserName);

const state = createState(api.storage.local);
// Chrome only: keeps the token away from content scripts, should there ever be any.
api.storage.local.setAccessLevel?.({ accessLevel: "TRUSTED_CONTEXTS" })?.catch(() => {});

const notifyPages = () => { api.runtime.sendMessage({ type: "changed" }).catch(() => {}); };

/** One service's adapter and engine. Stopping one service leaves the requests of the others alone. */
function createService(service, createAdapter) {
  let stopped = new AbortController();
  const requests = { stop: () => stopped.abort(), start: () => { stopped = new AbortController(); } };
  const doFetch = (url, init) => fetch(url, { ...init, signal: AbortSignal.any([init.signal, stopped.signal]) });
  // Ends early when the sync is stopped, so the user does not wait for it.
  const sleep = (ms) => new Promise((resolve) => {
    if (stopped.signal.aborted) { resolve(); return; }
    setTimeout(resolve, ms);
    stopped.signal.addEventListener("abort", resolve, { once: true });
  });
  const adapter = createAdapter({
    fetch: doFetch, sleep, now,
    watchSwitches: (site = SERVICES[service].sites[0]) => watchSwitches(api.webRequest, ownOrigin, service, site),
    watchSignIn: (site) => watchSignIn(api.webRequest, ownOrigin, site),
  });
  return { adapter, engine: createSync({ service, adapter, state, fetch: doFetch, hasPermission, now, version, client, requests, onChange: notifyPages }) };
}
const running = { netflix: createService("netflix", createNetflix), primevideo: createService("primevideo", createPrimeVideo) };
const engineOf = (service) => running[service].engine;
const plektFetch = (url, init) => fetch(url, init);

async function markIcon() {
  const settings = await state.settings();
  const runs = await Promise.all(SERVICE_IDS.map((service) => state.run(service)));
  const attention = runs.some(({ problem }) => problem && PROBLEMS[problem.code]?.attention)
    || SERVICE_IDS.some((service) => settings[service].on && !hasAccepted(settings, service));
  await api.action.setBadgeText({ text: attention ? "!" : "" });
  await api.action.setBadgeBackgroundColor({ color: "#b3261e" });
}

/** Runs a sync and keeps the worker awake until it ends. */
async function whileAwake(service, work) {
  const engine = engineOf(service);
  await api.alarms.create(resumeAlarm(service), { periodInMinutes: 1 });
  const awake = setInterval(() => { api.runtime.getPlatformInfo(); }, 20_000);
  try {
    return await work(engine);
  } finally {
    clearInterval(awake);
    if (!engine.isRunning()) {
      await api.alarms.clear(resumeAlarm(service));
      const { nextAt } = await state.run(service);
      if (nextAt) await api.alarms.create(retryAlarm(service), { when: nextAt });
      else await api.alarms.clear(retryAlarm(service));
      await markIcon();
      notifyPages();
    }
  }
}

const syncOne = (service, alone = false) => whileAwake(service, (engine) => engine.sync({ alone }));
const syncAll = (alone) => Promise.all(SERVICE_IDS.map((service) => syncOne(service, alone)));

/** Sync now. A service that may be limiting this browser is left to wait while another one can be read. */
async function syncNow() {
  const settings = await state.settings();
  const on = SERVICE_IDS.filter((service) => settings[service].on);
  const runs = await Promise.all(on.map((service) => state.run(service)));
  const free = on.filter((_, index) => !isServiceWait(runs[index], now()));
  await Promise.all((free.length ? free : on).map((service) => syncOne(service)));
}

async function setTimer() {
  const { interval } = await state.settings();
  const current = await api.alarms.get(TIMER);
  if (current?.periodInMinutes !== interval) await api.alarms.create(TIMER, { delayInMinutes: Math.min(interval, 1), periodInMinutes: interval });
}

/**
 * Saves new settings, stops the syncs that still use the old ones, and forgets their old problems. A wait
 * for a service that may be limiting this browser stays, unless that service itself was changed.
 */
async function changeSettings(change, services = SERVICE_IDS) {
  await state.saveSettings({ ...(await state.settings()), ...change });
  await Promise.all(services.map((service) => engineOf(service).cancel()));
  for (const service of services) {
    if (change[service] || !isServiceWait(await state.run(service), now())) await state.saveRun(service, {});
  }
  await setTimer();
  await markIcon();
  notifyPages();
}

async function viewOf(service, settings, connected) {
  const { profile, on, site } = settings[service];
  const scope = connected && profile ? await state.scope(scopeKey(settings.base, service, profile.id)) : null;
  const accepted = hasAccepted(settings, service);
  const run = on && !accepted ? { problem: { code: "accept_first" } } : await state.run(service);
  return {
    on,
    accepted,
    site,
    profileName: profile ? profile.name || "Unnamed profile" : "",
    running: engineOf(service).isRunning(),
    problem: run.problem ?? null,
    nextAt: run.nextAt ?? null,
    firstSync: scope?.firstSync ?? null,
    read: scope?.pass?.read ?? 0,
    queued: scope?.queue.length ?? 0,
    gaps: scope?.gaps.map((gap) => gap.at) ?? [],
    totals: scope?.totals ?? null,
    lastSyncAt: scope?.lastSyncAt ?? 0,
  };
}

async function view() {
  const settings = await state.settings();
  const connected = Boolean(settings.base && settings.token);
  const services = {};
  for (const service of SERVICE_IDS) services[service] = await viewOf(service, settings, connected);
  return { version, connected, base: settings.base, interval: settings.interval, intervals: INTERVALS, waitingForReview: await state.review(), services };
}

/** The service and site a page asked about. Both come from fixed lists. */
function chosen({ service, site }) {
  if (!SERVICE_IDS.includes(service)) throw new Problem("unexpected", { detail: "service" });
  return { service, site: SERVICES[service].sites.includes(site) ? site : SERVICES[service].sites[0] };
}

async function requireAccepted(service) {
  if (!hasAccepted(await state.settings(), service)) throw new Problem("accept_first");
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
    const status = await readStatus(plektFetch, { base: parsed.base, token: secret }, version);
    await state.saveReview(status.review?.total ?? 0);
    await changeSettings({ base: parsed.base, token: secret });
    void syncAll(true);
  },
  async disconnect() {
    await Promise.all(SERVICE_IDS.map((service) => engineOf(service).cancel()));
    await state.clear();
    await changeSettings(DEFAULT_SETTINGS);
  },
  /** The user accepted the warning. A service that was already on carries on from where it was. */
  async accept(message) {
    const { service } = chosen(message);
    const settings = await state.settings();
    await state.saveSettings({ ...settings, accepted: { ...settings.accepted, [service]: WARNING_VERSION } });
    await markIcon();
    notifyPages();
    if (settings[service].on) void syncOne(service, true);
  },
  async readProfile(message) {
    const { service, site } = chosen(message);
    await requireAccepted(service);
    if (!(await hasPermission(sitePattern(site)))) throw new Problem("service_permission");
    return { profile: await running[service].adapter.readOpenProfile(site) };
  },
  async chooseProfile(message) {
    const { service, site } = chosen(message);
    await requireAccepted(service);
    // Read again, so the profile that is pinned is the one that is open now.
    const open = await running[service].adapter.readOpenProfile(site);
    if (open.id !== message.profile?.id) return { error: `${SERVICES[service].name} has moved to another profile. Check it again.` };
    await changeSettings({ [service]: { on: true, profile: open, site } }, [service]);
    void syncOne(service);
  },
  async stopService(message) {
    const { service, site } = chosen(message);
    await changeSettings({ [service]: { on: false, profile: null, site } }, [service]);
  },
  async setInterval({ interval }) {
    if (!INTERVALS.includes(interval)) return { error: "Choose one of the listed times." };
    await state.saveSettings({ ...(await state.settings()), interval });
    await setTimer();
  },
  /** With a service, only that one. */
  async sync(message) { void (message.service ? syncOne(chosen(message).service) : syncNow()); },
  async firstSync({ action, takeover, ...message }) {
    void whileAwake(chosen(message).service, (engine) => engine.chooseFirstSync(action === "skip" ? "skip" : "start", takeover === true));
  },
  /** Brings the review count up to date when the popup opens. */
  async refresh() {
    const settings = await state.settings();
    if (!settings.base || !settings.token || !(await hasPermission(parseAddress(settings.base).pattern))) return;
    const status = await readStatus(plektFetch, settings, version).catch(() => null);
    if (status && (await state.settings()).base === settings.base) await state.saveReview(status.review?.total ?? 0);
  },
  async summary() {
    const settings = await state.settings();
    const services = [];
    for (const service of SERVICE_IDS) {
      const { profile } = settings[service];
      services.push({ service, run: await state.run(service), scope: profile ? await state.scope(scopeKey(settings.base, service, profile.id)) : null });
    }
    return { text: summary({ version, userAgent: navigator.userAgent, settings, services, now: now() }) };
  },
};

api.runtime.onMessage.addListener((message, sender, respond) => {
  if (sender.id !== api.runtime.id || !sender.url?.startsWith(ownOrigin) || !Object.hasOwn(actions, message?.type)) return false;
  actions[message.type](message)
    .then(async (result) => respond({ ...result, view: await view() }))
    .catch(async (error) => {
      const problem = error instanceof Problem ? error : new Problem("unexpected");
      respond({ error: messageFor(problem.code, SERVICES[message.service]?.name ?? "The service"), code: problem.code, view: await view() });
    });
  return true;
});

api.alarms.onAlarm.addListener(({ name }) => {
  if (name === TIMER) { void syncAll(true); return; }
  const service = SERVICE_IDS.find((id) => [resumeAlarm(id), retryAlarm(id)].includes(name));
  if (service) void syncOne(service, true);
});
// An update can answer these two, so they must not be waited out for the rest of the day.
const SOLVED_BY_UPDATE = ["update_companion", "service_changed"];
api.runtime.onInstalled.addListener(async () => {
  for (const service of SERVICE_IDS) if (SOLVED_BY_UPDATE.includes((await state.run(service)).problem?.code)) await state.saveRun(service, {});
  await setTimer();
  await syncAll(true); // also marks the icon, when an update brings a new question
});
api.runtime.onStartup.addListener(() => { void setTimer(); });
void setTimer(); // Firefox forgets alarms when it closes
// Said at once, even during a sync or while an earlier problem is being waited out. A service that lost
// nothing carries on.
api.permissions.onRemoved.addListener(async () => {
  const settings = await state.settings();
  if (!settings.base) return;
  const plekt = await hasPermission(parseAddress(settings.base).pattern);
  await Promise.all(SERVICE_IDS.map(async (service) => {
    if (!settings[service].on || (plekt && await hasPermission(sitePattern(settings[service].site)))) return;
    await engineOf(service).cancel();
    await state.saveRun(service, {});
    await syncOne(service, true);
  }));
});
