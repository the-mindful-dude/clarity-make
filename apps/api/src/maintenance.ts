import { createDefaultPostgresInvitationDeliveryMaintenanceRuntime } from "@repo/application/server";

function requiredEnvironment(name: string): string {
  const value = process.env[name];
  if (!value || value.trim() !== value) {
    throw new Error(`${name} must be configured as a non-empty environment value.`);
  }
  return value;
}

async function main(): Promise<void> {
  const runtime = await createDefaultPostgresInvitationDeliveryMaintenanceRuntime({
    keyringJson: requiredEnvironment("SECRET_ENCRYPTION_KEYRING_JSON"),
    gatewayEndpoint: requiredEnvironment("INVITATION_DELIVERY_GATEWAY_URL"),
    ...(process.env.SECRET_ENCRYPTION_ACTIVE_KEY_ID
      ? { expectedActiveKeyId: process.env.SECRET_ENCRYPTION_ACTIVE_KEY_ID }
      : {}),
    gatewayToken: requiredEnvironment("INVITATION_DELIVERY_GATEWAY_TOKEN")
  });

  let shutdownPromise: Promise<void> | undefined;
  let monitor: NodeJS.Timeout | undefined;

  const shutdown = (reason: string): Promise<void> => {
    if (shutdownPromise) return shutdownPromise;
    if (monitor) clearInterval(monitor);
    shutdownPromise = (async () => {
      process.stdout.write(`Invitation maintenance stopping (${reason}).\n`);
      await runtime.stop();
      const snapshot = runtime.getSnapshot();
      process.exitCode = snapshot.status === "stopped" ? (process.exitCode ?? 0) : 1;
      process.stdout.write(`Invitation maintenance stopped: ${snapshot.status}.\n`);
    })();
    return shutdownPromise;
  };

  const onSignal = (signal: "SIGTERM" | "SIGINT") => () => {
    void shutdown(signal).catch(error => {
      process.stderr.write(`Invitation maintenance shutdown failed: ${error instanceof Error ? error.name : "unknown error"}\n`);
      process.exitCode = 1;
    });
  };

  process.once("SIGTERM", onSignal("SIGTERM"));
  process.once("SIGINT", onSignal("SIGINT"));

  try {
    runtime.start();
    process.stdout.write("Invitation delivery and key-rotation workers started.\n");
    monitor = setInterval(() => {
      if (runtime.getSnapshot().status === "failed") {
        void shutdown("worker-terminal-failure").catch(error => {
          process.stderr.write(`Invitation maintenance shutdown failed: ${error instanceof Error ? error.name : "unknown error"}\n`);
          process.exitCode = 1;
        });
      }
    }, 1_000);
    monitor.unref();
  } catch (error) {
    process.stderr.write(`Invitation maintenance startup failed: ${error instanceof Error ? error.name : "unknown error"}\n`);
    process.exitCode = 1;
    try {
      await runtime.stop();
    } catch {
      process.stderr.write("Invitation maintenance startup rollback was not clean.\n");
    }
  }
}

main().catch(error => {
  // Never serialize configuration values or provider error messages; they may
  // contain bearer credentials, connection strings or keyring material.
  process.stderr.write(`Invitation maintenance could not start: ${error instanceof Error ? error.name : "unknown error"}\n`);
  process.exitCode = 1;
});
