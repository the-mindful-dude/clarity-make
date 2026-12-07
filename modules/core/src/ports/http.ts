import type { Result } from "../index.js";

export interface ApiRequest {
  readonly path: string;
  readonly method?: string;
  readonly accessToken?: string;
  readonly headers?: Readonly<Record<string, string>>;
  readonly body?: string;
  readonly signal?: AbortSignal;
}

export interface ApiResponse<T> {
  readonly status: number;
  readonly ok: boolean;
  readonly data: T | null;
}

export type ApiTransportError =
  | { readonly code: "api_transport.invalid_path" }
  | { readonly code: "api_transport.network_failure" }
  | { readonly code: "api_transport.invalid_response" };

export interface ApiTransport {
  request<T>(request: ApiRequest): Promise<Result<ApiResponse<T>, ApiTransportError>>;
}
