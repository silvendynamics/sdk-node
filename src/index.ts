// Public surface.
export { Mittr, EventsResource, EndpointsResource, type MittrOptions } from "./client.js";
export { MittrError } from "./error.js";
export {
  verifyWebhook,
  SIGNATURE_HEADER,
  TIMESTAMP_HEADER,
  EVENT_ID_HEADER,
  type VerifyOptions,
} from "./signature.js";
export {
  webhookHandler,
  type WebhookHandlerOptions,
  type WebhookMiddleware,
  type WebhookRequest,
  type WebhookResponse,
  type NextFunction,
} from "./middleware.js";
export type {
  Event,
  EventStatus,
  SendEventInput,
  ListEventsParams,
  Endpoint,
  EndpointStatus,
  CreateEndpointInput,
  UpdateEndpointInput,
  ListEndpointsParams,
  Page,
  PaginationMeta,
} from "./types.js";
