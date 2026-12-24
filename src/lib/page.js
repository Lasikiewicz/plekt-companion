// Shared by the popup and the settings page.
import { PROBLEMS } from "./problems.js";

export const api = globalThis.browser ?? globalThis.chrome;
export const byId = (id) => document.getElementById(id);
export const ask = (type, fields = {}) => api.runtime.sendMessage({ type, ...fields });
export const onChanged = (callback) => api.runtime.onMessage.addListener((message) => { if (message?.type === "changed") callback(); });

export const dateTime = (time) => new Date(time).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" });
export const plural = (count, one, many = `${one}s`) => `${count.toLocaleString()} ${count === 1 ? one : many}`;

export function problemText(view) {
  const code = view.problem?.code;
  if (!code) return "";
  const text = (PROBLEMS[code] ?? PROBLEMS.unexpected).text;
  if (code === "wrong_profile") return `${text} Chosen profile: ${view.netflix.profileName}.`;
  return view.nextAt > Date.now() ? `${text} Next try ${dateTime(view.nextAt)}.` : text;
}

export function setText(id, text) {
  const element = byId(id);
  element.textContent = text;
  element.hidden = !text;
}

/** The one line that says how things are. tone colours the dot: ok, busy, warn or off. */
export function headline(view) {
  const { netflix, problem } = view;
  const known = PROBLEMS[problem?.code];
  if (!view.connected) return { tone: "off", title: "Not connected yet", detail: "Connect this browser to your Plekt to start." };
  if (view.running) return { tone: "busy", title: "Syncing", detail: netflix.read ? `${plural(netflix.read, "entry", "entries")} read so far` : "Checking for new watches" };
  if (problem) return { tone: "warn", title: known?.auto === "backoff" ? "Waiting to try again" : "Needs your attention", detail: problemText(view) };
  if (!netflix.on) return { tone: "off", title: "Connected", detail: "Turn on Netflix to start." };
  if (!netflix.lastSyncAt) return { tone: "off", title: "Not synced yet", detail: "The first sync has not finished." };
  return { tone: "ok", title: "Up to date", detail: `Last synced ${dateTime(netflix.lastSyncAt)}. ${plural(netflix.totals.accepted, "watch", "watches")} sent to Plekt.` };
}

/** The status and review rows, which both pages have. */
export function renderStatus(view) {
  const { tone, title, detail } = headline(view);
  byId("tone").dataset.tone = tone;
  byId("headline").textContent = title;
  byId("detail").textContent = detail;
  byId("sync").hidden = !(view.connected && view.netflix.on);
  byId("sync").disabled = view.running;
  const waiting = view.netflix.waitingForReview;
  byId("reviewRow").hidden = !(view.connected && waiting);
  byId("reviewRow").href = `${view.base}/companion-review`;
  byId("review").textContent = `${waiting.toLocaleString()} waiting for review`;
}
