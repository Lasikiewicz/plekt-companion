import test from "node:test";
import assert from "node:assert/strict";
import { AMAZON_UK, CARA, DAN, DAY, HOUR, NOW, PRIME, fakePlekt, fakePrime, primeEpisode, primeFilm, setUp } from "./support/fakes.js";
import { BURST, EVERY_MS } from "../src/background/pace.js";
import { buildItem, parseDocument, parseEpisode, parseHistory, parseProgress, parseSeason } from "../src/background/primevideo.js";
import { isSwitchPath, watchSignIn, watchSwitches } from "../src/background/switches.js";

const household = (cara, dan = [], options) => fakePrime({ [CARA]: { name: "Cara", plays: cara }, [DAN]: { name: "Dan", plays: dan } }, options);
const many = (count, from = 9) => Array.from({ length: count }, (_, index) => primeFilm(100 + index, NOW - (from + index) * DAY));
const enrich = "/api/enrichItemMetadata";
const older = "/api/getWatchHistorySettingsPage";

test("a season and an episode give the show, the numbers and the title", () => {
  const seasons = {
    "Some Show - Season 3": ["Some Show", 3], "Some Show – Season 12": ["Some Show", 12], "Some Show S1": ["Some Show", 1], "Some Show: Series 2": ["Some Show", 2],
    "Some Show Season 2 [OV]": ["Some Show", 2], "Some Show [dt./OV] - Staffel 4": ["Some Show", 4], "Some Show (Season 5)": ["Some Show", 5], "Some Show - Season 1 (4K UHD)": ["Some Show", 1],
    "Some Show": ["Some Show", undefined], "Season 4": ["Season 4", undefined], "Area 51": ["Area 51", undefined], "Four Seasons 2": ["Four Seasons 2", undefined],
  };
  for (const [text, [title, season]] of Object.entries(seasons)) {
    const found = parseSeason(text);
    assert.deepEqual([found.title, found.season], [title, season], text);
  }
  assert.deepEqual(parseEpisode("Episode 3: The Title: Again"), { episodeTitle: "The Title: Again", episode: 3 });
  assert.deepEqual(parseEpisode("Folge 10 - Titel"), { episodeTitle: "Titel", episode: 10 });
  assert.deepEqual(parseEpisode("Episode 9"), { episodeTitle: "Episode 9", episode: 9 });
  assert.deepEqual(parseEpisode("Chapter 3: The Title"), { episodeTitle: "Chapter 3: The Title" });
});

test("an item carries the title, the numbers and the progress, and nothing Plekt refuses for Prime Video", async () => {
  const at = NOW - 9 * DAY;
  const run = await setUp({ prime: household([primeEpisode(4, at), primeFilm(1, at - DAY, { title: "Film One [OV]", progress: 100.04 })]) });
  assert.equal(await run.engine.chooseFirstSync("start"), null);
  assert.equal(run.server.uploads[0].service, "primevideo");
  assert.deepEqual(run.server.uploads[0].profile, { id: CARA, name: "Cara" });
  assert.deepEqual(run.server.uploads[0].items, [
    { kind: "episode", contentType: "main", serviceItemId: "gti.ep.4", title: "Some Show", watchedAt: at, episodeTitle: "Part 4", season: 2, episode: 4, progress: 97.25 },
    { kind: "movie", contentType: "main", serviceItemId: "gti.film.1", title: "Film One", watchedAt: at - DAY, progress: 100 },
  ]);
});

