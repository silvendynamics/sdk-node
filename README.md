# @mittr/sdk-node

Official Node.js SDK for [Mittr](https://mittr.io) — a thin, typed wrapper around the REST API plus a webhook signature verifier.

- Zero runtime dependencies (uses built-in `fetch` + `node:crypto`)
- Node 18+
- ESM, full TypeScript types
- Same on-the-wire format as raw HTTP — see *Pricing*

## Install

```bash
npm install @mittr/sdk-node
pnpm add @mittr/sdk-node
yarn add @mittr/sdk-node
```

## Quickstart

```ts
import { Mittr } from "@mittr/sdk-node";

const mittr = new Mittr({ apiKey: process.env.MITTR_API_KEY! });

const event = await mittr.events.send({
  eventType: "order.created",
  payload: { orderId: "ord_123", amount: 9900 },
});

console.log(event.id, event.status);
```

The constructor accepts an optional `baseUrl` (defaults to `https://app.mittr.io`) and an optional `fetchImpl` for runtimes where the global `fetch` is missing or sandboxed.

## Sending events

`events.send()` auto-generates an idempotency key per call. Override it when you have a stable upstream id — that way your own retries don't double-charge or double-deliver:

```ts
await mittr.events.send(
  { eventType: "order.created", payload },
  { idempotencyKey: `order-${order.id}-created` },
);
```

## Paginating

`list()` returns one page. `iterate()` walks every page for you:

```ts
const page = await mittr.events.list({ status: "failed", limit: 100 });
console.log(page.data, page.pagination);

for await (const ev of mittr.events.iterate({ status: "failed" })) {
  await mittr.events.replay(ev.id);
}
```

Same shape on `mittr.endpoints.list()` / `mittr.endpoints.iterate()`.

## Verifying inbound webhooks

`verifyWebhook` is a standalone function — no `Mittr` instance required. Always pass the **raw** request body. With Express, capture the raw body before any JSON parser touches it:

```ts
import express from "express";
import { verifyWebhook } from "@mittr/sdk-node";

const app = express();

app.post(
  "/webhooks/mittr",
  express.raw({ type: "*/*" }),
  (req, res) => {
    const ok = verifyWebhook(
      process.env.MITTR_WEBHOOK_SECRET!,
      req.headers,
      req.body, // Buffer when express.raw is used
    );
    if (!ok) return res.status(401).send("invalid signature");

    const event = JSON.parse(req.body.toString("utf8"));
    // ... handle event ...
    res.status(200).send("ok");
  },
);
```

The verifier rejects signatures whose timestamp is more than 5 minutes from now by default. Tune with `toleranceSeconds`:

```ts
verifyWebhook(secret, req.headers, req.body, { toleranceSeconds: 60 });
```

## Errors

Every non-2xx response throws `MittrError` with the parsed body and status code:

```ts
import { MittrError } from "@mittr/sdk-node";

try {
  await mittr.events.send({ payload: null! });
} catch (err) {
  if (err instanceof MittrError && err.status === 400) {
    console.error("bad input:", err.body);
  } else {
    throw err;
  }
}
```

## Pricing

The SDK is free and open-source (MIT). **Calls through the SDK are billed identically to raw HTTP** — there's no SDK markup and no SDK discount. `mittr.events.send(...)` lands on the same `POST /api/v1/events` and counts against your plan's monthly event quota exactly the same way. Overage rates apply identically.

The one indirect win: `events.send()` defaults to a fresh idempotency key per call, so your own internal retries don't double-bill or double-deliver.

## API surface

```ts
new Mittr({ apiKey, baseUrl?, fetchImpl? })

mittr.events
  .send(input, { idempotencyKey? })           // POST /api/v1/events
  .list(params?)                              // GET  /api/v1/events
  .iterate(params?)                           // async iterator across pages
  .get(id)                                    // GET  /api/v1/events/:id
  .replay(id)                                 // POST /api/v1/events/:id/replay

mittr.endpoints
  .create(input)                              // POST   /api/v1/endpoints
  .list(params?)                              // GET    /api/v1/endpoints
  .iterate(params?)                           // async iterator across pages
  .get(id)                                    // GET    /api/v1/endpoints/:id
  .update(id, input)                          // PATCH  /api/v1/endpoints/:id
  .delete(id)                                 // DELETE /api/v1/endpoints/:id

verifyWebhook(secret, headers, rawBody, { toleranceSeconds?, now? })
```

## Versioning

Pre-1.0; the public surface may change between minor versions. The signature wire format is pinned by `signature.test.ts` against the canonical Go signer in `pkg/signature/hmac.go` and won't drift silently.

## License

MIT
