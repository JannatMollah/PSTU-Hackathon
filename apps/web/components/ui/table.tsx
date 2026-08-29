"use client";

import React from 'react';

export function Table({ className = '', style, children, ...props }: React.TableHTMLAttributes<HTMLTableElement>) {
  return (
    <div style={{ width: '100%', overflowX: 'auto' }}>
      <table
        style={{
          width: '100%',
          borderCollapse: 'collapse',
          textAlign: 'left',
          fontSize: '0.875rem',
          ...style,
        }}
        className={className}
        {...props}
      >
        {children}
      </table>
    </div>
  );
}

export function TableHeader({ className = '', style, children, ...props }: React.HTMLAttributes<HTMLTableSectionElement>) {
  return (
    <thead style={{ borderBottom: '1px solid var(--border)', ...style }} className={className} {...props}>
      {children}
    </thead>
  );
}

export function TableBody({ className = '', style, children, ...props }: React.HTMLAttributes<HTMLTableSectionElement>) {
  return (
    <tbody style={{ ...style }} className={className} {...props}>
      {children}
    </tbody>
  );
}

export function TableRow({ className = '', style, children, ...props }: React.HTMLAttributes<HTMLTableRowElement>) {
  return (
    <tr
      style={{
        borderBottom: '1px solid var(--border)',
        transition: 'background 0.15s ease',
        ...style,
      }}
      className={`table-row-hover ${className}`}
      {...props}
    >
      <style>{`
        .table-row-hover:hover {
          background: var(--muted);
        }
      `}</style>
      {children}
    </tr>
  );
}

export function TableHead({ className = '', style, children, ...props }: React.ThHTMLAttributes<HTMLTableCellElement>) {
  return (
    <th
      style={{
        padding: '0.75rem 1rem',
        fontWeight: 600,
        color: 'var(--muted-foreground)',
        fontSize: '0.8125rem',
        letterSpacing: '0.02em',
        ...style,
      }}
      className={className}
      {...props}
    >
      {children}
    </th>
  );
}

export function TableCell({ className = '', style, children, ...props }: React.TdHTMLAttributes<HTMLTableCellElement>) {
  return (
    <td
      style={{
        padding: '1rem',
        color: 'var(--foreground)',
        verticalAlign: 'middle',
        ...style,
      }}
      className={className}
      {...props}
    >
      {children}
    </td>
  );
}
