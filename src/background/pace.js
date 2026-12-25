// Services cut off a signed-in browser for a long while when it is asked too much. Netflix did at about
// 6 requests a second for 9 minutes; its limit is not known, and neither is Amazon's. So every request to
// a service goes through that service's own slow line: a short burst for an everyday sync or a click, then
// one request every 5 seconds.
export const BURST = 10;
export const EVERY_MS = 5000;

/** Returns takeTurn(), which waits until the next request may go. */
export function createPace({ sleep, now }) {
  let allowance = BURST;
  let countedAt = now();
  return async function takeTurn() {
    const time = now();
    allowance = Math.min(BURST, allowance + Math.max(0, time - countedAt) / EVERY_MS) - 1;
    countedAt = time;
    if (allowance < 0) await sleep(-allowance * EVERY_MS);
  };
}
