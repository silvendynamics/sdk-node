// Shared request / response shapes. Mirror the REST API; intentionally
// narrow — fields the dashboard's typed wrapper exposes but the SDK
// doesn't need yet (e.g. delivery-attempt internals) are kept off the
// public surface so we can add them without breaking semver.

export type EventStatus = "queued" | "delivering" | "delivered" | "failed" | "dead";

export interface Event {
  id: string;
  idempotencyKey: string;
  eventType: string;
  destination: string;
  status: EventStatus;
  attempts: number;
  maxAttempts: number;
  createdAt: string;
  deliveredAt?: string;
  nextAttemptAt?: string;
  payload?: unknown;
  headers?: Record<string, string>;
}

export interface PaginationMeta {
  hasMore: boolean;
  cursor?: string;
  total?: number;
  limit?: number;
  offset?: number;
}

export interface Page<T> {
  data: T[];
  pagination: PaginationMeta;
}

export interface SendEventInput {
  // eventType drives fan-out to subscribed endpoints. Provide it or
  // destination (or both) — at least one is required by the server.
  eventType?: string;
  // destination short-circuits fan-out and delivers to a single URL.
  destination?: string;
  payload: unknown;
  headers?: Record<string, string>;
  // maxAttempts overrides the endpoint's retry policy for this event.
  maxAttempts?: number;
  // priority — higher numbers ship first within a queue. 0–10.
  priority?: number;
  // delaySeconds defers delivery by N seconds from now.
  delaySeconds?: number;
}

export interface ListEventsParams {
  status?: EventStatus;
  cursor?: string;
  limit?: number;
  offset?: number;
  sort?: string;
  order?: "asc" | "desc";
}

export type EndpointStatus = "active" | "paused" | "disabled";

export interface Endpoint {
  id: string;
  url: string;
  status: EndpointStatus;
  eventTypes: string[];
  description?: string;
  maxRetries: number;
  timeoutMs: number;
  rateLimitPerSec: number;
  createdAt: string;
  updatedAt: string;
}

export interface CreateEndpointInput {
  url: string;
  eventTypes: string[];
  description?: string;
  maxRetries?: number;
  timeoutMs?: number;
  rateLimitPerSec?: number;
  customHeaders?: Record<string, string>;
}

export interface UpdateEndpointInput {
  url?: string;
  eventTypes?: string[];
  description?: string;
  status?: EndpointStatus;
  maxRetries?: number;
  timeoutMs?: number;
  rateLimitPerSec?: number;
  customHeaders?: Record<string, string>;
}

export interface ListEndpointsParams {
  cursor?: string;
  limit?: number;
  offset?: number;
  sort?: string;
  order?: "asc" | "desc";
}
