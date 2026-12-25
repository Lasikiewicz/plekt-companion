import test from "node:test";
import assert from "node:assert/strict";
import { ANNA, BEN, DAY, HOUR, NOW, episode, fakeNetflix, film, setUp } from "./support/fakes.js";
import { buildItem, parseOpenProfile } from "../src/background/netflix.js";
import { BURST, EVERY_MS } from "../src/background/pace.js";
import { isSwitchPath, watchSwitches } from "../src/background/switches.js";

const household = (anna, ben = []) => fakeNetflix({ [ANNA]: { name: "Anna", plays: anna }, [BEN]: { name: "Ben", plays: ben } });
const old = (id, days, extra) => film(id, NOW - days * DAY, extra);
const entry = { id: "7", kind: "movie", known: true, title: "Film", episodeTitle: "", watchedAt: NOW - DAY };
const position = { runtime: 6000, offset: 5700, date: NOW - DAY + 5_800_000, year: 2020 };

test("an item carries the position, the session length and the year or episode numbers", async () => {
  assert.deepEqual(buildItem(entry, position, NOW), { kind: "movie", contentType: "main", serviceItemId: "7", title: "Film", watchedAt: NOW - DAY, year: 2020, progress: 95, sessionMs: 5_800_000 });
  const run = await setUp({ site: household([episode(301, 300, NOW - 9 * DAY, { offset: 2700 })]) });
  await run.engine.chooseFirstSync("start");
  assert.deepEqual(run.server.uploads[0].items, [{ kind: "episode", contentType: "main", serviceItemId: "301", title: "Show 300", episodeTitle: "Part 301", watchedAt: NOW - 9 * DAY, season: 1, episode: 1, progress: 90, sessionMs: 2_950_000, serviceFinished: true }]);
});

test("only an episode past Netflix's own end point counts as finished by the service", () => {
  const part = { ...entry, kind: "episode" };
  assert.equal(buildItem(part, { ...position, end: 5700 }, NOW).serviceFinished, true);
  assert.equal(buildItem(part, { ...position, end: 5701 }, NOW).serviceFinished, undefined);
  assert.equal(buildItem(part, position, NOW).serviceFinished, undefined);
  assert.equal(buildItem(entry, { ...position, end: 1 }, NOW).serviceFinished, undefined);
});

test("no usable position means no progress is claimed, and a play from the last hours waits for one", () => {
  const cases = [null, undefined, { ...position, offset: undefined }, { ...position, runtime: 0 }, { ...position, date: entry.watchedAt - 1 }, { ...position, date: entry.watchedAt + 8 * DAY }];
  for (const progress of cases) {
    const item = buildItem(entry, progress, NOW);
    assert.deepEqual([item.progress, item.sessionMs, item.serviceFinished], [undefined, undefined, undefined]);
    assert.equal(buildItem({ ...entry, watchedAt: NOW - HOUR }, progress && { ...progress, date: NOW - 9 * DAY }, NOW), null);
  }
});

test("films with no saved position or no longer on Netflix are sent without progress", async () => {
  const run = await setUp({ site: household([old(1, 9, { offset: undefined }), old(2, 10, { gone: true }), old(3, 11)]) });
  await run.engine.chooseFirstSync("start");
  assert.deepEqual(run.server.uploads[0].items.map((item) => "progress" in item), [false, false, true]);
});

test("titles Netflix has forgotten the name of still arrive, under a name that only fits their own show", async () => {
  const run = await setUp({ site: household([episode(301, 300, NOW - 9 * DAY, { show: "", gone: true }), episode(302, 300, NOW - 10 * DAY, { show: " ", gone: true }), old(7, 11, { title: "" })]) });
  await run.engine.chooseFirstSync("start");
  assert.deepEqual(run.server.uploads[0].items.map((item) => item.title), ["Unnamed Netflix show 300", "Unnamed Netflix show 300", "Unnamed Netflix film 7"]);
  assert.equal((await run.scope()).totals.unreadable, 0);
});

