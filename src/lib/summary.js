// The text behind "Copy details". It must never hold a token, address, title, profile name or id.
const DAY = 86_400_000;

function age(time, now) {
  if (!time) return "never";
  const minutes = Math.round((now - time) / 60_000);
  return minutes < 120 ? `${minutes} min ago` : `${Math.round(minutes / 60)} h ago`;
}

export function summary({ version, userAgent, settings, run, scope, now }) {
  const lines = [
    `Plekt Companion ${version}`,
    userAgent,
    `Plekt: ${settings.base ? `${new URL(settings.base).protocol.slice(0, -1)}${/\/u\//.test(settings.base) ? ", user address" : ""}` : "not connected"}`,
    `Interval: ${settings.interval} min`,
    `Netflix: ${settings.netflix.on ? "on" : "off"}`,
    `Problem: ${run.problem ? `${run.problem.code}${run.problem.detail ? ` (${run.problem.detail})` : ""}, ${age(run.problem.at, now)}, ${run.failures} in a row` : "none"}`,
  ];
  if (scope) {
    lines.push(
      `Last full sync: ${age(scope.lastSyncAt, now)}`,
      `First sync: ${scope.firstSync ?? "not chosen"}${scope.importId ? ", running here" : ""}`,
      `Waiting to send: ${scope.queue.length}`,
      `Reading: ${scope.pass ? `${scope.pass.read} entries so far` : "complete"}`,
      `Answers: ${Object.entries(scope.totals).map(([name, count]) => `${name} ${count}`).join(", ")}`,
      `Refused because: ${Object.entries(scope.rejectedReasons).map(([name, count]) => `${name} ${count}`).join(", ") || "nothing"}`,
      `Broken Netflix entries: ${scope.gaps.map((gap) => `${Math.round((now - gap.at) / DAY)} days old`).join(", ") || "none"}`,
    );
  }
  return lines.join("\n");
}
