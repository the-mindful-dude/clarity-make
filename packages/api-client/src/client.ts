export interface ApiClientError {
  readonly code: string;
  readonly message: string;
  readonly retryable: boolean;
  readonly status: number | null;
}

export type ApiClientResult<T> =
  | { readonly ok: true; readonly data: T; readonly status: number }
  | { readonly ok: false; readonly error: ApiClientError };

export interface ApiClientOptions {
  readonly baseUrl: string;
  readonly getAccessToken?: () => Promise<string | null>;
  readonly fetcher?: typeof fetch;
}

export interface ApiClient {
  request<T>(path: string, options?: RequestInit): Promise<ApiClientResult<T>>;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isRetryableStatus(status: number): boolean {
  return status === 408 || status === 429 || status >= 500;
}

export function createApiClient(options: ApiClientOptions): ApiClient {
  const baseUrl = new URL(options.baseUrl);
  if (baseUrl.protocol !== "https:" && baseUrl.protocol !== "http:") {
    throw new Error("API base URL must use HTTP or HTTPS.");
  }
  if (baseUrl.username || baseUrl.password) {
    throw new Error("API base URL must not contain embedded credentials.");
  }
  if (!baseUrl.pathname.endsWith("/")) baseUrl.pathname += "/";

  const fetcher = options.fetcher ?? fetch;

  return {
    async request<T>(path: string, requestOptions: RequestInit = {}): Promise<ApiClientResult<T>> {
      let url: URL;
      try {
        url = new URL(path.replace(/^\/+/, ""), baseUrl);
      } catch {
        return {
          ok: false,
          error: { code: "INVALID_REQUEST_URL", message: "The API request URL is invalid.", retryable: false, status: null }
        };
      }

      if (url.origin !== baseUrl.origin) {
        return {
          ok: false,
          error: { code: "INVALID_REQUEST_ORIGIN", message: "The API request must use the configured origin.", retryable: false, status: null }
        };
      }

      const headers = new Headers(requestOptions.headers);
      if (options.getAccessToken) {
        let accessToken: string | null;
        try {
          accessToken = await options.getAccessToken();
        } catch {
          return {
            ok: false,
            error: { code: "AUTH_TOKEN_UNAVAILABLE", message: "An access token could not be obtained.", retryable: false, status: null }
          };
        }
        if (accessToken) headers.set("authorization", `Bearer ${accessToken}`);
      }

      const { headers: _requestHeaders, ...init } = requestOptions;
      let response: Response;
      try {
        response = await fetcher(url, { ...init, headers });
      } catch {
        return {
          ok: false,
          error: { code: "NETWORK_ERROR", message: "The API request could not be completed.", retryable: true, status: null }
        };
      }

      if (!response.ok) {
        let payload: unknown;
        try {
          payload = await response.json();
        } catch {
          payload = undefined;
        }
        const code = isRecord(payload) && typeof payload.code === "string"
          ? payload.code
          : `HTTP_${response.status}`;
        const message = isRecord(payload) && typeof payload.message === "string"
          ? payload.message
          : response.statusText || "The API request failed.";
        return {
          ok: false,
          error: { code, message, retryable: isRetryableStatus(response.status), status: response.status }
        };
      }

      if (response.status === 204) {
        return { ok: true, data: undefined as T, status: response.status };
      }

      try {
        return { ok: true, data: await response.json() as T, status: response.status };
      } catch {
        return {
          ok: false,
          error: { code: "INVALID_API_RESPONSE", message: "The API returned an invalid response.", retryable: false, status: response.status }
        };
      }
    }
  };
}