test("broken entries are stepped past exactly, their neighbours arrive, and they are tried again after a restart", async () => {
  const near = NOW - 40 * DAY;
  const plays = [...Array.from({ length: 70 }, (_, index) => old(100 + index, 3 + index / 10)),
    film(1, near + 1), film(2, near, { broken: true }), film(3, near - 1), film(4, near - 2, { broken: true }), film(5, near - 900 * DAY)];
  const run = await setUp({ site: household(plays) });
  assert.equal(await run.engine.chooseFirstSync("start"), null);
  assert.equal(run.server.stored.size, 73);
  assert.deepEqual((await run.scope()).gaps.map((gap) => gap.at), [near, near - 2]);

  await run.worker().sync();
  assert.equal(run.server.stored.size, 73);
  plays[71].broken = false;
  run.clock.now += DAY;
  assert.equal(await run.worker().sync(), null);
  assert.equal(run.server.stored.size, 74);
  assert.ok(run.server.titles().includes("2"));
  assert.deepEqual((await run.scope()).gaps.map((gap) => gap.at), [near - 2]);
});

test("a broken newest or oldest entry does not stop the rest", async () => {
  const run = await setUp({ site: household([old(1, 1, { broken: true }), old(2, 9), old(3, 10, { broken: true })]) });
  assert.equal(await run.engine.chooseFirstSync("start"), null);
  assert.deepEqual(run.server.titles(), ["2"]);
  assert.equal((await run.scope()).gaps.length, 2);
});

test("a failure of the whole service skips nothing", async () => {
  const run = await setUp({ site: household([old(1, 9)]) });
  run.site.before = (path, site) => { site.down = path === "/graphql"; };
  assert.equal(await run.engine.chooseFirstSync("start"), "service_error");
  const scope = await run.scope();
  assert.deepEqual([scope.gaps, scope.newestSeen], [[], 0]);
  assert.equal(run.server.firstSyncs[ANNA].state, "importing");
});

test("a changed query id, another answer shape and a signed-out browser are told apart", async () => {
  const run = await setUp({ site: household([old(1, 9)]) });
  run.site.queryChanged = true;
  assert.equal(await run.engine.chooseFirstSync("start"), "service_changed");
  assert.match((await run.state.run("netflix")).problem.detail, /PERSISTED_QUERY_NOT_FOUND/);
  run.site.queryChanged = false;
  const real = run.site.fetch;
  run.site.fetch = async (url, init) => (url.endsWith("/graphql") ? new Response('{"data":{"profile":{"history":[]}}}') : real(url, init));
  assert.equal(await run.engine.sync(), "service_changed");
  run.site.fetch = real;
  run.site.signedIn = false;
  assert.equal(await run.engine.sync(), "profile_unreadable");
  assert.equal(run.server.uploads.length, 0);
});

test("a title whose progress keeps failing is held twice and then goes without progress", async () => {
  const run = await setUp({ site: household([old(1, 9), old(2, 10)]) });
  run.site.metadataFails.add(1);
  assert.equal(await run.engine.chooseFirstSync("start"), "service_error");
  assert.equal(await run.worker().sync(), "service_error");
  assert.equal(run.server.uploads.length, 0);
  assert.equal(await run.worker().sync(), null);
  assert.deepEqual(run.server.uploads[0].items.map((item) => item.progress), [undefined, 98]);
});

test("an old page of only removed titles is held twice and then sent, but on the newest page it means Netflix changed", async () => {
  const removed = Array.from({ length: 12 }, (_, index) => old(100 + index, 60 + index, { gone: true }));
  const recent = Array.from({ length: 50 }, (_, index) => old(1 + index, 1 + index));
  const run = await setUp({ site: household([...recent, ...removed]) });
  assert.equal(await run.engine.chooseFirstSync("start"), "service_changed");
  assert.equal(await run.worker().sync(), "service_changed");
  assert.equal(run.server.stored.size, 50);
  assert.equal(await run.worker().sync(), null);
  assert.equal(run.server.stored.size, 62);

  const changed = await setUp({ site: household(removed) });
  await changed.engine.chooseFirstSync("start");
  for (let count = 0; count < 4; count += 1) assert.equal(await changed.worker().sync(), "service_changed");
  assert.equal(changed.server.stored.size, 0);
});

