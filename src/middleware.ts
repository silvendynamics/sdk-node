// Framework-agnostic webhook handler. Built against the minimum
// surface area shared by Express / Connect / Restify / similar:
// `req.headers`, `req.body` (raw), `res.status().send()`, and
// `next()`. No framework types are imported — callers wire this in
// wherever they already have a request handler shape.
//
//   import express from "express";
//   import { webhookHandler } from "@mittr/sdk-node";
//
//   app.post(
//     "/webhooks/mittr",
//     express.raw({ type: "*/*" }),         // capture raw body
//     webhookHandler(process.env.SECRET!),  // verify or 401
//     (req, res) => {
//       const event = JSON.parse(req.body.toString("utf8"));
//       // ...handle event...
//       res.sendStatus(200);
//     },
//   );

import { verifyWebhook, type VerifyOptions } from "./signature.js";

export interface WebhookRequest {
  headers: Record<string, string | string[] | undefined>;
  // body is the RAW request body — Buffer when using express.raw(),
  // string for some other middleware. Re-serialised JSON objects
  // won't verify; the signature is over bytes, not structure.
  body: string | Uint8Array;
}

export interface WebhookResponse {
  status(code: number): WebhookResponse;
  send(body?: unknown): unknown;
}

export type NextFunction = (err?: unknown) => void;

export type WebhookMiddleware = (
  req: WebhookRequest,
  res: WebhookResponse,
  next: NextFunction,
) => void;

export interface WebhookHandlerOptions extends VerifyOptions {
  // onInvalid customises the 401 response. Default sends a plain
  // "invalid signature" text body. Throw / call next(err) inside if
  // you'd rather route to your error handler.
  onInvalid?: (req: WebhookRequest, res: WebhookResponse) => void;
}

// webhookHandler returns a middleware that verifies the X-Mittr-
// Signature header against the raw body. On success calls next();
// on failure responds 401 (or invokes onInvalid). The handler does
// not parse the body — your route handler is free to JSON.parse it
// however it likes once the signature is known good.
export function webhookHandler(secret: string, options: WebhookHandlerOptions = {}): WebhookMiddleware {
  if (!secret) throw new Error("webhookHandler: `secret` is required");
  const { onInvalid, ...verifyOptions } = options;
  return (req, res, next) => {
    const ok = verifyWebhook(secret, req.headers, req.body, verifyOptions);
    if (ok) {
      next();
      return;
    }
    if (onInvalid) {
      onInvalid(req, res);
      return;
    }
    res.status(401).send("invalid signature");
  };
}
