'use server';

import { createServerAuthentication } from '@/lib/supabase/server';
import { redirect } from 'next/navigation';

const getURL = () => {
  let url = process.env.NEXT_PUBLIC_SITE_URL ?? 'http://localhost:3000/';
  url = url.charAt(url.length - 1) === '/' ? url : `${url}/`;
  return url;
};

export async function signInWithGithub() {
  const authentication = await createServerAuthentication();
  const result = await authentication.signInWithOAuth({
    provider: 'github',
    redirectTo: `${getURL()}auth/callback`,
  });

  if (result.ok && result.value) {
    redirect(result.value);
  }
}