test("a title started again while its page was read waits for the next sync", async () => {
  const play = old(1, 9);
  const run = await setUp({ site: household([play, old(2, 10)]) });
  run.site.before = (path) => { if (path.endsWith("/metadata")) Object.assign(play, { at: NOW - 60_000, offset: 30, session: 30 }); };
  await run.engine.chooseFirstSync("start");
  assert.deepEqual(run.server.titles(), ["2"]);
});

// Ben has watched the same titles, so a mix-up would give plausible progress.
const shared = () => [[old(1, 9), old(2, 10)], [old(1, 5, { offset: 60, session: 60 }), old(2, 6, { offset: 60, session: 60 }), old(3, 7)]];

test("another profile being open sends nothing", async () => {
  const run = await setUp({ site: household(...shared()) });
  run.site.open = BEN;
  assert.equal(await run.engine.chooseFirstSync("start"), "wrong_profile");
  assert.equal(run.server.uploads.length, 0);
  assert.equal(run.site.requests.some((path) => path.endsWith("/metadata")), false);
});

test("a switch at any request, whether it stays or goes back, sends nothing from the wrong profile", async () => {
  const clean = await setUp({ site: household(...shared()) });
  await clean.engine.chooseFirstSync("start");
  const total = clean.site.requests.length;
  const right = JSON.stringify([...clean.server.stored.values()]);
  for (const back of [false, true]) {
    for (let at = 1; at <= total; at += 1) {
      const run = await setUp({ site: household(...shared()) });
      let count = 0;
      run.site.before = (path, site) => { count += 1; if (count === at) site.switchTo(BEN); };
      run.site.after = (path, site) => { if (back && count === at) site.switchTo(ANNA); };
      const result = await run.engine.chooseFirstSync("start");
      const sent = [...run.server.stored.values()];
      if (sent.length) assert.equal(JSON.stringify(sent), right, `switched at request ${at}, back: ${back}`);
      else assert.ok(["wrong_profile", "profile_switched"].includes(result), `${result} at request ${at}, back: ${back}`);
      // Everything arrives once the right profile is open again.
      Object.assign(run.site, { before: null, after: null, open: ANNA });
      assert.equal(await run.worker().sync(), null);
      assert.equal(JSON.stringify([...run.server.stored.values()]), right);
    }
  }
});

test("a profile changed between two pages keeps the first page and sends nothing from the other profile", async () => {
  const run = await setUp({ site: household(Array.from({ length: 80 }, (_, index) => old(100 + index, 9 + index)), [old(3, 7)]) });
  run.server.answer = (path) => { if (path === "watches" && run.site.open === ANNA) run.site.switchTo(BEN); return null; };
  assert.equal(await run.engine.chooseFirstSync("start"), "wrong_profile");
  assert.equal(run.server.stored.size, 50);
  assert.equal(run.server.titles().includes("3"), false);
});

test("the open profile is read only when the page names exactly one", () => {
  const page = (...found) => found.map((id) => `{"userInfo":{"data":{"name":"Zo\\x20\\xEB","guid":"${id}","userGuid":"${id}"}}}`).join("");
  assert.deepEqual(parseOpenProfile(page(ANNA, ANNA)), { id: ANNA, name: "Zo ë" });
  assert.equal(parseOpenProfile(page(ANNA, BEN)), null);
  assert.equal(parseOpenProfile("<html></html>"), null);
});

test("profile switches are noticed from other requests, not from Companion's own", () => {
  let listener;
  let removed = false;
  const webRequest = { onBeforeRequest: { addListener: (added) => { listener = added; }, removeListener: (gone) => { removed = gone === listener; } } };
  const watch = watchSwitches(webRequest, "chrome-extension://self", "netflix", "https://www.netflix.com");
  listener({ url: "https://www.netflix.com/nq/website/memberapi/release/profiles/switch?x=1", initiator: "https://www.netflix.com" });
  listener({ url: "https://www.netflix.com/browse", initiator: "https://www.netflix.com" });
  listener({ url: "https://www.netflix.com/SwitchProfile?tkn=x", initiator: "chrome-extension://self" });
  listener({ url: "https://www.netflix.com/SwitchProfile?tkn=x" });
  assert.equal(watch.count(), 2);
  watch.stop();
  assert.ok(removed);
  for (const path of ["/SignOut", "/login", "/gb/login"]) assert.ok(isSwitchPath("netflix", `https://www.netflix.com${path}`), path);
  for (const path of ["/settings/viewed", "/graphql", "/profiles/manage"]) assert.equal(isSwitchPath("netflix", `https://www.netflix.com${path}`), false, path);
});

