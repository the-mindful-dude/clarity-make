import { createFetchApiTransport } from "@repo/core/client";
import {
  createModuleId,
  err,
  eventBusPort,
  authSessionProviderPort,
  realtimeSubscriberPort,
  ok,
  type ApiRequest,
  type ApiTransport,
  type ApiTransportError,
  type AuthSessionProvider,
  type AuthSessionProviderError,
  type RealtimeSubscriber,
  type CoreEventEnvelope,
  type EventBus,
  type EventBusError,
  type EventHandler,
  type ModuleRegistration,
  type ModuleRegistrationError,
  type Result,
} from "@repo/core";
import { capabilitiesModule } from "@repo/capabilities";
import {
  assembliesDomainPort,
  assembliesModule,
  type AssembliesDomain,
  type AssemblyDraft,
  type AssemblyError,
  type CreateAssemblyDraftInput,
  type ReviseAssemblyDraftInput,
} from "@repo/assemblies";
import {
  projectsDomainPort,
  projectsModule,
  type CreateProjectInput,
  type Project,
  type ProjectError,
  type ProjectsDomain,
  type ReviseProjectInput,
} from "@repo/projects";
import {
  authenticationModule,
  authenticationServicePort,
  createAuthenticationSessionController,
  type AuthenticationService,
  type AuthenticationSessionController,
} from "@repo/authentication";
import {
  organizationDomainPort,
  organizationModule,
} from "@repo/organization";
import {
  workspaceDomainPort,
  workspaceModule,
} from "@repo/workspace";

export type {
  AuthSession,
  AuthSessionEvent,
  AuthSessionProviderError,
  AuthSessionUser,
} from "@repo/core";
import {
  createCapabilityCatalogQueryOptions,
  type CapabilityCatalogReader,
} from "./capability-catalog.js";
import { composeApplication } from "../composition.js";

export type WebApplicationError =
  | ApiTransportError
  | { readonly code: "application.web.http_failure"; readonly status: number }
  | { readonly code: "application.web.invalid_payload" };

export interface WorkflowTemplateV1 {
  readonly id: string;
  readonly name: string;
  readonly description: string | null;
  readonly workflowId: string | null;
  readonly isWorkspaceScoped: boolean;
  readonly workspaceIds: string[];
  readonly createdAt: string;
  readonly updatedAt: string;
}

export interface WebApplicationOptions {
  readonly transport?: ApiTransport;
  readonly apiBaseUrl?: string;
  readonly fetcher?: typeof fetch;
  readonly eventBus?: EventBus;
  /** Provider implementations are selected by the host composition root. */
  readonly authSessionProvider: AuthSessionProvider;
  readonly realtimeSubscriber: RealtimeSubscriber;
  /** Optional host-provided catalogue reader; provider and persistence stay outside this facade. */
  readonly capabilityCatalogReader?: CapabilityCatalogReader;
}

export interface WebQueryOptions<T> {
  readonly queryKey: readonly unknown[];
  readonly queryFn: () => Promise<Result<T | null, WebApplicationError>>;
}

