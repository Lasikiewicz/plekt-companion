// Reads the Prime Video watch history of the profile that is open in this browser.
// None of these routes are documented by Amazon. What was learned about them:
// - The history page holds the open profile's id and the newest entries together, so one request gives both.
// - Later pages and progress say nothing about whose they are.
// - The date of an entry is the end of its latest session. Each title is listed once.
// - Titles that can no longer be played have no progress, and trailers among them have lost their mark.
// Entries also carry a removal action, and progress answers carry playback credentials. Neither is ever
// kept or used: the parsers below pick out the few fields that are needed and drop the rest.
import { datesOf, entriesSince } from "./entries.js";
import { createPace } from "./pace.js";
import { isSignInPath } from "./switches.js";
import { Problem } from "../lib/problems.js";
import { historyUrl } from "../lib/services.js";

const MINUTE = 60_000;
const DAY = 24 * 60 * MINUTE;
const TIMEOUT_MS = 30_000;
const PROGRESS_SIZE = 20;
const PROGRESS_TRIES = 3;
// Something still playing gets a new date when it stops, and would then look like a second watch.
export const SETTLE_MS = 30 * MINUTE;
const WANTED = JSON.stringify({ placement: "HOVER", playback: true, watchlist: false, preorder: false });

const isObject = (value) => Boolean(value) && typeof value === "object";
const isText = (value) => typeof value === "string" && value.trim() !== "";
const changed = (detail) => new Problem("service_changed", { detail });

// Prime Video writes these in the language of the site.
const SEASON_WORD = "season|series|staffel|saison|temporada|stagione|seizoen|säsong|sæson|sesong|kausi|sezon";
const EPISODE_WORD = "episode|folge|épisode|episodio|episódio|aflevering|avsnitt|afsnit|jakso|odcinek|bölüm";
const SEASON = [new RegExp(`^(.*[^\\s\\-–\\u2014:,(])[\\s\\-–\\u2014:,(]+(?:${SEASON_WORD})\\s+(\\d{1,4})\\)?$`, "iu"), /^(.*\S)\s+S(\d{1,3})$/u, /^(.*\S)\s*シーズン\s*(\d{1,3})$/u];
const EPISODE = [new RegExp(`^(?:${EPISODE_WORD})\\s+(\\d{1,5})(?:\\s*[:.\\-–\\u2014]\\s*(.*))?$`, "iu"), /^第\s*(\d{1,5})\s*話\s*(.*)$/u];
const EXTRA = /(?<!\p{L})(?:trailer|tráiler|teaser|clip|bonus|bande[- ]annonce|予告編?)s?(?!\p{L})/iu;

/** Takes off language and picture notes such as "[OV]" and "(4K UHD)", which are not part of the name. */
const withoutNotes = (text) => text.replace(/(?:\s*(?:\[[^\]]*\]|\((?:4K|UHD|Ultra HD)[^)]*\)))+$/iu, "").trim() || text.trim();

/** "Some Show - Season 2" gives the show's name and 2. */
export function parseSeason(text) {
  const name = withoutNotes(text);
  for (const pattern of SEASON) {
    const [, show, season] = pattern.exec(name) ?? [];
    if (show) return { title: withoutNotes(show), season: Number(season) };
  }
  return { title: name };
}

/** "Episode 3: The Title" gives the title and 3. With no title, "Episode 3" stays as it is. */
export function parseEpisode(text) {
  const name = text.trim();
  for (const pattern of EPISODE) {
    const [, episode, title] = pattern.exec(name) ?? [];
    if (episode) return { episodeTitle: title?.trim() || name, episode: Number(episode) };
  }
  return { episodeTitle: name };
}

function parseEntry(raw, season) {
  const watchedAt = raw?.time ?? null; // null: Prime Video gave no date
  if (!isText(raw?.gti) || (watchedAt !== null && !(Number.isInteger(watchedAt) && watchedAt > 0)) || !isText(raw.title?.text)) return null;
  const entry = { id: raw.gti, watchedAt };
  if (isText(season?.title?.text)) return { ...entry, kind: "episode", known: true, ...parseSeason(season.title.text), ...parseEpisode(raw.title.text) };
  // An episode outside a season names no show, so Plekt asks about it.
  if (raw.titleType === "episode") return { ...entry, kind: "episode", known: true, title: raw.title.text.trim() };
  return { ...entry, kind: "movie", known: raw.titleType === "movie", title: withoutNotes(raw.title.text) };
}

/** One page of history from the list of widgets: { entries, unreadable, next }. */
export function parseHistory(widgets) {
  const content = Array.isArray(widgets) ? widgets.find((widget) => widget?.widgetType === "watch-history")?.content?.content : null;
  if (!isObject(content)) throw changed("history shape");
  // An empty history has a message where the titles would be.
  if (!Array.isArray(content.titles)) {
    if (isText(content.message) || isText(content.header)) return { entries: [], unreadable: 0, next: null };
    throw changed("history shape");
  }
  const found = content.titles.flatMap((day) => day?.titles ?? []).flatMap((title) => (title?.children?.length
    ? title.children.map((child) => parseEntry(child, title))
    : [title?.titleType === "season" ? null : parseEntry(title)]));
  const entries = found.filter(Boolean);
  if (found.length && !entries.length) throw changed("history entries");
  if (entries.length > 1 && !datesOf(entries).length) throw changed("history dates");
  return { entries, unreadable: found.length - entries.length, next: isText(content.nextToken) ? content.nextToken : null };
}

