import { createEventBus } from "./events/event-bus.js";
import { ModuleRegistry } from "./modules/registry.js";
import { createPortRegistry } from "./ports/registry.js";

export function createModuleRuntime() {
  return {
    events: createEventBus(),
    modules: new ModuleRegistry(),
    ports: createPortRegistry()
  };
}
