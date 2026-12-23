import { describe, expect, it, vi } from "vitest";
import { createGracefulHttpShutdown } from "../src/runtime/graceful-http-shutdown.js";

function fakeServer() {
  let closeCallback: ((error?: Error) => void) | undefined;
  return {
    close: vi.fn((callback: (error?: Error) => void) => { closeCallback = callback; }),
    closeIdleConnections: vi.fn(),
    closeAllConnections: vi.fn(),
    complete: (error?: Error) => closeCallback?.(error)
  };
}

describe("graceful HTTP shutdown", () => {
  it("enters draining state, closes idle connections and resolves after active requests finish", async () => {
    const server = fakeServer();
    const onDraining = vi.fn();
    const onClosed = vi.fn();
    const lifecycle = createGracefulHttpShutdown(server, { timeoutMs: 5_000, onDraining, onClosed });

    expect(lifecycle.isDraining()).toBe(false);
    const first = lifecycle.shutdown();
    expect(lifecycle.isDraining()).toBe(true);
    expect(onDraining).toHaveBeenCalledOnce();
    expect(server.close).toHaveBeenCalledOnce();
    expect(server.closeIdleConnections).toHaveBeenCalledOnce();
    expect(server.closeAllConnections).not.toHaveBeenCalled();

    const second = lifecycle.shutdown();
    expect(second).toBe(first);
    server.complete();
    await first;
    expect(onClosed).toHaveBeenCalledOnce();
  });

  it("force-closes remaining connections after the bounded deadline", async () => {
    vi.useFakeTimers();
    try {
      const server = fakeServer();
      const lifecycle = createGracefulHttpShutdown(server, { timeoutMs: 50 });
      const stopping = lifecycle.shutdown();
      await vi.advanceTimersByTimeAsync(50);
      await stopping;
      expect(server.closeAllConnections).toHaveBeenCalledOnce();
    } finally {
      vi.useRealTimers();
    }
  });

  it("rejects invalid shutdown deadlines", () => {
    const server = fakeServer();
    expect(() => createGracefulHttpShutdown(server, { timeoutMs: 0 })).toThrow(RangeError);
    expect(() => createGracefulHttpShutdown(server, { timeoutMs: 120_001 })).toThrow(RangeError);
  });

  it("propagates server close errors after still disposing owned infrastructure", async () => {
    const server = fakeServer();
    const onClosed = vi.fn();
    const lifecycle = createGracefulHttpShutdown(server, { timeoutMs: 5_000, onClosed });
    const stopping = lifecycle.shutdown();
    server.complete(new Error("close failed"));
    await expect(stopping).rejects.toThrow("close failed");
    expect(onClosed).toHaveBeenCalledOnce();
  });
});


describe("asynchronous shutdown disposal", () => {
  it("awaits infrastructure disposal after HTTP connections close", async () => {
    const server = fakeServer();
    let releaseClose: (() => void) | undefined;
    const onClosed = vi.fn(() => new Promise<void>(resolve => { releaseClose = resolve; }));
    const lifecycle = createGracefulHttpShutdown(server, { timeoutMs: 5_000, onClosed });
    let resolved = false;
    const stopping = lifecycle.shutdown().then(() => { resolved = true; });
    server.complete();
    await Promise.resolve();
    expect(onClosed).toHaveBeenCalledOnce();
    expect(resolved).toBe(false);
    releaseClose?.();
    await stopping;
    expect(resolved).toBe(true);
  });
});
