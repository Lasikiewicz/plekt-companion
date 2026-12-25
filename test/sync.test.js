import test from "node:test";
import assert from "node:assert/strict";
import { clientDetails } from "../src/background/plekt.js";
import { ANNA, BEN, CARA, DAY, HOUR, NOW, PLEKT, episode, fakeNetflix, fakePlekt, fakePrime, film, primeEpisode, primeFilm, setUp } from "./support/fakes.js";

const many = (count, from = NOW - 10 * DAY) => Array.from({ length: count }, (_, index) => film(1000 + index, from - index * DAY));
const ids = (plays) => plays.map((play) => String(play.id)).sort();
const household = (anna, ben = []) => fakeNetflix({ [ANNA]: { name: "Anna", plays: anna }, [BEN]: { name: "Ben", plays: ben } });

test("nothing is read until the user has chosen what to do with the existing history", async () => {
  const run = await setUp({ site: household(many(3)) });
  assert.equal(await run.engine.sync(), "first_sync_choice");
  assert.equal(run.server.uploads.length, 0);
  assert.equal(run.site.requests.length, 0);
});

test("a first sync sends every page under its import id and then finishes", async () => {
  const plays = many(120);
  const run = await setUp({ site: household(plays) });
  assert.equal(await run.engine.chooseFirstSync("start"), null);
  assert.deepEqual(run.server.titles(), ids(plays));
  assert.ok(run.server.uploads.every((upload) => upload.importId === "import-1" && upload.items.length <= 50 && upload.historyId === "history-1"));
  assert.equal(run.server.firstSyncs[ANNA].state, "finished");
  const scope = await run.scope();
  assert.deepEqual([scope.queue, scope.pass, scope.importId, scope.newestSeen], [[], null, null, NOW]);
});

test("an empty history still finishes the first sync", async () => {
  const run = await setUp({ site: household([]) });
  assert.equal(await run.engine.chooseFirstSync("start"), null);
  assert.equal(run.server.firstSyncs[ANNA].state, "finished");
});

test("later syncs read only new plays and the overlap, and send only what changed", async () => {
  const run = await setUp({ site: household([...many(120), film(5, NOW - 20 * HOUR)]) });
  await run.engine.chooseFirstSync("start");
  const uploads = run.server.uploads.length;
  run.site.requests.length = 0;
  assert.equal(await run.engine.sync(), null);
  assert.equal(run.server.uploads.length, uploads);
  assert.equal(run.site.requests.filter((path) => path.endsWith("/metadata")).length, 1);

  run.clock.now += 2 * DAY;
  run.site.profiles[ANNA].plays.push(film(6, NOW + DAY));
  assert.equal(await run.engine.sync(), null);
  const last = run.server.uploads.at(-1);
  assert.deepEqual([last.items.map((item) => item.serviceItemId), last.importId], [["6"], undefined]);
});

test("a sync after one that got no answer reads each page once", async () => {
  const run = await setUp({ site: household([...many(120), film(5, NOW - 20 * HOUR)]) });
  await run.engine.chooseFirstSync("start");
  run.site.down = true;
  assert.equal(await run.engine.sync(), "service_error");
  run.site.down = false;
  run.site.requests.length = 0;
  assert.equal(await run.engine.sync(), null);
  assert.deepEqual(run.site.requests.map((path) => path.split("/").at(-1)), ["viewed", "graphql", "metadata", "graphql", "viewed"]);
});

test("start from now sends nothing older than the choice", async () => {
  const run = await setUp({ site: household([...many(3), film(5, NOW - HOUR)]) });
  await run.engine.chooseFirstSync("skip");
  assert.equal(run.server.uploads.length, 0);
  run.clock.now += DAY;
  run.site.profiles[ANNA].plays.push(film(6, NOW + HOUR));
  await run.engine.sync();
  assert.deepEqual(run.server.titles(), ["6"]);
});

