// Counts profile switches and sign-ins while Netflix is being read, by watching which address the
// Netflix page calls. Only the path is looked at. Listening stops with the sync, so that browsing
// Netflix does not keep starting the background worker.
import { NETFLIX_PATTERN } from "./netflix.js";

const SWITCH = /switch-?profile|profiles?\/switch|sign-?(?:in|out)|log-?(?:in|out)/i;

export const isSwitchPath = (url) => SWITCH.test(new URL(url).pathname);

export function watchSwitches(webRequest, ownOrigin) {
  let count = 0;
  const listener = (details) => {
    const source = details.initiator ?? details.originUrl ?? "";
    if (!source.startsWith(ownOrigin) && isSwitchPath(details.url)) count += 1;
  };
  webRequest.onBeforeRequest.addListener(listener, { urls: [NETFLIX_PATTERN] });
  return { count: () => count, stop: () => webRequest.onBeforeRequest.removeListener(listener) };
}
