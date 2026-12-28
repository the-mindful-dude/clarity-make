import {z} from "zod";

/**
 * Version 1 schema for a vault secret DTO.
 * 
 * This schema defines the client-facing vault secret contract that replaces
 * previously `any`-typed or DB-row imports. It is designed for backward
 * compatibility: v1 payloads remain readable by design.
 * 
 * @version 1.0.0 - Initial versioned schema family
 */
export const vaultSchema = z.object({
    id: z.string().min(1),
    name: z.string().min(1),
    content: z.string(),
    iv: z.string().min(1),
    tag: z.string().min(1),
});

/**
 * Inferred type from the v1 vault schema.
 */
export type VaultV1 = z.infer<typeof vaultSchema>;