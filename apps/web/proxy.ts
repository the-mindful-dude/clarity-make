import { NextRequest, NextResponse } from 'next/server';
import { updateSession } from '@/lib/supabase/proxy';
import { createServerAuthentication } from '@/lib/supabase/server';

export async function proxy(request: NextRequest) {
  const authentication = await createServerAuthentication();
  const userResult = await authentication.getUser();
  const user = userResult.ok ? userResult.value : null;
  const url = request.nextUrl.clone();

  if (!user && (url.pathname.startsWith('/dashboard') || url.pathname.startsWith('/editor'))) {
    url.pathname = '/auth';
    return NextResponse.redirect(url);
  }

  if (user && (url.pathname === '/auth' || url.pathname === '/')) {
    url.pathname = '/dashboard';
    return NextResponse.redirect(url);
  }

  return updateSession(request);
}

export const config = {
  matcher: [
    '/((?!_next/static|_next/image|favicon.ico).*)',
  ],
};
