// Unit tests for the resource layer. A stub fetch records what went on
// the wire, so these pin URL shape, method, and body against the REST
// API rather than exercising the network.

import { strict as assert } from "node:assert";
import { test } from "node:test";
import { Mittr } from "./client.js";

interface Call {
  url: string;
  method: string;
  body: unknown;
}

function stub(responses: unknown[] = [{}]) {
  const calls: Call[] = [];
  let i = 0;
  const fetchImpl = (async (url: unknown, init: unknown) => {
    const opts = (init ?? {}) as { method?: string; body?: string };
    calls.push({
      url: String(url),
      method: opts.method ?? "GET",
      body: opts.body ? JSON.parse(opts.body) : undefined,
    });
    const payload = responses[Math.min(i++, responses.length - 1)];
    return {
      ok: true,
      status: 200,
      text: async () => JSON.stringify(payload),
    };
  }) as unknown as typeof fetch;
  const mittr = new Mittr({ apiKey: "k", baseUrl: "https://api.test", fetchImpl });
  return { mittr, calls };
}

// Agent correlation was absent from the SDK entirely, so an action sent
// through it could never appear in the ledger. It has to reach the wire.
test("events.send forwards agent correlation", async () => {
  const { mittr, calls } = stub();
  await mittr.events.send({
    eventType: "order.created",
    payload: { id: 1 },
    agentRunId: "run-1",
    agentMetadata: { framework: "langgraph" },
  });
  const body = calls[0].body as Record<string, unknown>;
  assert.equal(body.agentRunId, "run-1");
  assert.deepEqual(body.agentMetadata, { framework: "langgraph" });
});

test("events.sendBatch posts to the batch route with run-level correlation", async () => {
  const { mittr, calls } = stub([{ events: [], count: 0 }]);
  await mittr.events.sendBatch({
    agentRunId: "run-2",
    events: [
      { idempotencyKey: "a", destination: "https://example.com/a", payload: {} },
      { idempotencyKey: "b", destination: "https://example.com/b", payload: {}, agentRunId: "run-3" },
    ],
  });
  assert.equal(calls[0].url, "https://api.test/api/v1/events/batch");
  assert.equal(calls[0].method, "POST");
  const body = calls[0].body as { agentRunId: string; events: { agentRunId?: string }[] };
  assert.equal(body.agentRunId, "run-2");
  // A per-item override has to survive, or a caller buffering several
  // runs into one request is forced to misattribute them.
  assert.equal(body.events[1].agentRunId, "run-3");
});

test("subAccounts.createSession targets the sessions route", async () => {
  const { mittr, calls } = stub([{ token: "t", expiresAt: "", sessionId: "s" }]);
  await mittr.subAccounts.createSession("sa-1", { scope: ["endpoints:read"] });
  assert.equal(calls[0].url, "https://api.test/api/v1/sub-accounts/sa-1/sessions");
  assert.equal(calls[0].method, "POST");
  assert.deepEqual((calls[0].body as { scope: string[] }).scope, ["endpoints:read"]);
});

// Ids reach the URL path, so anything exotic in one must not be able to
// escape its segment.
test("resource ids are percent-encoded into the path", async () => {
  const { mittr, calls } = stub();
  await mittr.subAccounts.get("a/b?c");
  assert.equal(calls[0].url, "https://api.test/api/v1/sub-accounts/a%2Fb%3Fc");
});

test("inbound.update omits sourceConfig when not supplied", async () => {
  const { mittr, calls } = stub();
  await mittr.inbound.update("in-1", { name: "renamed" });
  assert.equal(calls[0].method, "PATCH");
  const body = calls[0].body as Record<string, unknown>;
  // Absent means "keep the stored credentials". Sending an empty object
  // here would clear them, so renaming must not touch the secret.
  assert.equal("sourceConfig" in body, false);
});

test("ledger.agentActions filters by run id", async () => {
  const { mittr, calls } = stub([{ data: [], meta: { count: 0 } }]);
  await mittr.ledger.agentActions({ agentRunId: "run-9", limit: 50 });
  assert.equal(calls[0].url, "https://api.test/api/v1/ledger/agent-actions?agentRunId=run-9&limit=50");
});

// Sub-accounts page by offset, not cursor. The cursor walker would spin
// forever here because the server never returns one.
test("subAccounts.iterate walks offset pages and stops on a short page", async () => {
  const page = (n: number, total: number) => ({
    data: Array.from({ length: n }, (_, i) => ({ id: `s${i}` })),
    pagination: { total, limit: 2, offset: 0, hasMore: false },
  });
  const { mittr, calls } = stub([page(2, 3), page(1, 3)]);
  const seen = [];
  for await (const sa of mittr.subAccounts.iterate({ limit: 2 })) {
    seen.push(sa);
  }
  assert.equal(seen.length, 3);
  assert.equal(calls.length, 2);
  assert.match(calls[1].url, /offset=2/);
});

test("subAccounts.iterate terminates when the reported total is reached", async () => {
  const full = {
    data: [{ id: "a" }, { id: "b" }],
    pagination: { total: 2, limit: 2, offset: 0, hasMore: false },
  };
  const { mittr, calls } = stub([full]);
  const seen = [];
  for await (const sa of mittr.subAccounts.iterate({ limit: 2 })) {
    seen.push(sa);
  }
  // A full page that exhausts the total must not trigger another fetch.
  assert.equal(seen.length, 2);
  assert.equal(calls.length, 1);
});
