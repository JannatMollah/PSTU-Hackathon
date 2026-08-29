"use client";

import React from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useAuth } from '../lib/auth-context';
import { api } from '../lib/api-client';
import {
  WalletIcon,
  SendIcon,
  ShieldIcon,
  LockIcon,
  ActivityIcon,
  GoogleIcon,
  CheckCircleIcon,
  ChevronRightIcon,
  SparklesIcon,
} from '../components/ui/icons';
import { Button } from '../components/ui/button';
import { Badge } from '../components/ui/badge';
import { Card, CardHeader, CardTitle, CardDescription, CardContent } from '../components/ui/card';

export default function HomePage() {
  const router = useRouter();
  const { user, isLoading } = useAuth();

  const handleGoogleLogin = () => {
    window.location.href = api.auth.getGoogleStartUrl();
  };

  return (
    <div style={{ flex: 1, display: 'flex', flexDirection: 'column', overflow: 'hidden' }}>
      {/* Hero Section */}
      <section
        style={{
          position: 'relative',
          padding: '4rem 0 5rem 0',
          background: 'linear-gradient(180deg, color-mix(in oklch, var(--primary) 6%, var(--background)) 0%, var(--background) 100%)',
          borderBottom: '1px solid var(--border)',
        }}
      >
        <div className="container" style={{ textAlign: 'center', maxWidth: '48rem', margin: '0 auto' }}>
          <div style={{ display: 'inline-flex', alignItems: 'center', gap: '0.5rem', marginBottom: '1.5rem' }}>
            <Badge variant="demo">
              <SparklesIcon size={14} /> ৳100,000 Initial Demo Funding
            </Badge>
            <Badge variant="success">
              <span className="status-dot-green" /> Financial Ledger Live
            </Badge>
          </div>

          <h1
            style={{
              fontSize: 'clamp(2.25rem, 5vw, 3.5rem)',
              fontWeight: 800,
              lineHeight: 1.15,
              letterSpacing: '-0.03em',
              marginBottom: '1.25rem',
              color: 'var(--foreground)',
            }}
          >
            Real-World Banking Integrity,{' '}
            <span className="gradient-text">Zero Real Money Risk</span>
          </h1>

          <p
            style={{
              fontSize: 'clamp(1rem, 2vw, 1.125rem)',
              color: 'var(--muted-foreground)',
              lineHeight: 1.6,
              marginBottom: '2.25rem',
            }}
          >
            A high-concurrency digital wallet demonstration built on PostgreSQL double-entry ledger, row-level locking, Argon2id transaction PIN confirmation, and transactional outbox.
          </p>

          {/* Action Area */}
          <div
            style={{
              display: 'flex',
              flexDirection: 'column',
              alignItems: 'center',
              justifyContent: 'center',
              gap: '1rem',
            }}
          >
            {isLoading ? (
              <Button size="lg" isLoading disabled>
                Checking session...
              </Button>
            ) : user && user.status === 'ACTIVE' ? (
              <Link href="/dashboard">
                <Button size="lg">
                  <WalletIcon size={20} />
                  <span>Go to Wallet Dashboard</span>
                  <ChevronRightIcon size={18} />
                </Button>
              </Link>
            ) : user && user.status === 'PENDING_PIN' ? (
              <Link href="/onboarding/pin">
                <Button size="lg" style={{ background: 'var(--warning)', color: 'var(--warning-foreground)' }}>
                  <LockIcon size={20} />
                  <span>Complete 6-Digit PIN Setup</span>
                  <ChevronRightIcon size={18} />
                </Button>
              </Link>
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: '0.75rem', alignItems: 'center', width: '100%', maxWidth: '20rem' }}>
                <Button
                  size="lg"
                  onClick={handleGoogleLogin}
                  variant="outline"
                  style={{
                    width: '100%',
                    fontWeight: 600,
                    boxShadow: '0 1px 3px rgba(0,0,0,0.08)',
                  }}
                >
                  <GoogleIcon size={20} />
                  <span>Continue with Google</span>
                </Button>
                <span style={{ fontSize: '0.75rem', color: 'var(--muted-foreground)' }}>
                  Instant onboarding • ৳100,000.00 credited immediately upon PIN setup
                </span>
              </div>
            )}
          </div>
        </div>
      </section>

      {/* Core Architectural Pillars */}
      <section style={{ padding: '4rem 0', background: 'var(--background)' }}>
        <div className="container">
          <div style={{ textAlign: 'center', maxWidth: '36rem', margin: '0 auto 3rem auto' }}>
            <h2 style={{ fontSize: '1.75rem', fontWeight: 700, letterSpacing: '-0.02em', marginBottom: '0.5rem', color: 'var(--foreground)' }}>
              Financial Correctness by Design
            </h2>
            <p style={{ color: 'var(--muted-foreground)', fontSize: '0.9375rem' }}>
              Built according to strict financial accounting invariants — balanced double-entry ledger lines, deterministic wallet locking, and idempotent mutations.
            </p>
          </div>

          <div
            style={{
              display: 'grid',
              gridTemplateColumns: 'repeat(auto-fit, minmax(280px, 1fr))',
              gap: '1.5rem',
            }}
          >
            <Card>
              <CardHeader>
                <div
                  style={{
                    width: '2.5rem',
                    height: '2.5rem',
                    borderRadius: '0.5rem',
                    background: 'color-mix(in oklch, var(--primary) 12%, transparent)',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    marginBottom: '0.5rem',
                  }}
                >
                  <WalletIcon size={22} color="oklch(0.511 0.096 186.391)" />
                </div>
                <CardTitle>Double-Entry Ledger</CardTitle>
                <CardDescription>
                  Every movement has balanced debits and credits. Materialized wallet balances are transactionally synchronized projections.
                </CardDescription>
              </CardHeader>
            </Card>

            <Card>
              <CardHeader>
                <div
                  style={{
                    width: '2.5rem',
                    height: '2.5rem',
                    borderRadius: '0.5rem',
                    background: 'color-mix(in oklch, oklch(0.55 0.15 290) 12%, transparent)',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    marginBottom: '0.5rem',
                  }}
                >
                  <LockIcon size={22} color="oklch(0.55 0.15 290)" />
                </div>
                <CardTitle>Separate 6-Digit PIN</CardTitle>
                <CardDescription>
                  High-risk payments require a separate 6-digit confirmation factor hashed with Argon2id and locked against brute force.
                </CardDescription>
              </CardHeader>
            </Card>

            <Card>
              <CardHeader>
                <div
                  style={{
                    width: '2.5rem',
                    height: '2.5rem',
                    borderRadius: '0.5rem',
                    background: 'color-mix(in oklch, var(--success) 12%, transparent)',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    marginBottom: '0.5rem',
                  }}
                >
                  <SendIcon size={22} color="oklch(0.52 0.17 142)" />
                </div>
                <CardTitle>Atomic P2P Transfers</CardTitle>
                <CardDescription>
                  Send and request funds by email with deterministic lock ordering to prevent deadlocks and concurrent overdrafts.
                </CardDescription>
              </CardHeader>
            </Card>

            <Card>
              <CardHeader>
                <div
                  style={{
                    width: '2.5rem',
                    height: '2.5rem',
                    borderRadius: '0.5rem',
                    background: 'oklch(0.93 0.06 85)',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    marginBottom: '0.5rem',
                  }}
                >
                  <ActivityIcon size={22} color="oklch(0.55 0.15 70)" />
                </div>
                <CardTitle>Real-Time In-App Events</CardTitle>
                <CardDescription>
                  Server-Sent Events (SSE) stream notifications and balance changes immediately after committed transactional outbox events.
                </CardDescription>
              </CardHeader>
            </Card>
          </div>
        </div>
      </section>

      {/* Verification Checklist */}
      <section style={{ padding: '3rem 0 4rem 0', background: 'var(--muted)', borderTop: '1px solid var(--border)' }}>
        <div className="container" style={{ maxWidth: '44rem', margin: '0 auto' }}>
          <h3 style={{ fontSize: '1.25rem', fontWeight: 700, marginBottom: '1.25rem', textAlign: 'center', color: 'var(--foreground)' }}>
            System Guarantees
          </h3>
          <div style={{ display: 'flex', flexDirection: 'column', gap: '0.75rem' }}>
            {[
              '100% of committed transfers have balanced ledger entries: SUM(Debit) == SUM(Credit)',
              '0 duplicate payments on retry via unique Idempotency-Key headers',
              'Non-negative balance invariant enforced both in SQL and row-level locked service layer',
              'Initial demo credit (৳100,000.00) issued exactly once per registered user identity',
              'All endpoints fully connected to the live backend Express API without mock data',
            ].map((item, i) => (
              <div
                key={i}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: '0.75rem',
                  padding: '0.75rem 1rem',
                  background: 'var(--card)',
                  border: '1px solid var(--border)',
                  borderRadius: 'var(--radius)',
                  fontSize: '0.875rem',
                  color: 'var(--foreground)',
                }}
              >
                <CheckCircleIcon size={18} color="oklch(0.52 0.17 142)" />
                <span>{item}</span>
              </div>
            ))}
          </div>
        </div>
      </section>
    </div>
  );
}
