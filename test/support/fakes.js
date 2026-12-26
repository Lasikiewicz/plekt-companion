// Made-up stand-ins for Netflix, Prime Video, Plekt and the browser's storage. No real titles, ids or names.
import { createNetflix } from "../../src/background/netflix.js";
import { createPrimeVideo } from "../../src/background/primevideo.js";
import { createState } from "../../src/background/state.js";
import { createSync } from "../../src/background/sync.js";
import { WARNING_VERSION } from "../../src/lib/services.js";

export const NOW = Date.UTC(2030, 5, 15, 12);
export const HOUR = 3_600_000;
export const DAY = 24 * HOUR;
export const ANNA = "PROFILEAAAAAAAAAAAAAAAAAAA";
export const BEN = "PROFILEBBBBBBBBBBBBBBBBBBB";
export const PLEKT = "https://plekt.example";

const json = (body, status = 200, headers = {}) => new Response(JSON.stringify(body), { status, headers });

/** A play of a film. Extra fields override the defaults. */
export const film = (id, at, extra = {}) => ({ id, at, title: `Film ${id}`, runtime: 6000, offset: 5880, session: 5900, year: 2020, ...extra });
export const episode = (id, showId, at, extra = {}) => ({ id, showId, at, title: `Part ${id}`, show: `Show ${showId}`, season: 1, number: id % 100, runtime: 3000, end: 2700, offset: 2900, session: 2950, ...extra });

export function fakeNetflix(profiles) {
  const site = { profiles, open: ANNA, signedIn: true, queryChanged: false, down: false, switches: 0, requests: [], before: null, metadataFails: new Set() };
  const list = (id) => [...site.profiles[id].plays].sort((a, b) => b.at - a.at || b.id - a.id);
  function history({ variables: { profileGuid, first, after } }) {
    if (!site.signedIn) return json({ errors: [{ extensions: { errorType: "UNAUTHENTICATED" } }], data: { profile: null } });
    if (site.queryChanged) return json({ errors: [{ extensions: { errorType: "FAILED_PRECONDITION", code: "PERSISTED_QUERY_NOT_FOUND" } }], data: null });
    const [time, id] = after ? atob(after).split(":").map(Number) : [Infinity, 0];
    const rest = list(profileGuid).filter((play) => play.at < time || (play.at === time && (id === 0 || play.id < id)));
    const page = rest.slice(0, first);
    if (page.some((play) => play.broken)) return json({ errors: [{ message: "NullPointerException", extensions: { errorType: "UNKNOWN" } }], data: { profile: null } });
    const edges = page.map((play) => ({
      node: {
        lastWatchedTimeMs: play.undated ? null : play.at,
        video: { __typename: play.showId ? "Episode" : "Movie", videoId: play.id, title: play.title, ...(play.showId ? { parentShow: { videoId: play.showId, title: play.show } } : {}) },
      },
    }));
    const last = page.at(-1);
    return json({ data: { profile: { guid: profileGuid, viewingHistoryPaginated: { edges, pageInfo: { hasNextPage: rest.length > page.length, endCursor: last ? btoa(`${last.at}:${last.id}`) : null } } } } });
  }
  const bookmark = (play) => (play.offset === undefined ? {} : { bookmark: { offset: play.offset, watchedDate: play.at + play.session * 1000 } });
  function metadata(id) {
    if (!site.signedIn) return new Response("", { status: 401 });
    if (site.metadataFails.has(id)) return new Response("", { status: 500 });
    const mine = list(site.open);
    const movie = mine.find((play) => play.id === id && !play.showId);
    if (movie && !movie.gone) return json({ video: { id, type: "movie", title: movie.title, year: movie.year, runtime: movie.runtime, ...bookmark(movie) } });
    const parts = mine.filter((play) => play.showId === id && !play.gone);
    // Every title exists for every profile; only the saved positions differ.
    if (parts.length) return json({ video: { id, type: "show", seasons: [{ seq: 1, episodes: parts.map((play) => ({ id: play.id, seq: play.number, title: play.title, runtime: play.runtime, watchedToEndOffset: play.end, ...bookmark(play) })) }] } });
    return json({ name: "PathBoundError", message: "Failed to get" });
  }
  site.fetch = async (url, init) => {
    const { pathname, searchParams } = new URL(url);
    site.requests.push(pathname);
    await site.before?.(pathname, site);
    if (site.down) return new Response("", { status: 503 });
    let response;
    if (pathname === "/graphql") response = history(JSON.parse(init.body));
    else if (pathname.endsWith("/metadata")) response = metadata(Number(searchParams.get("movieid")));
    else if (pathname === "/settings/viewed") {
      const profile = site.profiles[site.open];
      response = new Response(site.signedIn ? `<script>{"userInfo":{"data":{"name":"${profile.name}","guid":"${site.open}","userGuid":"${site.open}"}}}</script>` : "<html>sign in</html>");
    } else throw new Error(`Unexpected request: ${pathname}`);
    await site.after?.(pathname, site);
    return response;
  };
  site.switchTo = (id) => { site.open = id; site.switches += 1; };
  return site;
}

