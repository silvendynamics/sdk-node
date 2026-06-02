import { strict as assert } from "node:assert";
import { createHmac } from "node:crypto";
import { test } from "node:test";
import { webhookHandler } from "./middleware.js";

const SECRET = "shhh";

function sign(secret: string, ts: number, body: string): string {
  return "v1=" + createHmac("sha256", secret).update(`${ts}.${body}`).digest("hex");
}

interface FakeRes {
  statusCode?: number;
  body?: unknown;
  status(code: number): FakeRes;
  send(body?: unknown): unknown;
}

function makeRes(): FakeRes {
  const res: FakeRes = {
    status(code) { this.statusCode = code; return this; },
    send(body) { this.body = body; return body; },
  };
  return res;
}

test("webhookHandler calls next() on valid signature", () => {
  const ts = 1_700_000_000;
  const body = '{"id":"evt_1"}';
  const handler = webhookHandler(SECRET, { now: () => ts });
  const res = makeRes();
  let called = false;
  handler(
    { headers: { "x-mittr-signature": sign(SECRET, ts, body), "x-mittr-timestamp": String(ts) }, body },
    res,
    () => { called = true; },
  );
  assert.equal(called, true);
  assert.equal(res.statusCode, undefined);
});

test("webhookHandler returns 401 on bad signature", () => {
  const ts = 1_700_000_000;
  const body = '{"id":"evt_1"}';
  const handler = webhookHandler(SECRET, { now: () => ts });
  const res = makeRes();
  let called = false;
  handler(
    { headers: { "x-mittr-signature": "v1=deadbeef", "x-mittr-timestamp": String(ts) }, body },
    res,
    () => { called = true; },
  );
  assert.equal(called, false);
  assert.equal(res.statusCode, 401);
  assert.equal(res.body, "invalid signature");
});

test("webhookHandler honours onInvalid", () => {
  const handler = webhookHandler(SECRET, {
    now: () => 1_700_000_000,
    onInvalid: (_req, res) => { res.status(418).send("teapot"); },
  });
  const res = makeRes();
  handler(
    { headers: {}, body: "hi" },
    res,
    () => assert.fail("next() should not be called"),
  );
  assert.equal(res.statusCode, 418);
  assert.equal(res.body, "teapot");
});

test("webhookHandler throws when secret is empty", () => {
  assert.throws(() => webhookHandler(""), /secret/);
});
