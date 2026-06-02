// HTTP transport — thin wrapper around fetch that injects the API key,
// JSON-encodes bodies, and maps non-2xx responses to MittrError. Kept
// internal so resource classes don't repeat the auth + error plumbing.

import { MittrError } from "./error.js";

export type FetchImpl = typeof fetch;

export class HttpClient {
  constructor(
    private readonly apiKey: string,
    private readonly baseUrl: string,
    private readonly fetchImpl: FetchImpl,
  ) {}

  async request<T>(
    method: string,
    path: string,
    body?: unknown,
    extraHeaders?: Record<string, string>,
  ): Promise<T> {
    const url = `${this.baseUrl}${path}`;
    const headers: Record<string, string> = {
      "X-API-Key": this.apiKey,
      ...(body !== undefined ? { "Content-Type": "application/json" } : {}),
      ...extraHeaders,
    };
    const res = await this.fetchImpl(url, {
      method,
      headers,
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
    const text = await res.text();
    if (!res.ok) {
      let parsed: unknown = text;
      try { parsed = JSON.parse(text); } catch { /* leave as text */ }
      const apiMsg = extractErrorMessage(parsed) ?? `HTTP ${res.status}`;
      throw new MittrError(`Mittr ${method} ${path}: ${apiMsg}`, res.status, parsed);
    }
    if (!text) return undefined as T;
    return JSON.parse(text) as T;
  }
}

function extractErrorMessage(body: unknown): string | undefined {
  if (body && typeof body === "object" && "error" in body) {
    const err = (body as { error?: unknown }).error;
    if (typeof err === "string") return err;
  }
  return undefined;
}

// qs serialises a flat params object to a `?key=value&...` string.
// Skips undefined / empty / null values so optional params don't show
// up in the URL as `?status=&limit=`. Accepts any object — non-
// primitive values are stringified via String(), which is fine for
// the dates / numbers / enums passed in by callers.
export function qs(params: Record<string, unknown>): string {
  const usp = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) {
    if (v === undefined || v === null || v === "") continue;
    usp.set(k, String(v));
  }
  const s = usp.toString();
  return s ? `?${s}` : "";
}
