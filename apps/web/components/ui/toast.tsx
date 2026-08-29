"use client";

import React, { createContext, useContext, useState, useCallback } from 'react';
import { CheckCircleIcon, AlertCircleIcon, XIcon } from './icons';

export interface Toast {
  id: string;
  type: 'success' | 'error' | 'info' | 'warning';
  title: string;
  message?: string;
  duration?: number;
}

interface ToastContextType {
  toast: (toast: Omit<Toast, 'id'>) => void;
  success: (title: string, message?: string) => void;
  error: (title: string, message?: string) => void;
  info: (title: string, message?: string) => void;
}

const ToastContext = createContext<ToastContextType | undefined>(undefined);

export function ToastProvider({ children }: { children: React.ReactNode }) {
  const [toasts, setToasts] = useState<Toast[]>([]);

  const removeToast = useCallback((id: string) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const addToast = useCallback(
    (toast: Omit<Toast, 'id'>) => {
      const id = Math.random().toString(36).substring(2, 9);
      const newToast: Toast = { ...toast, id };
      setToasts((prev) => [...prev, newToast]);

      const duration = toast.duration ?? 4000;
      if (duration > 0) {
        setTimeout(() => {
          removeToast(id);
        }, duration);
      }
    },
    [removeToast],
  );

  const success = useCallback((title: string, message?: string) => addToast({ type: 'success', title, message }), [addToast]);
  const error = useCallback((title: string, message?: string) => addToast({ type: 'error', title, message, duration: 6000 }), [addToast]);
  const info = useCallback((title: string, message?: string) => addToast({ type: 'info', title, message }), [addToast]);

  const toastStyles: Record<'success' | 'error' | 'info' | 'warning', { bg: string; border: string; icon: React.ReactNode }> = {
    success: {
      bg: 'var(--card)',
      border: '1px solid var(--success)',
      icon: <CheckCircleIcon size={18} color="oklch(0.52 0.17 142)" />,
    },
    error: {
      bg: 'var(--card)',
      border: '1px solid var(--destructive)',
      icon: <AlertCircleIcon size={18} color="oklch(0.577 0.245 27.325)" />,
    },
    info: {
      bg: 'var(--card)',
      border: '1px solid var(--primary)',
      icon: <AlertCircleIcon size={18} color="oklch(0.511 0.096 186.391)" />,
    },
    warning: {
      bg: 'var(--card)',
      border: '1px solid var(--warning)',
      icon: <AlertCircleIcon size={18} color="oklch(0.75 0.18 70)" />,
    },
  };

  return (
    <ToastContext.Provider value={{ toast: addToast, success, error, info }}>
      {children}
      {/* Toast Container */}
      <div
        style={{
          position: 'fixed',
          bottom: '1.5rem',
          right: '1.5rem',
          zIndex: 10000,
          display: 'flex',
          flexDirection: 'column',
          gap: '0.75rem',
          maxWidth: '24rem',
          width: 'calc(100% - 3rem)',
          pointerEvents: 'none',
        }}
      >
        {toasts.map((t) => {
          const ts = toastStyles[t.type] || toastStyles['info'];
          return (
            <div
              key={t.id}
              style={{
                pointerEvents: 'auto',
                background: ts.bg,
                border: ts.border,
                borderRadius: 'var(--radius)',
                padding: '0.875rem 1rem',
                boxShadow: '0 4px 12px rgba(0, 0, 0, 0.08), 0 2px 4px rgba(0, 0, 0, 0.04)',
                display: 'flex',
                alignItems: 'flex-start',
                gap: '0.75rem',
                animation: 'slideUp 0.2s ease-out forwards',
              }}
            >
              <div style={{ marginTop: '0.125rem' }}>{ts.icon}</div>
              <div style={{ flex: 1, minWidth: 0 }}>
                <h4 style={{ fontSize: '0.875rem', fontWeight: 600, color: 'var(--foreground)', margin: 0 }}>
                  {t.title}
                </h4>
                {t.message && (
                  <p style={{ fontSize: '0.8125rem', color: 'var(--muted-foreground)', marginTop: '0.25rem', wordBreak: 'break-word' }}>
                    {t.message}
                  </p>
                )}
              </div>
              <button
                onClick={() => removeToast(t.id)}
                style={{
                  background: 'transparent',
                  border: 'none',
                  color: 'var(--muted-foreground)',
                  cursor: 'pointer',
                  padding: '0.125rem',
                }}
              >
                <XIcon size={14} />
              </button>
            </div>
          );
        })}
      </div>
    </ToastContext.Provider>
  );
}

export function useToast() {
  const context = useContext(ToastContext);
  if (!context) {
    throw new Error('useToast must be used within a ToastProvider');
  }
  return context;
}
