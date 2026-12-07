import { createWebApplication } from "@repo/application/web";

export {
  getWebApplicationErrorMessage,
  getAuthenticationErrorMessage,
} from "@repo/application/web";
export const webApplication = createWebApplication({
  apiBaseUrl:
    process.env.NEXT_PUBLIC_API_ENDPOINT ?? "http://localhost:5000/api/v1",
});
export type { WebApplicationError, WorkflowTemplateV1 } from "@repo/application/web";
export type {
  AuthSession,
  AuthSessionEvent,
  AuthSessionProviderError,
  AuthSessionUser,
} from "@repo/application/web";
