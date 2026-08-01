// Mittr — the SDK entry point. Resources hang off the client as
// namespaces so the call shape stays close to the REST URLs:
//
//   const mittr = new Mittr({ apiKey: process.env.MITTR_API_KEY! });
//   await mittr.events.send({ eventType: "order.created", payload });
//   await mittr.endpoints.create({ url, eventTypes: ["order.*"] });

import { randomUUID } from "node:crypto";
import { HttpClient, qs, type FetchImpl } from "./http.js";
import type {
  Event,
  Endpoint,
  CreateEndpointInput,
  UpdateEndpointInput,
  ListEndpointsParams,
  ListEventsParams,
  Page,
  SendEventInput,
  SendBatchInput,
  BatchResult,
  SubAccount,
  CreateSubAccountInput,
  UpdateSubAccountInput,
  ListSubAccountsParams,
  CreatePortalSessionInput,
  PortalSessionToken,
  PortalSession,
  InboundEndpoint,
  CreateInboundEndpointInput,
  UpdateInboundEndpointInput,
  ListInboundEndpointsParams,
  LedgerEntry,
  ListAgentActionsParams,
} from "./types.js";

const DEFAULT_BASE_URL = "https://app.mittr.io";

export interface MittrOptions {
  apiKey: string;
  baseUrl?: string;
  // fetchImpl — injectable for tests / non-global-fetch runtimes.
  // Defaults to the global `fetch` (Node 18+, all modern runtimes).
  fetchImpl?: FetchImpl;
}

export class Mittr {
  readonly events: EventsResource;
  readonly endpoints: EndpointsResource;
  readonly inbound: InboundResource;
  readonly subAccounts: SubAccountsResource;
  readonly ledger: LedgerResource;

  constructor(options: MittrOptions) {
    if (!options.apiKey) {
      throw new Error("Mittr: `apiKey` is required");
    }
    const baseUrl = stripTrailingSlash(options.baseUrl ?? DEFAULT_BASE_URL);
    const fetchImpl = options.fetchImpl ?? globalThis.fetch;
    if (typeof fetchImpl !== "function") {
      throw new Error("Mittr: no global fetch available — pass `fetchImpl` (Node <18 or sandboxed runtime)");
    }
    const http = new HttpClient(options.apiKey, baseUrl, fetchImpl);
    this.events = new EventsResource(http);
    this.endpoints = new EndpointsResource(http);
    this.inbound = new InboundResource(http);
    this.subAccounts = new SubAccountsResource(http);
    this.ledger = new LedgerResource(http);
  }
}

export class EventsResource {
  constructor(private readonly http: HttpClient) {}

  // send publishes a new event. idempotencyKey de-duplicates retries
  // server-side — pass a stable key (e.g. the upstream order id) if
  // you want at-most-once semantics across your own retries. A
  // random UUID is generated when omitted.
  send(input: SendEventInput, options: { idempotencyKey?: string } = {}): Promise<Event> {
    const key = options.idempotencyKey ?? randomUUID();
    return this.http.request<Event>("POST", "/api/v1/events", input, {
      "X-Idempotency-Key": key,
    });
  }

  // sendBatch publishes up to 100 events in one call. Direct-delivery
  // only: each item names its own destination rather than fanning out
  // by event type.
  //
  // Correlation set at the top level applies to every item that doesn't
  // carry its own, since one agent run dispatching several actions is
  // the common shape and repeating the id per item is noise:
  //
  //   await mittr.events.sendBatch({
  //     agentRunId: run.id,
  //     events: actions.map(toItem),
  //   });
  sendBatch(input: SendBatchInput): Promise<BatchResult> {
    return this.http.request<BatchResult>("POST", "/api/v1/events/batch", input);
  }

  list(params: ListEventsParams = {}): Promise<Page<Event>> {
    return this.http.request<Page<Event>>("GET", `/api/v1/events${qs({ ...params })}`);
  }

  // iterate paginates the list endpoint automatically, yielding one
  // event at a time. Use it when you need to scan more than a single
  // page without juggling cursors yourself:
  //
  //   for await (const ev of mittr.events.iterate({ status: "failed" })) {
  //     await replay(ev);
  //   }
  //
  // Cursor pagination is forward-only; passing `offset` is allowed
  // but mixing it with iterate() is undefined.
  iterate(params: ListEventsParams = {}): AsyncIterableIterator<Event> {
    return iteratePages(
      (cursor) => this.list({ ...params, cursor }),
      params.cursor,
    );
  }

  get(id: string): Promise<Event> {
    return this.http.request<Event>("GET", `/api/v1/events/${encodeURIComponent(id)}`);
  }

  replay(id: string): Promise<void> {
    return this.http.request<void>("POST", `/api/v1/events/${encodeURIComponent(id)}/replay`);
  }
}

