"use client";

import React, { useState } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useAuth } from '../../lib/auth-context';
import {
  WalletIcon,
  SendIcon,
  ArrowDownLeftIcon,
  BellIcon,
  LogOutIcon,
} from '../ui/icons';
import { Badge } from '../ui/badge';
import { Button } from '../ui/button';

export function Navbar() {
  const pathname = usePathname();
  const { user, unreadCount, logout } = useAuth();
  const [isMobileMenuOpen, setIsMobileMenuOpen] = useState(false);

  const navLinks = [
    { href: '/dashboard', label: 'Dashboard', icon: <WalletIcon size={18} /> },
    { href: '/transfers', label: 'Send Money', icon: <SendIcon size={18} /> },
    { href: '/requests', label: 'Request', icon: <ArrowDownLeftIcon size={18} /> },
  ];

  return (
    <header
      style={{
        position: 'sticky',
        top: 0,
        zIndex: 50,
        padding: '0.75rem 1rem',
      }}
    >
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          maxWidth: '44rem',
          margin: '0 auto',
          background: 'color-mix(in oklch, var(--background) 88%, transparent)',
          backdropFilter: 'blur(12px)',
          border: '1px solid var(--border)',
          borderRadius: '2rem',
          boxShadow: '0 2px 12px color-mix(in oklch, var(--foreground) 6%, transparent)',
          padding: '0.5rem 0.75rem 0.5rem 1rem',
          height: 'auto',
        }}
      >
        {/* Desktop Navigation Links */}
        {user && user.status === 'ACTIVE' ? (
          <nav
            style={{
              display: 'none',
              alignItems: 'center',
              gap: '0.125rem',
            }}
            className="desktop-nav"
          >
            {navLinks.map((link) => {
              const isActive = pathname === link.href;
              return (
                <Link
                  key={link.href}
                  href={link.href}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: '0.375rem',
                    padding: '0.5rem 0.875rem',
                    borderRadius: '9999px',
                    fontSize: '0.875rem',
                    fontWeight: isActive ? 600 : 500,
                    color: isActive ? 'var(--primary-foreground)' : 'var(--muted-foreground)',
                    background: isActive ? 'var(--primary)' : 'transparent',
                    transition: 'all 0.15s ease',
                    position: 'relative',
                  }}
                >
                  {link.icon}
                  <span>{link.label}</span>
                </Link>
              );
            })}
          </nav>
        ) : (
          <span style={{ fontSize: '0.875rem', fontWeight: 600, color: 'var(--foreground)' }}>
            Digital Wallet
          </span>
        )}

        {/* Right Section */}
        <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem' }}>
          {user && user.status === 'ACTIVE' ? (
            <>
              {/* Standalone Notification Icon */}
              <Link
                href="/notifications"
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  width: '2.5rem',
                  height: '2.5rem',
                  borderRadius: '9999px',
                  background: 'var(--secondary)',
                  border: '1px solid var(--border)',
                  color: pathname === '/notifications' ? 'var(--primary)' : 'var(--muted-foreground)',
                  position: 'relative',
                  transition: 'all 0.15s ease',
                }}
                aria-label="Notifications"
                title="Notifications"
              >
                <BellIcon size={20} />
                {unreadCount > 0 && (
                  <span
                    style={{
                      position: 'absolute',
                      top: '-0.25rem',
                      right: '-0.25rem',
                      background: 'var(--destructive)',
                      color: '#fff',
                      fontSize: '0.6875rem',
                      fontWeight: 700,
                      padding: '0.125rem 0.375rem',
                      borderRadius: '9999px',
                      lineHeight: 1,
                      border: '2px solid var(--background)',
                    }}
                  >
                    {unreadCount}
                  </span>
                )}
              </Link>

              {/* User Avatar / Profile */}
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                <Link
                  href="/settings"
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: '0.5rem',
                    padding: '0.25rem 0.5rem',
                    borderRadius: '9999px',
                    background: 'transparent',
                  }}
                  title={user.email}
                >
                  <div
                    style={{
                      width: '2rem',
                      height: '2rem',
                      borderRadius: '50%',
                      background: 'color-mix(in oklch, var(--primary) 15%, transparent)',
                      border: '1px solid color-mix(in oklch, var(--primary) 30%, transparent)',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      color: 'var(--primary)',
                      fontWeight: 600,
                      fontSize: '0.875rem',
                      overflow: 'hidden',
                    }}
                  >
                    {user.avatarUrl ? (
                      <img src={user.avatarUrl} alt={user.name} style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
                    ) : (
                      user.name.charAt(0).toUpperCase()
                    )}
                  </div>
                  <span style={{ fontSize: '0.875rem', fontWeight: 500, color: 'var(--foreground)', display: 'none' }} className="desktop-name">
                    {user.name.split(' ')[0]}
                  </span>
                </Link>

                <Button
                  variant="ghost"
                  size="sm"
                  onClick={logout}
                  title="Log out"
                  style={{ padding: '0.375rem', color: 'var(--muted-foreground)' }}
                >
                  <LogOutIcon size={18} />
                </Button>
              </div>

              {/* Mobile Menu Toggle Button */}
              <button
                onClick={() => setIsMobileMenuOpen(!isMobileMenuOpen)}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  background: 'var(--secondary)',
                  border: '1px solid var(--border)',
                  borderRadius: '9999px',
                  padding: '0.5rem',
                  color: 'var(--foreground)',
                  cursor: 'pointer',
                }}
                className="mobile-toggle"
                aria-label="Toggle Navigation"
              >
                <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                  {isMobileMenuOpen ? (
                    <path d="M18 6 6 18M6 6l12 12" />
                  ) : (
                    <path d="M4 6h16M4 12h16M4 18h16" />
                  )}
                </svg>
              </button>
            </>
          ) : user && user.status === 'PENDING_PIN' ? (
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem' }}>
              <Badge variant="warning">Setup Required</Badge>
              <Button variant="outline" size="sm" onClick={logout}>
                Log out
              </Button>
            </div>
          ) : null}
        </div>
      </div>

      {/* Mobile Drawer Menu */}
      {isMobileMenuOpen && user && user.status === 'ACTIVE' && (
        <div
          style={{
            background: 'var(--card)',
            border: '1px solid var(--border)',
            borderRadius: '1.25rem',
            padding: '1rem',
            display: 'flex',
            flexDirection: 'column',
            gap: '0.5rem',
            animation: 'slideDown 0.2s ease-out forwards',
            marginTop: '0.5rem',
          }}
          className="mobile-drawer"
        >
          {navLinks.map((link) => {
            const isActive = pathname === link.href;
            return (
              <Link
                key={link.href}
                href={link.href}
                onClick={() => setIsMobileMenuOpen(false)}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  padding: '0.75rem',
                  borderRadius: '9999px',
                  fontSize: '0.9375rem',
                  fontWeight: isActive ? 600 : 500,
                  color: isActive ? 'var(--primary-foreground)' : 'var(--foreground)',
                  background: isActive ? 'var(--primary)' : 'transparent',
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem' }}>
                  {link.icon}
                  <span>{link.label}</span>
                </div>
              </Link>
            );
          })}
          <Link
            href="/notifications"
            onClick={() => setIsMobileMenuOpen(false)}
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              padding: '0.75rem',
              borderRadius: '9999px',
              fontSize: '0.9375rem',
              fontWeight: pathname === '/notifications' ? 600 : 500,
              color: pathname === '/notifications' ? 'var(--primary-foreground)' : 'var(--foreground)',
              background: pathname === '/notifications' ? 'var(--primary)' : 'transparent',
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem' }}>
              <BellIcon size={18} />
              <span>Notifications</span>
            </div>
            {unreadCount > 0 && (
              <span
                style={{
                  background: 'var(--destructive)',
                  color: '#fff',
                  fontSize: '0.75rem',
                  fontWeight: 700,
                  padding: '0.125rem 0.5rem',
                  borderRadius: '9999px',
                }}
              >
                {unreadCount}
              </span>
            )}
          </Link>
        </div>
      )}

      <style>{`
        @media (min-width: 768px) {
          .desktop-nav { display: flex !important; }
          .desktop-name { display: inline !important; }
          .mobile-toggle { display: none !important; }
          .mobile-drawer { display: none !important; }
        }
      `}</style>
    </header>
  );
}
