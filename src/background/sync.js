// One sync: ask Plekt how things stand, send what is waiting, read new history, send that.
// The browser can stop the worker at any point, so a page's items and the next position are
// always saved together, and an item leaves the queue only after Plekt has answered for it.
// Each service has its own engine, so a long import or a problem in one never holds up the other.
import { HistoryChanged, MAX_ITEMS, TooLarge, callPlekt, readStatus } from "./plekt.js";
import { newScope, scopeKey } from "./state.js";
import { parseAddress } from "../lib/address.js";
import { Problem, mayTryAlone, nextTry } from "../lib/problems.js";
import { hasAccepted, sitePattern } from "../lib/services.js";

const HOUR = 3_600_000;
const OVERLAP_MS = 48 * HOUR; // read again each time, because progress can arrive late from a TV
const KEEP_SENT_MS = 72 * HOUR;
const RETRY_GAP_MS = 24 * HOUR;

/** The settings changed while a sync was running. It ends quietly and a new one starts. */
class Cancelled extends Error {}

const sentKey = (item) => `${item.serviceItemId}|${item.watchedAt}`;
const sentValue = (item) => `${item.progress ?? ""}|${item.sessionMs ?? ""}|${item.serviceFinished ? 1 : 0}`;

/** adapter reads the service: open(profileId, site) gives { readBatch, retryGap, close }. */
export function createSync({ service, adapter, state, fetch, hasPermission, now, version, client, requests, onChange = () => {} }) {
  let running = null;
  let generation = 0;

  async function connect() {
    const settings = await state.settings();
    if (!settings.base || !settings.token) throw new Problem("not_connected");
    if (!(await hasPermission(parseAddress(settings.base).pattern))) throw new Problem("plekt_permission");
    return settings;
  }

  async function context() {
    const mine = generation; // before the settings are read, so a change during that counts too
    const settings = await connect();
    const { on, profile, site } = settings[service];
    if (!on || !profile) throw new Problem("choose_profile");
    if (!hasAccepted(settings, service)) throw new Problem("accept_first");
    if (!(await hasPermission(sitePattern(site)))) throw new Problem("service_permission");
    const key = scopeKey(settings.base, service, profile.id);
    const details = await client();
    return {
      key,
      profile,
      site,
      target: { base: settings.base, token: settings.token },
      assertCurrent: () => { if (mine !== generation) throw new Cancelled(); },
      envelope: (historyId, importId) => ({
        contract: 1,
        historyId,
        ...(importId ? { importId } : {}),
        client: details,
        service,
        profile: { id: profile.id, name: profile.name },
      }),
    };
  }

  const save = async (ctx, scope) => { await state.saveScope(ctx.key, scope); onChange(); };

  /** Loads the scope and brings it in line with what Plekt says about this profile. */
  async function prepare(ctx) {
    const status = await readStatus(fetch, ctx.target, version);
    let scope = await state.scope(ctx.key);
    // A replaced history takes the queue, the checkpoints and the first-sync choice with it.
    if (scope?.historyId !== status.historyId) scope = newScope(status.historyId);
    const first = status.firstSyncs.find((entry) => entry.service === service && entry.profile?.id === ctx.profile.id) ?? null;
    scope.firstSync = first?.state ?? null;
    await state.saveReview(status.review?.total ?? 0);
    ctx.cutoff = first?.cutoff ?? 0;
    if (scope.importId && first?.state !== "importing") {
      // Finished, either here with a lost answer or in another browser that took over.
      dropImport(scope);
    }
    await save(ctx, scope);
    return scope;
  }

  const changeFirstSync = (ctx, scope, action, extra = {}) => callPlekt(fetch, ctx.target, "first-sync", { ...ctx.envelope(scope.historyId, extra.importId), ...extra, action });

  async function beginImport(ctx, scope, takeover) {
    const answer = await changeFirstSync(ctx, scope, "start", takeover ? { takeover: true } : {});
    if (answer.state !== "importing" || !answer.importId) return;
    Object.assign(scope, { importId: answer.importId, firstSync: "importing", pass: null, queue: [], sent: {} });
    await save(ctx, scope);
  }

  function dropImport(scope) {
    scope.queue = scope.queue.filter((entry) => entry.importId !== scope.importId);
    Object.assign(scope, { importId: null, pass: null, sent: {} });
  }

  async function flush(ctx, scope) {
    let limit = MAX_ITEMS;
    while (scope.queue.length) {
      ctx.assertCurrent();
      const { historyId, importId } = scope.queue[0];
      let count = 0;
      while (count < limit && scope.queue[count]?.historyId === historyId && scope.queue[count].importId === importId) count += 1;
      const batch = scope.queue.slice(0, count);
      let results;
      try {
        ({ results } = await callPlekt(fetch, ctx.target, "watches", { ...ctx.envelope(historyId, importId), items: batch.map((entry) => entry.item) }));
      } catch (error) {
        if (error instanceof TooLarge) {
          if (count === 1) throw new Problem("unexpected", { detail: "one item too large" });
          limit = Math.ceil(count / 2);
          continue;
        }
        throw error;
      }
      if (!Array.isArray(results) || results.length !== batch.length) throw new Problem("unexpected", { detail: "upload answer" });
      for (const { result, reason } of results) {
        if (result in scope.totals) scope.totals[result] += 1;
        if (result === "rejected" && /^[a-z_]{1,60}$/.test(reason)) scope.rejectedReasons[reason] = (scope.rejectedReasons[reason] || 0) + 1;
      }
      scope.queue.splice(0, count);
      await save(ctx, scope);
    }
  }

  function enqueue(scope, items) {
    const oldest = now() - KEEP_SENT_MS;
    for (const item of items) {
      const [key, value] = [sentKey(item), sentValue(item)];
      if (scope.sent[key] === value) continue;
      // One without a date is on the first pages at every sync, so it is remembered for good.
      if (item.watchedAt === null || item.watchedAt > oldest) scope.sent[key] = value;
      scope.queue.push({ historyId: scope.historyId, importId: scope.importId, item });
    }
    for (const key of Object.keys(scope.sent)) if (Number(key.split("|").at(-1)) <= oldest) delete scope.sent[key];
  }

  /** Runs a read and keeps the count of failing titles even when it throws. */
  async function reading(ctx, scope, read) {
    try {
      return await read();
    } catch (error) {
      if (error.restart && scope.pass) scope.pass = { ...scope.pass, cursor: null, read: 0 };
      await save(ctx, scope);
      throw error;
    }
  }

  async function readPass(ctx, scope, session) {
    if (!scope.pass) {
      const base = scope.newestSeen || ctx.cutoff;
      let until = scope.importId ? 0 : Math.max(0, base - OVERLAP_MS);
      if (scope.firstSync === "skipped") until = Math.max(until, ctx.cutoff);
      scope.pass = { cursor: null, until, newest: 0, read: 0 };
    }
    while (scope.pass) {
      ctx.assertCurrent();
      const { pass } = scope;
      const batch = await reading(ctx, scope, () => session.readBatch(pass.cursor, pass.until, scope.failures));
      ctx.assertCurrent();
      enqueue(scope, batch.items);
      for (const gap of batch.gaps) if (!scope.gaps.some((known) => known.at === gap.at)) scope.gaps.push({ ...gap, triedAt: now() });
      scope.totals.unreadable += batch.unreadable;
      const newest = Math.max(pass.newest, batch.newest);
      if (batch.next) {
        scope.pass = { ...pass, cursor: batch.next, newest, read: pass.read + batch.read };
      } else {
        // Every older page is stored now, so the mark may move.
        scope.newestSeen = Math.max(scope.newestSeen, newest, ctx.cutoff);
        scope.pass = null;
        scope.failures = {};
      }
      await save(ctx, scope);
      await flush(ctx, scope);
    }
  }

  async function retryGaps(ctx, scope, session) {
    for (const gap of scope.gaps.filter((entry) => now() - entry.triedAt >= RETRY_GAP_MS)) {
      ctx.assertCurrent();
      const items = await reading(ctx, scope, () => session.retryGap(gap, scope.failures));
      if (items) {
        enqueue(scope, items);
        scope.gaps = scope.gaps.filter((entry) => entry !== gap);
      } else {
        gap.triedAt = now();
      }
      await save(ctx, scope);
      await flush(ctx, scope);
    }
  }

  async function syncProfile(ctx) {
    const scope = await prepare(ctx);
    try {
      await syncScope(ctx, scope);
    } catch (error) {
      if (error instanceof Problem && error.code === "import_replaced") {
        dropImport(scope);
        await save(ctx, scope);
      }
      throw error;
    }
  }

  async function syncScope(ctx, scope) {
    if (!scope.firstSync) throw new Problem("first_sync_choice");
    // This browser's own import continues when its answer was lost. Plekt refuses anyone else's.
    if (scope.firstSync === "importing" && !scope.importId) await beginImport(ctx, scope, false);
    await flush(ctx, scope);
    const session = adapter.open(ctx.profile.id, ctx.site);
    try {
      const resumed = Boolean(scope.pass?.cursor); // a pass that never got past its first page starts from the top anyway
      await readPass(ctx, scope, session);
      if (scope.importId) {
        await changeFirstSync(ctx, scope, "finish", { importId: scope.importId });
        Object.assign(scope, { importId: null, firstSync: "finished" });
        await save(ctx, scope);
      }
      // A pass that was cut off earlier does not include what was watched since it began.
      if (resumed) await readPass(ctx, scope, session);
      await retryGaps(ctx, scope, session);
    } finally {
      session.close();
    }
    scope.lastSyncAt = now();
    await save(ctx, scope);
  }

  /** Runs one piece of work under the lock and records how it went. */
  async function execute(work) {
    const mine = generation;
    const before = await state.run(service);
    let problem = null;
    try {
      try {
        await work(await context());
      } catch (error) {
        if (!(error instanceof HistoryChanged)) throw error;
        // prepare() reads the new history id and drops everything that belonged to the old one.
        await work(await context());
      }
    } catch (error) {
      if (error instanceof Cancelled || mine !== generation) return null;
      problem = error instanceof Problem ? error : new Problem(error instanceof HistoryChanged ? "plekt_error" : "unexpected", { detail: error?.name || "" });
    }
    // Not a sync that went wrong: an earlier wait for the service must outlast the question.
    if (problem?.code === "accept_first") return problem.code;
    const time = now();
    const failures = problem ? (before.problem?.code === problem.code ? (before.failures || 0) + 1 : 1) : 0;
    await state.saveRun(service, {
      finishedAt: time,
      failures,
      problem: problem && { code: problem.code, detail: problem.detail, at: time },
      nextAt: problem && nextTry(problem.code, failures, problem.retryAfterMs, time),
    });
    return problem?.code ?? null;
  }

  function locked(work) {
    running = execute(work).finally(() => { running = null; onChange(); });
    onChange();
    return running;
  }

  return {
    isRunning: () => Boolean(running),
    /** The timer and Sync now share one run. alone is true when the timer asked. */
    async sync({ alone = false } = {}) {
      if (running) return running;
      if (alone) {
        const settings = await state.settings();
        if (!settings.base || !settings[service].on || !mayTryAlone(await state.run(service), now())) return null;
        if (running) return running;
      }
      return locked(syncProfile);
    },
    /** action is "start" or "skip"; takeover replaces another browser's import or repeats a finished one. */
    async chooseFirstSync(action, takeover = false) {
      while (running) await running;
      return locked(async (ctx) => {
        const scope = await prepare(ctx);
        if (action === "start") await beginImport(ctx, scope, takeover);
        else await changeFirstSync(ctx, scope, "skip");
        await syncProfile(ctx);
      });
    },
    /** Stops the running sync before the settings change, so nothing more goes to the old place. */
    async cancel() {
      generation += 1;
      requests.stop(); // a request that hangs must not keep the user waiting
      while (running) await running;
      requests.start();
    },
  };
}
