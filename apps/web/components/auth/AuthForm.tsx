'use client';

import { useState } from 'react';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { signInWithGithub } from '@/lib/auth/auth';
import { APP_BRAND_DEFAULTS } from '@/constants/brand/app-brand';
import { ArrowUpRight, Github, ShieldCheck } from 'lucide-react';

export function AuthForm({ className, ...props }: React.ComponentProps<'div'>) {
  const [loading, setLoading] = useState(false);
  const BrandMark = APP_BRAND_DEFAULTS.logo;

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
      <div className="flex items-center gap-3">
        <div className="flex h-11 w-11 items-center justify-center rounded-[16px] border border-border/80 bg-card shadow-[inset_0_1px_0_rgba(255,255,255,.07),0_8px_24px_rgba(0,0,0,.12)]">
          <BrandMark className="h-[19px] w-[19px] fill-current text-foreground" aria-hidden="true" />
        </div>
        <div>
          <div className="text-[17px] font-semibold tracking-[-0.035em] text-foreground">{APP_BRAND_DEFAULTS.name}</div>
          <div className="mt-0.5 text-[11px] text-muted-foreground">A workspace for focused work</div>
        </div>
      </div>

      <div className="pt-2">
        <h1 className="max-w-[390px] text-[36px] font-semibold leading-[1.08] tracking-[-0.055em] text-foreground sm:text-[42px]">
          Your work, in focus.
        </h1>
        <p className="mt-4 max-w-[360px] text-[14px] leading-6 text-muted-foreground">
          Bring workflows, projects, and your team together in one clear place.
        </p>
      </div>

      <Card className="gap-0 overflow-hidden rounded-[25px] border border-border/80 bg-card/90 py-0 shadow-[0_18px_48px_rgba(0,0,0,.16)] backdrop-blur-xl">
        <CardHeader className="gap-2 px-6 pb-5 pt-7 text-left sm:px-7">
          <CardTitle className="text-[20px] font-semibold tracking-[-0.035em] text-foreground">Welcome to Clarity Make</CardTitle>
          <CardDescription className="text-[13px] leading-5 text-muted-foreground">
            Sign in with your GitHub account to continue.
          </CardDescription>
        </CardHeader>
        <CardContent className="grid gap-4 px-6 pb-7 sm:px-7">
          <Button
            disabled={loading}
            variant="outline"
            type="button"
            onClick={handleSignIn}
            className="group h-[52px] justify-between rounded-[15px] border-border bg-secondary/75 px-4 text-[13px] font-semibold text-foreground shadow-sm transition-all hover:border-foreground/25 hover:bg-secondary hover:shadow-md"
          >
            <span className="flex items-center gap-3">
              <Github className="h-[18px] w-[18px]" aria-hidden="true" />
              {loading ? 'Connecting to GitHub…' : 'Continue with GitHub'}
            </span>
            <ArrowUpRight className="h-4 w-4 text-muted-foreground transition-transform group-hover:-translate-y-0.5 group-hover:translate-x-0.5" aria-hidden="true" />
          </Button>
          <div className="flex items-center justify-center gap-2 text-[11px] text-muted-foreground">
            <ShieldCheck size={13} className="text-success" />
            Secure sign-in, handled by GitHub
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
