"use client";

import React from 'react';

export interface CardProps extends React.HTMLAttributes<HTMLDivElement> {
  variant?: 'default' | 'glass' | 'gradient';
}

export function Card({ className = '', variant = 'default', children, style, ...props }: CardProps) {
  let bgStyle: React.CSSProperties = {
    background: 'var(--card)',
    color: 'var(--card-foreground)',
    border: '1px solid var(--border)',
    borderRadius: 'var(--radius)',
    boxShadow: '0 1px 3px rgba(0,0,0,0.06), 0 1px 2px rgba(0,0,0,0.04)',
    overflow: 'hidden',
  };

  if (variant === 'glass') {
    bgStyle = {
      background: 'var(--card)',
      backdropFilter: 'blur(16px)',
      color: 'var(--card-foreground)',
      border: '1px solid var(--border)',
      borderRadius: 'var(--radius)',
      boxShadow: '0 1px 3px rgba(0,0,0,0.06), 0 1px 2px rgba(0,0,0,0.04)',
      overflow: 'hidden',
    };
  }

  return (
    <div style={{ ...bgStyle, ...style }} className={`${className}`} {...props}>
      {children}
    </div>
  );
}

export function CardHeader({ className = '', style, children, ...props }: React.HTMLAttributes<HTMLDivElement>) {
  return (
    <div style={{ padding: '1.25rem 1.5rem', display: 'flex', flexDirection: 'column', gap: '0.375rem', ...style }} className={className} {...props}>
      {children}
    </div>
  );
}

export function CardTitle({ className = '', style, children, ...props }: React.HTMLAttributes<HTMLHeadingElement>) {
  return (
    <h3 style={{ fontSize: '1.125rem', fontWeight: 600, letterSpacing: '-0.02em', color: 'var(--foreground)', margin: 0, ...style }} className={className} {...props}>
      {children}
    </h3>
  );
}

export function CardDescription({ className = '', style, children, ...props }: React.HTMLAttributes<HTMLParagraphElement>) {
  return (
    <p style={{ fontSize: '0.875rem', color: 'var(--muted-foreground)', margin: 0, lineHeight: 1.5, ...style }} className={className} {...props}>
      {children}
    </p>
  );
}

export function CardContent({ className = '', style, children, ...props }: React.HTMLAttributes<HTMLDivElement>) {
  return (
    <div style={{ padding: '0 1.5rem 1.25rem 1.5rem', ...style }} className={className} {...props}>
      {children}
    </div>
  );
}

export function CardFooter({ className = '', style, children, ...props }: React.HTMLAttributes<HTMLDivElement>) {
  return (
    <div style={{ padding: '1rem 1.5rem', borderTop: '1px solid var(--border)', display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '0.75rem', ...style }} className={className} {...props}>
      {children}
    </div>
  );
}
