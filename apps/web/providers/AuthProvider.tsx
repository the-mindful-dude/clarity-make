'use client';

import { createContext, useEffect, useState, type ReactNode } from 'react';
import { useRouter } from 'next/navigation';
import {
    getAuthenticationErrorMessage,
    webApplication,
    type AuthSession,
    type AuthSessionEvent,
    type AuthSessionUser,
} from '@/lib/application';

interface AuthContextType {
    session: AuthSession | null;
    user: AuthSessionUser | null;
    loading: boolean;
    signInWithGoogle: () => Promise<void>;
    signInWithGithub: () => Promise<void>;
    signOut: () => Promise<void>;
}

export const AuthContext = createContext<AuthContextType | undefined>(undefined);

export function AuthProvider({ children }: { children: ReactNode }) {
    const [session, setSession] = useState<AuthSession | null>(null);
    const [user, setUser] = useState<AuthSessionUser | null>(null);
    const [loading, setLoading] = useState(true);
    const router = useRouter();

    useEffect(() => {
        let active = true;
        let receivedAuthEvent = false;

        const unsubscribe = webApplication.auth.subscribe((event: AuthSessionEvent, nextSession) => {
            receivedAuthEvent = true;
            if (!active) return;

            setSession(nextSession);
            setUser(nextSession?.user ?? null);
            setLoading(false);

            if (event === 'SIGNED_IN' || event === 'SIGNED_OUT') {
                router.refresh();
            }
        });

        void webApplication.auth.getSession().then((result) => {
            if (!active || receivedAuthEvent) return;
            if (result.ok === false) {
                console.error(getAuthenticationErrorMessage(result.error));
                setLoading(false);
                return;
            }

            setSession(result.value);
            setUser(result.value?.user ?? null);
            setLoading(false);
        });

        return () => {
            active = false;
            unsubscribe();
        };
    }, [router]);

    const signInWithGoogle = async () => {
        setLoading(true);
        const result = await webApplication.auth.signInWithOAuth({
            provider: 'google',
            redirectTo: `${window.location.origin}/auth/callback`,
        });
        if (result.ok === false) {
            setLoading(false);
            console.error(getAuthenticationErrorMessage(result.error));
        }
    };

    const signInWithGithub = async () => {
        setLoading(true);
        const result = await webApplication.auth.signInWithOAuth({
            provider: 'github',
            redirectTo: `${window.location.origin}/auth/callback`,
        });
        if (result.ok === false) {
            setLoading(false);
            console.error(getAuthenticationErrorMessage(result.error));
        }
    };

    const signOut = async () => {
        const result = await webApplication.auth.signOut();
        if (result.ok === false) {
            console.error(getAuthenticationErrorMessage(result.error));
            return;
        }
        router.push('/sign-in');
        router.refresh();
    };

    return (
        <AuthContext.Provider
            value={{
                session,
                user,
                loading,
                signInWithGoogle,
                signInWithGithub,
                signOut,
            }}
        >
            {children}
        </AuthContext.Provider>
    );
}