export class EndpointsResource {
  constructor(private readonly http: HttpClient) {}

  create(input: CreateEndpointInput): Promise<Endpoint> {
    return this.http.request<Endpoint>("POST", "/api/v1/endpoints", input);
  }

  list(params: ListEndpointsParams = {}): Promise<Page<Endpoint>> {
    return this.http.request<Page<Endpoint>>("GET", `/api/v1/endpoints${qs({ ...params })}`);
  }

  // iterate yields every endpoint, paginating with the server's
  // cursor until hasMore is false. See EventsResource.iterate for
  // the usage pattern.
  iterate(params: ListEndpointsParams = {}): AsyncIterableIterator<Endpoint> {
    return iteratePages(
      (cursor) => this.list({ ...params, cursor }),
      params.cursor,
    );
  }

  get(id: string): Promise<Endpoint> {
    return this.http.request<Endpoint>("GET", `/api/v1/endpoints/${encodeURIComponent(id)}`);
  }

  update(id: string, input: UpdateEndpointInput): Promise<Endpoint> {
    return this.http.request<Endpoint>("PATCH", `/api/v1/endpoints/${encodeURIComponent(id)}`, input);
  }

  delete(id: string): Promise<void> {
    return this.http.request<void>("DELETE", `/api/v1/endpoints/${encodeURIComponent(id)}`);
  }
}

// InboundResource manages the URLs you hand to third-party providers.
// Mittr verifies each incoming request against the source's signing
// scheme, records it whatever the outcome, and fans the payload out to
// the destination endpoints.
export class InboundResource {
  constructor(private readonly http: HttpClient) {}

  create(input: CreateInboundEndpointInput): Promise<InboundEndpoint> {
    return this.http.request<InboundEndpoint>("POST", "/api/v1/inbound-endpoints", input);
  }

  list(params: ListInboundEndpointsParams = {}): Promise<Page<InboundEndpoint>> {
    return this.http.request<Page<InboundEndpoint>>(
      "GET",
      `/api/v1/inbound-endpoints${qs({ ...params })}`,
    );
  }

  // iterate yields every inbound endpoint. See EventsResource.iterate
  // for the usage pattern.
  iterate(params: ListInboundEndpointsParams = {}): AsyncIterableIterator<InboundEndpoint> {
    return iteratePages(
      (cursor) => this.list({ ...params, cursor }),
      params.cursor,
    );
  }

  get(id: string): Promise<InboundEndpoint> {
    return this.http.request<InboundEndpoint>(
      "GET",
      `/api/v1/inbound-endpoints/${encodeURIComponent(id)}`,
    );
  }

  // update leaves stored credentials alone when sourceConfig is omitted,
  // so editing a name never means resending the secret. Pass an empty
  // object to clear them outright.
  update(id: string, input: UpdateInboundEndpointInput): Promise<InboundEndpoint> {
    return this.http.request<InboundEndpoint>(
      "PATCH",
      `/api/v1/inbound-endpoints/${encodeURIComponent(id)}`,
      input,
    );
  }

  delete(id: string): Promise<void> {
    return this.http.request<void>(
      "DELETE",
      `/api/v1/inbound-endpoints/${encodeURIComponent(id)}`,
    );
  }

  // presets lists the supported source platforms and what each one
  // needs configured, so a setup UI can be driven off the server rather
  // than a hard-coded copy that drifts.
  presets(): Promise<unknown> {
    return this.http.request<unknown>("GET", "/api/v1/inbound-presets");
  }
}

// SubAccountsResource models your own customers inside your workspace.
// Each owns its endpoints and events, so per-customer delivery history
// stays separate and one customer can never read another's traffic.
//
// Create one from your signup flow and the customer exists in Mittr the
// moment they exist in your product, with no manual step in the Mittr
// dashboard.
export class SubAccountsResource {
  constructor(private readonly http: HttpClient) {}

  create(input: CreateSubAccountInput): Promise<SubAccount> {
    return this.http.request<SubAccount>("POST", "/api/v1/sub-accounts", input);
  }

  list(params: ListSubAccountsParams = {}): Promise<Page<SubAccount>> {
    return this.http.request<Page<SubAccount>>(
      "GET",
      `/api/v1/sub-accounts${qs({ ...params })}`,
    );
  }

  // iterate walks every sub-account. This endpoint pages by offset
  // rather than cursor, so it uses the offset walker.
  iterate(params: ListSubAccountsParams = {}): AsyncIterableIterator<SubAccount> {
    return iterateOffsetPages(
      (offset, limit) => this.list({ ...params, offset, limit }),
      params.offset ?? 0,
      params.limit ?? 100,
    );
  }

