// One service in the settings page: its row under Services and its numbers under Details.
import { api, byId, plural, problemText, setText } from "../lib/page.js";
import { SERVICES, WARNING, historyUrl, sitePattern } from "../lib/services.js";

const FIRST_SYNC = {
  netflix: "Netflix lists only the latest watch of each title. Netflix is read slowly so it does not block you. A long history can take a few hours; you can keep using the browser, and closing it only pauses the import.",
  primevideo: "Prime Video lists only the latest watch of each title. Titles it no longer offers show no progress, so they wait for your review. Prime Video is read slowly so it does not block you; you can keep using the browser, and closing it only pauses the import.",
};
const OPEN_HISTORY = ["sign_in_again", "service_refused", "signed_out", "wrong_profile", "profile_unreadable"];

/** send(button, messageElement, type, fields) asks the worker and shows the answer. */
export function createServiceRow(service, { rows, numbers, send }) {
  const { name, sites } = SERVICES[service];
  const parts = {};
  for (const [template, parent] of [["serviceTemplate", rows], ["numbersTemplate", numbers]]) {
    const copy = byId(template).content.cloneNode(true);
    for (const element of copy.querySelectorAll("[data-part]")) parts[element.dataset.part] = element;
    parent.append(copy);
  }
  const numbersItem = numbers.lastElementChild;
  let view = null;
  let openProfile = null;
  let warned = false; // the warning is open because the user is turning the service on
  let refusal = ""; // why the last look for a profile failed

  parts.name.textContent = name;
  parts.name.id = `${service}Name`;
  parts.switch.setAttribute("aria-labelledby", parts.name.id);
  parts.numbersName.textContent = name;
  parts.warningTitle.textContent = `Before Companion reads ${name}`;
  parts.warningText.textContent = WARNING;
  parts.warningData.textContent = `The titles, dates, how much was watched and your ${name} profile name go to your own Plekt and nowhere else.${sites.length > 1 ? " On an Amazon address your browser asks for the whole site, shop included; Companion opens only the Prime Video history, its later pages and progress." : ""}`;
  parts.openOn.textContent = `${name} is open on`;
  parts.firstSyncTitle.textContent = `Your existing ${name} history`;
  parts.firstSyncText.textContent = `Import it to add what this profile has already watched to Plekt. Those watches are not sent to Trakt or Simkl. Plekt may later mark titles you own as watched on your media servers. ${FIRST_SYNC[service]}`;
  parts.againText.textContent = `This reads the whole ${name} history again. Watches that are already in Plekt are not added twice.`;
  parts.historyLink.textContent = `Open ${name} history`;
  parts.site.append(...sites.map((site) => new Option(new URL(site).hostname.replace("www.", ""), site)));

  const mine = () => view.services[service];
  const site = () => (sites.length > 1 ? parts.site.value : sites[0]);
  const ask = (button, type, fields) => send(button, parts.message, type, { service, site: site(), ...fields });

  function renderNumbers({ on, totals, queued, gaps, running, firstSync }) {
    numbersItem.hidden = !on;
    const show = (part, count) => { parts[part].textContent = count.toLocaleString(); };
    const refused = (totals?.rejected ?? 0) + (totals?.unreadable ?? 0);
    show("accepted", totals?.accepted ?? 0);
    show("below", totals?.below_threshold ?? 0);
    show("duplicate", totals?.duplicate ?? 0);
    show("ignored", totals?.ignored ?? 0);
    show("refused", refused);
    show("queued", queued);
    parts.ignoredRow.hidden = !totals?.ignored;
    parts.refusedRow.hidden = !refused;
    parts.queuedRow.hidden = !queued;
    const days = gaps.slice(0, 5).map((at) => new Date(at).toLocaleDateString(undefined, { dateStyle: "medium" }));
    setText(parts.gaps, gaps.length ? `Incomplete: ${name} cannot load ${plural(gaps.length, "history entry", "history entries")}, from ${days.join(", ")}${gaps.length > 5 ? " and others" : ""}. Companion skipped past and tries again once a day.` : "");
    parts.again.hidden = running || !["finished", "skipped"].includes(firstSync);
    if (parts.again.hidden) parts.againConfirm.hidden = true;
  }

  function render(next) {
    view = next;
    const now = mine();
    const code = now.on && !now.running ? now.problem?.code : undefined;
    const blocked = code === "service_permission";
    parts.profile.textContent = now.on ? `Profile: ${now.profileName}${sites.length > 1 ? `, ${new URL(now.site).hostname.replace("www.", "")}` : ""}` : `Sign in to ${name} in this browser and open your profile, then turn this on`;
    parts.switch.setAttribute("aria-checked", String(now.on));
    // The status at the top already says it when this is the only service.
    const several = Object.values(view.services).filter((other) => other.on).length > 1;
    setText(parts.problem, several && code?.match(/^(?:service_|sign|profile_|wrong_)/) ? problemText(service, now) : "");
    parts.historyLink.hidden = !OPEN_HISTORY.includes(code ?? refusal);
    parts.historyLink.href = historyUrl(service, now.on ? now.site : site());
    parts.warning.hidden = now.accepted || !(now.on || warned);
    parts.acceptCancel.hidden = now.on; // the switch turns it off
    parts.siteRow.hidden = now.on || sites.length < 2;
    if (now.on) parts.site.value = now.site;
    parts.profileConfirm.hidden = !openProfile;
    parts.openProfile.textContent = openProfile?.name || "a profile without a name";
    parts.actions.hidden = !now.on || !now.accepted || Boolean(openProfile);
    parts.tryNow.hidden = !(several && code && now.nextAt > Date.now());
    parts.changeProfile.textContent = blocked ? `Allow access to ${name}` : "Change profile";
    parts.changeProfile.classList.toggle("primary", blocked);
    parts.firstSync.hidden = code !== "first_sync_choice";
    parts.takeover.hidden = !["import_active", "import_replaced"].includes(code);
    renderNumbers(now);
  }

  async function findProfile(button, accepting = false) {
    const blocked = mine().on && mine().problem?.code === "service_permission";
    // The browser only shows its question straight after a click, so this comes before anything else.
    if (!(await api.permissions.request({ origins: [sitePattern(site())] }))) { setText(parts.message, "Companion cannot read your history without that permission."); return; }
    if (accepting) {
      warned = false;
      const { error } = await ask(button, "accept");
      if (error || mine().on) return;
    }
    if (blocked) { await ask(button, "sync"); return; }
    const answer = await ask(button, "readProfile");
    openProfile = answer.profile ?? null;
    refusal = answer.code ?? "";
    render(view);
  }

  const click = (part, handler) => parts[part].addEventListener("click", (event) => { void handler(event.currentTarget); });
  const firstSync = (fields) => (button) => ask(button, "firstSync", fields);
  click("switch", (button) => {
    openProfile = null;
    refusal = "";
    if (mine().on) return ask(button, "stopService");
    if (mine().accepted) return findProfile(button);
    warned = true;
    setText(parts.message, "");
    render(view);
    parts.accept.focus();
  });
  click("accept", () => findProfile(parts.switch, true));
  click("acceptCancel", () => { warned = false; setText(parts.message, ""); render(view); parts.switch.focus(); });
  click("changeProfile", findProfile);
  click("tryNow", (button) => ask(button, "sync"));
  click("profileCancel", () => { openProfile = null; render(view); });
  click("useProfile", (button) => {
    const profile = openProfile;
    openProfile = null;
    return ask(button, "chooseProfile", { profile });
  });
  click("import", firstSync({ action: "start" }));
  click("skip", firstSync({ action: "skip" }));
  click("takeoverButton", firstSync({ action: "start", takeover: true }));
  click("again", () => { parts.againConfirm.hidden = false; parts.againYes.focus(); });
  click("againNo", () => { parts.againConfirm.hidden = true; });
  click("againYes", (button) => { parts.againConfirm.hidden = true; return ask(button, "firstSync", { action: "start", takeover: true }); });

  return { render, reset: () => { openProfile = null; warned = false; refusal = ""; } };
}
