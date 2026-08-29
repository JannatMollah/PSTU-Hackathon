"use client";

import React from 'react';

export interface TabItem {
  id: string;
  label: string;
  badge?: number | string;
  icon?: React.ReactNode;
}

export interface TabsProps {
  tabs: TabItem[];
  activeTab: string;
  onChange: (tabId: string) => void;
  className?: string;
}

export function Tabs({ tabs, activeTab, onChange, className = '' }: TabsProps) {
  return (
    <div
      style={{
        display: 'inline-flex',
        alignItems: 'center',
        padding: '0.25rem',
        background: 'var(--muted)',
        border: '1px solid var(--border)',
        borderRadius: 'var(--radius)',
        gap: '0.25rem',
        overflowX: 'auto',
        maxWidth: '100%',
      }}
      className={className}
      role="tablist"
    >
      {tabs.map((tab) => {
        const isActive = tab.id === activeTab;
        return (
          <button
            key={tab.id}
            role="tab"
            aria-selected={isActive}
            onClick={() => onChange(tab.id)}
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: '0.375rem',
              padding: '0.5rem 1rem',
              borderRadius: 'calc(var(--radius) - 2px)',
              fontSize: '0.875rem',
              fontWeight: isActive ? 600 : 500,
              fontFamily: 'inherit',
              color: isActive ? 'var(--foreground)' : 'var(--muted-foreground)',
              background: isActive ? 'var(--background)' : 'transparent',
              border: isActive ? '1px solid var(--border)' : '1px solid transparent',
              boxShadow: isActive ? '0 1px 2px rgba(0,0,0,0.05)' : 'none',
              cursor: 'pointer',
              whiteSpace: 'nowrap',
              transition: 'all 0.15s ease',
            }}
          >
            {tab.icon && <span>{tab.icon}</span>}
            <span>{tab.label}</span>
            {tab.badge !== undefined && (
              <span
                style={{
                  padding: '0.125rem 0.375rem',
                  fontSize: '0.6875rem',
                  borderRadius: '9999px',
                  background: isActive ? 'color-mix(in oklch, var(--primary) 15%, transparent)' : 'var(--secondary)',
                  color: isActive ? 'var(--primary)' : 'var(--muted-foreground)',
                  fontWeight: 600,
                }}
              >
                {tab.badge}
              </span>
            )}
          </button>
        );
      })}
    </div>
  );
}
