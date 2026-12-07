import { cookies } from 'next/headers';
import { createWebServerAuthentication } from '@repo/application/server';

export async function createServerAuthentication() {
  const cookieStore = await cookies();

  return createWebServerAuthentication({
    getAll: () => cookieStore.getAll().map(({ name, value }) => ({ name, value })),
    setAll: (cookiesToSet) => {
      try {
        cookiesToSet.forEach(({ name, value, options }) => {
          cookieStore.set(
            name,
            value,
            options as Parameters<typeof cookieStore.set>[2],
          );
        });
      } catch {
        // Server Components can expose read-only cookies; middleware owns refresh writes.
      }
    },
  });
}