  get(id: string): Promise<SubAccount> {
    return this.http.request<SubAccount>(
      "GET",
      `/api/v1/sub-accounts/${encodeURIComponent(id)}`,
    );
  }

  update(id: string, input: UpdateSubAccountInput): Promise<SubAccount> {
    return this.http.request<SubAccount>(
      "PATCH",
      `/api/v1/sub-accounts/${encodeURIComponent(id)}`,
      input,
    );
  }

  // deactivate rather than delete: history stays queryable and the
  // externalId stays claimed, so a later re-signup can't silently
  // inherit a previous customer's delivery record.
  deactivate(id: string): Promise<void> {
    return this.http.request<void>(
      "DELETE",
      `/api/v1/sub-accounts/${encodeURIComponent(id)}`,
    );
  }

  // createSession mints a short-lived token scoped to one sub-account.
  // Hand it to that customer's browser and they manage their own
  // endpoints and inspect their own deliveries, without your backend
  // proxying every call and without ever holding a workspace API key:
  //
  //   const { token } = await mittr.subAccounts.createSession(id);
  //   redirect(`https://app.mittr.io/portal?token=${token}`);
  //
  // The token is single-use. The browser exchanges it once, which sets
  // an httpOnly cookie, so the link can't be replayed from a history.
  createSession(
    subAccountId: string,
    input: CreatePortalSessionInput = {},
  ): Promise<PortalSessionToken> {
    return this.http.request<PortalSessionToken>(
      "POST",
      `/api/v1/sub-accounts/${encodeURIComponent(subAccountId)}/sessions`,
      input,
    );
  }

  listSessions(subAccountId: string): Promise<{ data: PortalSession[]; count: number }> {
    return this.http.request<{ data: PortalSession[]; count: number }>(
      "GET",
      `/api/v1/sub-accounts/${encodeURIComponent(subAccountId)}/sessions`,
    );
  }

  revokeSession(subAccountId: string, sessionId: string): Promise<void> {
    return this.http.request<void>(
      "DELETE",
      `/api/v1/sub-accounts/${encodeURIComponent(subAccountId)}/sessions/${encodeURIComponent(sessionId)}`,
    );
  }

  // revokeAllSessions is the lever for an offboarding customer or a
  // leaked portal link. Takes effect on the next request.
  revokeAllSessions(subAccountId: string): Promise<{ revoked: number }> {
    return this.http.request<{ revoked: number }>(
      "DELETE",
      `/api/v1/sub-accounts/${encodeURIComponent(subAccountId)}/sessions`,
    );
  }
}

// LedgerResource reads what this workspace's agents actually did, each
// action with its delivery attempts inline. Admin-scoped, because it
// exposes destinations and agent context across the whole workspace.
export class LedgerResource {
  constructor(private readonly http: HttpClient) {}

  // agentActions answers "what did this run do, and did it land?" in one
  // call. Only actions sent with an agentRunId appear here.
  agentActions(
    params: ListAgentActionsParams = {},
  ): Promise<{ data: LedgerEntry[]; meta: { count: number } }> {
    return this.http.request<{ data: LedgerEntry[]; meta: { count: number } }>(
      "GET",
      `/api/v1/ledger/agent-actions${qs({ ...params })}`,
    );
  }
}

function stripTrailingSlash(s: string): string {
  return s.endsWith("/") ? s.slice(0, -1) : s;
}

// iteratePages walks a cursor-paginated endpoint, yielding each row
// in order. fetchPage takes the next cursor (undefined on the first
// call) and returns the Page. Stops when hasMore is false; safe
// against an empty first page.
async function* iteratePages<T>(
  fetchPage: (cursor: string | undefined) => Promise<Page<T>>,
  initialCursor: string | undefined,
): AsyncIterableIterator<T> {
  let cursor = initialCursor;
  while (true) {
    const page = await fetchPage(cursor);
    for (const row of page.data) {
      yield row;
    }
    if (!page.pagination.hasMore || !page.pagination.cursor) return;
    cursor = page.pagination.cursor;
  }
}

// iterateOffsetPages walks an offset-paginated endpoint. Used where the
// server pages by total/limit/offset rather than handing back a cursor.
// Stops when a page comes back short or the running count reaches the
// reported total, so it terminates even if hasMore is absent.
async function* iterateOffsetPages<T>(
  fetchPage: (offset: number, limit: number) => Promise<Page<T>>,
  initialOffset: number,
  limit: number,
): AsyncIterableIterator<T> {
  let offset = initialOffset;
  while (true) {
    const page = await fetchPage(offset, limit);
    for (const row of page.data) {
      yield row;
    }
    if (page.data.length === 0 || page.data.length < limit) return;
    offset += page.data.length;
    const total = page.pagination.total;
    if (typeof total === "number" && offset >= total) return;
  }
}