export interface WebApplication {
  readonly auth: AuthenticationService;
  readonly authSession: AuthenticationSessionController;
  readonly realtime: RealtimeSubscriber;
  readonly queryKeys: {
    workflows: {
      all(): readonly ["workflows"];
      detail(workflowId: string): readonly ["workflows", string];
      graph(workflowId: string): readonly ["workflows", string, "graph"];
    };
    workspaces: { all(): readonly ["workspaces"] };
    executions: {
      recent(limit: number): readonly ["executions", "recent", number];
      byWorkflow(workflowId: string): readonly ["executions", "workflow", string];
    };
    secrets: { all(): readonly ["secrets"] };
    workflowTemplates: { all(): readonly ["workflow-templates"] };
  };
  readonly queries: {
    workflows: { list<T>(accessToken: string): WebQueryOptions<T> };
    workspaces: { list<T>(accessToken: string): WebQueryOptions<T> };
    executions: { recent<T>(accessToken: string, limit?: number): WebQueryOptions<T> };
  };
  readonly events: {
    publish(event: CoreEventEnvelope): Promise<Result<void, EventBusError>>;
    subscribe(eventType: string, handler: EventHandler): () => void;
  };
  readonly projects: {
    create(input: CreateProjectInput): Result<Project, ProjectError>;
    revise(input: ReviseProjectInput): Result<Project, ProjectError>;
  };
  readonly assemblies: {
    create(input: CreateAssemblyDraftInput): Result<AssemblyDraft, AssemblyError>;
    revise(input: ReviseAssemblyDraftInput): Result<AssemblyDraft, AssemblyError>;
  };
  readonly capabilityCatalog: {
    readonly reader: CapabilityCatalogReader | null;
    readonly queries: ReturnType<typeof createCapabilityCatalogQueryOptions> | null;
  };
  readonly workflows: {
    list<T>(accessToken: string, signal?: AbortSignal): Promise<Result<T | null, WebApplicationError>>;
    create<TInput extends object, TOutput>(input: TInput, accessToken: string, signal?: AbortSignal): Promise<Result<TOutput | null, WebApplicationError>>;
    update<TInput extends object, TOutput>(workflowId: string, input: TInput, accessToken: string, signal?: AbortSignal): Promise<Result<TOutput | null, WebApplicationError>>;
    delete<TOutput = unknown>(workflowId: string, accessToken: string, signal?: AbortSignal): Promise<Result<TOutput | null, WebApplicationError>>;
    duplicate<TOutput>(workflowId: string, accessToken: string, name?: string, signal?: AbortSignal): Promise<Result<TOutput | null, WebApplicationError>>;
    getGraph<T>(workflowId: string, accessToken: string, signal?: AbortSignal): Promise<Result<T | null, WebApplicationError>>;
    saveGraph<TInput extends object, TOutput>(workflowId: string, input: TInput, accessToken: string, signal?: AbortSignal): Promise<Result<TOutput | null, WebApplicationError>>;
    deploy<TInput extends object, TOutput>(workflowId: string, input: TInput, accessToken: string, signal?: AbortSignal): Promise<Result<TOutput | null, WebApplicationError>>;
    getDeployment<T>(workflowId: string, accessToken: string, signal?: AbortSignal): Promise<Result<T | null, WebApplicationError>>;
    getAllDeployments<T>(workflowId: string, accessToken: string, signal?: AbortSignal): Promise<Result<T | null, WebApplicationError>>;
    deleteDeployment<T = unknown>(workflowId: string, accessToken: string, signal?: AbortSignal): Promise<Result<T | null, WebApplicationError>>;
    run<T>(runId: string, accessToken: string, signal?: AbortSignal): Promise<Result<T | null, WebApplicationError>>;
  };
  readonly workspaces: {
    list<T>(accessToken: string, signal?: AbortSignal): Promise<Result<T | null, WebApplicationError>>;
    create<TInput extends object, TOutput>(input: TInput, accessToken: string, signal?: AbortSignal): Promise<Result<TOutput | null, WebApplicationError>>;
    update<TInput extends object, TOutput>(workspaceId: string, input: TInput, accessToken: string, signal?: AbortSignal): Promise<Result<TOutput | null, WebApplicationError>>;
    delete<TOutput = unknown>(workspaceId: string, accessToken: string, signal?: AbortSignal): Promise<Result<TOutput | null, WebApplicationError>>;
    assignWorkflow<TInput extends object, TOutput = unknown>(input: TInput, accessToken: string, signal?: AbortSignal): Promise<Result<TOutput | null, WebApplicationError>>;
  };
  readonly executions: {
    listByWorkflow<T>(workflowId: string, accessToken: string, signal?: AbortSignal): Promise<Result<T | null, WebApplicationError>>;
    getLogs<T>(executionId: string, accessToken: string, signal?: AbortSignal): Promise<Result<T | null, WebApplicationError>>;
    getMetrics<T>(accessToken: string, signal?: AbortSignal): Promise<Result<T | null, WebApplicationError>>;
    getRecent<T>(accessToken: string, limit?: number, signal?: AbortSignal): Promise<Result<T | null, WebApplicationError>>;
  };
  readonly secrets: {
    list<T>(accessToken: string, signal?: AbortSignal): Promise<Result<T | null, WebApplicationError>>;
    create<T>(name: string, value: string, accessToken: string, signal?: AbortSignal): Promise<Result<T | null, WebApplicationError>>;
    delete<T = unknown>(secretId: string, accessToken: string, signal?: AbortSignal): Promise<Result<T | null, WebApplicationError>>;
  };
  readonly workflowTemplates: {
    list<T>(accessToken: string, signal?: AbortSignal): Promise<Result<T | null, WebApplicationError>>;
    create<TInput extends object, TOutput>(input: TInput, accessToken: string, signal?: AbortSignal): Promise<Result<TOutput | null, WebApplicationError>>;
    update<TInput extends object, TOutput>(templateId: string, input: TInput, accessToken: string, signal?: AbortSignal): Promise<Result<TOutput | null, WebApplicationError>>;
    delete<T = unknown>(templateId: string, accessToken: string, signal?: AbortSignal): Promise<Result<T | null, WebApplicationError>>;
  };
}

