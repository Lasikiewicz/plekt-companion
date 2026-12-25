// The text behind "Copy details". It must never hold a token, address, title, profile name or id.
import { SERVICES, hasAccepted } from "./services.js";

const DAY = 86_400_000;

function age(time, now) {
  if (!time) return "never";
  const minutes = Math.round((now - time) / 60_000);
  return minutes < 120 ? `${minutes} min ago` : `${Math.round(minutes / 60)} h ago`;
}

const counts = (values) => Object.entries(values).map(([name, count]) => `${name} ${count}`).join(", ");

function serviceLines({ service, run, scope }, { on, site }, accepted, now) {
  const { name, sites } = SERVICES[service];
  const lines = [
    `${name}: ${on ? "on" : "off"}${on && sites.length > 1 ? `, ${new URL(site).hostname}` : ""}${on && !accepted ? ", note not accepted" : ""}`,
    `Problem: ${run.problem ? `${run.problem.code}${run.problem.detail ? ` (${run.problem.detail})` : ""}, ${age(run.problem.at, now)}, ${run.failures} in a row` : "none"}`,
  ];
  if (scope) {
    lines.push(
      `Last full sync: ${age(scope.lastSyncAt, now)}`,
      `First sync: ${scope.firstSync ?? "not chosen"}${scope.importId ? ", running here" : ""}`,
      `Waiting to send: ${scope.queue.length}`,
      `Reading: ${scope.pass ? `${scope.pass.read} entries so far` : "complete"}`,
      `Answers: ${counts(scope.totals)}`,
      `Refused because: ${counts(scope.rejectedReasons) || "nothing"}`,
      `Broken entries: ${scope.gaps.map((gap) => `${Math.round((now - gap.at) / DAY)} days old`).join(", ") || "none"}`,
    );
  }
  return ["", ...lines];
}

/** services is a list of { service, run, scope }. */
export function summary({ version, userAgent, settings, services, now }) {
  return [
    `Plekt Companion ${version}`,
    userAgent,
    `Plekt: ${settings.base ? `${new URL(settings.base).protocol.slice(0, -1)}${/\/u\//.test(settings.base) ? ", user address" : ""}` : "not connected"}`,
    `Interval: ${settings.interval} min`,
    ...services.flatMap((entry) => serviceLines(entry, settings[entry.service], hasAccepted(settings, entry.service), now)),
  ].join("\n");
}
