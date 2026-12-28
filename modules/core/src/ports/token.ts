export interface PortToken<T> {
  readonly key: string;
  readonly __portType?: (value: T) => T;
}

export function createPortToken<T>(key: string): PortToken<T> {
  if (key.trim().length === 0) throw new Error("Port token keys must not be empty.");
  return Object.freeze({ key }) as PortToken<T>;
}
