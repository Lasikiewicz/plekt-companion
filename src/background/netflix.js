// Reads the Netflix viewing history of the profile that is open in this browser.
// None of these routes are documented by Netflix. What was learned about them:
// - History answers for any profile of the account that is asked for by id, so its answer never
//   proves which profile is open. Only the settings page does.
// - Progress is always for the open profile and says nothing about whose it is.
// - One broken entry makes every page that includes it fail.
import { Problem } from "../lib/problems.js";

const SITE = "https://www.netflix.com";
export const NETFLIX_PATTERN = `${SITE}/*`;
const HISTORY_QUERY = { id: "d17f5a15-6eff-464c-8099-1a1fe5a4d82c", version: 102 };
const PAGE_SIZE = 50;
const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const MAX_SESSION_MS = 7 * DAY;
const TIMEOUT_MS = 30_000;
// Netflix cuts off a signed-in browser for a long while when it is asked too much. That happened at about
// 6 requests a second for 9 minutes; its limit is not known. So every request goes through one slow line:
// a short burst for an everyday sync or a click, then one request every 5 seconds.
export const BURST = 10;
export const EVERY_MS = 5000;
const FIRST_DATE = Date.UTC(2007, 0, 1); // Netflix had no streaming before this
// A title that was just started may have no saved position yet, so it waits for a later sync.
const SETTLE_MS = 6 * HOUR;
const PROGRESS_TRIES = 3;
const CHANGED = new Set(["FAILED_PRECONDITION", "BAD_REQUEST", "UNIMPLEMENTED"]);

const wholeNumber = (value) => (Number.isInteger(value) && value >= 0 ? value : undefined);
const cursorAt = (time) => btoa(`${time}:0`); // everything watched at or before this time
const isObject = (value) => Boolean(value) && typeof value === "object";

function cursorTime(cursor) {
  try {
    const time = Number(atob(cursor).split(":")[0]);
    if (Number.isInteger(time) && time > 0) return time;
  } catch { /* handled below */ }
  throw new Problem("service_changed", { detail: "history cursor" });
}

/** Text from the page's script data, where characters may be written as \x20. */
function pageText(raw) {
  try {
    return JSON.parse(`"${raw.replace(/\\x([0-9a-f]{2})/gi, "\\u00$1")}"`);
  } catch {
    return "";
  }
}

/** The open profile, from the settings page's own data. The rest of the page is not kept. */
export function parseOpenProfile(html) {
  const ids = new Set([...html.matchAll(/"userGuid"\s*:\s*"([A-Z0-9]{10,64})"/g)].map((match) => match[1]));
  if (ids.size !== 1) return null;
  const name = /"userInfo"\s*:\s*\{\s*"data"\s*:\s*\{[^{}]{0,200}?"name"\s*:\s*"((?:[^"\\]|\\.){0,200})"/.exec(html)?.[1] ?? "";
  return { id: [...ids][0], name: pageText(name) };
}

function parseEntry(node) {
  const video = node?.video;
  if (!Number.isInteger(node?.lastWatchedTimeMs) || !["number", "string"].includes(typeof video?.videoId)) return null;
  const episode = video.__typename === "Episode" || Boolean(video.parentShow);
  const owner = episode ? video.parentShow : video;
  if (!["number", "string"].includes(typeof owner?.videoId)) return null;
  // Netflix forgets the name of some titles it removed. The stand-in name waits for review in Plekt,
  // and its id keeps a choice made for one episode with the other episodes of the same show.
  const title = typeof owner.title === "string" && owner.title.trim() ? owner.title : `Unnamed Netflix ${episode ? "show" : "film"} ${owner.videoId}`;
  return {
    id: String(video.videoId),
    progressId: String(owner.videoId),
    kind: episode ? "episode" : "movie",
    known: video.__typename === "Episode" || video.__typename === "Movie",
    title,
    episodeTitle: episode && typeof video.title === "string" ? video.title : "",
    watchedAt: node.lastWatchedTimeMs,
  };
}

/** Keeps only the numbers that are needed: { videos: { id: {...} } }, or null when Netflix has none. */
export function parseProgress(body) {
  const video = body?.video;
  if (!isObject(video)) return null;
  const pick = (entry, extra) => ({
    runtime: entry.runtime,
    end: entry.watchedToEndOffset,
    offset: entry.bookmark?.offset,
    date: entry.bookmark?.watchedDate,
    ...extra,
  });
  if (video.type === "movie") return { [video.id]: pick(video, { year: wholeNumber(video.year) }) };
  if (!Array.isArray(video.seasons)) throw new Problem("service_changed", { detail: "progress shape" });
  return Object.fromEntries(video.seasons.flatMap((season) => (season.episodes ?? [])
    .map((episode) => [episode.id, pick(episode, { season: wholeNumber(season.seq), episode: wholeNumber(episode.seq) })])));
}

