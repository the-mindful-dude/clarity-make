import type { Server } from "node:http";

export interface GracefulHttpShutdownOptions {
  /** Maximum time to wait for active HTTP requests before force-closing connections. */
  readonly timeoutMs: number;
  readonly onDraining?: () => void;
  readonly onClosed?: () => void | Promise<void>;
}

export interface GracefulHttpShutdown {
  isDraining(): boolean;
  shutdown(): Promise<void>;
}

/**
 * Stops accepting new connections, allows active requests to finish, and force
 * closes remaining sockets after a bounded deadline. Repeated shutdown calls
 * share one promise and cannot race server.close().
 */
export function createGracefulHttpShutdown(
  server: Pick<Server, "close" | "closeIdleConnections" | "closeAllConnections">,
  options: GracefulHttpShutdownOptions
): GracefulHttpShutdown {
  if (!Number.isSafeInteger(options.timeoutMs) || options.timeoutMs < 1 || options.timeoutMs > 120_000) {
    throw new RangeError("HTTP shutdown timeout must be an integer between 1 and 120000 milliseconds.");
  }

  let draining = false;
  let shutdownPromise: Promise<void> | null = null;

  return {
    isDraining: () => draining,
    shutdown() {
      if (shutdownPromise) return shutdownPromise;
      draining = true;
      options.onDraining?.();

      shutdownPromise = new Promise<void>((resolve, reject) => {
        let settled = false;
        const finish = (error?: Error) => {
          if (settled) return;
          settled = true;
          clearTimeout(deadline);
          Promise.resolve()
            .then(() => options.onClosed?.())
            .then(() => {
              if (error) reject(error);
              else resolve();
            }, disposalError => {
              reject(error
                ? new AggregateError([error, disposalError], "HTTP shutdown and infrastructure disposal both failed.")
                : disposalError);
            });
        };

        const deadline = setTimeout(() => {
          try {
            server.closeAllConnections();
            finish();
          } catch (error) {
            finish(error instanceof Error ? error : new Error("Could not force-close HTTP connections."));
          }
        }, options.timeoutMs);
        deadline.unref?.();

        try {
          server.close(error => finish(error));
          server.closeIdleConnections();
        } catch (error) {
          finish(error instanceof Error ? error : new Error("HTTP server shutdown failed."));
        }
      });
      return shutdownPromise;
    }
  };
}
