import test from "node:test";
import assert from "node:assert/strict";
import { isPrivateHost, parseAddress } from "../src/lib/address.js";
import { PROBLEMS } from "../src/lib/problems.js";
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
  }
});

test("the copied details hold no token, address, title, profile name or id", () => {
  const scope = { ...newScope("secret-history"), queue: [{ historyId: "secret-history", item: { title: "Secret Film", serviceItemId: "987654" } }], failures: { 987654: 1 }, gaps: [{ at: 1, triedAt: 1 }] };
  const text = summary({
    version: "0.1.0", userAgent: "Browser", now: 1e12, scope,
    settings: { base: "https://secret.example/u/secretuser", token: "plkc_secret", interval: 60, netflix: { on: true, profile: { id: "SECRETID", name: "Secretname" } } },
    run: { problem: { code: "service_changed", detail: "history 400", at: 1e12 }, failures: 2 },
  });
  assert.doesNotMatch(text, /secret|987654/i);
  assert.match(text, /service_changed \(history 400\)/);
});
