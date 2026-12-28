import type { EventBus } from "../contracts/events.js";
import type { PortRegistry } from "../ports/registry.js";

export interface ModuleRegistrationContext {
  readonly ports: PortRegistry;
  readonly events: EventBus;
}

export interface ModuleDescriptor {
  readonly id: string;
  readonly version: string;
  register(context: ModuleRegistrationContext): void | Promise<void>;
}

export class ModuleRegistry {
  private readonly registered = new Map<string, string>();

  async registerAll(
    descriptors: readonly ModuleDescriptor[],
    context: ModuleRegistrationContext
  ): Promise<readonly string[]> {
    const pending = new Set<string>();
    for (const descriptor of descriptors) {
      if (this.registered.has(descriptor.id) || pending.has(descriptor.id)) {
        throw new Error(`Module "${descriptor.id}" is already registered.`);
      }
      if (!descriptor.id.trim() || !descriptor.version.trim()) {
        throw new Error("Module IDs and versions must not be empty.");
      }
      pending.add(descriptor.id);
    }
    for (const descriptor of descriptors) {
      await descriptor.register(context);
      this.registered.set(descriptor.id, descriptor.version);
    }
    return [...this.registered.keys()];
  }

  getRegisteredModules(): readonly { readonly id: string; readonly version: string }[] {
    return [...this.registered].map(([id, version]) => ({ id, version }));
  }
}
