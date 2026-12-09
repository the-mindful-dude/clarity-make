import { createApiApplication } from "@repo/application/api";
import {
  createSupabaseAccessTokenAuthenticator,
  createSupabaseRealtimeTransportAdapter,
} from "@repo/core/server";

/** API host composition root: provider selection stays isolated in this file. */
export const realtimeTransport = createSupabaseRealtimeTransportAdapter();

export const apiApplication = createApiApplication({
  authenticator: createSupabaseAccessTokenAuthenticator(),
  realtimeTransport,
});
