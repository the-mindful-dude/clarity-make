import { createWebApplication } from "@repo/application/web";
import {
  createSupabaseAuthSessionProvider,
  createSupabaseRealtimeSubscriber,
} from "@repo/core/client";

export {
  getWebApplicationErrorMessage,
  getAuthenticationErrorMessage,
} from "@repo/application/web";
export const webApplication = createWebApplication({
  apiBaseUrl:
    process.env.NEXT_PUBLIC_API_ENDPOINT ?? "http://localhost:5000/api/v1",
  authSessionProvider: createSupabaseAuthSessionProvider(),
  realtimeSubscriber: createSupabaseRealtimeSubscriber(),
});
export type { WebApplicationError, WorkflowTemplateV1 } from "@repo/application/web";
export type {
  AuthSession,
  AuthSessionEvent,
  AuthSessionProviderError,
  AuthSessionUser,
} from "@repo/application/web";