test("a worker stopped at any write loses nothing and adds nothing twice", async () => {
  const plays = [...many(60), film(5, NOW - 20 * HOUR)];
  const whole = await setUp({ site: household(plays) });
  await whole.engine.chooseFirstSync("start");
  const { writes } = whole.area;
  assert.ok(writes > 8);
  for (let stop = 2; stop <= writes; stop += 1) {
    const run = await setUp({ site: household(plays) });
    run.area.stopAt = stop;
    await run.engine.chooseFirstSync("start").catch(() => {});
    run.area.stopAt = Infinity;
    let result = await run.worker().sync();
    if (result === "first_sync_choice") result = await run.worker().chooseFirstSync("start");
    assert.equal(result, null, `stopped at write ${stop}`);
    assert.deepEqual(run.server.titles(), ids(plays), `stopped at write ${stop}`);
    assert.equal(run.server.firstSyncs[ANNA].state, "finished");
    assert.equal(run.server.imports, 1);
  }
});

test("an upload whose answer was lost is sent again under the same identity", async () => {
  const run = await setUp({ site: household(many(3)) });
  let lost = false;
  const real = run.server.fetch;
  run.server.fetch = async (url, init) => {
    const response = await real(url, init);
    if (url.endsWith("/watches") && !lost) { lost = true; throw new TypeError("network"); }
    return response;
  };
  assert.equal(await run.engine.chooseFirstSync("start"), "plekt_unreachable");
  assert.equal((await run.scope()).queue.length, 3);
  assert.equal(await run.worker().sync(), null);
  assert.equal(run.server.stored.size, 3);
  assert.equal(run.server.firstSyncs[ANNA].state, "finished");
});

test("two syncs at once run as one", async () => {
  const run = await setUp({ site: household(many(3)) });
  await run.engine.chooseFirstSync("skip");
  const before = run.server.calls.length;
  assert.deepEqual(await Promise.all([run.engine.sync(), run.engine.sync(), run.engine.sync({ alone: true })]), [null, null, null]);
  assert.equal(run.server.calls.length - before, 1);
});

test("plays made while a long first sync was cut off are read before it counts as up to date", async () => {
  const plays = many(120);
  const run = await setUp({ site: household(plays) });
  let uploads = 0;
  run.server.answer = (path) => (path === "watches" && ++uploads === 2 ? run.server.refuse(409, "RESTORE_ACTIVE") : null);
  assert.equal(await run.engine.chooseFirstSync("start"), "plekt_restore");
  run.clock.now += DAY;
  run.site.profiles[ANNA].plays.push(film(9, NOW + HOUR));
  assert.equal(await run.worker().sync(), null);
  assert.equal(plays.length, 121);
  assert.deepEqual(run.server.titles(), ids(plays));
  assert.equal(run.server.uploads.at(-1).importId, undefined);
});

test("changing the address, user or profile never sends the old queue there", async () => {
  const run = await setUp({ site: household(many(3), [film(70, NOW - 3 * DAY)]) });
  run.server.answer = (path) => (path === "watches" ? run.server.refuse(500, "INTERNAL") : null);
  await run.engine.chooseFirstSync("start");
  assert.equal((await run.scope()).queue.length, 3);
  run.server.answer = null;
  for (const [base, profile] of [["https://other.example", ANNA], [`${PLEKT}/u/ben`, ANNA], [PLEKT, BEN]]) {
    await run.state.saveSettings({ ...(await run.state.settings()), base, netflix: { on: true, profile: { id: profile, name: "" } } });
    run.site.open = profile;
    run.server.firstSyncs = { [profile]: { state: "skipped", cutoff: NOW } };
    run.server.uploads.length = 0;
    assert.equal(await run.worker().sync(), null);
    assert.equal(run.server.uploads.length, 0, `${base} ${profile}`);
  }
  assert.equal((await run.scope()).queue.length, 3);
});

