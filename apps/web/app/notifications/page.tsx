"use client";

import React, { useState, useEffect, useCallback } from 'react';
import { useRouter } from 'next/navigation';
import { useAuth } from '../../lib/auth-context';
import { useRealtime } from '../../lib/use-realtime';
import { api, NotificationItem } from '../../lib/api-client';
import { useToast } from '../../components/ui/toast';
import {
  BellIcon,
  CheckCircleIcon,
  RefreshCwIcon,
  SendIcon,
  ArrowDownLeftIcon,
  ShieldIcon,
  AlertCircleIcon,
} from '../../components/ui/icons';
import { Button } from '../../components/ui/button';
import { Badge } from '../../components/ui/badge';
import { Card, CardHeader, CardTitle, CardDescription, CardContent } from '../../components/ui/card';
import { Skeleton } from '../../components/ui/skeleton';

export default function NotificationsPage() {
  const router = useRouter();
  const { user, isLoading, refreshUnreadCount } = useAuth();
  const { success, error: toastError } = useToast();
  useRealtime();

  const [notifications, setNotifications] = useState<NotificationItem[]>([]);
  const [unreadCount, setUnreadCount] = useState<number>(0);
  const [isListLoading, setIsListLoading] = useState(true);
  const [isMarkingAll, setIsMarkingAll] = useState(false);

  useEffect(() => {
    if (!isLoading && (!user || user.status === 'PENDING_PIN')) {
      router.replace(user?.status === 'PENDING_PIN' ? '/onboarding/pin' : '/');
    }
  }, [user, isLoading, router]);

  const loadNotifications = useCallback(async () => {
    if (!user || user.status !== 'ACTIVE') return;
    setIsListLoading(true);
    try {
      const res = await api.notifications.list({ limit: 50 });
      setNotifications(res.data.items || []);
      setUnreadCount(res.data.unreadCount || 0);
    } catch {
      // Ignore
    } finally {
      setIsListLoading(false);
    }
  }, [user]);

  useEffect(() => {
    loadNotifications();
  }, [loadNotifications]);

  const handleMarkAsRead = async (notificationId: string) => {
    try {
      await api.notifications.markAsRead(notificationId);
      setNotifications((prev) =>
        prev.map((n) => (n.notificationId === notificationId ? { ...n, readAt: new Date().toISOString() } : n)),
      );
      setUnreadCount((c) => Math.max(0, c - 1));
      refreshUnreadCount();
    } catch {
      // Ignore
    }
  };

  const handleMarkAllAsRead = async () => {
    if (unreadCount === 0 || isMarkingAll) return;
    setIsMarkingAll(true);
    try {
      await api.notifications.markAllAsRead();
      setNotifications((prev) =>
        prev.map((n) => ({ ...n, readAt: n.readAt || new Date().toISOString() })),
      );
      setUnreadCount(0);
      success('All Read', 'All notifications marked as read.');
      refreshUnreadCount();
    } catch (err: any) {
      toastError('Failed', 'Could not mark notifications as read.');
    } finally {
      setIsMarkingAll(false);
    }
  };

  const getNotificationIcon = (type: string) => {
    switch (type) {
      case 'MONEY_RECEIVED':
        return <ArrowDownLeftIcon size={18} color="oklch(0.52 0.17 142)" />;
      case 'MONEY_SENT':
        return <SendIcon size={18} color="var(--primary)" />;
      case 'MONEY_REQUESTED':
        return <ArrowDownLeftIcon size={18} color="oklch(0.55 0.15 70)" />;
      case 'REQUEST_ACCEPTED':
        return <CheckCircleIcon size={18} color="oklch(0.52 0.17 142)" />;
      case 'SECURITY_PIN_CHANGED':
      case 'SECURITY_PIN_RESET':
        return <ShieldIcon size={18} color="oklch(0.55 0.15 290)" />;
      default:
        return <BellIcon size={18} color="var(--muted-foreground)" />;
    }
  };

  return (
    <div className="container" style={{ padding: '2rem 1rem', maxWidth: '44rem', margin: '0 auto' }}>
      <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: '1rem', marginBottom: '1.5rem' }}>
        <div>
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
            <h1 style={{ fontSize: '1.75rem', fontWeight: 800, letterSpacing: '-0.02em', margin: 0, color: 'var(--foreground)' }}>
              Notifications
            </h1>
            {unreadCount > 0 && <Badge variant="destructive">{unreadCount} new</Badge>}
          </div>
          <p style={{ fontSize: '0.875rem', color: 'var(--muted-foreground)', marginTop: '0.25rem' }}>
            Real-time in-app delivery powered by Server-Sent Events (SSE) and transactional outbox
          </p>
        </div>

        <div style={{ display: 'flex', gap: '0.5rem' }}>
          {unreadCount > 0 && (
            <Button
              variant="outline"
              size="sm"
              onClick={handleMarkAllAsRead}
              isLoading={isMarkingAll}
            >
              <CheckCircleIcon size={14} />
              <span>Mark All as Read</span>
            </Button>
          )}
          <Button variant="ghost" size="sm" onClick={loadNotifications}>
            <RefreshCwIcon size={14} />
          </Button>
        </div>
      </div>

      {isListLoading ? (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '0.75rem' }}>
          <Skeleton height="4.5rem" />
          <Skeleton height="4.5rem" />
          <Skeleton height="4.5rem" />
        </div>
      ) : notifications.length === 0 ? (
        <Card style={{ textAlign: 'center', padding: '4rem 1rem' }}>
          <BellIcon size={40} style={{ opacity: 0.4, margin: '0 auto 0.75rem auto' }} />
          <CardTitle style={{ fontSize: '1.125rem' }}>No notifications</CardTitle>
          <CardDescription style={{ marginTop: '0.25rem' }}>
            You're all caught up! New transfer and request updates will appear here automatically.
          </CardDescription>
        </Card>
      ) : (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '0.75rem' }}>
          {notifications.map((n) => {
            const isUnread = !n.readAt;
            const formattedTime = new Date(n.createdAt).toLocaleDateString('en-US', {
              month: 'short',
              day: 'numeric',
              hour: '2-digit',
              minute: '2-digit',
            });

            return (
              <div
                key={n.notificationId}
                onClick={() => isUnread && handleMarkAsRead(n.notificationId)}
                style={{
                  display: 'flex',
                  alignItems: 'flex-start',
                  gap: '1rem',
                  padding: '1rem',
                  background: isUnread ? 'color-mix(in oklch, var(--primary) 5%, var(--card))' : 'var(--card)',
                  border: `1px solid ${isUnread ? 'color-mix(in oklch, var(--primary) 30%, var(--border))' : 'var(--border)'}`,
                  borderRadius: 'var(--radius)',
                  cursor: isUnread ? 'pointer' : 'default',
                  transition: 'all 0.15s ease',
                  position: 'relative',
                  boxShadow: '0 1px 2px rgba(0,0,0,0.04)',
                }}
                className="notif-item"
              >
                <style>{`
                  .notif-item:hover {
                    background: var(--muted);
                  }
                `}</style>
                <div
                  style={{
                    width: '2.5rem',
                    height: '2.5rem',
                    borderRadius: '50%',
                    background: 'var(--secondary)',
                    border: '1px solid var(--border)',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    flexShrink: 0,
                  }}
                >
                  {getNotificationIcon(n.type)}
                </div>

                <div style={{ flex: 1, minWidth: 0 }}>
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '0.5rem' }}>
                    <h4 style={{ fontSize: '0.9375rem', fontWeight: isUnread ? 700 : 600, color: 'var(--foreground)', margin: 0 }}>
                      {n.title}
                    </h4>
                    <span style={{ fontSize: '0.75rem', color: 'var(--muted-foreground)', whiteSpace: 'nowrap' }}>
                      {formattedTime}
                    </span>
                  </div>
                  <p style={{ fontSize: '0.875rem', color: isUnread ? 'var(--foreground)' : 'var(--muted-foreground)', marginTop: '0.25rem', lineHeight: 1.4 }}>
                    {n.body}
                  </p>
                </div>

                {isUnread && (
                  <span
                    style={{
                      width: '8px',
                      height: '8px',
                      borderRadius: '50%',
                      background: 'var(--primary)',
                      boxShadow: '0 0 8px var(--primary)',
                      alignSelf: 'center',
                    }}
                  />
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
