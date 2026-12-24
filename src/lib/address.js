// The Plekt address the user types, and whether plain HTTP is acceptable for it.
const LOCAL_SUFFIXES = [".local", ".localhost", ".lan", ".home", ".home.arpa", ".internal", ".localdomain", ".ts.net"];

function isPrivateIpv4(host) {
  const parts = host.split(".").map(Number);
  if (parts.length !== 4 || parts.some((part) => !Number.isInteger(part) || part < 0 || part > 255)) return false;
  const [a, b] = parts;
  return a === 10 || a === 127 || (a === 192 && b === 168) || (a === 172 && b >= 16 && b <= 31)
    || (a === 169 && b === 254) || (a === 100 && b >= 64 && b <= 127); // the last is Tailscale's range
}

/** True for addresses that only exist on this computer, a home network or a private VPN. */
export function isPrivateHost(hostname) {
  const host = String(hostname || "").toLowerCase().replace(/\.$/, "");
  if (host.startsWith("[")) {
    const ip = host.slice(1, -1);
    return ip === "::1" || /^f[cd][0-9a-f]{2}:/.test(ip) || /^fe[89ab][0-9a-f]:/.test(ip);
  }
  if (/^[\d.]+$/.test(host)) return isPrivateIpv4(host);
  return host !== "" && (!host.includes(".") || LOCAL_SUFFIXES.some((suffix) => host.endsWith(suffix)));
}

/** Returns { base, pattern, insecure }, or { error } with a message for the user. */
export function parseAddress(input) {
  const typed = String(input || "").trim();
  if (!typed) return { error: "Enter your Plekt address." };
  let url;
  try {
    const hasScheme = /^[a-z][a-z\d+.-]*:\/\//i.test(typed);
    url = new URL(hasScheme ? typed : `https://${typed}`);
    if (!hasScheme && isPrivateHost(url.hostname)) url = new URL(`http://${typed}`);
  } catch {
    return { error: "That is not a web address. Copy it from Plekt, under Settings, Connections." };
  }
  if (!["http:", "https:"].includes(url.protocol)) return { error: "The address must start with https:// or http://." };
  if (url.username || url.password) return { error: "Leave the user name and password out of the address." };
  const insecure = url.protocol === "http:";
  if (insecure && !isPrivateHost(url.hostname)) {
    return { error: "Plain http:// is only allowed for an address on your own network. Use https:// for this one." };
  }
  return {
    base: `${url.protocol}//${url.host}${url.pathname.replace(/\/+$/, "")}`,
    pattern: `${url.protocol}//${url.hostname}/*`, // match patterns cannot hold a port in Firefox
    insecure,
  };
}
