export type ExecutionConflictResponse = { status: 409; body: { message: string; code: string } };

/** Maps expected lifecycle races to stable HTTP conflict responses. */
export function executionConflictResponse(error: unknown): ExecutionConflictResponse | undefined {
    if (!(error instanceof Error)) return undefined;
    const code = (error as Error & { code?: string }).code;
    if (code === "EXECUTION_CLEANUP_PENDING") return { status: 409, body: { message: error.message, code: "EXECUTION_CLEANUP_PENDING" } };
    if (code === "EXECUTION_ACTIVE") return { status: 409, body: { message: error.message, code: "EXECUTION_ACTIVE" } };
    if (code === "EXECUTION_STATE_CONFLICT") return { status: 409, body: { message: error.message, code: "EXECUTION_STATE_CONFLICT" } };
    if (code === "EXECUTION_LEASE_CONFLICT") return { status: 409, body: { message: error.message, code: "EXECUTION_LEASE_LOST" } };
    return undefined;
}