test("trailers, live events, unavailable titles and odd entries are told apart", () => {
  const entry = { id: "x", kind: "episode", known: true, title: "Show", episodeTitle: "Part", watchedAt: 1 };
  const answer = (extra) => parseProgress({ progress: { percentage: 89.999 }, playbackActions: [{ titleID: "another", isTrailer: false }], ...extra });
  const type = (found, from = entry) => buildItem(from, found).contentType;
  assert.deepEqual([type(answer()), buildItem(entry, answer()).progress], ["main", 89.99]);
  for (const episodeTitle of ["Season 2 Trailer", "Teaser", "Tráiler 1", "Bande-annonce"]) assert.equal(type(answer({ playbackActions: [{ isTrailer: true }] }), { ...entry, episodeTitle }), "trailer", episodeTitle);
  assert.equal(type(answer({ playbackActions: [{ isTrailer: true }] })), "unknown");
  assert.equal(type(answer(), { ...entry, episodeTitle: "The Trailer" }), "main");
  assert.equal(type(answer({ playbackActions: [{ isTrailer: true }, { isTrailer: false }] })), "main");
  assert.equal(type(answer({ progress: { percentage: 95, isLive: true } })), "other");
  const gone = parseProgress({ playbackActions: [] });
  assert.deepEqual([type(gone), "progress" in buildItem(entry, gone)], ["main", false]);
  assert.equal(type(gone, { ...entry, episodeTitle: "Season 2 Trailer" }), "unknown");
  assert.equal(type(gone, { ...entry, episodeTitle: "Eclipse" }), "main");
  assert.equal(type(answer(), { ...entry, known: false }), "unknown");
  const labelled = answer({ playbackActions: [{ isTrailer: false, label: "Resume S3 E7" }] });
  assert.deepEqual([buildItem(entry, labelled).season, buildItem(entry, labelled).episode, buildItem({ ...entry, season: 2 }, labelled).season], [3, 7, 2]);
  for (const percentage of [-1, Number.NaN, "95", null]) assert.equal(answer({ progress: { percentage } }).progress, undefined);
});

test("a trailer is reported as one and a title that is gone is sent without progress", async () => {
  const run = await setUp({ prime: household([primeEpisode(1, NOW - 9 * DAY, { trailer: true, title: "Episode 1: Official Trailer" }), primeFilm(2, NOW - 10 * DAY, { progress: undefined }), primeFilm(3, NOW - 11 * DAY, { progress: 1.5 })]) });
  await run.engine.chooseFirstSync("start");
  assert.deepEqual(run.server.uploads[0].items.map((item) => [item.contentType, item.progress]), [["trailer", 97.25], ["main", undefined], ["main", 1.5]]);
});

test("removal tokens and playback credentials are never sent, stored or put in a problem", async () => {
  const run = await setUp({ prime: household([...many(30), primeEpisode(4, NOW - DAY)]) });
  await run.engine.chooseFirstSync("start");
  assert.equal(run.server.stored.size, 31);
  assert.doesNotMatch(JSON.stringify([run.server.uploads, run.area.data]), /SECRET|CUSTOMER/);
  assert.ok(run.prime.sent.every(({ url, init }) => !init.method && !/remove|SECRET/i.test(url)));
});

test("a whole history arrives, on primevideo.com and on a regional address", async () => {
  for (const site of [PRIME, AMAZON_UK]) {
    const plays = many(130);
    const run = await setUp({ prime: household(plays, [], { site }) });
    assert.equal(await run.engine.chooseFirstSync("start"), null, site);
    assert.deepEqual(run.server.titles(), plays.map((play) => play.id).sort());
    assert.equal(run.server.firstSyncs[CARA].state, "finished");
    assert.equal(run.prime.requests.filter((path) => path === older).length, 6);
    assert.equal((await run.scope()).pass, null);
  }
});

test("an everyday sync takes three requests, and one when nothing recent was watched", async () => {
  const run = await setUp({ prime: household(many(60)) });
  await run.engine.chooseFirstSync("skip");
  run.prime.requests.length = 0;
  assert.equal(await run.engine.sync(), null);
  assert.deepEqual(run.prime.requests, ["/settings/watch-history"]);
  run.clock.now += 5 * DAY;
  run.prime.profiles[CARA].plays.push(primeFilm(1, NOW + 4 * DAY));
  run.prime.requests.length = 0;
  assert.equal(await run.engine.sync(), null);
  assert.deepEqual(run.prime.requests, ["/settings/watch-history", enrich, "/settings/watch-history"]);
  assert.deepEqual(run.server.titles(), ["gti.film.1"]);
  const uploads = run.server.uploads.length;
  assert.equal(await run.engine.sync(), null);
  assert.equal(run.server.uploads.length, uploads);
});

test("an empty history finishes the first sync, whether it has a message or an empty list", async () => {
  const run = await setUp({ prime: household([]) });
  assert.equal(await run.engine.chooseFirstSync("start"), null);
  assert.equal(run.server.firstSyncs[CARA].state, "finished");
  assert.deepEqual(parseHistory([{ widgetType: "watch-history", content: { content: { header: "Nothing here", message: "Watch something" } } }]).entries, []);
});

