import { createFetchApiTransport } from "@repo/core/client";
import type {
  ApiRequest,
  ApiTransport,
  ApiTransportError,
  Result,
} from "@repo/core";
import {
  projectsDomainPort,
  projectsModule,
  type CreateProjectInput,
  type Project,
  type ProjectError,
  type ProjectsDomain,
  type ReviseProjectInput,
} from "@repo/projects";
import { composeApplication } from "../composition.js";

export type WebApplicationError =
  | ApiTransportError
  | { readonly code: "application.web.http_failure"; readonly status: number }
  | { readonly code: "application.web.invalid_payload" };

export interface WebApplicationOptions {
  readonly transport?: ApiTransport;
  readonly apiBaseUrl?: string;
  readonly fetcher?: typeof fetch;
}

export interface WebApplication {
  readonly projects: {
    create(input: CreateProjectInput): Result<Project, ProjectError>;
    revise(input: ReviseProjectInput): Result<Project, ProjectError>;
  };
  readonly workflows: {
    list<T>(accessToken: string, signal?: AbortSignal): Promise<Result<T | null, WebApplicationError>>;
    create<TInput extends object, TOutput>(input: TInput, accessToken: string, signal?: AbortSignal): Promise<Result<TOutput | null, WebApplicationError>>;
    update<TInput extends object, TOutput>(workflowId: string, input: TInput, accessToken: string, signal?: AbortSignal): Promise<Result<TOutput | null, WebApplicationError>>;
    delete<TOutput = unknown>(workflowId: string, accessToken: string, signal?: AbortSignal): Promise<Result<TOutput | null, WebApplicationError>>;
  };
  readonly workspaces: {
    list<T>(accessToken: string, signal?: AbortSignal): Promise<Result<T | null, WebApplicationError>>;
    create<TInput extends object, TOutput>(input: TInput, accessToken: string, signal?: AbortSignal): Promise<Result<TOutput | null, WebApplicationError>>;
    update<TInput extends object, TOutput>(workspaceId: string, input: TInput, accessToken: string, signal?: AbortSignal): Promise<Result<TOutput | null, WebApplicationError>>;
    delete<TOutput = unknown>(workspaceId: string, accessToken: string, signal?: AbortSignal): Promise<Result<TOutput | null, WebApplicationError>>;
    assignWorkflow<TInput extends object, TOutput = unknown>(input: TInput, accessToken: string, signal?: AbortSignal): Promise<Result<TOutput | null, WebApplicationError>>;
  };
}

function createTransport(options: WebApplicationOptions): ApiTransport {
  if (options.transport) return options.transport;
  if (!options.apiBaseUrl) {
    throw new TypeError("Web application requires an injected transport or an API base URL.");
  }

  return createFetchApiTransport({
    baseUrl: options.apiBaseUrl,
    ...(options.fetcher ? { fetcher: options.fetcher } : {}),
  });
}

function requestBody(input: object): Result<string, WebApplicationError> {
  try {
    const body = JSON.stringify(input);
    return typeof body === "string"
      ? { ok: true, value: body }
      : { ok: false, error: { code: "application.web.invalid_payload" } };
  } catch {
    return { ok: false, error: { code: "application.web.invalid_payload" } };
  }
}

export function getWebApplicationErrorMessage(error: WebApplicationError): string {
  switch (error.code) {
    case "api_transport.invalid_path":
      return "The API request path is invalid.";
    case "api_transport.network_failure":
      return "The API service could not be reached.";
    case "api_transport.invalid_response":
      return "The API service returned an invalid response.";
    case "application.web.http_failure":
      return `The API request failed with HTTP status ${error.status}.`;
    case "application.web.invalid_payload":
      return "The request payload could not be serialized.";
  }
}

export function createWebApplication(options: WebApplicationOptions): WebApplication {
  const transport = createTransport(options);
  const composition = composeApplication({ modules: [projectsModule] });
  if (!composition.ok) {
    throw new Error(`Unable to compose the web application: ${composition.error.code}.`);
  }

  const projectsResult = composition.value.resolve(projectsDomainPort);
  if (!projectsResult.ok) {
    throw new Error(`Unable to resolve the projects domain: ${projectsResult.error.code}.`);
  }
  const projects: ProjectsDomain = projectsResult.value;

  async function send<T>(
    method: string,
    path: string,
    accessToken: string,
    body?: string,
    signal?: AbortSignal,
  ): Promise<Result<T | null, WebApplicationError>> {
    const request: ApiRequest = {
      path,
      method,
      accessToken,
      ...(body !== undefined ? { body } : {}),
      ...(signal ? { signal } : {}),
    };
    const response = await transport.request<T>(request);
    if (!response.ok) return { ok: false, error: response.error };
    if (!response.value.ok) {
      return {
        ok: false,
        error: {
          code: "application.web.http_failure",
          status: response.value.status,
        },
      };
    }
    return { ok: true, value: response.value.data };
  }

  async function sendJson<TInput extends object, TOutput>(
    method: string,
    path: string,
    input: TInput,
    accessToken: string,
    signal?: AbortSignal,
  ): Promise<Result<TOutput | null, WebApplicationError>> {
    const body = requestBody(input);
    if (!body.ok) return { ok: false, error: body.error };
    return send<TOutput>(method, path, accessToken, body.value, signal);
  }

  return {
    projects: {
      create: (input) => projects.create(input),
      revise: (input) => projects.revise(input),
    },
    workflows: {
      list: <T>(accessToken: string, signal?: AbortSignal) =>
        send<T>("GET", "/workflows", accessToken, undefined, signal),
      create: <TInput extends object, TOutput>(input: TInput, accessToken: string, signal?: AbortSignal) =>
        sendJson<TInput, TOutput>("POST", "/workflows", input, accessToken, signal),
      update: <TInput extends object, TOutput>(workflowId: string, input: TInput, accessToken: string, signal?: AbortSignal) =>
        sendJson<TInput, TOutput>("PATCH", `/workflows/${encodeURIComponent(workflowId)}`, input, accessToken, signal),
      delete: <TOutput = unknown>(workflowId: string, accessToken: string, signal?: AbortSignal) =>
        send<TOutput>("DELETE", `/workflows/${encodeURIComponent(workflowId)}`, accessToken, undefined, signal),
    },
    workspaces: {
      list: <T>(accessToken: string, signal?: AbortSignal) =>
        send<T>("GET", "/workspaces", accessToken, undefined, signal),
      create: <TInput extends object, TOutput>(input: TInput, accessToken: string, signal?: AbortSignal) =>
        sendJson<TInput, TOutput>("POST", "/workspaces", input, accessToken, signal),
      update: <TInput extends object, TOutput>(workspaceId: string, input: TInput, accessToken: string, signal?: AbortSignal) =>
        sendJson<TInput, TOutput>("PATCH", `/workspaces/${encodeURIComponent(workspaceId)}`, input, accessToken, signal),
      delete: <TOutput = unknown>(workspaceId: string, accessToken: string, signal?: AbortSignal) =>
        send<TOutput>("DELETE", `/workspaces/${encodeURIComponent(workspaceId)}`, accessToken, undefined, signal),
      assignWorkflow: <TInput extends object, TOutput = unknown>(input: TInput, accessToken: string, signal?: AbortSignal) =>
        sendJson<TInput, TOutput>("POST", "/workspaces/assign-workflow", input, accessToken, signal),
    },
  };
}
