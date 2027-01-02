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
import { ArrowUpRight, Github, ShieldCheck, Sparkles, Zap } from 'lucide-react';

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
    <div className={cn('flex w-full flex-col gap-8', className)} {...props}>
      <div className="flex flex-col items-start gap-5">
        <div className="flex items-center gap-3">
          <div className="flex h-11 w-11 items-center justify-center rounded-[17px] border border-white/10 bg-white/[0.07] text-white">
            <Zap className="h-[19px] w-[19px] fill-current" aria-hidden="true" />
          </div>
          <div>
            <div className="text-[17px] font-semibold tracking-[-0.035em] text-foreground">Clarity Make</div>
            <div className="mt-0.5 text-[10px] font-medium uppercase tracking-[0.19em] text-muted-foreground">The workspace for what’s next</div>
          </div>
        </div>
        <div className="pt-3">
          <div className="mb-3 inline-flex items-center gap-2 rounded-full border border-border/70 bg-muted/45 px-3 py-1.5 text-[10px] font-medium tracking-wide text-muted-foreground">
            <Sparkles size={12} className="text-signal" /> YOUR WORK, IN CLEAR VIEW
          </div>
          <h1 className="max-w-[390px] text-[34px] font-semibold leading-[1.08] tracking-[-0.055em] text-foreground sm:text-[40px]">
            A clearer way to build and operate.
          </h1>
          <p className="mt-3 max-w-[360px] text-[13px] leading-6 text-muted-foreground">
            Sign in to compose systems, collaborate with your team, and bring every project into focus.
          </p>
        </div>
      </div>

      <Card className="gap-0 overflow-hidden rounded-[28px] border border-border/70 bg-card/80 py-0 shadow-none backdrop-blur-2xl">
        <CardHeader className="gap-2 px-6 pb-5 pt-7 text-left sm:px-7">
          <CardTitle className="text-[19px] font-semibold tracking-[-0.035em] text-foreground">Welcome back</CardTitle>
          <CardDescription className="text-[12px] leading-5 text-muted-foreground">
            Continue securely with your GitHub account.
          </CardDescription>
        </CardHeader>

        <CardContent className="grid gap-4 px-6 pb-7 sm:px-7">
          <Button
            disabled={loading}
            variant="outline"
            type="button"
            onClick={handleSignIn}
            className="group h-[50px] justify-between rounded-[15px] border-border/80 bg-secondary/65 px-4 text-[13px] font-semibold text-foreground shadow-none transition-colors hover:border-foreground/20 hover:bg-secondary"
          >
            <span className="flex items-center gap-3">
              <Github className="h-[17px] w-[17px]" aria-hidden="true" />
              {loading ? 'Redirecting to GitHub…' : 'Continue with GitHub'}
            </span>
            <ArrowUpRight className="h-4 w-4 text-muted-foreground transition-transform group-hover:-translate-y-0.5 group-hover:translate-x-0.5" aria-hidden="true" />
          </Button>
          <div className="flex items-center justify-center gap-2 text-[10px] text-muted-foreground">
            <ShieldCheck size={12} className="text-success" />
            Authentication handled securely by GitHub OAuth
          </div>
        </CardContent>
        <p className="sr-only">GitHub is the currently supported sign-in provider.</p>
      </Card>

      <div className="flex items-center justify-between gap-4 px-1 text-[10px] text-muted-foreground/75">
        <span>Clarity Make · Secure workspace access</span>
        <span className="whitespace-nowrap">Built for clarity</span>
      </div>
    </div>
  );
}
