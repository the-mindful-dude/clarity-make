import { NextRequest, NextResponse } from 'next/server';
import { createWebServerAuthentication } from '@repo/application/server';
import { createSupabaseServerAuthProvider } from '@repo/core/server';

export async function updateSession(request: NextRequest) {
  let response = NextResponse.next({ request });

  const provider = await createSupabaseServerAuthProvider({
    getAll: () => request.cookies.getAll().map(({ name, value }) => ({ name, value })),
    setAll: (cookiesToSet) => {
      cookiesToSet.forEach(({ name, value }) => request.cookies.set(name, value));
      response = NextResponse.next({ request });
      cookiesToSet.forEach(({ name, value, options }) => {
        response.cookies.set(
          name,
          value,
          options as Parameters<typeof response.cookies.set>[2],
        );
      });
    },
  });
  const authentication = createWebServerAuthentication(provider);

  const refreshed = await authentication.refreshSession();
  if (refreshed.ok === false) {
    console.error('Unable to refresh authentication session:', refreshed.error.code);
  }

  return response;
}