test("a settings change stops a running sync before it uploads anything more", async () => {
  const run = await setUp({ site: household(many(120)) });
  let cancelled;
  run.server.answer = (path) => { if (path === "watches" && !cancelled) cancelled = run.engine.cancel(); return null; };
  await run.engine.chooseFirstSync("start");
  await cancelled;
  assert.equal(run.server.uploads.length, 1);
  assert.equal(run.engine.isRunning(), false);
});

test("a request that hangs does not hold up a settings change", async () => {
  const run = await setUp({ site: household(many(3)) });
  let reached;
  const hanging = new Promise((resolve) => { reached = resolve; });
  run.site.before = (path) => { if (path.endsWith("/metadata")) { reached(); return new Promise(() => {}); } return null; };
  const sync = run.engine.chooseFirstSync("start");
  await hanging;
  await run.engine.cancel();
  assert.equal(await sync, null);
  assert.equal(run.server.uploads.length, 0);
  assert.equal((await run.state.run("netflix")).problem, undefined);
  run.site.before = null;
  assert.equal(await run.engine.sync(), null);
  assert.equal(run.server.stored.size, 3);
});

test("a replaced history drops the queue and asks for the choice again", async () => {
  const run = await setUp({ site: household(many(3)) });
  run.server.answer = (path) => (path === "watches" ? run.server.refuse(500, "INTERNAL") : null);
  await run.engine.chooseFirstSync("start");
  run.server.answer = null;
  Object.assign(run.server, { historyId: "history-2", firstSyncs: {} });
  assert.equal(await run.engine.sync(), "first_sync_choice");
  const scope = await run.scope();
  assert.deepEqual([scope.historyId, scope.queue.length, run.server.uploads.length], ["history-2", 0, 0]);
});

test("a history replaced between reading and sending refuses what was read for the old one", async () => {
  const run = await setUp({ site: household(many(3)) });
  await run.engine.chooseFirstSync("skip");
  run.clock.now += DAY;
  run.site.profiles[ANNA].plays.push(film(6, NOW + HOUR));
  run.server.answer = (path) => { if (path === "watches") Object.assign(run.server, { historyId: "history-2", firstSyncs: {} }); return null; };
  assert.equal(await run.engine.sync(), "first_sync_choice");
  assert.equal(run.server.uploads.length, 0);
  assert.equal((await run.scope()).queue.length, 0);
});

test("another browser's import is left alone until the user takes over, and the first browser then stops", async () => {
  const site = household(many(120));
  const server = fakePlekt();
  server.tokens.push("plkc_second");
  const first = await setUp({ site, server });
  let uploads = 0;
  server.answer = (path) => (path === "watches" && ++uploads === 2 ? server.refuse(500, "INTERNAL") : null);
  assert.equal(await first.engine.chooseFirstSync("start"), "plekt_error");
  const second = await setUp({ site, server, token: "plkc_second" });
  assert.equal(await second.engine.sync(), "import_active");
  assert.equal(await second.engine.chooseFirstSync("start", true), null);
  assert.equal(server.stored.size, 120);
  assert.equal(await first.engine.sync(), null);
  assert.equal((await first.scope()).queue.length, 0);
});

test("a taken over import stops at its next upload and drops only its own items", async () => {
  const run = await setUp({ site: household(many(120)) });
  let uploads = 0;
  run.server.answer = (path) => {
    if (path === "watches" && ++uploads === 2) run.server.firstSyncs[ANNA] = { state: "importing", importId: "import-other", cutoff: NOW, owner: "Bearer other" };
    return null;
  };
  assert.equal(await run.engine.chooseFirstSync("start"), "import_replaced");
  const scope = await run.scope();
  assert.deepEqual([scope.queue.length, scope.importId, scope.sent], [0, null, {}]);
  assert.equal(await run.engine.sync(), "import_active");
});

test("a request that is too large is split", async () => {
  const run = await setUp({ site: household(many(40)) });
  run.server.answer = (path, init) => (path === "watches" && JSON.parse(init.body).items.length > 15 ? run.server.refuse(413, "COMPANION_TOO_LARGE") : null);
  assert.equal(await run.engine.chooseFirstSync("start"), null);
  assert.equal(run.server.stored.size, 40);
});