class InMemoryWebEventBus implements EventBus {
  readonly #listeners = new Map<string, Set<EventHandler>>();

  async publish(event: CoreEventEnvelope): Promise<Result<void, EventBusError>> {
    try {
      for (const handler of this.#listeners.get(event.type) ?? []) {
        await handler(event);
      }
      return ok(undefined);
    } catch {
      return err({
        code: "core.events.publish_failed",
        message: "A web application event handler failed.",
      });
    }
  }

  subscribe(eventType: string, handler: EventHandler): () => void {
    const handlers = this.#listeners.get(eventType) ?? new Set<EventHandler>();
    handlers.add(handler);
    this.#listeners.set(eventType, handlers);

    return () => {
      handlers.delete(handler);
      if (handlers.size === 0) this.#listeners.delete(eventType);
    };
  }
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

export function getAuthenticationErrorMessage(error: AuthSessionProviderError): string {
  switch (error.code) {
    case "authentication.session_read_failed":
      return "The active session could not be read.";
    case "authentication.oauth_sign_in_failed":
      return "OAuth sign-in could not be started.";
    case "authentication.sign_out_failed":
      return "The active session could not be ended.";
    case "authentication.user_read_failed":
      return "The authenticated user could not be verified.";
    case "authentication.code_exchange_failed":
      return "The authentication callback could not be completed.";
    case "authentication.session_refresh_failed":
      return "The authentication session could not be refreshed.";
  }
}

export function createWebApplication(options: WebApplicationOptions): WebApplication {
  const transport = createTransport(options);
  const eventBus = options.eventBus ?? new InMemoryWebEventBus();
  const authSessionProvider = options.authSessionProvider;
  const realtimeSubscriber = options.realtimeSubscriber;
  const eventInfrastructure: ModuleRegistration = {
    id: createModuleId("web-events"),
    version: "0.1.0",
    register(registry) {
      const registered = registry.register(eventBusPort, eventBus);
      return registered.ok
        ? ok(undefined)
        : err({
            code: registered.error.code,
            message: `Unable to register the event bus: ${registered.error.port}.`,
          } satisfies ModuleRegistrationError);
    },
  };
  const authInfrastructure: ModuleRegistration = {
    id: createModuleId("auth-session-provider"),
    version: "0.1.0",
    register(registry) {
      const registered = registry.register(authSessionProviderPort, authSessionProvider);
      return registered.ok
        ? ok(undefined)
        : err({
            code: registered.error.code,
            message: `Unable to register the auth session provider: ${registered.error.port}.`,
          });
    },
  };
  const realtimeInfrastructure: ModuleRegistration = {
    id: createModuleId("realtime-subscriber"),
    version: "0.1.0",
    register(registry) {
      const registered = registry.register(realtimeSubscriberPort, realtimeSubscriber);
      return registered.ok
        ? ok(undefined)
        : err({
            code: registered.error.code,
            message: `Unable to register the realtime subscriber: ${registered.error.port}.`,
          });
    },
  };
  const composition = composeApplication({
    infrastructure: [eventInfrastructure, authInfrastructure, realtimeInfrastructure],
    modules: [assembliesModule, projectsModule, capabilitiesModule, authenticationModule, organizationModule, workspaceModule],
  });
  if (!composition.ok) {
    throw new Error(`Unable to compose the web application: ${composition.error.code}.`);
  }

  const projectsResult = composition.value.resolve(projectsDomainPort);
  if (!projectsResult.ok) {
    throw new Error(`Unable to resolve the projects domain: ${projectsResult.error.code}.`);
  }
  const projects: ProjectsDomain = projectsResult.value;
  const assembliesResult = composition.value.resolve(assembliesDomainPort);
  if (!assembliesResult.ok) {
    throw new Error(`Unable to resolve the assemblies domain: ${assembliesResult.error.code}.`);
  }
  const assemblies: AssembliesDomain = assembliesResult.value;
  const organizationResult = composition.value.resolve(organizationDomainPort);
  if (!organizationResult.ok) {
    throw new Error(`Unable to resolve the organization domain: ${organizationResult.error.code}.`);
  }
  const workspaceResult = composition.value.resolve(workspaceDomainPort);
  if (!workspaceResult.ok) {
    throw new Error(`Unable to resolve the workspace domain: ${workspaceResult.error.code}.`);
  }
  const eventBusResult = composition.value.resolve(eventBusPort);
  if (!eventBusResult.ok) {
    throw new Error(`Unable to resolve the web event bus: ${eventBusResult.error.code}.`);
  }
  const authenticationResult = composition.value.resolve(authenticationServicePort);
  if (!authenticationResult.ok) {
    throw new Error(`Unable to resolve authentication service: ${authenticationResult.error.code}.`);
  }
  const authSession = createAuthenticationSessionController(authenticationResult.value);
  const realtimeSubscriberResult = composition.value.resolve(realtimeSubscriberPort);
  if (!realtimeSubscriberResult.ok) {
    throw new Error(`Unable to resolve realtime subscriber: ${realtimeSubscriberResult.error.code}.`);
  }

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

  const queryKeys: WebApplication["queryKeys"] = {
    workflows: {
      all: () => ["workflows"],
      detail: (workflowId) => ["workflows", workflowId],
      graph: (workflowId) => ["workflows", workflowId, "graph"],
    },
    workspaces: { all: () => ["workspaces"] },
    executions: {
      recent: (limit) => ["executions", "recent", limit],
      byWorkflow: (workflowId) => ["executions", "workflow", workflowId],
    },
    secrets: { all: () => ["secrets"] },
    workflowTemplates: { all: () => ["workflow-templates"] },
  };

  return {
    auth: authenticationResult.value,
    authSession,
    realtime: realtimeSubscriberResult.value,
    queryKeys,
    queries: {
      workflows: {
        list: <T>(accessToken: string) => ({
          queryKey: queryKeys.workflows.all(),
          queryFn: () => send<T>("GET", "/workflows", accessToken),
        }),
      },
      workspaces: {
        list: <T>(accessToken: string) => ({
          queryKey: queryKeys.workspaces.all(),
          queryFn: () => send<T>("GET", "/workspaces", accessToken),
        }),
      },
      executions: {
        recent: <T>(accessToken: string, limit = 20) => ({
          queryKey: queryKeys.executions.recent(limit),
          queryFn: () =>
            send<T>(
              "GET",
              `/executions/recent?limit=${encodeURIComponent(String(limit))}`,
              accessToken,
            ),
        }),
      },
    },
    events: {
      publish: (event) => eventBusResult.value.publish(event),
      subscribe: (eventType, handler) => eventBusResult.value.subscribe(eventType, handler),
    },
    projects: {
      create: (input) => projects.create(input),
      revise: (input) => projects.revise(input),
    },
    assemblies: {
      create: (input) => assemblies.create(input),
      revise: (input) => assemblies.revise(input),
    },
    capabilityCatalog: {
      reader: options.capabilityCatalogReader ?? null,
      queries: options.capabilityCatalogReader
        ? createCapabilityCatalogQueryOptions(options.capabilityCatalogReader)
        : null,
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
      duplicate: <TOutput>(workflowId: string, accessToken: string, name?: string, signal?: AbortSignal) =>
        sendJson<{ name?: string }, TOutput>("POST", `/workflows/${encodeURIComponent(workflowId)}/duplicate`, name ? { name } : {}, accessToken, signal),
      getGraph: <T>(workflowId: string, accessToken: string, signal?: AbortSignal) =>
        send<T>("GET", `/workflows/${encodeURIComponent(workflowId)}/graph`, accessToken, undefined, signal),
      saveGraph: <TInput extends object, TOutput>(workflowId: string, input: TInput, accessToken: string, signal?: AbortSignal) =>
        sendJson<TInput, TOutput>("POST", `/workflows/${encodeURIComponent(workflowId)}/graph`, input, accessToken, signal),
      deploy: <TInput extends object, TOutput>(workflowId: string, input: TInput, accessToken: string, signal?: AbortSignal) =>
        sendJson<TInput, TOutput>("POST", `/workflows/deploy/${encodeURIComponent(workflowId)}`, input, accessToken, signal),
      getDeployment: <T>(workflowId: string, accessToken: string, signal?: AbortSignal) =>
        send<T>("GET", `/workflows/deploy/${encodeURIComponent(workflowId)}`, accessToken, undefined, signal),
      getAllDeployments: <T>(workflowId: string, accessToken: string, signal?: AbortSignal) =>
        send<T>("GET", `/workflows/deploy/all/${encodeURIComponent(workflowId)}`, accessToken, undefined, signal),
      deleteDeployment: <T = unknown>(workflowId: string, accessToken: string, signal?: AbortSignal) =>
        send<T>("DELETE", `/workflows/deploy/${encodeURIComponent(workflowId)}`, accessToken, undefined, signal),
      run: <T>(runId: string, accessToken: string, signal?: AbortSignal) =>
        send<T>("GET", `/workflows/execute/${encodeURIComponent(runId)}`, accessToken, undefined, signal),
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
    executions: {
      listByWorkflow: <T>(workflowId: string, accessToken: string, signal?: AbortSignal) =>
        send<T>("GET", `/executions/workflow/${encodeURIComponent(workflowId)}`, accessToken, undefined, signal),
      getLogs: <T>(executionId: string, accessToken: string, signal?: AbortSignal) =>
        send<T>("GET", `/executions/logs/${encodeURIComponent(executionId)}`, accessToken, undefined, signal),
      getMetrics: <T>(accessToken: string, signal?: AbortSignal) =>
        send<T>("GET", "/executions/metrics", accessToken, undefined, signal),
      getRecent: <T>(accessToken: string, limit = 20, signal?: AbortSignal) =>
        send<T>("GET", `/executions/recent?limit=${encodeURIComponent(String(limit))}`, accessToken, undefined, signal),
    },
    secrets: {
      list: <T>(accessToken: string, signal?: AbortSignal) =>
        send<T>("GET", "/secrets", accessToken, undefined, signal),
      create: <T>(name: string, value: string, accessToken: string, signal?: AbortSignal) =>
        sendJson<{ name: string; value: string }, T>("POST", "/secrets", { name, value }, accessToken, signal),
      delete: <T = unknown>(secretId: string, accessToken: string, signal?: AbortSignal) =>
        send<T>("DELETE", `/secrets/delete/${encodeURIComponent(secretId)}`, accessToken, undefined, signal),
    },
    workflowTemplates: {
      list: <T>(accessToken: string, signal?: AbortSignal) =>
        send<T>("GET", "/workflows/templates", accessToken, undefined, signal),
      create: <TInput extends object, TOutput>(input: TInput, accessToken: string, signal?: AbortSignal) =>
        sendJson<TInput, TOutput>("POST", "/workflows/templates", input, accessToken, signal),
      update: <TInput extends object, TOutput>(templateId: string, input: TInput, accessToken: string, signal?: AbortSignal) =>
        sendJson<TInput, TOutput>("PATCH", `/workflows/templates/${encodeURIComponent(templateId)}`, input, accessToken, signal),
      delete: <T = unknown>(templateId: string, accessToken: string, signal?: AbortSignal) =>
        send<T>("DELETE", `/workflows/templates/${encodeURIComponent(templateId)}`, accessToken, undefined, signal),
    },
  };
}

export * from "./capability-catalog.js";
