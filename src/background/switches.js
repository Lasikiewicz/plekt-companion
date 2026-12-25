// What Companion notices in a service's own requests while its history is being read. Only addresses are
// looked at, never what is in a request. Listening stops with the sync, so that browsing the service does
// not keep starting the background worker.
import { sitePattern } from "../lib/services.js";

const SIGN_IN = /\/ap\/|\/(?:sign|log)-?(?:in|out)(?![a-z])/i;
export const isSignInPath = (url) => SIGN_IN.test(new URL(url).pathname);
const SWITCH = {
  netflix: /switch-?profile|profiles?\/switch|sign-?(?:in|out)|log-?(?:in|out)/i,
  // How Prime Video names its switch request is not known for certain, so anything about profiles counts,
  // except reading the list of them. A false alarm only means that one page is read again.
  primevideo: new RegExp(`(?<!get)profile|${SIGN_IN.source}`, "i"),
};

export const isSwitchPath = (service, url) => SWITCH[service].test(new URL(url).pathname);
const sourceOf = (details) => details.initiator ?? details.originUrl ?? "";

/** Counts profile switches and sign-ins made in the browser's own tabs. */
export function watchSwitches(webRequest, ownOrigin, service, site) {
  let count = 0;
  const listener = (details) => {
    if (!sourceOf(details).startsWith(ownOrigin) && isSwitchPath(service, details.url)) count += 1;
  };
  webRequest.onBeforeRequest.addListener(listener, { urls: [sitePattern(site)] });
  return { count: () => count, stop: () => webRequest.onBeforeRequest.removeListener(listener) };
}

/**
 * Notices when one of Companion's own requests is sent to a sign-in page. That page can be on an address
 * Companion has no permission for, and then the browser only reports a failed request.
 */
export function watchSignIn(webRequest, ownOrigin, site) {
  let seen = false;
  const listener = (details) => {
    if (sourceOf(details).startsWith(ownOrigin) && isSignInPath(details.redirectUrl)) seen = true;
  };
  webRequest.onBeforeRedirect.addListener(listener, { urls: [sitePattern(site)] });
  return { seen: () => seen, stop: () => webRequest.onBeforeRedirect.removeListener(listener) };
}
