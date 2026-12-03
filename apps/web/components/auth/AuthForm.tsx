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
import { Zap, Github, Chrome, ArrowRight, ShieldCheck } from 'lucide-react';
import {useRouter} from "next/navigation";

export function AuthForm({ className, ...props }: React.ComponentProps<'div'>) {
    const [loading, setLoading] = useState(false);
    const router = useRouter();

    const handleSignIn = async (provider: 'github' | 'google') => {
        setLoading(true);
        // Logic for provider-specific sign in
        await signInWithGithub();

        // router.refresh();
        setLoading(false);
    };

    return (
        <div className={cn('flex flex-col gap-5 w-full max-w-[400px]', className)} {...props}>
            {/* Branding Section */}
            <div className="flex flex-col items-center gap-2 mb-2">
                <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-primary shadow-md border border-border">
                    <Zap className="h-6 w-6 text-primary-foreground fill-primary-foreground" />
                </div>
                <h1 className="text-2xl font-bold tracking-tight text-foreground mt-2">Clarity Make</h1>
                <p className="text-xs font-medium text-muted-foreground uppercase tracking-[0.3em]">
                    Workflow orchestration
                </p>
            </div>

            <Card className="border-border p-0! bg-card/90 backdrop-blur-2xl shadow-2xl rounded-4xl overflow-hidden">
                <CardHeader className="pt-4 pb-4 text-center">
                    <CardTitle className="text-2xl font-semibold tracking-tight text-foreground">
                        Welcome Back
                    </CardTitle>
                    <CardDescription className="text-muted-foreground">
                        Securely access your neural workflows.
                    </CardDescription>
                </CardHeader>

                <CardContent className="grid gap-3 p-7 pt-0!">
                    <div className="grid gap-3">
                        <Button
                            disabled={true}
                            variant="outline"
                            type="button"
                            onClick={() => handleSignIn('google')}
                            className="h-12 rounded-xl border-border bg-secondary! hover:bg-primary! hover:text-primary-foreground! transition-300! gap-3 font-medium"
                        >
                            <Chrome className="h-4 w-4" />
                            Continue with Google
                        </Button>

                        <Button
                            disabled={loading}
                            variant="outline"
                            type="button"
                            onClick={() => handleSignIn('github')}
                            className="h-12 rounded-xl border-border bg-secondary! hover:bg-primary! hover:text-primary-foreground! transition-300! gap-3 font-medium"
                        >
                            <Github className="h-4 w-4" />
                            Continue with GitHub
                        </Button>
                    </div>

                    <div className="relative">
                        <div className="absolute inset-0 flex items-center">
                            <span className="w-full border-t border-border" />
                        </div>
                        <div className="relative flex justify-center text-xs uppercase tracking-widest font-bold">
              <span className="bg-card/90 px-3 text-muted-foreground backdrop-blur-xl">
                Cloud Verification
              </span>
                        </div>
                    </div>

                    <div className="flex flex-col gap-4">
                        <Button
                            variant="link"
                            className="text-muted-foreground hover:text-foreground text-xs group transition-colors"
                            asChild
                        >
                            <a href="#" className="flex items-center gap-2">
                                New to Clarity Make? Create an account <ArrowRight className="h-3 w-3 group-hover:translate-x-1 transition-transform" />
                            </a>
                        </Button>
                    </div>
                </CardContent>
            </Card>

            {/* Trust Footer */}
            <div className="flex flex-col items-center gap-4 px-4 text-center">
                <div className="flex items-center gap-2 px-3 py-1 rounded-full border border-border bg-white/[0.02]">
                    <ShieldCheck className="h-3 w-3 text-success" />
                    <span className="text-xs text-muted-foreground font-semibold uppercase tracking-wider">
            AES-256 Encrypted Connection
          </span>
                </div>

                <p className="text-xs leading-relaxed text-muted-foreground max-w-[280px]">
                    By continuing, you agree to Clarity Make’s{' '}
                    <a href="#" className="text-muted-foreground hover:underline hover:text-foreground! decoration-border underline-offset-4">Terms</a> and{' '}
                    <a href="#" className="text-muted-foreground hover:underline hover:text-foreground! decoration-border underline-offset-4">Privacy Policy</a>.
                </p>
            </div>
        </div>
    );
}