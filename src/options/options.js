import { api, ask, byId, onChanged, plural, renderStatus, setText } from "../lib/page.js";
import { parseAddress } from "../lib/address.js";
import { SERVICE_IDS } from "../lib/services.js";
import { createServiceRow } from "./service.js";

const INTERVAL_NAMES = { 60: "Every hour", 180: "Every 3 hours", 360: "Every 6 hours", 1440: "Once a day" };
let view = null;
let editing = false;

function renderConnection() {
  const form = !view.connected || editing;
  const problems = Object.values(view.services).filter((service) => service.on).map((service) => service.problem?.code);
  const blocked = problems.some((code) => code?.startsWith("plekt_") || code === "not_plekt");
  byId("connectForm").hidden = !form;
  byId("connectedActions").hidden = form;
  byId("connectCancel").hidden = !view.connected;
  byId("addressNow").textContent = view.connected ? view.base : "Your own Plekt server";
  byId("plektTone").dataset.tone = !view.connected ? "off" : blocked ? "warn" : "ok";
  byId("plektState").textContent = !view.connected ? "Not connected" : blocked ? "Check connection" : "Connected";
  byId("allowPlekt").hidden = !problems.includes("plekt_permission");
}

function renderServices() {
  const on = Object.values(view.services).filter((service) => service.on);
  byId("services").hidden = !view.connected;
  for (const row of rows) row.render(view);
  byId("intervalRow").hidden = !on.length;
  const select = byId("interval");
  if (!select.options.length) select.append(...view.intervals.map((value) => new Option(INTERVAL_NAMES[value], value)));
  select.value = String(view.interval);
  const gaps = on.reduce((count, service) => count + service.gaps.length, 0);
  byId("skipped").textContent = gaps ? `${plural(gaps, "entry", "entries")} skipped` : "";
}

function render(next) {
  view = next;
  renderStatus(view);
  renderConnection();
  renderServices();
  byId("version").textContent = `Version ${view.version}`;
}

/** Sends one request to the worker with its button disabled, and shows any refusal under it. */
async function send(button, message, type, fields) {
  button.disabled = true;
  setText(message, "");
  try {
    const answer = await ask(type, fields);
    setText(message, answer.error ?? "");
    render(answer.view);
    return answer;
  } finally {
    button.disabled = false;
    if (view) renderStatus(view);
  }
}

const rows = SERVICE_IDS.map((service) => createServiceRow(service, { rows: byId("serviceRows"), numbers: byId("numbers"), send }));

function checkAddress() {
  const parsed = parseAddress(byId("address").value);
  byId("insecure").hidden = !parsed.insecure;
  byId("insecureOk").required = Boolean(parsed.insecure);
  return parsed;
}

byId("address").addEventListener("input", checkAddress);
byId("connectForm").addEventListener("submit", async (event) => {
  event.preventDefault();
  const parsed = checkAddress();
  if (parsed.error) { setText("connectMessage", parsed.error); return; }
  if (parsed.insecure && !byId("insecureOk").checked) { setText("connectMessage", "Tick the box to connect without encryption."); return; }
  // The browser only shows its question straight after a click, so this comes before anything else.
  if (!(await api.permissions.request({ origins: [parsed.pattern] }))) { setText("connectMessage", "Companion cannot reach Plekt without that permission."); return; }
  const answer = await send(byId("connect"), "connectMessage", "connect", { address: parsed.base, token: byId("token").value });
  if (answer.error) return;
  byId("token").value = "";
  editing = false;
  render(answer.view);
});
byId("change").addEventListener("click", () => {
  editing = true;
  byId("address").value = view.base;
  byId("token").value = "";
  checkAddress();
  renderConnection();
  byId("address").focus();
});
byId("connectCancel").addEventListener("click", () => { editing = false; byId("token").value = ""; setText("connectMessage", ""); renderConnection(); });
byId("disconnect").addEventListener("click", async (event) => {
  for (const row of rows) row.reset();
  const { base } = view;
  const answer = await send(event.currentTarget, "connectMessage", "disconnect");
  if (!answer.error) setText("connectMessage", `Disconnected. Revoke this browser in Plekt too, at ${base}, if you no longer use it.`);
});
byId("allowPlekt").addEventListener("click", async (event) => {
  const button = event.currentTarget;
  if (await api.permissions.request({ origins: [parseAddress(view.base).pattern] })) await send(button, "connectMessage", "sync");
});

byId("interval").addEventListener("change", (event) => send(event.currentTarget, "servicesMessage", "setInterval", { interval: Number(event.currentTarget.value) }));
byId("sync").addEventListener("click", (event) => send(event.currentTarget, "servicesMessage", "sync"));
byId("copy").addEventListener("click", async () => {
  const { text } = await ask("summary");
  try {
    await navigator.clipboard.writeText(text);
    setText("copyMessage", "Copied.");
  } catch {
    setText("copyMessage", "The browser did not allow copying.");
  }
});

onChanged(async () => render((await ask("view")).view));
render((await ask("view")).view);
