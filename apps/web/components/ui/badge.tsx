"use client";

import React from 'react';

export interface BadgeProps extends React.HTMLAttributes<HTMLSpanElement> {
  variant?: 'default' | 'secondary' | 'outline' | 'success' | 'warning' | 'destructive' | 'demo';
  size?: 'sm' | 'md';
}

const badgeVariants: Record<string, React.CSSProperties> = {
  default: {
    background: 'color-mix(in oklch, var(--primary) 15%, transparent)',
    color: 'var(--primary)',
    border: '1px solid color-mix(in oklch, var(--primary) 30%, transparent)',
  },
  secondary: {
    background: 'var(--secondary)',
    color: 'var(--secondary-foreground)',
    border: '1px solid var(--border)',
  },
  outline: {
    background: 'transparent',
    color: 'var(--foreground)',
    border: '1px solid var(--border)',
  },
  success: {
    background: 'color-mix(in oklch, var(--success) 12%, transparent)',
    color: 'var(--success)',
    border: '1px solid color-mix(in oklch, var(--success) 25%, transparent)',
  },
  warning: {
    background: 'oklch(0.9 0.08 85)',
    color: 'oklch(0.45 0.12 70)',
    border: '1px solid oklch(0.8 0.1 75)',
  },
  destructive: {
    background: 'color-mix(in oklch, var(--destructive) 12%, transparent)',
    color: 'var(--destructive)',
    border: '1px solid color-mix(in oklch, var(--destructive) 25%, transparent)',
  },
  demo: {
    background: 'oklch(0.92 0.06 85)',
    color: 'oklch(0.45 0.12 70)',
    border: '1px solid oklch(0.82 0.1 75)',
    fontWeight: 600,
    letterSpacing: '0.04em',
  },
};

export function Badge({
  className = '',
  variant = 'default',
  size = 'md',
  children,
  style,
  ...props
}: BadgeProps) {
  const sizeStyle: React.CSSProperties =
    size === 'sm'
      ? { padding: '0.125rem 0.375rem', fontSize: '0.6875rem' }
      : { padding: '0.25rem 0.625rem', fontSize: '0.75rem' };

  return (
    <span
      style={{
        display: 'inline-flex',
        alignItems: 'center',
        gap: '0.375rem',
        borderRadius: '9999px',
        fontWeight: 500,
        lineHeight: 1,
        whiteSpace: 'nowrap',
        ...badgeVariants[variant],
        ...sizeStyle,
        ...style,
      }}
      className={className}
      {...props}
    >
      {children}
    </span>
  );
}
