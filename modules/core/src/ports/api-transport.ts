import { createPortToken } from "./token.js";
import type { Result } from "../contracts/result.js";

export interface ApiTransportRequest {
  readonly method?: "GET" | "POST" | "PUT" | "PATCH" | "DELETE";
  readonly headers?: Readonly<Record<string, string>>;
  readonly body?: string;
  readonly signal?: AbortSignal;
}

export interface ApiTransportPort {
  request<T>(path: string, request?: ApiTransportRequest): Promise<Result<T>>;
}

export const apiTransportPort = createPortToken<ApiTransportPort>("transport.api");
