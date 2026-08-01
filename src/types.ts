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
  // Present when the action was dispatched with correlation. These are
  // what the action ledger indexes on.
  agentRunId?: string;
  agentMetadata?: Record<string, unknown>;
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

export interface SendEventInput extends AgentCorrelation {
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

// ── Agent correlation ───────────────────────────────────────────────
//
// Optional on every send. agentRunId ties together every action one
// agent run dispatched, which is what the action ledger queries on;
// without it an action is delivered normally but never appears there.
// agentMetadata is free-form context for the run (framework, step,
// tool name) and is capped server-side at 16 KB.

export interface AgentCorrelation {
  agentRunId?: string;
  agentMetadata?: Record<string, unknown>;
}

// ── Batch ───────────────────────────────────────────────────────────

export interface BatchEventItem extends AgentCorrelation {
  idempotencyKey: string;
  // Batch is direct-delivery only: each item names its destination
  // rather than fanning out by event type.
  destination: string;
  payload: unknown;
  headers?: Record<string, string>;
  maxAttempts?: number;
}

export interface SendBatchInput extends AgentCorrelation {
  // Up to 100 per call. Correlation set here applies to every item
  // that doesn't carry its own.
  events: BatchEventItem[];
}

export interface BatchResult {
  events: Event[];
  count: number;
}

// ── Sub-accounts ────────────────────────────────────────────────────
//
// A sub-account is one of your customers inside your workspace. It owns
// its own endpoints and events, so per-customer delivery history stays
// separate and one customer can never read another's traffic.

export interface SubAccount {
  id: string;
  clientId: string;
  projectId?: string;
  externalId: string;
  name: string;
  email?: string;
  metadata: Record<string, unknown>;
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface CreateSubAccountInput {
  // externalId is your identifier for the customer. Unique per
  // workspace, so re-sending the same one is how a retry of your own
  // signup path stays idempotent.
  externalId: string;
  name: string;
  email?: string;
  metadata?: Record<string, unknown>;
  projectId?: string;
}

export interface UpdateSubAccountInput {
  name?: string;
  email?: string;
  metadata?: Record<string, unknown>;
  isActive?: boolean;
}

export interface ListSubAccountsParams {
  limit?: number;
  offset?: number;
  active?: boolean;
  sort?: "name" | "externalId" | "email" | "createdAt" | "updatedAt";
  order?: "asc" | "desc";
}

export type PortalCapability =
  | "endpoints:read"
  | "endpoints:write"
  | "events:read"
  | "events:retry";

export interface CreatePortalSessionInput {
  // Omit to grant the full portal surface. Narrow it to hand out a
  // read-only view.
  scope?: PortalCapability[];
  expiresIn?: number;
  // Where the portal sends this customer once the session expires or is
  // revoked. Optional only if your workspace has a default configured;
  // with neither, the server refuses rather than minting a session with
  // nowhere to land.
  returnUrl?: string;
}

export interface PortalSessionToken {
  // Single-use handoff token. The browser exchanges it once at
  // /sub-account-api/auth/exchange, which consumes it and sets an
  // httpOnly cookie, so a link cannot be replayed out of a history.
  token: string;
  expiresAt: string;
  sessionId: string;
}

export interface PortalSession {
  id: string;
  scope: PortalCapability[];
  issuedAt: string;
  expiresAt: string;
  revokedAt?: string;
  lastUsedAt?: string;
  useCount: number;
  active: boolean;
}

// ── Inbound endpoints ───────────────────────────────────────────────

export type InboundStatus = "active" | "inactive";

export interface InboundEndpoint {
  id: string;
  clientId: string;
  name: string;
  pathSuffix: string;
  source: string;
  status: InboundStatus;
  description?: string;
  // sourceConfig is returned only to Admin callers. Everyone else sees
  // sourceConfigConfigured instead, so a viewer can tell that
  // credentials exist without being shown them.
  sourceConfig?: Record<string, unknown>;
  sourceConfigConfigured?: boolean;
  transformation?: string;
  destinationIds: string[];
  eventTypeMapping?: string;
  createdAt: string;
  updatedAt: string;
}

export interface CreateInboundEndpointInput {
  name: string;
  pathSuffix: string;
  // Platform preset id, or "generic". See client.inbound.presets().
  source: string;
  description?: string;
  sourceConfig?: Record<string, unknown>;
  transformation?: string;
  destinationIds?: string[];
  eventTypeMapping?: string;
}

export interface UpdateInboundEndpointInput {
  name?: string;
  description?: string;
  // Omit to leave stored credentials alone; pass {} to clear them.
  sourceConfig?: Record<string, unknown>;
  transformation?: string;
  destinationIds?: string[];
  eventTypeMapping?: string;
  status?: InboundStatus;
}

export interface ListInboundEndpointsParams {
  cursor?: string;
  limit?: number;
  offset?: number;
}

// ── Action ledger ───────────────────────────────────────────────────

export interface LedgerAttempt {
  attemptNumber: number;
  statusCode: number;
  error?: string;
  durationMs: number;
  attemptedAt: string;
}

export interface LedgerEntry {
  eventId: string;
  idempotencyKey: string;
  eventType?: string;
  destination?: string;
  // outcome collapses delivery state into the word an auditor reads.
  // An unrecognised internal status passes through unchanged rather
  // than being coerced, so a new state can't read as "delivered".
  outcome: string;
  agentRunId: string;
  agentMetadata?: Record<string, unknown>;
  createdAt: string;
  deliveredAt?: string;
  attemptCount: number;
  attempts: LedgerAttempt[];
}

export interface ListAgentActionsParams {
  agentRunId?: string;
  from?: string;
  to?: string;
  limit?: number;
}
