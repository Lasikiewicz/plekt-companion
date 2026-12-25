// Shared by the popup and the settings page.
import { PROBLEMS, messageFor } from "./problems.js";
import { SERVICES, SERVICE_IDS } from "./services.js";

export const api = globalThis.browser ?? globalThis.chrome;
export const byId = (id) => document.getElementById(id);
export const ask = (type, fields = {}) => api.runtime.sendMessage({ type, ...fields });
export const onChanged = (callback) => api.runtime.onMessage.addListener((message) => { if (message?.type === "changed") callback(); });

export const dateTime = (time) => new Date(time).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" });
export const plural = (count, one, many = `${one}s`) => `${count.toLocaleString()} ${count === 1 ? one : many}`;

export function problemText(service, { problem, nextAt, profileName }) {
  if (!problem) return "";
  const text = messageFor(problem.code, SERVICES[service].name);
  if (problem.code === "wrong_profile") return `${text} Chosen profile: ${profileName}.`;
  return nextAt > Date.now() ? `${text} Next try ${dateTime(nextAt)}.` : text;
}

/** Takes an element or its id. An empty text hides it. */
export function setText(target, text) {
  const element = typeof target === "string" ? byId(target) : target;
  element.textContent = text;
  element.hidden = !text;
}

const TITLES = {
  attention: { tone: "warn", title: "Needs your attention" },
  busy: { tone: "busy", title: "Syncing" },
  waiting: { tone: "warn", title: "Waiting to try again" },
  new: { tone: "off", title: "Not synced yet" },
  ok: { tone: "ok", title: "Up to date" },
};
const ORDER = Object.keys(TITLES); // the first one that applies to any service is the title

function serviceStatus(service, view) {
  const { problem, running, read, lastSyncAt, totals } = view;
  if (running) return { state: "busy", text: read ? `${plural(read, "entry", "entries")} read so far` : "Checking for new watches" };
  if (problem) return { state: PROBLEMS[problem.code]?.auto === "backoff" && !PROBLEMS[problem.code].attention ? "waiting" : "attention", text: problemText(service, view) };
  if (!lastSyncAt) return { state: "new", text: "The first sync has not finished." };
  return { state: "ok", text: `Last synced ${dateTime(lastSyncAt)}. ${plural(totals.accepted, "watch", "watches")} sent to Plekt.` };
}

/** How things are: a title, and one line for each service that is on. tone colours the dot. */
export function headline(view) {
  if (!view.connected) return { tone: "off", title: "Not connected yet", lines: ["Connect this browser to your Plekt to start."] };
  const on = SERVICE_IDS.filter((service) => view.services[service].on).map((service) => ({ service, ...serviceStatus(service, view.services[service]) }));
  if (!on.length) return { tone: "off", title: "Connected", lines: ["Turn on a service to start."] };
  const top = TITLES[ORDER.find((state) => on.some((entry) => entry.state === state))];
  // A problem with Plekt itself is the same for every service, so it is said once.
  const same = new Set(on.map((entry) => entry.text)).size === 1;
  return { ...top, lines: same ? [on[0].text] : on.map((entry) => `${SERVICES[entry.service].name}: ${entry.text}`) };
}

/** The status and review rows, which both pages have. */
export function renderStatus(view) {
  const { tone, title, lines } = headline(view);
  const services = Object.values(view.services).filter((service) => service.on);
  byId("tone").dataset.tone = tone;
  byId("headline").textContent = title;
  byId("detail").textContent = lines.join("\n");
  byId("sync").hidden = !(view.connected && services.length);
  byId("sync").disabled = services.every((service) => service.running);
  const waiting = view.waitingForReview;
  byId("reviewRow").hidden = !(view.connected && waiting);
  byId("reviewRow").href = `${view.base}/companion-review`;
  byId("review").textContent = `${waiting.toLocaleString()} waiting for review`;
}
