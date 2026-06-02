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
