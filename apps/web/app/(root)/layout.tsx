import React from 'react';
import { Provider } from '@/app/(root)/Provider';
import { AppNavigationShell } from '@/components/navigation/app-navigation-shell';

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <Provider>
      <AppNavigationShell>{children}</AppNavigationShell>
    </Provider>
  );
}
