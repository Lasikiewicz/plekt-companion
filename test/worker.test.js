import test from "node:test";
import assert from "node:assert/strict";
import { ANNA, CARA, DAY, NOW, PLEKT, fakeNetflix, fakePlekt, fakePrime, fakeStorage, film, primeFilm } from "./support/fakes.js";

// The real worker over a made-up browser. Another query gives another copy, as after a restart.
const ORIGIN = "https://companion.example/"; // Node gives extension addresses no origin
let copies = 0;
async function startWorker({ area = fakeStorage(), plays = [1, 2].map((id) => film(id, NOW - (10 + id) * DAY)) } = {}) {
  const [site, prime, server] = [fakeNetflix({ [ANNA]: { name: "Anna", plays } }), fakePrime({ [CARA]: { name: "Cara", plays: [primeFilm(1, NOW - DAY)] } }), fakePlekt()];
  const listeners = {};
  const event = (name) => ({ addListener: (listener) => { listeners[name] = listener; }, removeListener() {} });
  const alarms = new Map();
  const browser = { badge: "", listeners, site, prime, server, area };
  globalThis.chrome = {
    runtime: { id: "madeup", getURL: () => ORIGIN, getManifest: () => ({ version: "0.2.0" }), sendMessage: async () => {}, getPlatformInfo() {}, onMessage: event("message"), onInstalled: event("installed"), onStartup: event("startup") },
    storage: { local: area },
    permissions: { contains: async () => true, onRemoved: event("removed") },
    alarms: { create: async (name, info) => { alarms.set(name, info); }, clear: async (name) => alarms.delete(name), get: async (name) => alarms.get(name), onAlarm: event("alarm") },
    action: { setBadgeText: async ({ text }) => { browser.badge = text; }, setBadgeBackgroundColor: async () => {} },
    webRequest: { onBeforeRequest: event("request"), onBeforeRedirect: event("redirect") },
  };
  const primeOrigin = new URL(prime.address).origin;
  globalThis.fetch = (url, init) => {
    const { origin } = new URL(url);
    return (origin === "https://www.netflix.com" ? site : origin === primeOrigin ? prime : server).fetch(url, init);
  };
  await import(`../src/background/worker.js?copy=${copies += 1}`);
  browser.ask = (type, fields) => new Promise((resolve) => { listeners.message({ type, ...fields }, { id: "madeup", url: `${ORIGIN}options/options.html` }, resolve); });
  browser.settled = async (service) => {
    for (let count = 0; count < 500; count += 1) {
      await new Promise((resolve) => { setTimeout(resolve, 5); });
      const { view } = await browser.ask("view");
      if (!view.services[service].running) return view.services[service];
    }
    throw new Error("still running");
  };
  return browser;
}
const read = ({ site, prime }) => site.requests.length + prime.requests.length;

test("a new service is read only after its own warning was accepted", async () => {
  const browser = await startWorker();
  await browser.ask("connect", { address: PLEKT, token: "plkc_good" });
  const refused = async (service) => {
    for (const type of ["readProfile", "chooseProfile"]) assert.equal((await browser.ask(type, { service, profile: { id: ANNA } })).code, "accept_first", type);
  };
  await refused("netflix");
  assert.equal(read(browser), 0);
  await browser.ask("accept", { service: "netflix" });
  await refused("primevideo");
  assert.equal(read(browser), 0);
  const { profile } = await browser.ask("readProfile", { service: "netflix" });
  assert.equal(profile.id, ANNA);
  await browser.ask("chooseProfile", { service: "netflix", profile });
  assert.equal((await browser.settled("netflix")).problem.code, "first_sync_choice");
  await browser.ask("firstSync", { service: "netflix", action: "start" });
  assert.equal((await browser.settled("netflix")).totals.accepted, 2);
  // Off and on again, the warning is not repeated. After disconnecting it is.
  await browser.ask("stopService", { service: "netflix" });
  assert.equal((await browser.ask("view")).view.services.netflix.accepted, true);
  await browser.ask("disconnect");
  await refused("netflix");
});

test("a service connected before the warning existed waits, whoever asks, and carries on once it is accepted", async () => {
  const settings = { base: PLEKT, token: "plkc_good", interval: 180, netflix: { on: true, profile: { id: ANNA, name: "Anna" }, site: "https://www.netflix.com" } };
  const browser = await startWorker({ area: fakeStorage({ settings }) });
  browser.server.firstSyncs[ANNA] = { state: "skipped", cutoff: NOW - 100 * DAY };
  browser.listeners.installed();
  browser.listeners.alarm({ name: "sync" });
  browser.listeners.alarm({ name: "resume|netflix" });
  await browser.ask("sync");
  await browser.ask("firstSync", { service: "netflix", action: "start", takeover: true });
  const waiting = await browser.settled("netflix");
  assert.deepEqual([waiting.accepted, waiting.problem.code, browser.badge], [false, "accept_first", "!"]);
  assert.deepEqual([read(browser), browser.server.calls.length], [0, 0]);
  await browser.ask("accept", { service: "netflix" });
  const done = await browser.settled("netflix");
  assert.deepEqual([done.accepted, done.problem, done.totals.accepted, browser.badge], [true, null, 2, ""]);
});

test("a version that is too old for this Plekt says so", async () => {
  const browser = await startWorker();
  browser.server.answer = (path) => (path === "status" ? new Response(JSON.stringify({ ok: true, contract: 1, minimumExtensionVersion: "0.3.0", historyId: "h", firstSyncs: [] })) : null);
  assert.equal((await browser.ask("connect", { address: PLEKT, token: "plkc_good" })).code, "update_companion");
});

test("an update ends the wait for an update, and leaves other waits alone", async () => {
  const run = (code) => ({ problem: { code, detail: "", at: 1 }, failures: 1, nextAt: Date.now() + DAY });
  for (const [code, calls] of [["update_companion", 1], ["service_changed", 1], ["service_unreachable", 0]]) {
    const settings = { base: PLEKT, token: "plkc_good", interval: 180, accepted: { netflix: 1 }, netflix: { on: true, profile: { id: ANNA, name: "Anna" }, site: "https://www.netflix.com" } };
    const browser = await startWorker({ area: fakeStorage({ settings, "run|netflix": run(code) }) });
    await browser.listeners.installed({ reason: "update" });
    assert.equal((await browser.settled("netflix")).problem.code, calls ? "first_sync_choice" : code);
    assert.equal(browser.server.calls.length, calls, code);
  }
});
