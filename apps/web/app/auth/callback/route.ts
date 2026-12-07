import { NextResponse } from 'next/server';
import { createServerAuthentication } from '@/lib/supabase/server';

export async function GET(request: Request) {
  const { searchParams, origin } = new URL(request.url);
  const code = searchParams.get('code');

  let next = searchParams.get('next') ?? '/dashboard';
  if (!next.startsWith('/')) next = '/dashboard';

  if (code) {
    const authentication = await createServerAuthentication();
    const result = await authentication.exchangeCodeForSession(code);
    if (result.ok) {
      const isLocalEnv = process.env.NODE_ENV === 'development';
      const redirectUrl = isLocalEnv
        ? `${origin}${next}`
        : `https://${request.headers.get('x-forwarded-host') || origin}${next}`;
      return NextResponse.redirect(redirectUrl);
    }
  }

  return NextResponse.redirect(`${origin}/auth/auth-code-error`);
}
