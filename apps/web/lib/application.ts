import { createWebApplication } from "@repo/application/web";

export { getWebApplicationErrorMessage } from "@repo/application/web";

export const webApplication = createWebApplication({
  apiBaseUrl:
    process.env.NEXT_PUBLIC_API_ENDPOINT ?? "http://localhost:5000/api/v1",
});