test("something that may still be playing waits until it has stopped for a while", async () => {
  const play = primeFilm(1, NOW - 60_000, { progress: 91 });
  const run = await setUp({ prime: household([play, primeFilm(2, NOW - 9 * DAY)]) });
  await run.engine.chooseFirstSync("start");
  assert.deepEqual(run.server.titles(), ["gti.film.2"]);
  Object.assign(play, { at: NOW + 20 * 60_000, progress: 99 });
  run.clock.now = NOW + 3 * HOUR;
  await run.engine.sync();
  assert.deepEqual(run.server.uploads.at(-1).items.map((item) => [item.watchedAt, item.progress]), [[play.at, 99]]);
});

test("a title started again while its page was read waits for the next sync", async () => {
  for (const [plays, at] of [[many(3), 1], [many(30), 25]]) {
    const run = await setUp({ prime: household(plays) });
    let count = 0;
    run.prime.before = (path) => { if (path === enrich && ++count === (at === 1 ? 1 : 2)) Object.assign(plays[at], { at: NOW - 60_000, progress: 0.5 }); };
    assert.equal(await run.engine.chooseFirstSync("start"), null);
    assert.equal(run.server.titles().includes(plays[at].id), false);
    assert.equal(run.server.stored.size, plays.length - 1);
  }
});

test("a sign-in page is named as such, sends nothing, and the profile is checked again afterwards", async () => {
  const run = await setUp({ prime: household(many(3), [primeFilm(9, NOW - 4 * DAY)]) });
  run.prime.signedIn = false;
  assert.equal(await run.engine.chooseFirstSync("start"), "sign_in_again");
  assert.equal(run.server.uploads.length, 0);
  Object.assign(run.prime, { signedIn: true, redirected: false, open: DAN });
  assert.equal(await run.engine.sync(), "wrong_profile");
  assert.equal(run.server.uploads.length, 0);
  run.prime.open = CARA;
  assert.equal(await run.engine.sync(), null);
  assert.equal(run.server.stored.size, 3);
});

test("each kind of refusal has its own message, stops at once and waits", async () => {
  const redirect = () => Object.defineProperty(new Response("<html>"), "url", { value: `${PRIME}/ap/signin?x=1` });
  const cases = [
    [() => new Response("", { status: 503 }), "service_busy", 30],
    [() => new Response("", { status: 429, headers: { "Retry-After": "3600" } }), "service_busy", 60],
    [() => new Response("", { status: 202 }), "service_busy", 30],
    [() => new Response("", { status: 403 }), "service_refused", 30],
    [() => new Response('<form action="/errors/validateCaptcha">'), "service_busy", 30],
    [() => { throw new TypeError("reset"); }, "service_unreachable", 30],
    [() => new Response("", { status: 500 }), "service_error", 5],
    [() => new Response("", { status: 401 }), "sign_in_again", null],
    [redirect, "sign_in_again", null],
    [() => new Response("<html></html>"), "profile_unreadable", null],
  ];
  for (const [answer, code, minutes] of cases) {
    const run = await setUp({ prime: household(many(3)) });
    run.prime.answer = answer;
    assert.equal(await run.engine.chooseFirstSync("start"), code);
    assert.equal(run.prime.requests.length, 1, code);
    const { nextAt } = await run.state.run("primevideo");
    assert.equal(nextAt, minutes && run.clock.now + minutes * 60_000, code);
    if (!minutes) continue;
    assert.equal(await run.engine.sync({ alone: true }), null);
    assert.equal(run.prime.requests.length, 1, `${code}: the timer waits`);
  }
});

test("a changed page or answer says Prime Video changed", async () => {
  const profile = `<script type="application/json">{"Profile":{"currentProfileID":"${CARA}"}}</script>`;
  const cases = [
    ["/settings/watch-history", () => new Response(profile)],
    [enrich, () => new Response("<html>")],
    [enrich, () => new Response('{"enrichments":{}}')],
    [older, () => new Response('{"widgets":[]}')],
  ];
  for (const [path, answer] of cases) {
    const run = await setUp({ prime: household(many(30)) });
    run.prime.answer = (asked) => (asked === path ? answer() : null);
    assert.equal(await run.engine.chooseFirstSync("start"), "service_changed", path);
    assert.equal(run.server.uploads.length, path === older ? 1 : 0);
  }
  assert.throws(() => parseHistory([{ widgetType: "watch-history", content: { content: { titles: [{ titles: [{ id: 1 }] }] } } }]), { code: "service_changed" });
});

