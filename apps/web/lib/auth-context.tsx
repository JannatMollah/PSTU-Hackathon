"use client";

import React, { createContext, useContext, useEffect, useState, useCallback } from 'react';
import { api, UserProfile, WalletBalance, ApiClientError } from './api-client';

interface AuthContextType {
  user: UserProfile | null;
  wallet: WalletBalance | null;
  unreadCount: number;
  isLoading: boolean;
  error: string | null;
  refreshUser: () => Promise<UserProfile | null>;
  refreshBalance: () => Promise<WalletBalance | null>;
  refreshUnreadCount: () => Promise<void>;
  logout: () => Promise<void>;
}

const AuthContext = createContext<AuthContextType | undefined>(undefined);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<UserProfile | null>(null);
  const [wallet, setWallet] = useState<WalletBalance | null>(null);
  const [unreadCount, setUnreadCount] = useState<number>(0);
  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);

  const refreshBalance = useCallback(async (): Promise<WalletBalance | null> => {
    try {
      const res = await api.wallet.getBalance();
      setWallet(res.data);
      return res.data;
    } catch {
      return null;
    }
  }, []);

  const refreshUnreadCount = useCallback(async (): Promise<void> => {
    try {
      const res = await api.notifications.getUnreadCount();
      setUnreadCount(res.data.unreadCount);
    } catch {
      // Ignore unread count failure silently
    }
  }, []);

  const refreshUser = useCallback(async (): Promise<UserProfile | null> => {
    try {
      setError(null);
      const res = await api.me.get();
      setUser(res.data);
      if (res.data.status === 'ACTIVE') {
        await Promise.all([refreshBalance(), refreshUnreadCount()]);
      }
      return res.data;
    } catch (err: any) {
      if (err instanceof ApiClientError && (err.status === 401 || err.code === 'UNAUTHENTICATED')) {
        // Try refresh session once
        try {
          await api.auth.refresh();
          const retryRes = await api.me.get();
          setUser(retryRes.data);
          if (retryRes.data.status === 'ACTIVE') {
            await Promise.all([refreshBalance(), refreshUnreadCount()]);
          }
          return retryRes.data;
        } catch {
          setUser(null);
          setWallet(null);
        }
      } else {
        setUser(null);
        setWallet(null);
      }
      return null;
    } finally {
      setIsLoading(false);
    }
  }, [refreshBalance, refreshUnreadCount]);

  useEffect(() => {
    refreshUser();
  }, [refreshUser]);

  const logout = useCallback(async () => {
    try {
      await api.auth.logout();
    } catch {
      // Ignore logout error
    } finally {
      setUser(null);
      setWallet(null);
      setUnreadCount(0);
      window.location.href = '/';
    }
  }, []);

  return (
    <AuthContext.Provider
      value={{
        user,
        wallet,
        unreadCount,
        isLoading,
        error,
        refreshUser,
        refreshBalance,
        refreshUnreadCount,
        logout,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error('useAuth must be used within an AuthProvider');
  }
  return context;
}
