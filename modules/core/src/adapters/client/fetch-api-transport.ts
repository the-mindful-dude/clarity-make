import { err, ok } from "../../index.js";
import type { ApiRequest, ApiTransport, ApiTransportError } from "../../ports/http.js";

export interface FetchApiTransportOptions {
  readonly baseUrl: string;
  readonly fetcher?: typeof fetch;
}

/**
 * Browser-safe HTTP adapter. It owns URL construction, bearer-token placement,
 * and response decoding; application code owns endpoint and status semantics.
 */
export function createFetchApiTransport({
  baseUrl,
  fetcher = fetch,
}: FetchApiTransportOptions): ApiTransport {
  const normalizedBaseUrl = baseUrl.replace(/\/+$/, "");

  return {
    async request<T>(request: ApiRequest) {
      if (
        !request.path.startsWith("/") ||
        request.path.startsWith("//") ||
        /^[a-z][a-z\d+.-]*:/i.test(request.path)
      ) {
        return err({ code: "api_transport.invalid_path" } satisfies ApiTransportError);
      }

      const headers = new Headers(request.headers);
      if (request.accessToken) {
        headers.set("authorization", `Bearer ${request.accessToken}`);
      }
      if (request.body !== undefined && !headers.has("content-type")) {
        headers.set("content-type", "application/json");
      }

      let response: Response;
      try {
        response = await fetcher(`${normalizedBaseUrl}${request.path}`, {
          method: request.method ?? "GET",
          headers,
          ...(request.body !== undefined ? { body: request.body } : {}),
          ...(request.signal ? { signal: request.signal } : {}),
        });
      } catch {
        return err({ code: "api_transport.network_failure" } satisfies ApiTransportError);
      }

      if (response.status === 204 || response.headers.get("content-length") === "0") {
        return ok({ status: response.status, ok: response.ok, data: null });
      }

      try {
        const text = await response.text();
        if (text.length === 0) {
          return ok({ status: response.status, ok: response.ok, data: null });
        }
        const data = JSON.parse(text) as T;
        return ok({ status: response.status, ok: response.ok, data });
      } catch {
        return err({ code: "api_transport.invalid_response" } satisfies ApiTransportError);
      }
    },
  };
}
