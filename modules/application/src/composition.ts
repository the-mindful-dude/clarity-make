import {
  err,
  ok,
  PortRegistry,
  type ModuleId,
  type ModuleRegistration,
  type PortRegistryError,
  type Result,
  type PortToken,
} from "@clarity/core";

export interface ApplicationCompositionOptions {
  readonly infrastructure?: readonly ModuleRegistration[];
  readonly modules: readonly ModuleRegistration[];
}

export type ApplicationCompositionError =
  | {
      readonly code: "application.module.duplicate_id";
      readonly moduleId: string;
    }
  | {
      readonly code: "application.module.invalid_version";
      readonly moduleId: string;
      readonly version: string;
    }
  | {
      readonly code: "application.module.registration_failed";
      readonly moduleId: string;
      readonly cause: {
        readonly code: string;
        readonly message: string;
      };
    };

export interface ApplicationContainer {
  readonly modules: readonly ModuleId[];
  resolve<T>(port: PortToken<T>): Result<T, PortRegistryError>;
  has<T>(port: PortToken<T>): boolean;
}

const semanticVersionPattern =
  /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:-[0-9A-Za-z.-]+)?(?:\+[0-9A-Za-z.-]+)?$/;

export function composeApplication(
  options: ApplicationCompositionOptions,
): Result<ApplicationContainer, ApplicationCompositionError> {
  const registry = new PortRegistry();
  const registeredIds = new Set<string>();
  const allRegistrations = [
    ...(options.infrastructure ?? []),
    ...options.modules,
  ];

  for (const registration of allRegistrations) {
    if (registeredIds.has(registration.id)) {
      return err({
        code: "application.module.duplicate_id",
        moduleId: registration.id,
      });
    }

    registeredIds.add(registration.id);

    if (!semanticVersionPattern.test(registration.version)) {
      return err({
        code: "application.module.invalid_version",
        moduleId: registration.id,
        version: registration.version,
      });
    }

    const result = registration.register(registry);
    if (!result.ok) {
      return err({
        code: "application.module.registration_failed",
        moduleId: registration.id,
        cause: result.error,
      });
    }
  }

  return ok({
    modules: options.modules.map((registration) => registration.id),
    resolve: <T>(port: PortToken<T>) => registry.resolve(port),
    has: <T>(port: PortToken<T>) => registry.has(port),
  });
}
