"use client";

import React, { useState, useEffect, useCallback } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useAuth } from '../../lib/auth-context';
import { api, ApiClientError, TransferResult } from '../../lib/api-client';
import { useToast } from '../../components/ui/toast';
import {
  SendIcon,
  SearchIcon,
  UserIcon,
  AlertCircleIcon,
  CheckCircleIcon,
  SparklesIcon,
  CopyIcon,
  ChevronRightIcon,
  WalletIcon,
  LockIcon,
} from '../../components/ui/icons';
import { Button } from '../../components/ui/button';
import { Input } from '../../components/ui/input';
import { Card, CardHeader, CardTitle, CardDescription, CardContent } from '../../components/ui/card';
import { Badge } from '../../components/ui/badge';
import { Dialog } from '../../components/ui/dialog';

export default function TransfersPage() {
  const router = useRouter();
  const { user, wallet, isLoading, refreshBalance } = useAuth();
  const { success, error: toastError } = useToast();

  const [recipientEmail, setRecipientEmail] = useState('');
  const [searchResults, setSearchResults] = useState<Array<{ id: string; name: string; email: string }>>([]);
  const [isSearching, setIsSearching] = useState(false);
  const [amountBdt, setAmountBdt] = useState('');
  const [note, setNote] = useState('');

  // Dialogs
  const [isReviewOpen, setIsReviewOpen] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [transferReceipt, setTransferReceipt] = useState<TransferResult | null>(null);

  useEffect(() => {
    if (!isLoading && (!user || user.status === 'PENDING_PIN')) {
      router.replace(user?.status === 'PENDING_PIN' ? '/onboarding/pin' : '/');
    }
  }, [user, isLoading, router]);

  // Debounced search for registered users
  useEffect(() => {
    const query = recipientEmail.trim();
    if (query.length < 2) {
      setSearchResults([]);
      return;
    }

    const timer = setTimeout(async () => {
      setIsSearching(true);
      try {
        const res = await api.users.search(query);
        setSearchResults(res.data || []);
      } catch {
        setSearchResults([]);
      } finally {
        setIsSearching(false);
      }
    }, 250);

    return () => clearTimeout(timer);
  }, [recipientEmail]);

  // Amount parsing helper
  const parsedAmountPoisha = (() => {
    const clean = amountBdt.trim();
    if (!clean || isNaN(Number(clean)) || Number(clean) <= 0) return 0n;
    const parts = clean.split('.');
    const whole = BigInt(parts[0] || '0');
    let fracStr = parts[1] || '0';
    if (fracStr.length > 2) fracStr = fracStr.slice(0, 2);
    else if (fracStr.length === 1) fracStr += '0';
    else if (fracStr.length === 0) fracStr = '00';
    return whole * 100n + BigInt(fracStr);
  })();

  const availablePoisha = wallet ? BigInt(wallet.availableBalancePoisha) : 0n;
  const isAmountValid = parsedAmountPoisha > 0n && parsedAmountPoisha <= availablePoisha;
  const isFormValid = recipientEmail.trim().length > 3 && isAmountValid;

  const handleOpenReview = (e: React.FormEvent) => {
    e.preventDefault();
    if (!isFormValid) return;
    setIsReviewOpen(true);
  };

  const handleExecuteTransfer = async () => {
    if (!isFormValid || isSubmitting) return;

    setIsSubmitting(true);
    try {
      const idempotencyKey = crypto.randomUUID();
      const res = await api.transfers.send(
        recipientEmail.trim(),
        parsedAmountPoisha.toString(),
        note.trim() || undefined,
        idempotencyKey,
      );

      setTransferReceipt(res.data);
      setIsReviewOpen(false);
      success('Transfer Completed!', `৳${amountBdt} sent to ${recipientEmail}`);

      // Clear form
      setRecipientEmail('');
      setAmountBdt('');
      setNote('');
      setSearchResults([]);

      await refreshBalance();
    } catch (err: any) {
      if (err instanceof ApiClientError) {
        toastError('Transfer Failed', err.message);
      } else {
        toastError('Transfer Failed', 'An unexpected error occurred.');
      }
    } finally {
      setIsSubmitting(false);
    }
  };

  const copyToClipboard = (text: string) => {
    navigator.clipboard.writeText(text);
    success('Copied to clipboard', text);
  };

  return (
    <div className="container" style={{ padding: '2rem 1rem', maxWidth: '36rem', margin: '0 auto' }}>
      <div style={{ marginBottom: '1.5rem' }}>
        <h1 style={{ fontSize: '1.75rem', fontWeight: 800, letterSpacing: '-0.02em', margin: 0, color: 'var(--foreground)' }}>
          Send Money
        </h1>
        <p style={{ fontSize: '0.875rem', color: 'var(--muted-foreground)', marginTop: '0.25rem' }}>
          Transfer demo funds instantly to any registered user by email
        </p>
      </div>

      <Card>
        <CardHeader>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
            <CardTitle style={{ fontSize: '1.125rem' }}>Transfer Details</CardTitle>
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.375rem', fontSize: '0.8125rem', color: 'var(--muted-foreground)' }}>
              <span>Balance:</span>
              <strong style={{ color: 'var(--success)' }}>৳{wallet?.availableBalanceDisplay || '0.00'}</strong>
            </div>
          </div>
        </CardHeader>
        <CardContent>
          <form onSubmit={handleOpenReview} style={{ display: 'flex', flexDirection: 'column', gap: '1.25rem' }}>
            {/* Recipient Email with Autocomplete */}
            <div style={{ position: 'relative' }}>
              <Input
                label="Recipient Email Address"
                type="email"
                placeholder="user@example.com"
                value={recipientEmail}
                onChange={(e) => setRecipientEmail(e.target.value)}
                prefixElement={<SearchIcon size={16} />}
                required
              />

              {/* Autocomplete Dropdown */}
              {searchResults.length > 0 && (
                <div
                  style={{
                    position: 'absolute',
                    top: '100%',
                    left: 0,
                    right: 0,
                    zIndex: 20,
                    marginTop: '0.25rem',
                    background: 'var(--card)',
                    border: '1px solid var(--border)',
                    borderRadius: 'var(--radius)',
                    boxShadow: '0 4px 12px rgba(0,0,0,0.08)',
                    maxHeight: '12rem',
                    overflowY: 'auto',
                  }}
                >
                  {searchResults.map((u) => (
                    <div
                      key={u.id}
                      onClick={() => {
                        setRecipientEmail(u.email);
                        setSearchResults([]);
                      }}
                      style={{
                        padding: '0.625rem 1rem',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        cursor: 'pointer',
                        borderBottom: '1px solid var(--border)',
                        transition: 'background 0.15s ease',
                      }}
                      className="search-item"
                    >
                      <style>{`
                        .search-item:hover {
                          background: var(--muted);
                        }
                      `}</style>
                      <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                        <div
                          style={{
                            width: '1.75rem',
                            height: '1.75rem',
                            borderRadius: '50%',
                            background: 'color-mix(in oklch, var(--primary) 15%, transparent)',
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'center',
                            fontSize: '0.75rem',
                            fontWeight: 600,
                            color: 'var(--primary)',
                          }}
                        >
                          {u.name.charAt(0).toUpperCase()}
                        </div>
                        <div>
                          <div style={{ fontWeight: 600, fontSize: '0.875rem', color: 'var(--foreground)' }}>{u.name}</div>
                          <div style={{ fontSize: '0.75rem', color: 'var(--muted-foreground)' }}>{u.email}</div>
                        </div>
                      </div>
                      <Badge variant="outline" size="sm">Select</Badge>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* Amount in BDT */}
            <div>
              <Input
                label="Amount (BDT ৳)"
                type="number"
                step="0.01"
                min="0.01"
                placeholder="0.00"
                value={amountBdt}
                onChange={(e) => setAmountBdt(e.target.value)}
                prefixElement={<span style={{ fontWeight: 700, color: 'var(--primary)' }}>৳</span>}
                required
              />
              {parsedAmountPoisha > availablePoisha && (
                <span style={{ fontSize: '0.75rem', color: 'var(--destructive)', fontWeight: 500, marginTop: '0.25rem', display: 'block' }}>
                  Insufficient balance. You have ৳{wallet?.availableBalanceDisplay}.
                </span>
              )}
            </div>

            {/* Note (Optional) */}
            <Input
              label="Note / Reference (Optional)"
              type="text"
              maxLength={280}
              placeholder="e.g. Dinner share, Project contribution"
              value={note}
              onChange={(e) => setNote(e.target.value)}
              helperText={`${note.length}/280 characters`}
            />

            <Button
              type="submit"
              size="lg"
              disabled={!isFormValid}
              style={{ width: '100%', marginTop: '0.5rem' }}
            >
              <SendIcon size={18} />
              <span>Review & Confirm Transfer</span>
            </Button>
          </form>
        </CardContent>
      </Card>

      {/* Review Dialog */}
      <Dialog
        isOpen={isReviewOpen}
        onClose={() => !isSubmitting && setIsReviewOpen(false)}
        title="Confirm Transfer"
        description="Verify transfer details before execution"
      >
        <div style={{ display: 'flex', flexDirection: 'column', gap: '1.25rem' }}>
          <div
            style={{
              padding: '1.25rem',
              background: 'var(--secondary)',
              borderRadius: 'var(--radius)',
              border: '1px solid var(--border)',
              textAlign: 'center',
            }}
          >
            <span style={{ fontSize: '0.75rem', color: 'var(--muted-foreground)', textTransform: 'uppercase' }}>
              TRANSFER AMOUNT
            </span>
            <div style={{ fontSize: '2.25rem', fontWeight: 800, color: 'var(--foreground)', margin: '0.25rem 0' }}>
              ৳{amountBdt}
            </div>
            <span style={{ fontSize: '0.8125rem', color: 'var(--success)' }}>
              Demo Transfer • No Processing Fee
            </span>
          </div>

          <div style={{ display: 'flex', flexDirection: 'column', gap: '0.75rem', fontSize: '0.875rem' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', borderBottom: '1px solid var(--border)', paddingBottom: '0.5rem' }}>
              <span style={{ color: 'var(--muted-foreground)' }}>Recipient</span>
              <strong style={{ color: 'var(--primary)' }}>{recipientEmail}</strong>
            </div>
            <div style={{ display: 'flex', justifyContent: 'space-between', borderBottom: '1px solid var(--border)', paddingBottom: '0.5rem' }}>
              <span style={{ color: 'var(--muted-foreground)' }}>Current Balance</span>
              <span>৳{wallet?.availableBalanceDisplay}</span>
            </div>
            <div style={{ display: 'flex', justifyContent: 'space-between', borderBottom: '1px solid var(--border)', paddingBottom: '0.5rem' }}>
              <span style={{ color: 'var(--muted-foreground)' }}>Remaining Balance</span>
              <span style={{ color: 'var(--destructive)', fontWeight: 600 }}>
                ৳{(Number(availablePoisha - parsedAmountPoisha) / 100).toFixed(2)}
              </span>
            </div>
            {note && (
              <div style={{ display: 'flex', justifyContent: 'space-between', borderBottom: '1px solid var(--border)', paddingBottom: '0.5rem' }}>
                <span style={{ color: 'var(--muted-foreground)' }}>Note</span>
                <span>"{note}"</span>
              </div>
            )}
          </div>

          <div style={{ display: 'flex', gap: '0.75rem', marginTop: '0.5rem' }}>
            <Button
              variant="outline"
              onClick={() => setIsReviewOpen(false)}
              disabled={isSubmitting}
              style={{ flex: 1 }}
            >
              Cancel
            </Button>
            <Button
              onClick={handleExecuteTransfer}
              isLoading={isSubmitting}
              disabled={isSubmitting}
              style={{ flex: 2 }}
            >
              <SendIcon size={18} />
              <span>Confirm & Send</span>
            </Button>
          </div>
        </div>
      </Dialog>

      {/* Transfer Receipt Dialog */}
      <Dialog
        isOpen={!!transferReceipt}
        onClose={() => setTransferReceipt(null)}
        title="Transfer Successful"
        description="Transaction has been posted to the double-entry ledger"
      >
        {transferReceipt && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '1.25rem', textAlign: 'center' }}>
            <div
              style={{
                width: '3.5rem',
                height: '3.5rem',
                borderRadius: '50%',
                background: 'color-mix(in oklch, var(--success) 15%, transparent)',
                border: '1px solid color-mix(in oklch, var(--success) 30%, transparent)',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                margin: '0 auto',
              }}
            >
              <CheckCircleIcon size={28} color="oklch(0.52 0.17 142)" />
            </div>

            <div>
              <span style={{ fontSize: '0.8125rem', color: 'var(--muted-foreground)' }}>SENT DEMO FUNDS</span>
              <div style={{ fontSize: '2rem', fontWeight: 800, color: 'var(--foreground)', margin: '0.25rem 0' }}>
                ৳{(Number(transferReceipt.amountPoisha) / 100).toFixed(2)}
              </div>
              <Badge variant="success">POSTED & AUDITED</Badge>
            </div>

            <div
              style={{
                padding: '1rem',
                background: 'var(--secondary)',
                borderRadius: 'var(--radius)',
                border: '1px solid var(--border)',
                textAlign: 'left',
                display: 'flex',
                flexDirection: 'column',
                gap: '0.5rem',
                fontSize: '0.8125rem',
              }}
            >
              <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                <span style={{ color: 'var(--muted-foreground)' }}>Transaction Ref:</span>
                <span
                  onClick={() => copyToClipboard(transferReceipt.reference)}
                  style={{ color: 'var(--primary)', fontWeight: 600, cursor: 'pointer', display: 'flex', alignItems: 'center', gap: '0.25rem' }}
                >
                  {transferReceipt.reference} <CopyIcon size={12} />
                </span>
              </div>
              <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                <span style={{ color: 'var(--muted-foreground)' }}>New Available Balance:</span>
                <strong style={{ color: 'var(--success)' }}>৳{(Number(transferReceipt.senderBalancePoisha) / 100).toFixed(2)}</strong>
              </div>
              <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                <span style={{ color: 'var(--muted-foreground)' }}>Timestamp:</span>
                <span>{new Date(transferReceipt.createdAt).toLocaleString()}</span>
              </div>
            </div>

            <div style={{ display: 'flex', gap: '0.75rem' }}>
              <Button
                variant="outline"
                onClick={() => {
                  setTransferReceipt(null);
                  router.push('/dashboard');
                }}
                style={{ flex: 1 }}
              >
                Dashboard
              </Button>
              <Button
                onClick={() => {
                  setTransferReceipt(null);
                  router.push('/transactions');
                }}
                style={{ flex: 1 }}
              >
                View History
              </Button>
            </div>
          </div>
        )}
      </Dialog>
    </div>
  );
}
