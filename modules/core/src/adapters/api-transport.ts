import type { ApiClient } from "@repo/api-client/client";
import { failure, success } from "../contracts/result.js";
import type { ApiTransportPort, ApiTransportRequest } from "../ports/api-transport.js";

export function createApiTransportAdapter(client: ApiClient): ApiTransportPort {
  return {
    async request<T>(path: string, request?: ApiTransportRequest) {
      const options: RequestInit = {
        ...(request?.method ? { method: request.method } : {}),
        ...(request?.body !== undefined ? { body: request.body } : {}),
        ...(request?.signal ? { signal: request.signal } : {}),
        ...(request?.headers ? { headers: { ...request.headers } } : {})
      };
      const response = await client.request<T>(path, options);
      if (response.ok) return success(response.data);
      return failure({
        code: response.error.code,
        message: response.error.message,
        retryable: response.error.retryable
      });
    }
  };
}