test("a place in the list that stops working is tried again and then read from the top", async () => {
  const plays = many(70);
  const run = await setUp({ prime: household(plays) });
  run.prime.pageStatus = 400;
  assert.equal(await run.engine.chooseFirstSync("start"), "service_error");
  assert.ok((await run.scope()).pass.cursor);
  assert.equal(await run.worker().sync(), "service_error");
  assert.equal((await run.scope()).pass.cursor, null);
  run.prime.pageStatus = 200;
  assert.equal(await run.worker().sync(), null);
  assert.equal(run.server.stored.size, 70);
  assert.equal(run.server.firstSyncs[CARA].state, "finished");
});

test("a title whose progress keeps failing is held twice and then goes without progress", async () => {
  const run = await setUp({ prime: household([primeFilm(1, NOW - 9 * DAY, { failing: true }), primeFilm(2, NOW - 10 * DAY)]) });
  assert.equal(await run.engine.chooseFirstSync("start"), "service_error");
  assert.equal(await run.worker().sync(), "service_error");
  assert.equal(await run.worker().sync(), null);
  assert.deepEqual(run.server.uploads.flatMap((upload) => upload.items).map((item) => item.progress), [undefined, 98.5]);
});

test("a switch at any request, whether it stays or goes back, sends nothing from the wrong profile", async () => {
  // Dan has watched the same titles, so a mix-up would give plausible progress.
  const shared = () => household(many(30), many(30, 5).map((play) => ({ ...play, progress: 3 })));
  const clean = await setUp({ prime: shared() });
  await clean.engine.chooseFirstSync("start");
  const total = clean.prime.requests.length;
  assert.ok(total >= 6);
  const right = JSON.stringify([...clean.server.stored.values()]);
  const allowed = new Set([...clean.server.stored.values()].map((item) => JSON.stringify(item)));
  for (const back of [false, true]) {
    for (let at = 1; at <= total; at += 1) {
      const run = await setUp({ prime: shared() });
      let count = 0;
      run.prime.before = (path, site) => { count += 1; if (count === at) site.switchTo(DAN); };
      run.prime.after = (path, site) => { if (back && count === at) site.switchTo(CARA); };
      const result = await run.engine.chooseFirstSync("start");
      assert.ok(["wrong_profile", "profile_switched"].includes(result), `${result} at request ${at}, back: ${back}`);
      for (const item of run.server.stored.values()) assert.ok(allowed.has(JSON.stringify(item)), `switched at request ${at}, back: ${back}`);
      Object.assign(run.prime, { before: null, after: null, open: CARA });
      assert.equal(await run.worker().sync(), null);
      assert.equal(JSON.stringify([...run.server.stored.values()]), right);
    }
  }
});

test("a worker stopped at any write loses nothing and adds nothing twice", async () => {
  const plays = many(45);
  const whole = await setUp({ prime: household(plays) });
  await whole.engine.chooseFirstSync("start");
  for (let stop = 2; stop <= whole.area.writes; stop += 1) {
    const run = await setUp({ prime: household(plays) });
    run.area.stopAt = stop;
    await run.engine.chooseFirstSync("start").catch(() => {});
    run.area.stopAt = Infinity;
    let result = await run.worker().sync();
    if (result === "first_sync_choice") result = await run.worker().chooseFirstSync("start");
    assert.equal(result, null, `stopped at write ${stop}`);
    assert.equal(run.server.stored.size, 45, `stopped at write ${stop}`);
  }
});

test("a long import keeps to a slow, steady pace", async () => {
  const run = await setUp({ prime: household(many(400)) });
  const times = [];
  run.prime.before = () => { times.push(run.clock.now); };
  assert.equal(await run.engine.chooseFirstSync("start"), null);
  assert.ok(times.length > 50);
  assert.ok(times.at(-1) - times[0] >= (times.length - BURST - 1) * EVERY_MS);
});

test("the open profile is read only when the page names exactly one", () => {
  const page = (...ids) => ids.map((id) => `<script type="application/json">{"Profile":{"currentProfileID":"${id}"}}</script>`).join("");
  const { profile, widgets } = parseDocument(`<b data-testid="active-profile-Zo&#xEB; &amp; Co"></b>${page(CARA, CARA)}`);
  assert.deepEqual([profile, widgets], [{ id: CARA, name: "Zoë & Co" }, null]);
  assert.equal(parseDocument(page(CARA, DAN)).profile, null);
  assert.equal(parseDocument("<html></html>").profile, null);
  assert.deepEqual(parseDocument(page(CARA)).profile, { id: CARA, name: "" });
});

