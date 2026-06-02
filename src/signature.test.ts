// Unit tests for verifyWebhook — pin the wire format against the
// Go signer in pkg/signature/hmac.go.

import { strict as assert } from "node:assert";
import { createHmac } from "node:crypto";
import { test } from "node:test";
import { verifyWebhook } from "./signature.js";

const SECRET = "shhh-test-secret";

function sign(secret: string, ts: number, body: string): string {
  return "v1=" + createHmac("sha256", secret).update(`${ts}.${body}`).digest("hex");
}

test("verifyWebhook accepts a valid signature", () => {
  const ts = 1_700_000_000;
  const body = '{"id":"evt_1","payload":{"hello":"world"}}';
  const sig = sign(SECRET, ts, body);
  assert.equal(
    verifyWebhook(SECRET, { "x-mittr-signature": sig, "x-mittr-timestamp": String(ts) }, body, { now: () => ts }),
    true,
  );
});

test("verifyWebhook rejects a tampered body", () => {
  const ts = 1_700_000_000;
  const body = '{"id":"evt_1"}';
  const sig = sign(SECRET, ts, body);
  const tampered = body + " ";
  assert.equal(
    verifyWebhook(SECRET, { "x-mittr-signature": sig, "x-mittr-timestamp": String(ts) }, tampered, { now: () => ts }),
    false,
  );
});

test("verifyWebhook rejects a wrong secret", () => {
  const ts = 1_700_000_000;
  const body = "hi";
  const sig = sign("other-secret", ts, body);
  assert.equal(
    verifyWebhook(SECRET, { "x-mittr-signature": sig, "x-mittr-timestamp": String(ts) }, body, { now: () => ts }),
    false,
  );
});

test("verifyWebhook rejects a stale timestamp", () => {
  const ts = 1_700_000_000;
  const body = "hi";
  const sig = sign(SECRET, ts, body);
  // 10 minutes later, default tolerance is 5 min.
  const now = ts + 600;
  assert.equal(
    verifyWebhook(SECRET, { "x-mittr-signature": sig, "x-mittr-timestamp": String(ts) }, body, { now: () => now }),
    false,
  );
});

test("verifyWebhook honours an explicit tolerance", () => {
  const ts = 1_700_000_000;
  const body = "hi";
  const sig = sign(SECRET, ts, body);
  const now = ts + 600;
  assert.equal(
    verifyWebhook(SECRET, { "x-mittr-signature": sig, "x-mittr-timestamp": String(ts) }, body, { now: () => now, toleranceSeconds: 900 }),
    true,
  );
});

test("verifyWebhook is header-case insensitive", () => {
  const ts = 1_700_000_000;
  const body = "hi";
  const sig = sign(SECRET, ts, body);
  assert.equal(
    verifyWebhook(SECRET, { "X-Mittr-Signature": sig, "X-Mittr-Timestamp": String(ts) }, body, { now: () => ts }),
    true,
  );
});

test("verifyWebhook accepts Uint8Array body", () => {
  const ts = 1_700_000_000;
  const body = "hello";
  const sig = sign(SECRET, ts, body);
  const bytes = new TextEncoder().encode(body);
  assert.equal(
    verifyWebhook(SECRET, { "x-mittr-signature": sig, "x-mittr-timestamp": String(ts) }, bytes, { now: () => ts }),
    true,
  );
});

test("verifyWebhook returns false when headers are missing", () => {
  assert.equal(verifyWebhook(SECRET, {}, "anything"), false);
  assert.equal(verifyWebhook(SECRET, { "x-mittr-signature": "v1=abc" }, "anything"), false);
});
