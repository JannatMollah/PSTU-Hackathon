"use client";

import React from 'react';

export interface SkeletonProps extends React.HTMLAttributes<HTMLDivElement> {
  width?: string | number;
  height?: string | number;
  circle?: boolean;
}

export function Skeleton({
  className = '',
  width = '100%',
  height = '1.25rem',
  circle = false,
  style,
  ...props
}: SkeletonProps) {
  return (
    <div
      style={{
        width,
        height,
        borderRadius: circle ? '50%' : 'calc(var(--radius) - 2px)',
        background: 'linear-gradient(90deg, var(--muted) 0%, var(--secondary) 50%, var(--muted) 100%)',
        backgroundSize: '200% 100%',
        animation: 'shimmer 1.5s infinite linear',
        ...style,
      }}
      className={className}
      {...props}
    >
      <style>{`
        @keyframes shimmer {
          0% { background-position: -200% 0; }
          100% { background-position: 200% 0; }
        }
      `}</style>
    </div>
  );
}