test("switches and sign-in pages are noticed from addresses only", () => {
  for (const path of ["/api/switchProfile", "/profiles/select", "/gp/video/profiles", "/ap/signin", "/gp/flex/sign-out.html", "/region/eu/profile/x", "/profiles/switch"]) assert.ok(isSwitchPath("primevideo", `${PRIME}${path}`), path);
  for (const path of ["/api/getProfiles", "/settings/watch-history", "/api/enrichItemMetadata", "/api/logInteraction", "/detail/x"]) assert.equal(isSwitchPath("primevideo", `${PRIME}${path}`), false, path);
  const listeners = {};
  const event = (name) => ({ addListener: (added, { urls }) => { listeners[name] = added; assert.deepEqual(urls, [`${PRIME}/*`]); }, removeListener: () => { delete listeners[name]; } });
  const webRequest = { onBeforeRequest: event("request"), onBeforeRedirect: event("redirect") };
  const switches = watchSwitches(webRequest, "chrome-extension://self", "primevideo", PRIME);
  listeners.request({ url: `${PRIME}/ap/signin`, initiator: "chrome-extension://self" });
  listeners.request({ url: `${PRIME}/api/switchProfile`, initiator: PRIME });
  assert.equal(switches.count(), 1);
  const signIn = watchSignIn(webRequest, "chrome-extension://self", PRIME);
  listeners.redirect({ url: PRIME, redirectUrl: "https://www.amazon.com/ap/signin?x=1", initiator: PRIME });
  listeners.redirect({ url: PRIME, redirectUrl: `${PRIME}/region/eu/settings/watch-history`, initiator: "chrome-extension://self" });
  assert.equal(signIn.seen(), false);
  listeners.redirect({ url: PRIME, redirectUrl: "https://www.amazon.com/ap/signin?x=1", initiator: "chrome-extension://self" });
  assert.equal(signIn.seen(), true);
  switches.stop();
  signIn.stop();
  assert.deepEqual(listeners, {});
});

test("one service's problem or long import does not stop the other", async () => {
  const { ANNA, fakeNetflix, film } = await import("./support/fakes.js");
  const server = fakePlekt();
  const site = fakeNetflix({ [ANNA]: { name: "Anna", plays: [film(1, NOW - 9 * DAY)] } });
  const run = await setUp({ site, prime: household(many(3)), server, service: "primevideo" });
  const netflix = run.worker("netflix");
  let reached;
  const hanging = new Promise((resolve) => { reached = resolve; });
  site.before = () => { reached(); return new Promise(() => {}); };
  const stuck = netflix.chooseFirstSync("start");
  await hanging;
  assert.equal(await run.engine.chooseFirstSync("start"), null);
  assert.equal(server.stored.size, 3);
  await netflix.cancel();
  await stuck;
  site.before = () => { throw new TypeError("reset"); };
  assert.equal(await netflix.sync(), "service_unreachable");
  const before = site.requests.length;
  assert.equal(await run.engine.sync({ alone: true }), null);
  assert.equal(await netflix.sync({ alone: true }), null);
  assert.equal(site.requests.length, before);
  assert.equal((await run.state.run("primevideo")).problem, null);
  assert.equal((await run.state.run("netflix")).problem.code, "service_unreachable");
  assert.deepEqual([server.firstSyncs[ANNA].service, server.firstSyncs[CARA].service], ["netflix", "primevideo"]);
});

test("an entry without a date is sent without one, and a page with none at all means Prime Video changed", async () => {
  const plays = [primeFilm(1, NOW - 9 * DAY), primeFilm(2, NOW - 9 * DAY - HOUR, { undated: true }), primeFilm(3, NOW - 11 * DAY)];
  const run = await setUp({ prime: household(plays) });
  await run.engine.chooseFirstSync("start");
  assert.deepEqual(run.server.uploads[0].items.map((item) => item.watchedAt), [NOW - 9 * DAY, null, NOW - 11 * DAY]);
  const changed = await setUp({ prime: household(plays.map((play) => ({ ...play, undated: true }))) });
  assert.equal(await changed.engine.chooseFirstSync("start"), "service_changed");
  assert.equal(changed.server.uploads.length, 0);
});
