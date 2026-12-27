import {db} from "../client.js";
import {vaultSecrets} from "../schemas";
import {and, desc, eq} from "drizzle-orm";

export async function getAllVaultSecrets(userId: string) {
    return db
        .select({
            id: vaultSecrets.id,
            name: vaultSecrets.name,
            createdAt: vaultSecrets.createdAt,
            updatedAt: vaultSecrets.updatedAt,
        })
        .from(vaultSecrets)
        .where(eq(vaultSecrets.userId, userId))
        .orderBy(desc(vaultSecrets.createdAt));
}

/**
 * Metadata-only lookup for HTTP surfaces that must not load credential material.
 * Runtime secret resolution continues to use findSecretByName/findSecretById.
 */
export const findSecretMetadataById = async (id: string, userId: string) => {
    const [result] = await db
        .select({
            id: vaultSecrets.id,
            name: vaultSecrets.name,
            createdAt: vaultSecrets.createdAt,
            updatedAt: vaultSecrets.updatedAt,
        })
        .from(vaultSecrets)
        .where(and(eq(vaultSecrets.id, id), eq(vaultSecrets.userId, userId)))
        .limit(1);
    return result ?? null;
};

export const findSecretById = async (id: string, userId: string) => {
    const [result] = await db.select().from(vaultSecrets).where(
        and(eq(vaultSecrets.id, id), eq(vaultSecrets.userId, userId))
    );
    return result || null;
};

/**
 * Minimal credential material required by the runtime resolver. Legacy IV/tag
 * columns are intentionally excluded: the current decoder consumes content
 * and the stable row ID only.
 */
export const findVaultSecretForResolution = async (name: string, userId: string) => {
    const [result] = await db
        .select({
            id: vaultSecrets.id,
            name: vaultSecrets.name,
            content: vaultSecrets.content,
        })
        .from(vaultSecrets)
        .where(and(eq(vaultSecrets.name, name), eq(vaultSecrets.userId, userId)))
        .limit(1);
    return result ?? null;
};

export const findSecretByName = async (name: string, userId: string) => {
    const [result] = await db.select().from(vaultSecrets).where(
        and(eq(vaultSecrets.name, name), eq(vaultSecrets.userId, userId))
    );
    return result || null;
};

export const insertVaultSecret = async (data: {
    id?: string;
    name: string;
    content: string;
    iv: string;
    tag: string;
    userId: string;
}) => {
    const [newSecret] = await db.insert(vaultSecrets)
        .values(data)
        .returning({ id: vaultSecrets.id, name: vaultSecrets.name });
    return newSecret;
};

export const deleteVaultSecretById = async (id: string, userId: string) => {
    return db.delete(vaultSecrets).where(
        and(eq(vaultSecrets.id, id), eq(vaultSecrets.userId, userId))
    ).returning({ id: vaultSecrets.id });
};
