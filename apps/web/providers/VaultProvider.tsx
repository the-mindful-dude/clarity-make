'use client';

import React, { createContext, useCallback, useEffect, useRef, useState } from 'react';
import { toast } from 'sonner';
import { useAuth } from '@/hooks/useAuth';
import type { Vault } from '@neuron/shared/client';
import { webApplication, getWebApplicationErrorMessage } from "@/lib/application";

interface VaultContextType {
    secrets: Vault[];
    isLoading: boolean;
    refreshSecrets: () => Promise<boolean>;
    addSecret: (name: string, value: string) => Promise<boolean>;
    removeSecret: (id: string) => Promise<boolean>;
}

export const VaultContext = createContext<VaultContextType | undefined>(undefined);

export function VaultProvider({ children }: { children: React.ReactNode }) {
    const { user, session } = useAuth();
    const [secrets, setSecrets] = useState<Vault[]>([]);
    const [isLoading, setIsLoading] = useState(true);
    const requestVersion = useRef(0);

    const token = session?.access_token;

    const refreshSecrets = useCallback(async (): Promise<boolean> => {
        const currentRequest = ++requestVersion.current;
        // Yield once so callers can trigger refresh from an effect without
        // synchronously cascading state updates in the effect body.
        await Promise.resolve();

        if (!user || !token) {
            setSecrets([]);
            setIsLoading(false);
            return false;
        }

        setIsLoading(true);
        try {
            const result = await webApplication.secrets.list<Vault[]>(token);
            if (currentRequest !== requestVersion.current) return false;

            if (result.ok === false) {
                console.error('[Vault] Failed to load secret metadata', result.error);
                toast.error(getWebApplicationErrorMessage(result.error));
                return false;
            }

            const data = result.value;
            if (!Array.isArray(data)) {
                toast.error('The vault returned an invalid response');
                return false;
            }

            setSecrets(data as Vault[]);
            return true;
        } catch (error) {
            if (currentRequest === requestVersion.current) {
                console.error('[Vault] Failed to load secret metadata', error);
                toast.error('Could not load secrets from the vault');
            }
            return false;
        } finally {
            if (currentRequest === requestVersion.current) {
                setIsLoading(false);
            }
        }
    }, [user, token]);

    useEffect(() => {
        const refreshTimer = window.setTimeout(() => {
            void refreshSecrets();
        }, 0);

        return () => {
            window.clearTimeout(refreshTimer);
            requestVersion.current += 1;
        };
    }, [refreshSecrets]);

    const addSecret = useCallback(async (name: string, value: string): Promise<boolean> => {
        const normalizedName = name.trim();
        const secretValue = value.trim();

        if (!token || !normalizedName || !secretValue) {
            toast.error('A secret name and value are required');
            return false;
        }

        try {
            const result = await webApplication.secrets.create(normalizedName, secretValue, token);
            if (result.ok === false) {
                console.error('[Vault] Failed to store secret', result.error);
                toast.error(getWebApplicationErrorMessage(result.error));
                return false;
            }

            toast.success('Secret stored securely');
            // Creation is complete even if the follow-up list refresh fails.
            await refreshSecrets();
            return true;
        } catch (error) {
            console.error('[Vault] Failed to store secret', error);
            toast.error('Failed to store the secret');
            return false;
        }
    }, [refreshSecrets, token]);

    const removeSecret = useCallback(async (id: string): Promise<boolean> => {
        if (!token || !id) return false;

        try {
            const result = await webApplication.secrets.delete(id, token);
            if (result.ok === false) {
                console.error('[Vault] Failed to delete secret', result.error);
                toast.error(getWebApplicationErrorMessage(result.error));
                return false;
            }

            setSecrets((current) => current.filter((secret) => secret.id !== id));
            toast.success('Secret removed from the vault');
            return true;
        } catch (error) {
            console.error('[Vault] Failed to delete secret', error);
            toast.error('Could not delete the secret');
            return false;
        }
    }, [token]);

    return (
        <VaultContext.Provider
            value={{ secrets, isLoading, refreshSecrets, addSecret, removeSecret }}
        >
            {children}
        </VaultContext.Provider>
    );
}
