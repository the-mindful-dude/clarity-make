'use client';

import { createContext, useEffect, useSyncExternalStore, type ReactNode } from 'react';
import { useRouter } from 'next/navigation';
import {
    getAuthenticationErrorMessage,
    webApplication,
    type AuthSession,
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
    const router = useRouter();
    const authSession = webApplication.authSession;
    const snapshot = useSyncExternalStore(
        authSession.subscribe,
        authSession.getSnapshot,
        authSession.getServerSnapshot,
    );

    useEffect(() => authSession.start(), [authSession]);

    useEffect(() => {
        if (snapshot.error) {
            console.error(getAuthenticationErrorMessage(snapshot.error));
        }
    }, [snapshot.error]);

    const signIn = async (provider: 'google' | 'github') => {
        const result = await authSession.signInWithOAuth({
            provider,
            redirectTo: `${window.location.origin}/auth/callback`,
        });
        if (result.ok === false) {
            console.error(getAuthenticationErrorMessage(result.error));
        }
    };

    const signOut = async () => {
        const result = await authSession.signOut();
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
                session: snapshot.session,
                user: snapshot.user,
                loading: snapshot.loading,
                signInWithGoogle: () => signIn('google'),
                signInWithGithub: () => signIn('github'),
                signOut,
            }}
        >
            {children}
        </AuthContext.Provider>
    );
}