export const PRIME = "https://www.primevideo.com";
export const AMAZON_UK = "https://www.amazon.co.uk";
export const CARA = "amzn1.actor.person.oid.MADEUPCARA";
export const DAN = "amzn1.actor.person.oid.MADEUPDAN";

/** A Prime Video play. progress undefined means the title can no longer be played. */
export const primeFilm = (id, at, extra = {}) => ({ id: `gti.film.${id}`, at, type: "movie", title: `Film ${id}`, progress: 98.5, ...extra });
export const primeEpisode = (number, at, extra = {}) => ({ id: `gti.ep.${number}`, at, type: "episode", season: "Some Show - Season 2", title: `Episode ${number}: Part ${number}`, progress: 97.25, ...extra });

/** Pages hold whole days, like the real list. Places in the list are opaque tokens. */
export function fakePrime(profiles, { site: address = PRIME, perPage = 20 } = {}) {
  const site = { profiles, open: CARA, signedIn: true, switches: 0, requests: [], sent: [], before: null, after: null, pageStatus: 200, answer: null, redirected: false };
  const base = address.includes("amazon.") ? "/gp/video" : "";
  const removal = { REMOVE: { partialURL: "/remove", query: { token: "REMOVAL-SECRET" } } };
  const raw = (play) => ({ actions: removal, children: [], gti: play.id, ...(play.undated ? {} : { time: play.at }), titleType: play.type, title: { href: "/detail/x", text: play.title } });
  function widgets(from) {
    const all = [...site.profiles[site.open].plays].sort((a, b) => b.at - a.at);
    const page = all.slice(from, from + perPage);
    const days = Map.groupBy(page, (play) => Math.floor(play.at / DAY));
    const titles = [...days.values()].map((plays) => ({
      date: "June 9, 2030",
      titles: plays.map((play) => (play.season ? { actions: removal, children: [raw(play)], gti: `season.${play.season}`, time: play.at, titleType: "season", title: { text: play.season } } : raw(play))),
    }));
    const more = all.length > from + perPage;
    return [{ widgetType: "page-title" }, { widgetType: "watch-history", content: { content: { titles, ...(more ? { nextToken: `${site.open}~${from + perPage}` } : {}) } } }];
  }
  const page = () => {
    const { name } = site.profiles[site.open];
    const data = (value) => `<script type="application/json">${JSON.stringify(value)}</script>`;
    return `<html><script>var a = 1;</script><div data-testid="active-profile-${name}"></div>${data({ init: { preparations: { body: { widgets: widgets(0) } } }, config: {} })}${data({ RequestContext: { customerID: "CUSTOMER" }, Profile: { currentProfileID: site.open, isChild: false } })}</html>`;
  };
  const progress = (id) => {
    const play = site.profiles[site.open].plays.find((entry) => entry.id === id);
    if (play?.failing) return { degradations: ["x"], playbackActions: [] };
    if (play?.progress === undefined) return { degradations: [], playbackActions: [] };
    return { degradations: [], progress: { percentage: play.progress, isLive: Boolean(play.live) }, playbackActions: [{ titleID: `playable.${id}`, isTrailer: Boolean(play.trailer), label: play.label ?? "Resume", playbackExperienceMetadata: { playbackEnvelope: "PLAYBACK-SECRET" } }] };
  };
  site.fetch = async (url, init) => {
    const { origin, pathname, searchParams } = new URL(url);
    if (origin !== address || !pathname.startsWith(base)) throw new Error(`Unexpected request: ${url}`);
    const path = pathname.slice(base.length);
    site.requests.push(path);
    site.sent.push({ url, init });
    await site.before?.(path, site);
    let response = site.answer?.(path, site);
    if (!response && !site.signedIn) { site.redirected = true; throw new TypeError("Failed to fetch"); }
    if (response) return response;
    if (path === "/settings/watch-history") response = new Response(page());
    else if (init.headers.Accept !== "application/json") response = new Response(page());
    else if (path === "/api/getWatchHistorySettingsPage") {
      const [, from] = JSON.parse(searchParams.get("widgetArgs")).nextToken.split("~");
      response = site.pageStatus === 200 ? json({ widgets: widgets(Number(from)) }) : new Response("", { status: site.pageStatus });
    } else if (path === "/api/enrichItemMetadata" && init.headers["x-requested-with"] === "WebSPA") {
      response = json({ enrichments: Object.fromEntries(JSON.parse(searchParams.get("titleIDsToEnrich")).map((id) => [id, progress(id)])) });
    } else throw new Error(`Unexpected request: ${path}`);
    await site.after?.(path, site);
    return response;
  };
  site.switchTo = (id) => { site.open = id; site.switches += 1; };
  site.address = address;
  return site;
}

