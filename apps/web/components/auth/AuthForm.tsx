'use client';

import { useState } from 'react';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import {
    Card,
    CardContent,
    CardDescription,
    CardHeader,
    CardTitle,
} from '@/components/ui/card';
import { signInWithGithub } from '@/lib/auth/auth';
import { Zap, Github, ShieldCheck } from 'lucide-react';

export function AuthForm({ className, ...props }: React.ComponentProps<'div'>) {
    const [loading, setLoading] = useState(false);

    const handleSignIn = async () => {
        setLoading(true);
        try {
            await signInWithGithub();
        } finally {
            setLoading(false);
        }
    };

    return (
        <div className={cn('flex w-full max-w-[400px] flex-col gap-5', className)} {...props}>
            <div className="mb-2 flex flex-col items-center gap-2">
                <div className="flex h-12 w-12 items-center justify-center rounded-2xl border border-border bg-primary shadow-md">
                    <Zap className="h-6 w-6 fill-primary-foreground text-primary-foreground" aria-hidden="true" />
                </div>
                <h1 className="mt-2 text-2xl font-bold tracking-tight text-foreground">Clarity Make</h1>
                <p className="text-xs font-medium uppercase tracking-[0.3em] text-muted-foreground">
                    Workflow orchestration
                </p>
            </div>

            <Card className="overflow-hidden rounded-4xl border-border bg-card/90 p-0! shadow-2xl backdrop-blur-2xl">
                <CardHeader className="pb-4 pt-4 text-center">
                    <CardTitle className="text-2xl font-semibold tracking-tight text-foreground">
                        Welcome back
                    </CardTitle>
                    <CardDescription className="text-muted-foreground">
                        Sign in to access your workflows.
                    </CardDescription>
                </CardHeader>

                <CardContent className="grid gap-4 p-7 pt-0!">
                    <Button
                        disabled={loading}
                        variant="outline"
                        type="button"
                        onClick={handleSignIn}
                        className="h-12 gap-3 rounded-xl border-border bg-secondary! font-medium transition-colors hover:bg-primary! hover:text-primary-foreground!"
                    >
                        <Github className="h-4 w-4" aria-hidden="true" />
                        {loading ? 'Redirecting to GitHub…' : 'Continue with GitHub'}
                    </Button>

                    <p className="text-center text-xs text-muted-foreground">
                        GitHub is the currently supported sign-in provider.
                    </p>
                </CardContent>
            </Card>

            <div className="flex flex-col items-center gap-3 px-4 text-center">
                <div className="flex items-center gap-2 rounded-full border border-border bg-muted px-3 py-1">
                    <ShieldCheck className="h-3 w-3 text-success" aria-hidden="true" />
                    <span className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                        GitHub OAuth
                    </span>
                </div>
                <p className="max-w-[280px] text-xs leading-relaxed text-muted-foreground">
                    You’ll be redirected to GitHub to complete authentication.
                </p>
            </div>
        </div>
    );
}