const decode = (text) => text.replace(/&#(x[0-9a-f]+|\d+);/gi, (_, code) => String.fromCodePoint(code[0].toLowerCase() === "x" ? parseInt(code.slice(1), 16) : Number(code)))
  .replaceAll("&quot;", '"').replaceAll("&lt;", "<").replaceAll("&gt;", ">").replaceAll("&amp;", "&");

/** The open profile and the newest history, from the page's own data. widgets is null when the page has none. */
export function parseDocument(html) {
  const ids = new Set();
  let widgets = null;
  for (const [, text] of html.matchAll(/<script\b[^>]*>\s*(\{[\s\S]*?)<\/script>/gi)) {
    if (!text.includes('"currentProfileID"') && !text.includes('"watch-history"')) continue;
    let data;
    try { data = JSON.parse(text); } catch { continue; }
    if (isText(data.Profile?.currentProfileID)) ids.add(data.Profile.currentProfileID);
    widgets ??= data.init?.preparations?.body?.widgets ?? null;
  }
  const names = new Set([...html.matchAll(/data-testid="active-profile-([^"]{1,200})"/g)].map((match) => decode(match[1])));
  return { profile: ids.size === 1 ? { id: [...ids][0], name: names.size === 1 ? [...names][0] : "" } : null, widgets };
}

/** What one title's progress answer says, or undefined when the service could not work it out this time. */
export function parseProgress(answer) {
  if (!isObject(answer)) return undefined;
  const { percentage, isLive } = answer.progress ?? {};
  const known = Number.isFinite(percentage) && percentage >= 0;
  if (!known && answer.degradations?.length) return undefined;
  const actions = Array.isArray(answer.playbackActions) ? answer.playbackActions : [];
  // An action's own titleID is often another id than the entry's, so it cannot tell whose action it is.
  const feature = actions.find((action) => !action?.isTrailer);
  const [, season, episode] = /\bS(\d{1,4})\s*E(\d{1,5})\b/.exec(feature?.label ?? "") ?? [];
  return {
    // Slightly over 100 is normal for a finished title. Never rounded up, so it cannot pass a threshold by rounding.
    ...(known ? { progress: Math.min(100, Math.floor(percentage * 100) / 100) } : {}),
    live: isLive === true,
    onlyTrailer: actions.length > 0 && !feature,
    playable: actions.length > 0,
    ...(season ? { season: Number(season), episode: Number(episode) } : {}),
  };
}

/** One history entry as Plekt expects it. */
export function buildItem(entry, found) {
  const named = EXTRA.test(entry.episodeTitle ?? entry.title);
  let contentType = entry.known ? "main" : "unknown";
  if (!found?.playable && named) contentType = "unknown";
  if (found?.live) contentType = "other";
  // A real title can be left with only a trailer to play. Unless the name says trailer too, Plekt asks.
  if (found?.onlyTrailer) contentType = named ? "trailer" : "unknown";
  const item = { kind: entry.kind, contentType, serviceItemId: entry.id, title: entry.title, watchedAt: entry.watchedAt };
  if (entry.episodeTitle) item.episodeTitle = entry.episodeTitle;
  if (entry.kind === "episode") {
    const season = entry.season ?? found?.season;
    const episode = entry.episode ?? found?.episode;
    if (season !== undefined) item.season = season;
    if (episode !== undefined) item.episode = episode;
  }
  if (found?.progress !== undefined) item.progress = found.progress;
  return item;
}

/** watchSwitches(site) starts watching for profile switches; watchSignIn(site) for redirects to a sign-in page. */
export function createPrimeVideo({ fetch, watchSwitches, watchSignIn, sleep, now }) {
  const takeTurn = createPace({ sleep, now });

  async function request(site, url, headers) {
    await takeTurn();
    const signIn = watchSignIn(site);
    let response;
    try {
      response = await fetch(url, { credentials: "include", cache: "no-store", signal: AbortSignal.timeout(TIMEOUT_MS), headers });
    } catch {
      await sleep(250); // the browser reports the redirect separately, and it can come just after the failure
      throw new Problem(signIn.seen() ? "sign_in_again" : "service_unreachable");
    } finally {
      signIn.stop();
    }
    if (response.status === 401 || isSignInPath(response.url || url)) throw new Problem("sign_in_again");
    const retryAfterMs = Math.min(Number(response.headers.get("retry-after")) || 0, 3600) * 1000;
    if (response.status === 403) throw new Problem("service_refused", { retryAfterMs });
    // 503 is how Amazon turns away a browser it takes for a robot. 202 and 405 come with its other challenges.
    if ([202, 405, 429, 503].includes(response.status)) throw new Problem("service_busy", { detail: String(response.status), retryAfterMs });
    return response;
  }

  /** The history page: who is open, and the newest entries. */
  async function readDocument(site) {
    const response = await request(site, historyUrl("primevideo", site), { Accept: "text/html" });
    if (response.status >= 500) throw new Problem("service_error", { detail: `page ${response.status}` });
    const html = await response.text().catch(() => "");
    if (/validateCaptcha|captcha-delivery|awsWafCookieDomainList/i.test(html) && !html.includes('"currentProfileID"')) throw new Problem("service_busy", { detail: "challenge" });
    const { profile, widgets } = parseDocument(html);
    if (!profile) throw new Problem("profile_unreadable");
    return { profile, widgets };
  }

  async function readJson(site, route, query, headers = {}) {
    const url = new URL(`${site}${site.includes("amazon.") ? "/gp/video" : ""}/api/${route}`);
    for (const [name, value] of Object.entries(query)) url.searchParams.set(name, value);
    const response = await request(site, url.href, { Accept: "application/json", ...headers });
    return { status: response.status, body: response.ok ? await response.json().catch(() => null) : null };
  }

  /** A later page. The place in the list is Amazon's own token, which may stop working after a while. */
  async function readPage(site, cursor, failures) {
    const { status, body } = await readJson(site, "getWatchHistorySettingsPage", { widgetArgs: JSON.stringify({ nextToken: cursor }) });
    if (status >= 200 && status < 300) {
      const page = parseHistory(body?.widgets);
      if (page.next === cursor) throw changed("history cursor");
      delete failures.page;
      return page;
    }
    // The same place is tried once more later. After that the list is read from the top again, now and then.
    failures.page = (failures.page || 0) + 1;
    throw Object.assign(new Problem("service_error", { detail: `history ${status}` }), { restart: failures.page % 4 === 2 });
  }

  async function readProgress(site, ids, failures) {
    const found = new Map();
    for (let from = 0; from < ids.length; from += PROGRESS_SIZE) {
      const part = ids.slice(from, from + PROGRESS_SIZE);
      const { status, body } = await readJson(site, "enrichItemMetadata", { metadataToEnrich: WANTED, titleIDsToEnrich: JSON.stringify(part) }, { "x-requested-with": "WebSPA" });
      if (status >= 500) throw new Problem("service_error", { detail: `progress ${status}` });
      if (!isObject(body?.enrichments)) throw changed(`progress ${status}`);
      const answers = part.map((id) => [id, parseProgress(body.enrichments[id])]);
      if (answers.every(([id]) => !isObject(body.enrichments[id]))) throw changed("progress missing");
      const missing = answers.filter(([, answer]) => !answer).map(([id]) => id);
      // One title that keeps failing must not hold up the rest for ever.
      for (const id of missing) failures[id] = (failures[id] || 0) + 1;
      if (missing.some((id) => failures[id] < PROGRESS_TRIES)) throw new Problem("service_error", { detail: "progress" });
      for (const [id, answer] of answers) found.set(id, answer);
    }
    return found;
  }

  /** Reads one pinned profile for the length of one sync. Call close() afterwards. */
  function open(profileId, site) {
    const switches = watchSwitches(site);
    let checkedAt = -1; // the switch count at the last successful check

    async function readOpen() {
      const count = switches.count();
      const { profile, widgets } = await readDocument(site);
      if (profile.id !== profileId) throw new Problem("wrong_profile");
      checkedAt = count;
      return parseHistory(widgets);
    }

    return {
      /**
       * One page of history, newest first, with progress. failures is kept by the caller between syncs.
       * The open profile is checked before and after, and any switch between, even there and back, discards
       * the page. next is null once everything back to `until` has been read.
       */
      async readBatch(cursor, until, failures) {
        const start = switches.count();
        let page;
        if (cursor) {
          if (checkedAt !== start) await readOpen();
          page = await readPage(site, cursor, failures);
        } else {
          page = await readOpen(); // the entries and the profile come in one answer
        }
        const time = now();
        const wanted = entriesSince(page.entries, until).filter((entry) => time - entry.watchedAt >= SETTLE_MS);
        const found = await readProgress(site, [...new Set(wanted.map((entry) => entry.id))], failures);
        // A title started again meanwhile has moved to the top with a new date, and its progress is no longer for this play.
        const moved = new Map();
        if (cursor || wanted.length) for (const entry of (await readOpen()).entries) moved.set(entry.id, entry.watchedAt);
        if (switches.count() !== start) throw new Problem("profile_switched");
        const times = datesOf(page.entries);
        return {
          items: wanted.filter((entry) => (moved.get(entry.id) ?? entry.watchedAt) === entry.watchedAt).map((entry) => buildItem(entry, found.get(entry.id))),
          newest: Math.max(0, ...times),
          read: page.entries.length,
          unreadable: page.unreadable,
          gaps: [],
          // Entries are in order by day only, so one day more than asked is read.
          next: Math.min(Infinity, ...times) < until - DAY ? null : page.next,
        };
      },
      /** Prime Video has shown no broken entries, so nothing is ever skipped. */
      retryGap: async () => null,
      close: () => switches.stop(),
    };
  }

  return { readOpenProfile: async (site) => (await readDocument(site)).profile, open };
}
