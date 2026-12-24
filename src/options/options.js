import { api, ask, byId, onChanged, plural, renderStatus, setText } from "../lib/page.js";
import { parseAddress } from "../lib/address.js";

const NETFLIX = { origins: ["https://www.netflix.com/*"] };
const INTERVAL_NAMES = { 60: "Every hour", 180: "Every 3 hours", 360: "Every 6 hours", 1440: "Once a day" };
let view = null;
let editing = false;
let openProfile = null;

function renderConnection() {
  const form = !view.connected || editing;
  const blocked = view.problem?.code.startsWith("plekt_") || view.problem?.code === "not_plekt";
  byId("connectForm").hidden = !form;
  byId("connectedActions").hidden = form;
  byId("connectCancel").hidden = !view.connected;
  byId("addressNow").textContent = view.connected ? view.base : "Your own Plekt server";
  byId("plektTone").dataset.tone = !view.connected ? "off" : blocked ? "warn" : "ok";
  byId("plektState").textContent = !view.connected ? "Not connected" : blocked ? "Check connection" : "Connected";
  byId("allowPlekt").hidden = view.problem?.code !== "plekt_permission";
}

function renderNetflix() {
  const { netflix, problem, running } = view;
  byId("services").hidden = !view.connected;
  byId("profile").textContent = netflix.on ? `Profile: ${netflix.profileName}` : "Sign in to Netflix in this browser and open your profile, then turn this on";
  byId("netflixSwitch").setAttribute("aria-checked", String(netflix.on));
  byId("profileConfirm").hidden = !openProfile;
  byId("openProfile").textContent = openProfile?.name || "a profile without a name";
  byId("netflixActions").hidden = !netflix.on || Boolean(openProfile);
  const blocked = problem?.code === "service_permission";
  byId("changeProfile").textContent = blocked ? "Allow access to Netflix" : "Change profile";
  byId("changeProfile").classList.toggle("primary", blocked);
  byId("firstSync").hidden = running || problem?.code !== "first_sync_choice";
  byId("takeover").hidden = running || !["import_active", "import_replaced"].includes(problem?.code);
  byId("intervalRow").hidden = !netflix.on;
  const select = byId("interval");
  if (!select.options.length) select.append(...view.intervals.map((value) => new Option(INTERVAL_NAMES[value], value)));
  select.value = String(view.interval);
}

function renderDetails() {
  const { netflix } = view;
  byId("numbers").hidden = !(view.connected && netflix.on);
  const show = (id, count) => { byId(id).textContent = count.toLocaleString(); };
  const totals = netflix.totals ?? {};
  const refused = (totals.rejected ?? 0) + (totals.unreadable ?? 0);
  show("accepted", totals.accepted ?? 0);
  show("below", totals.below_threshold ?? 0);
  show("duplicate", totals.duplicate ?? 0);
  show("refused", refused);
  show("queued", netflix.queued);
  byId("refusedRow").hidden = !refused;
  byId("queuedRow").hidden = !netflix.queued;
  const gaps = netflix.gaps.map((at) => new Date(at).toLocaleDateString(undefined, { dateStyle: "medium" }));
  byId("skipped").textContent = gaps.length ? `${plural(gaps.length, "entry", "entries")} skipped` : "";
  setText("gaps", gaps.length ? `Incomplete: Netflix cannot load ${plural(gaps.length, "history entry", "history entries")}, from ${gaps.slice(0, 5).join(", ")}${gaps.length > 5 ? " and others" : ""}. Companion skipped past and tries again once a day.` : "");
  byId("again").hidden = view.running || !["finished", "skipped"].includes(netflix.firstSync);
  if (byId("again").hidden) byId("againConfirm").hidden = true;
}

function render(next) {
  view = next;
  renderStatus(view);
  renderConnection();
  renderNetflix();
  renderDetails();
  byId("version").textContent = `Version ${view.version}`;
}

/** Sends one request to the worker with its button disabled, and shows any refusal under it. */
async function send(button, messageId, type, fields) {
  button.disabled = true;
  setText(messageId, "");
  try {
    const answer = await ask(type, fields);
    setText(messageId, answer.error ?? "");
    render(answer.view);
    return answer;
  } finally {
    button.disabled = false;
    if (view) byId("sync").disabled = view.running;
  }
}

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
  openProfile = null;
  const { base } = view;
  const answer = await send(event.currentTarget, "connectMessage", "disconnect");
  if (!answer.error) setText("connectMessage", `Disconnected. Revoke this browser in Plekt too, at ${base}, if you no longer use it.`);
});
byId("allowPlekt").addEventListener("click", async (event) => {
  const button = event.currentTarget;
  if (await api.permissions.request({ origins: [parseAddress(view.base).pattern] })) await send(button, "connectMessage", "sync");
});

async function findProfile(button) {
  const blocked = view.problem?.code === "service_permission";
  if (!(await api.permissions.request(NETFLIX))) { setText("netflixMessage", "Companion cannot read your history without that permission."); return; }
  if (blocked && view.netflix.on) { await send(button, "netflixMessage", "sync"); return; }
  const answer = await send(button, "netflixMessage", "readProfile");
  openProfile = answer.profile ?? null;
  renderNetflix();
}
byId("netflixSwitch").addEventListener("click", (event) => {
  openProfile = null;
  if (view.netflix.on) void send(event.currentTarget, "netflixMessage", "stopNetflix");
  else void findProfile(event.currentTarget);
});
byId("changeProfile").addEventListener("click", (event) => { void findProfile(event.currentTarget); });
byId("profileCancel").addEventListener("click", () => { openProfile = null; renderNetflix(); });
byId("useProfile").addEventListener("click", async (event) => {
  const profile = openProfile;
  openProfile = null;
  await send(event.currentTarget, "netflixMessage", "chooseProfile", { profile });
});
byId("import").addEventListener("click", (event) => send(event.currentTarget, "netflixMessage", "firstSync", { action: "start" }));
byId("skip").addEventListener("click", (event) => send(event.currentTarget, "netflixMessage", "firstSync", { action: "skip" }));
byId("takeoverButton").addEventListener("click", (event) => send(event.currentTarget, "netflixMessage", "firstSync", { action: "start", takeover: true }));

byId("interval").addEventListener("change", (event) => send(event.currentTarget, "netflixMessage", "setInterval", { interval: Number(event.currentTarget.value) }));
byId("sync").addEventListener("click", (event) => send(event.currentTarget, "netflixMessage", "sync"));
byId("again").addEventListener("click", () => { byId("againConfirm").hidden = false; byId("againYes").focus(); });
byId("againNo").addEventListener("click", () => { byId("againConfirm").hidden = true; });
byId("againYes").addEventListener("click", (event) => { byId("againConfirm").hidden = true; void send(event.currentTarget, "netflixMessage", "firstSync", { action: "start", takeover: true }); });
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
