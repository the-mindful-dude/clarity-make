import type { PortToken } from "./token.js";

export interface PortRegistry {
  provide<T>(token: PortToken<T>, implementation: T): void;
  resolve<T>(token: PortToken<T>): T;
  has<T>(token: PortToken<T>): boolean;
}

export function createPortRegistry(): PortRegistry {
  const implementations = new Map<string, unknown>();
  return {
    provide<T>(token: PortToken<T>, implementation: T): void {
      if (implementations.has(token.key)) throw new Error(`Port "${token.key}" is already registered.`);
      implementations.set(token.key, implementation);
    },
    resolve<T>(token: PortToken<T>): T {
      if (!implementations.has(token.key)) throw new Error(`Port "${token.key}" is not registered.`);
      return implementations.get(token.key) as T;
    },
    has<T>(token: PortToken<T>): boolean {
      return implementations.has(token.key);
    }
  };
}
