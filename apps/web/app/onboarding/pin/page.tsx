"use client";

import React, { useState, useEffect } from 'react';
import { useRouter } from 'next/navigation';
import { useAuth } from '../../../lib/auth-context';
import { api, ApiClientError } from '../../../lib/api-client';
import { useToast } from '../../../components/ui/toast';
import {
  LockIcon,
  ShieldIcon,
  CheckCircleIcon,
  AlertCircleIcon,
  SparklesIcon,
  ChevronRightIcon,
} from '../../../components/ui/icons';
import { Button } from '../../../components/ui/button';
import { Input } from '../../../components/ui/input';
import { Card, CardHeader, CardTitle, CardDescription, CardContent } from '../../../components/ui/card';
import { Badge } from '../../../components/ui/badge';

export default function PinSetupPage() {
  const router = useRouter();
  const { user, isLoading, refreshUser } = useAuth();
  const { success, error: toastError } = useToast();

  const [pin, setPin] = useState('');
  const [confirmPin, setConfirmPin] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [successResult, setSuccessResult] = useState<{
    reference: string;
    amount: string;
  } | null>(null);

  // Policy checks
  const isSixDigits = /^[0-9]{6}$/.test(pin);
  const isNotRepeating = !/^([0-9])\1{5}$/.test(pin);
  const isNotSequential = !['012345', '123456', '234567', '345678', '456789', '543210', '654321', '765432', '876543', '987654'].includes(pin);
  const isMatching = pin.length === 6 && pin === confirmPin;
  const isFormValid = isSixDigits && isNotRepeating && isNotSequential && isMatching;

  useEffect(() => {
    if (!isLoading && user && user.status === 'ACTIVE') {
      router.replace('/dashboard');
    }
  }, [user, isLoading, router]);

  const handleSetup = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isFormValid || isSubmitting) return;

    setIsSubmitting(true);
    try {
      const idempotencyKey = crypto.randomUUID();
      const res = await api.security.setupPin(pin, confirmPin, idempotencyKey);
      
      setSuccessResult({
        reference: res.data.initialFundingReference,
        amount: '100,000.00',
      });
      success('PIN Configured Successfully!', '৳100,000.00 in demo funds credited to your wallet.');

      await refreshUser();
    } catch (err: any) {
      if (err instanceof ApiClientError) {
        toastError('PIN Setup Failed', err.message);
      } else {
        toastError('Setup Failed', 'An unexpected error occurred during PIN setup.');
      }
    } finally {
      setIsSubmitting(false);
    }
  };

  if (isLoading) {
    return (
      <div style={{ flex: 1, display: 'flex', alignItems: 'center', justifyContent: 'center', minHeight: '60vh' }}>
        <div style={{ textAlign: 'center' }}>
          <div className="spinner" style={{ width: '2rem', height: '2rem', margin: '0 auto 1rem auto' }} />
          <p style={{ color: 'var(--muted-foreground)' }}>Verifying session...</p>
        </div>
      </div>
    );
  }

  if (successResult) {
    return (
      <div style={{ flex: 1, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '2rem 1rem' }}>
        <Card style={{ maxWidth: '30rem', width: '100%', textAlign: 'center' }}>
          <CardHeader>
            <div
              style={{
                width: '4rem',
                height: '4rem',
                borderRadius: '50%',
                background: 'color-mix(in oklch, var(--success) 15%, transparent)',
                border: '1px solid color-mix(in oklch, var(--success) 30%, transparent)',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                margin: '0 auto 1rem auto',
              }}
            >
              <SparklesIcon size={32} color="oklch(0.52 0.17 142)" />
            </div>
            <CardTitle style={{ fontSize: '1.5rem', color: 'var(--success)' }}>
              Wallet Activated & Funded!
            </CardTitle>
            <CardDescription>
              Your 6-digit transaction PIN has been securely hashed and stored. Initial demo funding of exactly ৳100,000.00 has been posted to your double-entry ledger.
            </CardDescription>
          </CardHeader>
          <CardContent style={{ display: 'flex', flexDirection: 'column', gap: '1.25rem' }}>
            <div
              style={{
                padding: '1.25rem',
                background: 'var(--secondary)',
                border: '1px solid var(--border)',
                borderRadius: 'var(--radius)',
                display: 'flex',
                flexDirection: 'column',
                gap: '0.5rem',
              }}
            >
              <span style={{ fontSize: '0.75rem', color: 'var(--muted-foreground)' }}>INITIAL BALANCE</span>
              <span style={{ fontSize: '2rem', fontWeight: 800, color: 'var(--foreground)' }}>
                ৳{successResult.amount}
              </span>
              <span style={{ fontSize: '0.6875rem', color: 'var(--muted-foreground)' }}>
                TXN Ref: <code style={{ color: 'var(--primary)' }}>{successResult.reference}</code>
              </span>
            </div>

            <Button
              size="lg"
              onClick={() => router.push('/dashboard')}
              style={{ width: '100%' }}
            >
              <span>Go to Dashboard</span>
              <ChevronRightIcon size={18} />
            </Button>
          </CardContent>
        </Card>
      </div>
    );
  }

  return (
    <div style={{ flex: 1, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '2rem 1rem' }}>
      <Card style={{ maxWidth: '28rem', width: '100%' }}>
        <CardHeader style={{ textAlign: 'center' }}>
          <div
            style={{
              width: '3.5rem',
              height: '3.5rem',
              borderRadius: '50%',
              background: 'color-mix(in oklch, var(--primary) 12%, transparent)',
              border: '1px solid color-mix(in oklch, var(--primary) 25%, transparent)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              margin: '0 auto 1rem auto',
            }}
          >
            <LockIcon size={24} color="var(--primary)" />
          </div>
          <CardTitle>Set Transaction PIN</CardTitle>
          <CardDescription>
            Create a separate 6-digit confirmation factor required for sending money and accepting requests.
          </CardDescription>
        </CardHeader>

        <CardContent>
          <form onSubmit={handleSetup} style={{ display: 'flex', flexDirection: 'column', gap: '1.25rem' }}>
            <Input
              label="6-Digit PIN"
              type="password"
              inputMode="numeric"
              maxLength={6}
              placeholder="••••••"
              value={pin}
              onChange={(e) => setPin(e.target.value.replace(/\D/g, '').slice(0, 6))}
              required
              autoFocus
            />

            <Input
              label="Confirm PIN"
              type="password"
              inputMode="numeric"
              maxLength={6}
              placeholder="••••••"
              value={confirmPin}
              onChange={(e) => setConfirmPin(e.target.value.replace(/\D/g, '').slice(0, 6))}
              required
            />

            {/* Policy Checklist */}
            <div
              style={{
                padding: '0.875rem',
                background: 'var(--secondary)',
                border: '1px solid var(--border)',
                borderRadius: 'var(--radius)',
                display: 'flex',
                flexDirection: 'column',
                gap: '0.375rem',
                fontSize: '0.8125rem',
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', color: isSixDigits ? 'var(--success)' : 'var(--muted-foreground)' }}>
                {isSixDigits ? <CheckCircleIcon size={14} color="oklch(0.52 0.17 142)" /> : <AlertCircleIcon size={14} />}
                <span>Exactly 6 digits</span>
              </div>
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', color: isNotRepeating ? 'var(--success)' : 'var(--muted-foreground)' }}>
                {isNotRepeating ? <CheckCircleIcon size={14} color="oklch(0.52 0.17 142)" /> : <AlertCircleIcon size={14} />}
                <span>No repeating digits (e.g. 111111)</span>
              </div>
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', color: isNotSequential ? 'var(--success)' : 'var(--muted-foreground)' }}>
                {isNotSequential ? <CheckCircleIcon size={14} color="oklch(0.52 0.17 142)" /> : <AlertCircleIcon size={14} />}
                <span>No sequential patterns (e.g. 123456)</span>
              </div>
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', color: isMatching ? 'var(--success)' : 'var(--muted-foreground)' }}>
                {isMatching ? <CheckCircleIcon size={14} color="oklch(0.52 0.17 142)" /> : <AlertCircleIcon size={14} />}
                <span>Both PIN inputs match</span>
              </div>
            </div>

            <Button
              type="submit"
              size="lg"
              isLoading={isSubmitting}
              disabled={!isFormValid || isSubmitting}
              style={{ width: '100%', marginTop: '0.5rem' }}
            >
              <span>Activate Wallet & Claim ৳100,000</span>
              <SparklesIcon size={18} />
            </Button>
          </form>
        </CardContent>
      </Card>
    </div>
  );
}
