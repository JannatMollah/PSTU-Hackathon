"use client";

import React from 'react';

export interface InputProps extends React.InputHTMLAttributes<HTMLInputElement> {
  label?: string;
  error?: string;
  helperText?: string;
  prefixElement?: React.ReactNode;
  suffixElement?: React.ReactNode;
}

export const Input = React.forwardRef<HTMLInputElement, InputProps>(
  ({ className = '', label, error, helperText, prefixElement, suffixElement, id, style, ...props }, ref) => {
    const inputId = id || (label ? label.toLowerCase().replace(/\s+/g, '-') : undefined);

    return (
      <div style={{ display: 'flex', flexDirection: 'column', gap: '0.375rem', width: '100%' }}>
        {label && (
          <label
            htmlFor={inputId}
            style={{
              fontSize: '0.875rem',
              fontWeight: 500,
              color: 'var(--foreground)',
              letterSpacing: '0.01em',
            }}
          >
            {label}
          </label>
        )}
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            background: 'var(--background)',
            border: `1px solid ${error ? 'var(--destructive)' : 'var(--input)'}`,
            borderRadius: 'var(--radius)',
            padding: '0 0.75rem',
            transition: 'border-color 0.15s ease, box-shadow 0.15s ease',
          }}
          className="input-wrapper"
        >
          <style>{`
            .input-wrapper:focus-within {
              border-color: ${error ? 'var(--destructive)' : 'var(--ring)'};
              box-shadow: 0 0 0 2px color-mix(in oklch, ${error ? 'var(--destructive)' : 'var(--ring)'} 20%, transparent);
            }
            .input-field::placeholder {
              color: var(--muted-foreground);
            }
          `}</style>
          {prefixElement && <div style={{ marginRight: '0.5rem', color: 'var(--muted-foreground)' }}>{prefixElement}</div>}
          <input
            id={inputId}
            ref={ref}
            style={{
              flex: 1,
              background: 'transparent',
              border: 'none',
              outline: 'none',
              padding: '0.625rem 0',
              fontSize: '0.875rem',
              color: 'var(--foreground)',
              width: '100%',
              fontFamily: 'inherit',
              ...style,
            }}
            className={`input-field ${className}`}
            {...props}
          />
          {suffixElement && <div style={{ marginLeft: '0.5rem', color: 'var(--muted-foreground)' }}>{suffixElement}</div>}
        </div>
        {error ? (
          <span style={{ fontSize: '0.75rem', color: 'var(--destructive)', fontWeight: 500 }}>
            {error}
          </span>
        ) : helperText ? (
          <span style={{ fontSize: '0.75rem', color: 'var(--muted-foreground)' }}>
            {helperText}
          </span>
        ) : null}
      </div>
    );
  },
);

Input.displayName = 'Input';
