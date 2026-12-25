// What both services' readers do with the times of a page of history, newest first.
// watchedAt is null when the service gave no date. Plekt then asks the user for it.

export const datesOf = (entries) => entries.map((entry) => entry.watchedAt).filter((time) => time !== null);

/** The entries back to `until`. One without a date belongs to them while nothing older has come before it. */
export function entriesSince(entries, until) {
  let older = false;
  return entries.filter(({ watchedAt }) => {
    if (watchedAt === null) return !older;
    if (watchedAt < until) older = true;
    return watchedAt >= until;
  });
}