export function fakePlekt() {
  const server = { base: PLEKT, historyId: "history-1", tokens: ["plkc_good"], firstSyncs: {}, stored: new Map(), uploads: [], calls: [], answer: null, imports: 0, review: 0 };
  const refuse = (status, code, extra = {}) => json({ error: code, code, ...extra }, status);
  function firstSync(body) {
    const row = server.firstSyncs[body.profile.id];
    if (body.action === "start") {
      if (!row || body.takeover) server.firstSyncs[body.profile.id] = { service: body.service, state: "importing", importId: `import-${++server.imports}`, cutoff: row?.cutoff ?? NOW, owner: server.caller };
      else if (row.state === "importing" && row.owner !== server.caller) return refuse(409, "COMPANION_IMPORT_ACTIVE");
    } else if (body.action === "finish") {
      if (body.importId !== row.importId) return refuse(409, "COMPANION_IMPORT_REPLACED");
      row.state = "finished";
    } else if (!row) server.firstSyncs[body.profile.id] = { service: body.service, state: "skipped", cutoff: NOW };
    const now = server.firstSyncs[body.profile.id];
    return json({ ok: true, state: now.state, cutoff: now.cutoff, ...(now.state === "importing" ? { importId: now.importId } : {}) });
  }
  function watches(body) {
    const row = server.firstSyncs[body.profile.id];
    if (!row) return refuse(409, "COMPANION_FIRST_SYNC_REQUIRED");
    if (body.importId && body.importId !== row.importId) return refuse(409, "COMPANION_IMPORT_REPLACED");
    if (row.state === "importing" && !body.importId) return refuse(409, "COMPANION_IMPORT_ACTIVE");
    server.uploads.push(body);
    return json({
      ok: true,
      results: body.items.map((item, index) => {
        const key = `${body.profile.id}|${item.serviceItemId}|${item.watchedAt}`;
        const known = server.stored.get(key);
        server.stored.set(key, { ...known, ...item });
        return { index, result: known ? "duplicate" : (item.progress ?? 100) >= 90 || item.serviceFinished ? "accepted" : "below_threshold" };
      }),
    });
  }
  server.fetch = async (url, init) => {
    const path = new URL(url).pathname.replace(/^.*\/api\/companion\//, "");
    server.caller = init.headers.Authorization;
    server.calls.push({ url, path, init });
    const special = await server.answer?.(path, init);
    if (special) return special;
    if (!server.tokens.includes(server.caller.replace("Bearer ", ""))) return refuse(401, "COMPANION_TOKEN_INVALID");
    if (path === "status") {
      return json({ ok: true, contract: 1, minimumExtensionVersion: "0.1.0", historyId: server.historyId, review: { total: server.review, reasons: {} }, firstSyncs: Object.entries(server.firstSyncs).map(([id, row]) => ({ service: row.service ?? "netflix", profile: { id }, state: row.state, cutoff: row.cutoff })) });
    }
    const body = JSON.parse(init.body);
    if (body.historyId !== server.historyId) return refuse(409, "COMPANION_HISTORY_CHANGED");
    return path === "first-sync" ? firstSync(body) : watches(body);
  };
  server.refuse = refuse;
  server.titles = () => [...server.stored.values()].map((item) => item.serviceItemId).sort();
  return server;
}

/** Storage that copies on the way in and out, and can stop the worker at the nth write. */
export function fakeStorage(data = {}) {
  const area = {
    data,
    writes: 0,
    stopAt: Infinity,
    get: async (key) => (key in data ? { [key]: structuredClone(data[key]) } : {}),
    async set(values) {
      area.writes += 1;
      if (area.writes >= area.stopAt) throw new Error("the worker was stopped");
      Object.assign(data, structuredClone(values));
    },
    clear: async () => { for (const key of Object.keys(data)) delete data[key]; },
  };
  return area;
}

/** site is the Netflix stand-in and prime the Prime Video one. engine and worker() are for `service`. */
export async function setUp({ site, prime, server = fakePlekt(), area = fakeStorage(), base = PLEKT, token = "plkc_good", profile = { id: ANNA, name: "Anna" }, primeProfile = { id: CARA, name: "Cara" }, service = site ? "netflix" : "primevideo", accepted = { netflix: WARNING_VERSION, primevideo: WARNING_VERSION } }) {
  const clock = { now: NOW };
  const granted = { all: true, refused: [] };
  const state = createState(area);
  const primeOrigin = prime ? new URL(prime.address).origin : null;
  const answer = (url, init) => {
    const { origin } = new URL(url);
    return origin === "https://www.netflix.com" ? site.fetch(url, init) : prime && origin === primeOrigin ? prime.fetch(url, init) : server.fetch(url, init);
  };
  const now = () => clock.now;
  const watching = (watched) => () => { const from = watched.switches; return { count: () => watched.switches - from, stop() {} }; };
  /** A new worker over the same storage, as after the browser stopped the last one. */
  const worker = (id = service) => {
    let stopped = new AbortController();
    const requests = { stop: () => stopped.abort(), start: () => { stopped = new AbortController(); } };
    const route = (url, init) => {
      const { signal } = stopped;
      if (signal.aborted) return Promise.reject(signal.reason);
      return Promise.race([answer(url, init), new Promise((_, reject) => { signal.addEventListener("abort", () => reject(signal.reason)); })]);
    };
    const parts = { fetch: route, now, sleep: async (ms) => { clock.now += ms; } };
    return createSync({
      service: id, state, now, requests, fetch: route,
      hasPermission: async (pattern) => !granted.refused.some((part) => pattern.includes(part)),
      adapter: id === "netflix"
        ? createNetflix({ ...parts, watchSwitches: watching(site) })
        : createPrimeVideo({ ...parts, watchSwitches: watching(prime), watchSignIn: () => ({ seen: () => prime.redirected, stop() {} }) }),
      version: "0.1.0",
      client: async () => ({ version: "0.1.0", browser: "test", timeZone: "UTC" }),
    });
  };
  await state.saveSettings({
    base, token, interval: 60, accepted,
    netflix: { on: Boolean(site), profile: site ? profile : null },
    primevideo: { on: Boolean(prime), profile: prime ? primeProfile : null, site: prime?.address },
  });
  const own = service === "netflix" ? ANNA : CARA;
  return { site, prime, server, area, state, clock, granted, worker, engine: worker(), scope: (id = own, at = base) => state.scope(`scope|${at}|${service}|${id}`) };
}