test("a long import keeps to a slow, steady pace", async () => {
  const plays = Array.from({ length: 300 }, (_, index) => film(1000 + index, NOW - (index + 1) * DAY));
  const site = fakeNetflix({ [ANNA]: { name: "Anna", plays } });
  const run = await setUp({ site });
  const times = [];
  site.before = () => { times.push(run.clock.now); };
  assert.equal(await run.engine.chooseFirstSync("start"), null);
  assert.ok(times.length > 300);
  for (let index = BURST; index < times.length; index += 1) {
    const inWindow = times.filter((time) => time > times[index] - 60_000 && time <= times[index]).length;
    assert.ok(inWindow <= BURST + 60_000 / EVERY_MS, `${inWindow} requests in one minute`);
  }
  assert.ok(times.at(-1) - times[0] >= (times.length - BURST - 1) * EVERY_MS);
});

test("when Netflix stops answering, one request is the last and the wait is long", async () => {
  const site = fakeNetflix({ [ANNA]: { name: "Anna", plays: [film(1, NOW - DAY), film(2, NOW - 2 * DAY)] } });
  const run = await setUp({ site });
  let cut = false;
  site.before = (path) => { if (cut || path.endsWith("/metadata")) { cut = true; throw new TypeError("connection reset"); } };
  assert.equal(await run.engine.chooseFirstSync("start"), "service_unreachable");
  assert.equal(site.requests.filter((path) => path.endsWith("/metadata")).length, 1);
  const waits = [];
  for (let index = 0; index < 5; index += 1) {
    const { nextAt } = await run.state.run("netflix");
    waits.push((nextAt - run.clock.now) / 60_000);
    const before = site.requests.length;
    assert.equal(await run.engine.sync({ alone: true }), null);
    assert.equal(site.requests.length, before);
    run.clock.now = nextAt;
    await run.engine.sync({ alone: true });
    assert.equal(site.requests.length, before + 1);
  }
  assert.deepEqual(waits, [30, 60, 120, 240, 360]);
});

test("an entry without a date is sent once, without one, and does not move the place reading goes on from", async () => {
  const run = await setUp({ site: household([old(1, 9), old(2, 10, { undated: true }), old(3, 11)]) });
  await run.engine.chooseFirstSync("start");
  const [, undated] = run.server.uploads[0].items;
  assert.deepEqual([undated.serviceItemId, undated.watchedAt, undated.progress, "sessionMs" in undated], ["2", null, 98, false]);
  assert.deepEqual([(await run.scope()).totals.unreadable, (await run.scope()).newestSeen], [0, NOW]);
  // At later syncs it is asked about only while nothing older stands above it, and only once.
  run.site.profiles[ANNA].plays.push(film(4, NOW + HOUR, { undated: true }), film(5, NOW));
  run.clock.now += 12 * HOUR;
  await run.engine.sync();
  const uploads = run.server.uploads.length;
  assert.deepEqual(run.server.uploads.at(-1).items.map((item) => [item.serviceItemId, item.watchedAt]), [["4", null], ["5", NOW]]);
  await run.engine.sync();
  assert.equal(run.server.uploads.length, uploads);
});

test("a page where no entry has a date means Netflix changed, and nothing is sent", async () => {
  const run = await setUp({ site: household([old(1, 9, { undated: true }), old(2, 10, { undated: true })]) });
  assert.equal(await run.engine.chooseFirstSync("start"), "service_changed");
  assert.equal(run.server.uploads.length, 0);
});
