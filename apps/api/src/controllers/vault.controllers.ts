import { Request, Response } from 'express';
import { randomUUID } from 'node:crypto';
import {
    getAllVaultSecrets,
    insertVaultSecret,
    deleteVaultSecretById,
    findSecretMetadataById
} from "@neuron/db";
import {AuthRequest} from "./execution.controller";
import {encryptSecret, SECRET_PREFIX } from "@neuron/shared/server";
import {logger} from "@neuron/shared";
import {credentialSecretReader} from "../adapters/credentialSecretReader.js";

export const listSecrets = async (req: AuthRequest, res: Response) => {
    try {
        logger.info("Vault", "Loading secrets from DB...");
        const userId = req.user.id;
        const results = await getAllVaultSecrets(userId);
        res.json(results.map(({ id, name, createdAt, updatedAt }) => ({
            id,
            name,
            createdAt,
            updatedAt,
        })));
    } catch (error) {
        res.status(500).json({ error: 'Failed to fetch secrets' });
    }
};

export const createSecret = async (req: AuthRequest, res: Response) => {
    try {
        const { name, value } = req.body;
        const userId = req.user.id;
        if (!name || !value) {
            return res.status(400).json({ error: 'Name and value are required' });
        }

        logger.info("Vault", "Creating encrypted secret...");

        const id = randomUUID();
        const encryptedKey = value.startsWith(SECRET_PREFIX)
            ? value
            : process.env.SECRET_ENCRYPTION_WRITE_VERSIONED_CREDENTIALS === "true"
                ? await credentialSecretReader.encryptVaultSecret(value, userId, id)
                : encryptSecret(value);

        // TODO: Remove iv and tag from vault schema
        const newSecret = await insertVaultSecret({
            id,
            name,
            content: encryptedKey,
            iv: encryptedKey,
            tag: encryptedKey,
            userId,
        });

        res.status(201).json(newSecret);
    } catch (error) {
        logger.error("Vault", "Failed to create secret", error);
        res.status(500).json({ error: 'Failed to create secret' });
    }
};

export const deleteSecret = async (req: AuthRequest, res: Response) => {
    try {
        const { id } = req.params as any;
        const userId = req.user.id;
        logger.info("Vault", `Deleting secret ${id}...`);

        const deleted = await deleteVaultSecretById(id, userId);

        if (!deleted.length) return res.status(404).json({ error: 'No Secret found' });

        res.json({ message: 'Secret deleted successfully' });
    } catch (error) {
        res.status(500).json({ error: 'Failed to delete secret' });
    }
};

// D-22: the HTTP reveal route is metadata-only; runtime secret resolution stays in VaultService.resolve.
export const getDecryptedSecret = async (req: AuthRequest, res: Response) => {
    try {
        const { id } = req.params as any;
        const userId = req.user.id;
        const secret = await findSecretMetadataById(id, userId);

        if (!secret) return res.status(404).json({ error: 'No Secret found' });

        res.json({ name: secret.name });
    } catch (error) {
        logger.error("Vault", "Decryption failed", error);
        res.status(500).json({ error: 'Decryption failed' });
    }
};