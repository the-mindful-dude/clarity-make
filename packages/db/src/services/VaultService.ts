import { findVaultSecretForResolution } from "../repository";
import {SECRET_PREFIX} from "@neuron/shared/server";

export class VaultService {
    private cache: Map<string, string> = new Map();
    private readonly userId: string;

    constructor(
        userId: string,
        private readonly decode: (content: string, secretId: string) => Promise<string>
    ) {
        this.userId = userId;
    }

    async resolve(name: string): Promise<string> {
        if (this.cache.has(name)) {
            return this.cache.get(name)!;
        }

        const secret = await findVaultSecretForResolution(name, this.userId);

        if (!secret) {
            throw new Error(`Vault secret not found: ${name}`);
        }

        const decryptedSecret = secret.content.startsWith(SECRET_PREFIX)
            ? secret.content
            : await this.decode(secret.content, secret.id);

        this.cache.set(name, decryptedSecret);
        return decryptedSecret;
    }
}