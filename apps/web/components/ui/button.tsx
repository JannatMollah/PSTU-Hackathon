"use client";

import React from 'react';

export interface ButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: 'default' | 'secondary' | 'outline' | 'ghost' | 'destructive' | 'success' | 'link';
  size?: 'sm' | 'md' | 'lg' | 'icon';
  isLoading?: boolean;
}

const variantStyles: Record<string, React.CSSProperties> = {
  default: {
    background: 'var(--primary)',
    color: 'var(--primary-foreground)',
    border: '1px solid transparent',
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
  ghost: {
    background: 'transparent',
    color: 'var(--foreground)',
    border: '1px solid transparent',
  },
  destructive: {
    background: 'var(--destructive)',
    color: '#fff',
    border: '1px solid transparent',
  },
  success: {
    background: 'var(--success)',
    color: 'var(--success-foreground)',
    border: '1px solid transparent',
  },
  link: {
    background: 'transparent',
    color: 'var(--primary)',
    border: '1px solid transparent',
    textDecoration: 'underline',
  },
};

const sizeStyles: Record<string, React.CSSProperties> = {
  sm: { padding: '0.375rem 0.75rem', fontSize: '0.8125rem', borderRadius: 'calc(var(--radius) - 2px)', minHeight: '2rem' },
  md: { padding: '0.5rem 1rem', fontSize: '0.875rem', borderRadius: 'var(--radius)', minHeight: '2.5rem' },
  lg: { padding: '0.625rem 1.25rem', fontSize: '0.9375rem', borderRadius: 'var(--radius)', minHeight: '2.75rem', fontWeight: 600 },
  icon: { padding: '0.5rem', width: '2.5rem', height: '2.5rem', borderRadius: 'var(--radius)', display: 'inline-flex', alignItems: 'center', justifyContent: 'center' },
};

export const Button = React.forwardRef<HTMLButtonElement, ButtonProps>(
  ({ className = '', variant = 'default', size = 'md', isLoading = false, disabled, children, style, ...props }, ref) => {
    return (
      <button
        ref={ref}
        disabled={disabled || isLoading}
        style={{
          display: 'inline-flex',
          alignItems: 'center',
          justifyContent: 'center',
          gap: '0.5rem',
          cursor: disabled || isLoading ? 'not-allowed' : 'pointer',
          opacity: disabled || isLoading ? 0.5 : 1,
          fontWeight: 500,
          fontFamily: 'inherit',
          transition: 'all 0.15s ease',
          outline: 'none',
          boxSizing: 'border-box',
          letterSpacing: '-0.01em',
          boxShadow: variant === 'default' ? '0 1px 3px rgba(0,0,0,0.12), 0 1px 2px rgba(0,0,0,0.08)' : undefined,
          ...variantStyles[variant],
          ...sizeStyles[size],
          ...style,
        }}
        className={className}
        {...props}
      >
        {isLoading && (
          <span
            style={{
              width: '1rem',
              height: '1rem',
              border: '2px solid currentColor',
              borderBottomColor: 'transparent',
              borderRadius: '50%',
              display: 'inline-block',
              boxSizing: 'border-box',
              animation: 'spin 0.8s linear infinite',
            }}
            aria-hidden="true"
          />
        )}
        {children}
        <style>{`@keyframes spin { 0% { transform: rotate(0deg); } 100% { transform: rotate(360deg); } }`}</style>
      </button>
    );
  },
);

Button.displayName = 'Button';
