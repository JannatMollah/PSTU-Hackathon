"use client";

import React, { useState, useEffect, useCallback } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useAuth } from '../../lib/auth-context';
import { useRealtime } from '../../lib/use-realtime';
import { api, TransactionSummary, MoneyRequestSummary } from '../../lib/api-client';
import {
  WalletIcon,
  SendIcon,
  ArrowDownLeftIcon,
  ArrowUpRightIcon,
  HistoryIcon,
  ShieldIcon,
  SparklesIcon,
  RefreshCwIcon,
  CopyIcon,
  ChevronRightIcon,
  ClockIcon,
  CheckCircleIcon,
} from '../../components/ui/icons';
import { Button } from '../../components/ui/button';
import { Badge } from '../../components/ui/badge';
import { Card, CardHeader, CardTitle, CardDescription, CardContent } from '../../components/ui/card';
import { Skeleton } from '../../components/ui/skeleton';
import { Dialog } from '../../components/ui/dialog';
import { useToast } from '../../components/ui/toast';

export default function DashboardPage() {
  const router = useRouter();
  const { user, wallet, isLoading, refreshBalance } = useAuth();
  const { success, error: toastError } = useToast();
  useRealtime();

  const [recentTransactions, setRecentTransactions] = useState<TransactionSummary[]>([]);
  const [pendingRequests, setPendingRequests] = useState<MoneyRequestSummary[]>([]);
  const [isDataLoading, setIsDataLoading] = useState<boolean>(true);
  const [selectedTxn, setSelectedTxn] = useState<TransactionSummary | null>(null);
  const [isRefreshing, setIsRefreshing] = useState<boolean>(false);

  useEffect(() => {
    if (!isLoading && (!user || user.status === 'PENDING_PIN')) {
      if (user?.status === 'PENDING_PIN') {
        router.replace('/onboarding/pin');
      } else {
        router.replace('/');
      }
    }
  }, [user, isLoading, router]);

  const loadDashboardData = useCallback(async () => {
    if (!user || user.status !== 'ACTIVE') return;
    try {
      const [txnRes, reqRes] = await Promise.all([
        api.transactions.list({ limit: 5 }),
        api.moneyRequests.list({ box: 'incoming', status: 'PENDING', limit: 3 }),
      ]);
      setRecentTransactions(txnRes.data.items || []);
      setPendingRequests(reqRes.data.items || []);
    } catch (err) {
      // Ignore initial background fetch error
    } finally {
      setIsDataLoading(false);
      setIsRefreshing(false);
    }
  }, [user]);

  useEffect(() => {
    loadDashboardData();
  }, [loadDashboardData]);

  const handleManualRefresh = async () => {
    setIsRefreshing(true);
    await Promise.all([refreshBalance(), loadDashboardData()]);
    success('Refreshed', 'Wallet balance and transaction ledger updated.');
  };

  const copyToClipboard = (text: string, label = 'Copied') => {
    navigator.clipboard.writeText(text);
    success(label, text);
  };

  if (isLoading || (!user && !wallet)) {
    return (
      <div className="container" style={{ padding: '2rem 1rem', maxWidth: '44rem', margin: '0 auto', display: 'flex', flexDirection: 'column', gap: '1.5rem' }}>
        <Skeleton height="12rem" style={{ borderRadius: 'var(--radius)' }} />
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(300px, 1fr))', gap: '1rem' }}>
          <Skeleton height="16rem" />
          <Skeleton height="16rem" />
        </div>
      </div>
    );
  }

  return (
    <div className="container" style={{ padding: '2rem 1rem', maxWidth: '44rem', margin: '0 auto', display: 'flex', flexDirection: 'column', gap: '2rem' }}>
      {/* Top Banner & Refresh */}
      <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: '1rem' }}>
        <div>
          <h1 style={{ fontSize: '1.75rem', fontWeight: 800, letterSpacing: '-0.02em', margin: 0 }}>
            Welcome, {user?.name}
          </h1>
          <p style={{ fontSize: '0.875rem', color: 'var(--muted-foreground)', marginTop: '0.25rem' }}>
            Account: {user?.email} • Verified Google Identity
          </p>
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
          <Button
            variant="outline"
            size="sm"
            onClick={handleManualRefresh}
            isLoading={isRefreshing}
          >
            <RefreshCwIcon size={14} />
            <span>Sync Ledger</span>
          </Button>
        </div>
      </div>

      {/* Main Balance Hero Card */}
      <div
        style={{
          background: 'linear-gradient(135deg, color-mix(in oklch, var(--primary) 8%, var(--card)) 0%, var(--card) 100%)',
          border: '1px solid color-mix(in oklch, var(--primary) 25%, var(--border))',
          borderRadius: 'calc(var(--radius) + 4px)',
          padding: '2rem',
          boxShadow: '0 4px 12px rgba(0, 0, 0, 0.06)',
          display: 'flex',
          flexDirection: 'column',
          gap: '1.5rem',
        }}
      >
        <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: '1rem' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.625rem' }}>
            <Badge variant="demo">
              <SparklesIcon size={12} /> Simulated Demo Currency
            </Badge>
            <Badge variant="success">
              <span className="status-dot-green" /> Strongly Consistent
            </Badge>
          </div>
          <span style={{ fontSize: '0.75rem', color: 'var(--muted-foreground)' }}>
            Wallet ID: <code style={{ color: 'var(--primary)' }}>{wallet?.walletId ? `${wallet.walletId.slice(0, 8)}...` : 'Active'}</code>
          </span>
        </div>

        <div>
          <span style={{ fontSize: '0.875rem', color: 'var(--muted-foreground)', fontWeight: 500, letterSpacing: '0.05em' }}>
            AVAILABLE BALANCE
          </span>
          <div style={{ display: 'flex', alignItems: 'baseline', gap: '0.5rem', marginTop: '0.25rem' }}>
            <span style={{ fontSize: 'clamp(2.25rem, 5vw, 3.25rem)', fontWeight: 800, color: 'var(--foreground)', letterSpacing: '-0.03em' }}>
              ৳{wallet?.availableBalanceDisplay || '0.00'}
            </span>
            <span style={{ fontSize: '1rem', color: 'var(--muted-foreground)', fontWeight: 600 }}>BDT</span>
          </div>
        </div>

        {/* Quick Actions */}
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.75rem', borderTop: '1px solid var(--border)', paddingTop: '1.25rem' }}>
          <Link href="/transfers" style={{ flex: '1 1 140px' }}>
            <Button size="lg" style={{ width: '100%' }}>
              <SendIcon size={18} />
              <span>Send Money</span>
            </Button>
          </Link>
          <Link href="/requests" style={{ flex: '1 1 140px' }}>
            <Button size="lg" variant="secondary" style={{ width: '100%' }}>
              <ArrowDownLeftIcon size={18} />
              <span>Request Money</span>
            </Button>
          </Link>
          <Link href="/transactions" style={{ flex: '1 1 140px' }}>
            <Button size="lg" variant="outline" style={{ width: '100%' }}>
              <HistoryIcon size={18} />
              <span>Ledger History</span>
            </Button>
          </Link>
        </div>
      </div>

      {/* Pending Money Requests Banner (if any) */}
      {pendingRequests.length > 0 && (
        <Card style={{ background: 'oklch(0.97 0.03 85)', borderColor: 'oklch(0.85 0.1 75)' }}>
          <CardHeader style={{ paddingBottom: '0.75rem' }}>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                <span className="status-dot-yellow" />
                <CardTitle style={{ fontSize: '1.125rem', color: 'oklch(0.45 0.12 70)' }}>
                  Incoming Money Requests ({pendingRequests.length})
                </CardTitle>
              </div>
              <Link href="/requests">
                <Button variant="ghost" size="sm" style={{ color: 'oklch(0.45 0.12 70)' }}>
                  <span>View All</span>
                  <ChevronRightIcon size={16} />
                </Button>
              </Link>
            </div>
          </CardHeader>
          <CardContent style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem' }}>
            {pendingRequests.map((req) => (
              <div
                key={req.id}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  padding: '0.75rem 1rem',
                  background: 'var(--secondary)',
                  borderRadius: 'var(--radius)',
                  border: '1px solid var(--border)',
                }}
              >
                <div>
                  <span style={{ fontWeight: 600, fontSize: '0.9375rem' }}>
                    {req.requesterEmail || req.requesterName || 'A User'}
                  </span>
                  <span style={{ color: 'var(--muted-foreground)', fontSize: '0.8125rem', marginLeft: '0.5rem' }}>
                    requested
                  </span>
                  {req.note && (
                    <p style={{ fontSize: '0.75rem', color: 'var(--muted-foreground)', marginTop: '0.125rem' }}>
                      "{req.note}"
                    </p>
                  )}
                </div>
                <div style={{ display: 'flex', alignItems: 'center', gap: '1rem' }}>
                  <span style={{ fontWeight: 700, fontSize: '1.125rem', color: 'oklch(0.45 0.12 70)' }}>
                    ৳{req.amountDisplay || (Number(req.amountPoisha) / 100).toFixed(2)}
                  </span>
                  <Link href="/requests">
                    <Button size="sm" style={{ background: 'var(--warning)', color: 'var(--warning-foreground)' }}>
                      Review
                    </Button>
                  </Link>
                </div>
              </div>
            ))}
          </CardContent>
        </Card>
      )}

      {/* Recent Activity Grid */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(300px, 1fr))', gap: '1.5rem' }}>
        {/* Recent Transactions Card */}
        <Card variant="glass" style={{ gridColumn: '1 / -1' }}>
          <CardHeader>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
              <div>
                <CardTitle>Recent Activity</CardTitle>
                <CardDescription>Latest double-entry balanced movements posted to your wallet</CardDescription>
              </div>
              <Link href="/transactions">
                <Button variant="ghost" size="sm">
                  <span>Full History</span>
                  <ChevronRightIcon size={16} />
                </Button>
              </Link>
            </div>
          </CardHeader>
          <CardContent>
            {isDataLoading ? (
              <div style={{ display: 'flex', flexDirection: 'column', gap: '0.75rem' }}>
                <Skeleton height="3.5rem" />
                <Skeleton height="3.5rem" />
                <Skeleton height="3.5rem" />
              </div>
            ) : recentTransactions.length === 0 ? (
              <div style={{ textAlign: 'center', padding: '3rem 1rem', color: 'var(--muted-foreground)' }}>
                <HistoryIcon size={36} style={{ opacity: 0.4, margin: '0 auto 0.75rem auto' }} />
                <p style={{ fontWeight: 500 }}>No transaction activity yet</p>
                <p style={{ fontSize: '0.8125rem', marginTop: '0.25rem' }}>
                  Send demo funds or request money from other registered users to see live ledger entries.
                </p>
                <div style={{ marginTop: '1.25rem' }}>
                  <Link href="/transfers">
                    <Button size="sm">Send First Transfer</Button>
                  </Link>
                </div>
              </div>
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem' }}>
                {recentTransactions.map((tx, idx) => {
                  const isIncoming = tx.direction === 'INCOMING' || tx.type === 'INITIAL_FUNDING';
                  const displayAmount = tx.amountDisplay || (Number(tx.amountPoisha) / 100).toFixed(2);
                  const formattedDate = new Date(tx.postedAt || tx.createdAt).toLocaleDateString('en-US', {
                    month: 'short',
                    day: 'numeric',
                    hour: '2-digit',
                    minute: '2-digit',
                  });

                  return (
                    <div
                      key={`${tx.id || idx}`}
                      onClick={() => setSelectedTxn(tx)}
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        padding: '0.875rem 1rem',
                        background: 'var(--secondary)',
                        border: '1px solid var(--border)',
                        borderRadius: 'var(--radius)',
                        cursor: 'pointer',
                        transition: 'all 0.15s ease',
                      }}
                      className="txn-row"
                    >
                      <style>{`
                        .txn-row:hover {
                          background: var(--muted);
                          border-color: color-mix(in oklch, var(--primary) 40%, var(--border));
                        }
                      `}</style>
                      <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem' }}>
                        <div
                          style={{
                            width: '2.25rem',
                            height: '2.25rem',
                            borderRadius: '0.5rem',
                            background: isIncoming ? 'color-mix(in oklch, var(--success) 12%, transparent)' : 'color-mix(in oklch, var(--destructive) 12%, transparent)',
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'center',
                          }}
                        >
                          {isIncoming ? (
                            <ArrowDownLeftIcon size={18} color="oklch(0.52 0.17 142)" />
                          ) : (
                            <ArrowUpRightIcon size={18} color="oklch(0.577 0.245 27.325)" />
                          )}
                        </div>
                        <div>
                          <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                            <span style={{ fontWeight: 600, fontSize: '0.9375rem', color: 'var(--foreground)' }}>
                              {tx.type === 'INITIAL_FUNDING'
                                ? 'Initial Demo Funding'
                                : isIncoming
                                  ? `Received from ${tx.counterpartyEmail || tx.senderEmail || 'User'}`
                                  : `Sent to ${tx.counterpartyEmail || tx.recipientEmail || 'User'}`}
                            </span>
                            {tx.type === 'INITIAL_FUNDING' && <Badge variant="demo" size="sm">Grant</Badge>}
                          </div>
                          <span style={{ fontSize: '0.75rem', color: 'var(--muted-foreground)' }}>
                            {formattedDate} • Ref: <code>{tx.reference}</code>
                          </span>
                        </div>
                      </div>

                      <div style={{ textAlign: 'right' }}>
                        <span
                          style={{
                            fontSize: '1rem',
                            fontWeight: 700,
                            color: isIncoming ? 'var(--success)' : 'var(--destructive)',
                          }}
                        >
                          {isIncoming ? '+' : '-'}৳{displayAmount}
                        </span>
                        <div style={{ fontSize: '0.6875rem', color: 'var(--muted-foreground)' }}>
                          {tx.status}
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </CardContent>
        </Card>
      </div>

      {/* Transaction Detail Dialog */}
      <Dialog
        isOpen={!!selectedTxn}
        onClose={() => setSelectedTxn(null)}
        title="Transaction Details"
        description="Double-entry ledger record"
      >
        {selectedTxn && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '1.25rem' }}>
            <div
              style={{
                textAlign: 'center',
                padding: '1.5rem',
                background: 'var(--secondary)',
                borderRadius: 'var(--radius)',
                border: '1px solid var(--border)',
              }}
            >
              <span style={{ fontSize: '0.75rem', color: 'var(--muted-foreground)', textTransform: 'uppercase' }}>
                {selectedTxn.type.replace(/_/g, ' ')}
              </span>
              <div
                style={{
                  fontSize: '2rem',
                  fontWeight: 800,
                  color: selectedTxn.direction === 'INCOMING' || selectedTxn.type === 'INITIAL_FUNDING' ? 'var(--success)' : 'var(--destructive)',
                  marginTop: '0.25rem',
                }}
              >
                ৳{selectedTxn.amountDisplay || (Number(selectedTxn.amountPoisha) / 100).toFixed(2)}
              </div>
              <Badge variant="success" style={{ marginTop: '0.5rem' }}>
                <CheckCircleIcon size={12} /> {selectedTxn.status}
              </Badge>
            </div>

            <div style={{ display: 'flex', flexDirection: 'column', gap: '0.625rem', fontSize: '0.875rem' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', borderBottom: '1px solid var(--border)', paddingBottom: '0.375rem' }}>
                <span style={{ color: 'var(--muted-foreground)' }}>Reference</span>
                <span
                  onClick={() => copyToClipboard(selectedTxn.reference, 'Reference Copied')}
                  style={{ fontWeight: 600, color: 'var(--primary)', cursor: 'pointer', display: 'flex', alignItems: 'center', gap: '0.25rem' }}
                >
                  {selectedTxn.reference} <CopyIcon size={12} />
                </span>
              </div>
              <div style={{ display: 'flex', justifyContent: 'space-between', borderBottom: '1px solid hsl(var(--border) / 0.4)', paddingBottom: '0.375rem' }}>
                <span style={{ color: 'var(--muted-foreground)' }}>Timestamp</span>
                <span>{new Date(selectedTxn.postedAt || selectedTxn.createdAt).toLocaleString()}</span>
              </div>
              {selectedTxn.note && (
                <div style={{ display: 'flex', justifyContent: 'space-between', borderBottom: '1px solid hsl(var(--border) / 0.4)', paddingBottom: '0.375rem' }}>
                  <span style={{ color: 'var(--muted-foreground)' }}>Note</span>
                  <span>"{selectedTxn.note}"</span>
                </div>
              )}
            </div>

            <Button variant="outline" onClick={() => setSelectedTxn(null)} style={{ width: '100%' }}>
              Close
            </Button>
          </div>
        )}
      </Dialog>
    </div>
  );
}
