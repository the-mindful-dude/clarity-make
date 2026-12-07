'use client';

import { useEffect } from 'react';
import { webApplication } from '@/lib/application';

export function useRealtime(userId: string, onChange: (payload?: unknown) => void) {
  useEffect(
    () =>
      webApplication.realtime.subscribeTableChanges(
        {
          channel: 'tasks-channel',
          event: '*',
          schema: 'public',
          table: 'tasks',
          filter: `user_id=eq.${userId}`,
        },
        onChange,
      ),
    [userId, onChange],
  );
}
