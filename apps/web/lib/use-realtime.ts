"use client";

import { useEffect, useRef } from 'react';
import { API_BASE_URL } from './api-client';
import { useAuth } from './auth-context';

export function useRealtime() {
  const { user, refreshBalance, refreshUnreadCount } = useAuth();
  const eventSourceRef = useRef<EventSource | null>(null);

  useEffect(() => {
    if (!user || user.status !== 'ACTIVE') {
      if (eventSourceRef.current) {
        eventSourceRef.current.close();
        eventSourceRef.current = null;
      }
      return;
    }

    // Connect to SSE
    try {
      const es = new EventSource(`${API_BASE_URL}/events`, {
        withCredentials: true,
      });

      es.onmessage = (event) => {
        try {
          const data = JSON.parse(event.data);
          if (data?.type === 'NOTIFICATION' || data?.type === 'BALANCE_UPDATE' || data?.type === 'TRANSACTION') {
            refreshBalance();
            refreshUnreadCount();
          }
        } catch {
          // Heartbeat or unparsed message
        }
      };

      es.addEventListener('notification', () => {
        refreshBalance();
        refreshUnreadCount();
      });

      es.addEventListener('balance', () => {
        refreshBalance();
      });

      es.onerror = () => {
        // SSE error / disconnected, EventSource handles automatic reconnection
      };

      eventSourceRef.current = es;

      return () => {
        es.close();
        eventSourceRef.current = null;
      };
    } catch {
      // Fallback
    }
  }, [user, refreshBalance, refreshUnreadCount]);
}
