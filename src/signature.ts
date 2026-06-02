// Webhook signature verification. Mirrors the server-side scheme:
//
//   X-Mittr-Signature:  v1=<hex(HMAC-SHA256(secret, "<ts>.<rawBody>"))>
//   X-Mittr-Timestamp:  <unix seconds>
//
// Always pass the RAW request body — not a re-serialised JSON object.
// Express/Connect: use express.raw({ type: "*/*" }) or capture the
// raw body in a middleware before any JSON parser touches it.

import { createHmac, timingSafeEqual } from "node:crypto";

export const SIGNATURE_HEADER = "x-mittr-signature";
export const TIMESTAMP_HEADER = "x-mittr-timestamp";
export const EVENT_ID_HEADER = "x-mittr-event-id";

export interface VerifyOptions {
  // toleranceSeconds — reject signatures whose timestamp differs from
  // `now` by more than this many seconds. Defaults to 300 (5 minutes),
  // matching the server-side replay-protection window.
  toleranceSeconds?: number;
  // now() returns current unix seconds. Override in tests; defaults
  // to Date.now() / 1000.
  now?: () => number;
}

type Headers = Record<string, string | string[] | undefined>;

export function verifyWebhook(
  secret: string,
  headers: Headers,
  rawBody: string | Uint8Array,
  options: VerifyOptions = {},
): boolean {
  const sigHeader = pickHeader(headers, SIGNATURE_HEADER);
  const tsHeader = pickHeader(headers, TIMESTAMP_HEADER);
  if (!sigHeader || !tsHeader) return false;

  const ts = Number.parseInt(tsHeader, 10);
  if (!Number.isFinite(ts)) return false;

  const tolerance = options.toleranceSeconds ?? 300;
  const now = options.now ?? defaultNow;
  if (Math.abs(now() - ts) > tolerance) return false;

  const payload = typeof rawBody === "string" ? rawBody : bytesToString(rawBody);
  const message = `${ts}.${payload}`;
  const expected = "v1=" + createHmac("sha256", secret).update(message).digest("hex");

  // Constant-time compare. timingSafeEqual throws on length mismatch
  // — guard explicitly so a wrong-length header returns false instead.
  const a = Buffer.from(sigHeader);
  const b = Buffer.from(expected);
  if (a.length !== b.length) return false;
  return timingSafeEqual(a, b);
}

function pickHeader(headers: Headers, name: string): string | undefined {
  const lower = name.toLowerCase();
  for (const [k, v] of Object.entries(headers)) {
    if (k.toLowerCase() !== lower) continue;
    if (v === undefined) return undefined;
    return Array.isArray(v) ? v[0] : v;
  }
  return undefined;
}

function bytesToString(bytes: Uint8Array): string {
  return Buffer.from(bytes).toString("utf8");
}

function defaultNow(): number {
  return Math.floor(Date.now() / 1000);
}