test("each answer from Plekt gives its own message, and the timer waits as long as it should", async () => {
  const cases = [
    [401, "COMPANION_TOKEN_INVALID", "plekt_token", null, false],
    [404, "TENANT_NOT_FOUND", "plekt_user", DAY, false],
    [403, "DEMO_DISABLED", "plekt_demo", DAY, false],
    [403, "CLAIM_REQUIRED", "plekt_unclaimed", DAY, false],
    [409, "RESTORE_ACTIVE", "plekt_restore", 5 * 60_000, false],
    [503, "UPGRADE_IN_PROGRESS", "plekt_upgrade", 5 * 60_000, false],
    [500, "INTERNAL", "plekt_error", 5 * 60_000, false],
    [429, "RATE_LIMITED", "plekt_busy", 900_000, false],
    [404, undefined, "not_plekt", DAY, false],
  ];
  for (const [status, code, expected, wait] of cases) {
    const run = await setUp({ site: household(many(3)) });
    run.server.answer = () => new Response(JSON.stringify(code ? { error: "x", code } : {}), { status, headers: status === 429 ? { "Retry-After": "900" } : {} });
    assert.equal(await run.engine.sync(), expected);
    const { nextAt } = await run.state.run("netflix");
    assert.equal(nextAt, wait === null ? null : NOW + wait, expected);
    run.server.answer = null;
    run.server.firstSyncs[ANNA] = { state: "skipped", cutoff: NOW };
    const calls = run.server.calls.length;
    assert.equal(await run.engine.sync({ alone: true }), null);
    assert.equal(run.server.calls.length, calls, `${expected}: the timer must wait`);
    assert.equal(await run.engine.sync(), null, `${expected}: Sync now always tries`);
    assert.equal((await run.state.run("netflix")).problem, null);
  }
});

test("the wait grows with each failure and has a limit", async () => {
  const run = await setUp({ site: household([]) });
  run.server.answer = () => { throw new TypeError("network"); };
  const waits = [];
  for (let index = 0; index < 9; index += 1) {
    assert.equal(await run.engine.sync(), "plekt_unreachable");
    waits.push(((await run.state.run("netflix")).nextAt - NOW) / 60_000);
  }
  assert.deepEqual(waits, [5, 10, 20, 40, 80, 160, 320, 360, 360]);
});

test("a removed permission is named, for Plekt and for Netflix, and nothing is requested", async () => {
  const run = await setUp({ site: household(many(3)) });
  run.granted.refused = ["plekt.example"];
  assert.equal(await run.engine.sync(), "plekt_permission");
  run.granted.refused = ["netflix"];
  assert.equal(await run.engine.sync(), "service_permission");
  assert.equal(run.server.calls.length + run.site.requests.length, 0);
});

test("calls to Plekt carry the token, no cookies, and refuse redirects", async () => {
  const run = await setUp({ site: household(many(3)) });
  await run.engine.chooseFirstSync("start");
  for (const { init } of run.server.calls) {
    assert.deepEqual([init.credentials, init.redirect, init.headers.Authorization], ["omit", "error", "Bearer plkc_good"]);
  }
});

test("an old extension or an old Plekt says which one to update", async () => {
  const run = await setUp({ site: household([]) });
  const answer = (extra) => () => new Response(JSON.stringify({ ok: true, contract: 1, historyId: "h", firstSyncs: [], minimumExtensionVersion: "0.1.0", ...extra }));
  run.server.answer = answer({ minimumExtensionVersion: "0.2.0" });
  assert.equal(await run.engine.sync(), "update_companion");
  run.server.answer = answer({ contract: 2 });
  assert.equal(await run.engine.sync(), "update_companion");
  run.server.answer = answer({ contract: 0 });
  assert.equal(await run.engine.sync(), "update_plekt");
});

