// Everything that can stop a sync, in one place.
//   auto: when the timer may try again. "always" at every interval, "backoff" after a growing
//         delay, "daily" once a day, "never" only when the user acts. Sync now always tries.
//   wait: the first delay in minutes, when 5 is too soon.
//   attention: the user has to do something, so the toolbar icon is marked.
// {service} becomes the name of the service. Read the text with messageFor().
export const PROBLEMS = {
  not_connected: { auto: "always", text: "Connect to Plekt first." },
  plekt_permission: { auto: "always", attention: true, text: "This browser no longer lets Companion reach Plekt. Allow access again in settings." },
  plekt_unreachable: { auto: "backoff", text: "Could not reach Plekt. Companion will try again." },
  plekt_error: { auto: "backoff", text: "Plekt had a problem. Companion will try again." },
  plekt_busy: { auto: "backoff", text: "Plekt asked Companion to slow down. It will try again later." },
  plekt_restore: { auto: "backoff", text: "Plekt is restoring a backup. Companion will try again later." },
  plekt_upgrade: { auto: "backoff", text: "Plekt is being upgraded. Companion will try again later." },
  plekt_token: { auto: "never", attention: true, text: "Plekt no longer accepts this browser's token. Create a new one in Plekt, under Settings, Connections, and connect again." },
  plekt_user: { auto: "daily", attention: true, text: "Plekt has no active user at this address. If the user was renamed, stopped or removed, copy the new address from Plekt and connect again." },
  plekt_demo: { auto: "daily", attention: true, text: "This is the public Plekt demo, which does not accept watches." },
  plekt_unclaimed: { auto: "daily", attention: true, text: "This Plekt has not been set up yet. Finish its setup first." },
  not_plekt: { auto: "daily", attention: true, text: "Something other than Plekt answered at this address. Check the address, and any sign-in page in front of Plekt." },
  update_companion: { auto: "daily", attention: true, text: "This Plekt needs a newer version of Companion." },
  update_plekt: { auto: "daily", attention: true, text: "This version of Companion needs a newer Plekt." },
  first_sync_choice: { auto: "always", attention: true, text: "Choose what to do with your existing {service} history." },
  import_active: { auto: "always", attention: true, text: "Another browser is importing this profile. Wait for it to finish, or take over in settings." },
  import_replaced: { auto: "always", attention: true, text: "Another browser took over this import." },
  service_permission: { auto: "always", attention: true, text: "This browser no longer lets Companion read {service}. Allow access again in settings." },
  accept_first: { auto: "always", attention: true, text: "Companion does not read {service} until you accept the note about it in settings." },
  choose_profile: { auto: "always", attention: true, text: "Choose which {service} profile to sync." },
  signed_out: { auto: "always", attention: true, text: "{service} is signed out in this browser. Sign in, open your profile, then sync again." },
  sign_in_again: { auto: "always", attention: true, text: "{service} wants you to sign in before it shows your history. Open your watch history there, sign in, then sync again." },
  wrong_profile: { auto: "always", attention: true, text: "{service} is open on another profile. Open the one you chose, then sync again. Nothing was sent from the other profile." },
  profile_unreadable: { auto: "always", attention: true, text: "Companion could not tell which {service} profile is open. Open your profile in {service}, then sync again." },
  profile_switched: { auto: "backoff", text: "The {service} profile changed while syncing, so that part was thrown away. Companion will read it again." },
  service_changed: { auto: "daily", attention: true, text: "{service} changed how its website works, and this version of Companion cannot read it. Check for an update." },
  service_error: { auto: "backoff", text: "{service} had a problem. Companion will try again." },
  service_unreachable: { auto: "backoff", wait: 30, text: "{service} is not answering. It may be limiting requests from this browser, so Companion waits before it tries again." },
  service_busy: { auto: "backoff", wait: 30, text: "{service} asked Companion to slow down. It will try again later." },
  service_refused: { auto: "backoff", wait: 30, attention: true, text: "{service} refused to show your history. Open your watch history there and sign in again if it asks. Companion waits before it tries again." },
  unexpected: { auto: "backoff", attention: true, text: "Something went wrong in Companion. Copy the details in settings and report it." },
};

const MINUTE = 60_000;
const DAY = 24 * 60 * MINUTE;
const LONGEST_DELAY = 6 * 60 * MINUTE;

export const messageFor = (code, serviceName) => (PROBLEMS[code] ?? PROBLEMS.unexpected).text.replaceAll("{service}", serviceName);

/** The service may be limiting this browser, so asking it again early can make that worse. */
export const isServiceWait = (run, now) => Boolean(run?.nextAt > now) && ["service_unreachable", "service_busy", "service_refused"].includes(run.problem?.code);

export class Problem extends Error {
  /** detail goes into the copyable summary, so it must never hold a title, name, address or id. */
  constructor(code, { detail = "", retryAfterMs = 0 } = {}) {
    super(PROBLEMS[code].text);
    this.code = code;
    this.detail = detail;
    this.retryAfterMs = retryAfterMs;
  }
}

/** When the timer may try again after this problem, or null when time alone does not decide it. */
export function nextTry(code, failures, retryAfterMs, now) {
  const { auto, wait = 5 } = PROBLEMS[code];
  if (auto === "daily") return now + DAY;
  if (auto !== "backoff") return null;
  return now + Math.max(retryAfterMs, Math.min(wait * MINUTE * 2 ** (failures - 1), LONGEST_DELAY));
}

export function mayTryAlone(run, now) {
  if (!run?.problem) return true;
  const { auto } = PROBLEMS[run.problem.code] ?? PROBLEMS.unexpected;
  if (auto === "never") return false;
  return !run.nextAt || now >= run.nextAt;
}