/** One history entry as Plekt expects it. Returns null while a very recent play has no usable position yet. */
export function buildItem(entry, progress, now) {
  const item = {
    kind: entry.kind,
    contentType: entry.known ? "main" : "unknown",
    serviceItemId: entry.id,
    title: entry.title,
    watchedAt: entry.watchedAt,
  };
  if (entry.episodeTitle) item.episodeTitle = entry.episodeTitle;
  for (const field of ["year", "season", "episode"]) if (progress?.[field] !== undefined) item[field] = progress[field];
  // A position saved before this play began belongs to an earlier one, or to another profile.
  const sessionMs = progress ? progress.date - entry.watchedAt : Number.NaN;
  const usable = progress?.runtime > 0 && progress.offset >= 0 && sessionMs >= 0 && sessionMs <= MAX_SESSION_MS;
  if (!usable) return now - entry.watchedAt < SETTLE_MS ? null : item;
  item.progress = Math.min(100, Math.round((progress.offset / progress.runtime) * 1000) / 10);
  item.sessionMs = Math.round(sessionMs);
  if (entry.kind === "episode" && progress.end > 0 && progress.offset >= progress.end) item.serviceFinished = true;
  return item;
}

/** watchSwitches() starts watching for profile switches and returns { count(), stop() }. */
export function createNetflix({ fetch, watchSwitches, sleep, now }) {
  let allowance = BURST;
  let countedAt = now();
  async function takeTurn() {
    const time = now();
    allowance = Math.min(BURST, allowance + Math.max(0, time - countedAt) / EVERY_MS) - 1;
    countedAt = time;
    if (allowance < 0) await sleep(-allowance * EVERY_MS);
  }

  async function request(path, init = {}) {
    await takeTurn();
    let response;
    try {
      response = await fetch(`${SITE}${path}`, { credentials: "include", cache: "no-store", signal: AbortSignal.timeout(TIMEOUT_MS), ...init });
    } catch {
      throw new Problem("service_unreachable");
    }
    if (response.status === 401) throw new Problem("signed_out");
    if (response.status === 429 || response.status === 403) throw new Problem("service_busy", { retryAfterMs: Math.min(Number(response.headers.get("retry-after")) || 0, 3600) * 1000 });
    return response;
  }

  async function readOpenProfile() {
    const response = await request("/settings/viewed");
    if (response.status >= 500) throw new Problem("service_error", { detail: `settings ${response.status}` });
    if (/\/(?:login|signin)/i.test(new URL(response.url || SITE).pathname)) throw new Problem("signed_out");
    const profile = parseOpenProfile(await response.text().catch(() => ""));
    if (!profile) throw new Problem("profile_unreadable");
    return profile;
  }

  /** One page, or null when Netflix fails to build it. */
  async function readHistory(profileId, cursor, first) {
    const response = await request("/graphql", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        operationName: "ViewingHistoryPaginated",
        variables: { profileGuid: profileId, first, ...(cursor ? { after: cursor } : {}) },
        extensions: { persistedQuery: HISTORY_QUERY },
      }),
    });
    if (response.status >= 500) return null;
    const body = await response.json().catch(() => null);
    if (!response.ok || !isObject(body)) throw new Problem("service_changed", { detail: `history ${response.status}` });
    if (body.errors?.length) {
      const types = body.errors.flatMap((error) => [error?.extensions?.code, error?.extensions?.errorType]);
      if (types.includes("UNAUTHENTICATED")) throw new Problem("signed_out");
      const changed = types.find((type) => CHANGED.has(type) || type === "PERSISTED_QUERY_NOT_FOUND");
      if (changed) throw new Problem("service_changed", { detail: `history ${changed}` });
      return null;
    }
    const profile = body.data?.profile;
    const page = profile?.viewingHistoryPaginated;
    if (!Array.isArray(page?.edges) || typeof page.pageInfo?.hasNextPage !== "boolean") throw new Problem("service_changed", { detail: "history shape" });
    if (profile.guid !== profileId) throw new Problem("profile_switched");
    const entries = page.edges.map((edge) => parseEntry(edge?.node)).filter(Boolean);
    if (page.edges.length && !entries.length) throw new Problem("service_changed", { detail: "history entries" });
    if (page.pageInfo.hasNextPage && !page.pageInfo.endCursor) throw new Problem("service_changed", { detail: "history cursor" });
    return { entries, unreadable: page.edges.length - entries.length, next: page.pageInfo.hasNextPage ? page.pageInfo.endCursor : null, cursor, first };
  }

  /** The largest page that works, or null when the very next entry is broken. */
  async function readLargest(profileId, cursor) {
    for (let first = PAGE_SIZE; first >= 1; first = Math.floor(first / 2)) {
      const page = await readHistory(profileId, cursor, first);
      if (page) return page;
    }
    return null;
  }

  /**
   * The exact time of the broken entry that comes next. When two broken entries sit very close
   * together, a good one between them can be passed over, so the whole range is kept for later.
   */
  async function findBroken(profileId, cursor) {
    const top = cursor ? cursorTime(cursor) : now() + DAY;
    const works = async (back) => Boolean(await readHistory(profileId, cursorAt(top - back), 1));
    const furthest = top - FIRST_DATE;
    let fails = 0;
    let step = 1;
    while (!(await works(Math.min(step, furthest)))) {
      if (step >= furthest) throw new Problem("service_error", { detail: "history" });
      fails = step;
      step *= 2;
    }
    step = Math.min(step, furthest);
    while (step - fails > 1) {
      const middle = Math.floor((step + fails) / 2);
      if (await works(middle)) step = middle;
      else fails = middle;
    }
    const at = top - fails;
    return { at, to: cursor ? top : at };
  }

  async function readPage(profileId, cursor) {
    const gaps = [];
    for (let from = cursor; ;) {
      const page = await readLargest(profileId, from);
      if (page) return { ...page, gaps };
      const gap = await findBroken(profileId, from);
      // Once more, in case it was only a short failure.
      const again = await readHistory(profileId, from, 1);
      if (again) return { ...again, gaps };
      gaps.push(gap);
      from = cursorAt(gap.at - 1);
    }
  }

  /** One title's saved positions, null when Netflix has none, or undefined when the request keeps failing. */
  async function readProgress(id) {
    for (let attempt = 1; ; attempt += 1) {
      // No answer at all is not tried again here: it may be Netflix's limit, and asking more makes it last longer.
      const response = await request(`/nq/website/memberapi/release/metadata?movieid=${encodeURIComponent(id)}`);
      if (response.status === 404) return null;
      if (response.ok) {
        const body = await response.json().catch(() => undefined);
        if (isObject(body)) return parseProgress(body);
      }
      if (attempt === PROGRESS_TRIES) return undefined;
      await sleep(1000 * attempt);
    }
  }

  /** Reads one pinned profile for the length of one sync. Call close() afterwards. */
  function open(profileId) {
    const switches = watchSwitches();
    const seen = new Map();
    let checkedAt = -1; // the switch count at the last successful check

    async function assertOpen() {
      const count = switches.count();
      const profile = await readOpenProfile();
      if (profile.id !== profileId) throw new Problem("wrong_profile");
      checkedAt = count;
    }

    /** Runs one batch between two profile checks. Any switch during it, even there and back, discards it. */
    async function guarded(read) {
      const start = switches.count();
      if (checkedAt !== start) await assertOpen();
      const fresh = new Map();
      const result = await read(fresh);
      await assertOpen();
      if (switches.count() !== start) throw new Problem("profile_switched");
      for (const [id, progress] of fresh) seen.set(id, progress);
      return result;
    }

    async function withProgress(page, until, failures, fresh) {
      const wanted = page.entries.filter((entry) => entry.watchedAt >= until);
      const ids = [...new Set(wanted.map((entry) => entry.progressId))].filter((id) => !seen.has(id) && !fresh.has(id));
      for (const id of ids) {
        const progress = await readProgress(id);
        if (progress === undefined) {
          // One title that keeps failing must not hold up the rest for ever.
          failures[id] = (failures[id] || 0) + 1;
          if (failures[id] < PROGRESS_TRIES) throw new Problem("service_error", { detail: "progress" });
        }
        fresh.set(id, progress ?? null);
      }
      if (ids.length >= 10 && ids.every((id) => !fresh.get(id))) throw new Problem("service_changed", { detail: "progress missing" });
      // A title started again meanwhile has moved to the top with a new date, and its position is no longer for this play.
      const again = await readHistory(profileId, page.cursor, page.first);
      const still = again && new Set(again.entries.map((entry) => `${entry.id}|${entry.watchedAt}`));
      const time = now();
      const items = [];
      for (const entry of wanted) {
        if (still && !still.has(`${entry.id}|${entry.watchedAt}`)) continue;
        const progress = (fresh.get(entry.progressId) ?? seen.get(entry.progressId))?.[entry.id];
        const item = buildItem(entry, progress, time);
        if (item) items.push(item);
      }
      return items;
    }

    return {
      /**
       * One page of history, newest first, with progress. failures is kept by the caller between syncs.
       * next is null once everything back to `until` has been read.
       */
      readBatch: (cursor, until, failures) => guarded(async (fresh) => {
        const page = await readPage(profileId, cursor);
        const items = await withProgress(page, until, failures, fresh);
        const oldest = page.entries.at(-1)?.watchedAt ?? Infinity;
        return {
          items,
          newest: page.entries[0]?.watchedAt ?? 0,
          read: page.entries.length,
          unreadable: page.unreadable,
          gaps: page.gaps,
          next: oldest < until ? null : page.next,
        };
      }),
      /** Tries a skipped range again. Returns its items, or null while any of it is still broken. */
      retryGap: ({ at, to }, failures) => guarded(async (fresh) => {
        const items = [];
        let cursor = cursorAt(to);
        for (let count = 0; cursor && count < PAGE_SIZE; count += 1) {
          const page = await readHistory(profileId, cursor, 1);
          if (!page) return null;
          if (!page.entries.length || page.entries[0].watchedAt < at) break;
          items.push(...await withProgress(page, 0, failures, fresh));
          cursor = page.next;
        }
        return items;
      }),
      close: () => switches.stop(),
    };
  }

  return { readOpenProfile, open };
}