test("an episode still being watched is sent again when it is finished", async () => {
  const play = episode(301, 300, NOW - HOUR, { offset: 1000, session: 1000 });
  const run = await setUp({ site: household([play]) });
  await run.engine.chooseFirstSync("start");
  Object.assign(play, { offset: 2950, session: 3000 });
  run.clock.now += HOUR;
  await run.engine.sync();
  const sent = run.server.uploads.flatMap((upload) => upload.items);
  assert.deepEqual(sent.map((item) => [item.watchedAt, item.serviceFinished]), [[play.at, undefined], [play.at, true]]);
});

test("nothing is read or sent until the warning is accepted, also for a service that was already on", async () => {
  for (const accepted of [{}, { primevideo: 1 }, { netflix: 0 }]) {
    const run = await setUp({ site: household(many(3)), accepted });
    assert.equal(await run.engine.sync(), "accept_first");
    assert.equal(await run.engine.chooseFirstSync("start"), "accept_first");
    assert.deepEqual([run.site.requests.length, run.server.calls.length], [0, 0]);
  }
});

test("asking to accept the warning keeps the queue, the place in the import and an earlier wait", async () => {
  const run = await setUp({ site: household(many(120)) });
  let uploads = 0;
  run.server.answer = (path) => (path === "watches" && ++uploads === 2 ? run.server.refuse(409, "RESTORE_ACTIVE") : null);
  assert.equal(await run.engine.chooseFirstSync("start"), "plekt_restore");
  const before = [await run.scope(), await run.state.run("netflix")];
  const settings = await run.state.settings();
  await run.state.saveSettings({ ...settings, accepted: {} });
  assert.equal(await run.engine.sync(), "accept_first");
  assert.deepEqual([await run.scope(), await run.state.run("netflix")], before);
  await run.state.saveSettings(settings);
  assert.equal(await run.engine.sync(), null);
  assert.equal(run.server.stored.size, 120);
  assert.equal(run.server.imports, 1);
});

test("Firefox users choose whether the version, browser and time zone are sent", async () => {
  const asked = [];
  const permissions = (granted) => ({ contains: async (wanted) => { asked.push(wanted); return granted; } });
  assert.deepEqual(await clientDetails(permissions(false), "1.2.3", "firefox"), {});
  const all = { version: "1.2.3", browser: "firefox", timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone };
  assert.deepEqual(await clientDetails(permissions(true), "1.2.3", "firefox"), all);
  assert.deepEqual(asked, Array(2).fill({ data_collection: ["technicalAndInteraction"] }));
  assert.deepEqual(await clientDetails(null, "1.2.3", "chrome"), { ...all, browser: "chrome" });
});

// PRIVACY.md lists all of these in words. Change it together with this list.
test("Plekt is sent these fields and nothing else", async () => {
  const run = await setUp({ site: household([...many(3), episode(501, 77, NOW - 20 * DAY)]), prime: fakePrime({ [CARA]: { name: "Cara", plays: [primeFilm(1, NOW - DAY), primeEpisode(2, NOW - 2 * DAY)] } }) });
  await run.engine.chooseFirstSync("start");
  await run.worker("primevideo").chooseFirstSync("start");
  const bodies = run.server.calls.filter((call) => call.init.body).map((call) => JSON.parse(call.init.body));
  const keys = (values) => [...new Set(values.flatMap(Object.keys))].sort();
  assert.deepEqual(keys(bodies), ["action", "client", "contract", "historyId", "importId", "items", "profile", "service"]);
  assert.deepEqual(keys(bodies.map((body) => body.profile)), ["id", "name"]);
  assert.deepEqual(keys(bodies.map((body) => body.client)), ["browser", "timeZone", "version"]);
  assert.deepEqual(keys(bodies.flatMap((body) => body.items ?? [])), ["contentType", "episode", "episodeTitle", "kind", "progress", "season", "serviceFinished", "serviceItemId", "sessionMs", "title", "watchedAt", "year"]);
  assert.ok(run.server.calls.every((call) => call.url.startsWith(`${PLEKT}/api/companion/`)));
});
