import test from "node:test";
import assert from "node:assert/strict";
import { isPrivateHost, parseAddress } from "../src/lib/address.js";
import { PROBLEMS, messageFor } from "../src/lib/problems.js";
import { headline } from "../src/lib/page.js";
import { summary } from "../src/lib/summary.js";
import { newScope } from "../src/background/state.js";

test("plain HTTP is accepted only for local and private addresses", () => {
  for (const host of ["localhost", "127.0.0.1", "10.1.2.3", "172.16.0.1", "172.31.0.1", "192.168.1.2", "100.64.0.1", "169.254.1.1", "[::1]", "[fd00::1]", "[fe80::1]", "nas", "nas.local", "box.tail1234.ts.net"]) {
    assert.ok(isPrivateHost(host), host);
    assert.equal(parseAddress(`http://${host}:5056`).insecure, true, host);
  }
  for (const host of ["plekt.example.com", "8.8.8.8", "172.32.0.1", "192.169.1.1", "100.128.0.1", "[2001:db8::1]", "10.0.0.1.example.com", "notlocal.com"]) {
    assert.equal(isPrivateHost(host), false, host);
    assert.ok(parseAddress(`http://${host}`).error, host);
  }
});

test("an address is tidied, and its user path is kept", () => {
  assert.deepEqual(parseAddress(" https://plekt.example.com/u/ben/ "), { base: "https://plekt.example.com/u/ben", pattern: "https://plekt.example.com/*", insecure: false });
  assert.deepEqual(parseAddress("192.168.1.2:5056"), { base: "http://192.168.1.2:5056", pattern: "http://192.168.1.2/*", insecure: true });
  assert.equal(parseAddress("plekt.example.com").base, "https://plekt.example.com");
  for (const bad of ["", "ftp://a.local", "https://me:secret@plekt.example.com", "https://"]) assert.ok(parseAddress(bad).error, bad);
});

test("every problem has a message and a known retry rule", () => {
  for (const [code, { auto, text }] of Object.entries(PROBLEMS)) {
    assert.ok(["always", "backoff", "daily", "never"].includes(auto), code);
    assert.ok(text.length > 10, code);
    assert.doesNotMatch(messageFor(code, "Prime Video"), /Netflix|[{}]/, code);
  }
});

test("the copied details hold no token, address, title, profile name or id", () => {
  const scope = { ...newScope("secret-history"), queue: [{ historyId: "secret-history", item: { title: "Secret Film", serviceItemId: "987654" } }], failures: { 987654: 1 }, gaps: [{ at: 1, triedAt: 1 }] };
  const text = summary({
    version: "0.1.0", userAgent: "Browser", now: 1e12,
    settings: { base: "https://secret.example/u/secretuser", token: "plkc_secret", interval: 60, netflix: { on: true, profile: { id: "SECRETID", name: "Secretname" } }, primevideo: { on: true, site: "https://www.amazon.co.uk", profile: { id: "SECRETID2", name: "Secretname" } } },
    services: ["netflix", "primevideo"].map((service) => ({ service, scope, run: { problem: { code: "service_changed", detail: "history 400", at: 1e12 }, failures: 2 } })),
  });
  assert.doesNotMatch(text, /secret|987654/i);
  assert.equal(text.match(/service_changed \(history 400\)/g).length, 2);
  assert.match(text, /Prime Video: on, www\.amazon\.co\.uk/);
});

test("the status names each service that is on, and says a shared problem once", () => {
  const off = { on: false, totals: null };
  const fine = { on: true, lastSyncAt: 1, totals: { accepted: 2 } };
  const failing = (code) => ({ ...fine, problem: { code } });
  const status = (netflix, primevideo) => headline({ connected: true, services: { netflix, primevideo } });
  assert.deepEqual(status(off, off).lines, ["Turn on a service to start."]);
  assert.equal(status(fine, off).title, "Up to date");
  assert.doesNotMatch(status(fine, off).lines[0], /^Netflix:/);
  const mixed = status(failing("service_unreachable"), fine);
  assert.equal(mixed.title, "Waiting to try again");
  assert.match(mixed.lines[0], /^Netflix: Netflix is not answering/);
  assert.match(mixed.lines[1], /^Prime Video: Last synced/);
  assert.equal(status({ ...fine, running: true }, failing("sign_in_again")).title, "Needs your attention");
  assert.equal(status(failing("plekt_token"), failing("plekt_token")).lines.length, 1);
});
