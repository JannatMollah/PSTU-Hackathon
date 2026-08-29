"use client";

import React, { useState, useEffect, useCallback } from 'react';
import { useRouter } from 'next/navigation';
import { useAuth } from '../../lib/auth-context';
import { useRealtime } from '../../lib/use-realtime';
import { api, ApiClientError, MoneyRequestSummary } from '../../lib/api-client';
import { useToast } from '../../components/ui/toast';
import {
  ArrowDownLeftIcon,
  SendIcon,
  SearchIcon,
  CheckCircleIcon,
  XIcon,
  LockIcon,
  ClockIcon,
  AlertCircleIcon,
  RefreshCwIcon,
  SparklesIcon,
} from '../../components/ui/icons';
import { Button } from '../../components/ui/button';
import { Input } from '../../components/ui/input';
import { Badge } from '../../components/ui/badge';
import { Tabs } from '../../components/ui/tabs';
import { Card, CardHeader, CardTitle, CardDescription, CardContent } from '../../components/ui/card';
import { Skeleton } from '../../components/ui/skeleton';
import { Dialog } from '../../components/ui/dialog';

export default function RequestsPage() {
  const router = useRouter();
  const { user, wallet, isLoading, refreshBalance } = useAuth();
  const { success, error: toastError } = useToast();
  useRealtime();

  const [activeTab, setActiveTab] = useState<'incoming' | 'outgoing' | 'create'>('incoming');
  const [incomingRequests, setIncomingRequests] = useState<MoneyRequestSummary[]>([]);
  const [outgoingRequests, setOutgoingRequests] = useState<MoneyRequestSummary[]>([]);
  const [isListLoading, setIsListLoading] = useState(true);

  // Create form state
  const [payerEmail, setPayerEmail] = useState('');
  const [searchResults, setSearchResults] = useState<Array<{ id: string; name: string; email: string }>>([]);
  const [amountBdt, setAmountBdt] = useState('');
  const [note, setNote] = useState('');
  const [isCreating, setIsCreating] = useState(false);

  // Accept Dialog with PIN state
  const [acceptingRequest, setAcceptingRequest] = useState<MoneyRequestSummary | null>(null);
  const [pin, setPin] = useState('');
  const [isAccepting, setIsAccepting] = useState(false);

  // Decline confirmation
  const [decliningRequest, setDecliningRequest] = useState<MoneyRequestSummary | null>(null);
  const [declineReason, setDeclineReason] = useState('');
  const [isDeclining, setIsDeclining] = useState(false);

  // Cancel state
  const [isCancellingId, setIsCancellingId] = useState<string | null>(null);

  useEffect(() => {
    if (!isLoading && (!user || user.status === 'PENDING_PIN')) {
      router.replace(user?.status === 'PENDING_PIN' ? '/onboarding/pin' : '/');
    }
  }, [user, isLoading, router]);

  // Load requests
  const loadRequests = useCallback(async () => {
    if (!user || user.status !== 'ACTIVE') return;
    setIsListLoading(true);
    try {
      const [incRes, outRes] = await Promise.all([
        api.moneyRequests.list({ box: 'incoming' }),
        api.moneyRequests.list({ box: 'outgoing' }),
      ]);
      setIncomingRequests(incRes.data.items || []);
      setOutgoingRequests(outRes.data.items || []);
    } catch {
      // Ignore background fetch error
    } finally {
      setIsListLoading(false);
    }
  }, [user]);

  useEffect(() => {
    loadRequests();
  }, [loadRequests]);

  // Debounced search for create
  useEffect(() => {
    const query = payerEmail.trim();
    if (query.length < 2) {
      setSearchResults([]);
      return;
    }
    const timer = setTimeout(async () => {
      try {
        const res = await api.users.search(query);
        setSearchResults(res.data || []);
      } catch {
        setSearchResults([]);
      }
    }, 250);
    return () => clearTimeout(timer);
  }, [payerEmail]);

  // Handle create
  const handleCreateRequest = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!payerEmail || !amountBdt || isCreating) return;

    setIsCreating(true);
    try {
      const parts = amountBdt.trim().split('.');
      const whole = BigInt(parts[0] || '0');
      let fracStr = parts[1] || '0';
      if (fracStr.length > 2) fracStr = fracStr.slice(0, 2);
      else if (fracStr.length === 1) fracStr += '0';
      else if (fracStr.length === 0) fracStr = '00';
      const amountPoisha = (whole * 100n + BigInt(fracStr)).toString();

      await api.moneyRequests.create(payerEmail.trim(), amountPoisha, note.trim() || undefined);

      success('Request Sent!', `Money request of ৳${amountBdt} sent to ${payerEmail}`);
      setPayerEmail('');
      setAmountBdt('');
      setNote('');
      setActiveTab('outgoing');
      await loadRequests();
    } catch (err: any) {
      if (err instanceof ApiClientError) {
        toastError('Failed to Create Request', err.message);
      } else {
        toastError('Request Failed', 'An unexpected error occurred.');
      }
    } finally {
      setIsCreating(false);
    }
  };

  // Handle accept with PIN
  const handleAcceptRequest = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!acceptingRequest || pin.length !== 6 || isAccepting) return;

    setIsAccepting(true);
    try {
      const idempotencyKey = crypto.randomUUID();
      await api.moneyRequests.accept(acceptingRequest.id, pin, idempotencyKey);

      success('Request Paid!', `Successfully paid ৳${acceptingRequest.amountDisplay || (Number(acceptingRequest.amountPoisha) / 100).toFixed(2)} to ${acceptingRequest.requesterEmail}`);
      setAcceptingRequest(null);
      setPin('');
      await Promise.all([refreshBalance(), loadRequests()]);
    } catch (err: any) {
      if (err instanceof ApiClientError) {
        toastError('Payment Failed', err.message);
      } else {
        toastError('Payment Failed', 'An unexpected error occurred during payment.');
      }
    } finally {
      setIsAccepting(false);
    }
  };

  // Handle decline
  const handleDeclineRequest = async () => {
    if (!decliningRequest || isDeclining) return;

    setIsDeclining(true);
    try {
      await api.moneyRequests.decline(decliningRequest.id, declineReason.trim() || undefined);
      success('Request Declined', 'The money request was declined.');
      setDecliningRequest(null);
      setDeclineReason('');
      await loadRequests();
    } catch (err: any) {
      if (err instanceof ApiClientError) {
        toastError('Failed to Decline', err.message);
      } else {
        toastError('Error', 'Could not decline the request.');
      }
    } finally {
      setIsDeclining(false);
    }
  };

  // Handle cancel
  const handleCancelRequest = async (requestId: string) => {
    setIsCancellingId(requestId);
    try {
      await api.moneyRequests.cancel(requestId);
      success('Request Cancelled', 'Your outgoing money request has been cancelled.');
      await loadRequests();
    } catch (err: any) {
      if (err instanceof ApiClientError) {
        toastError('Failed to Cancel', err.message);
      } else {
        toastError('Error', 'Could not cancel the request.');
      }
    } finally {
      setIsCancellingId(null);
    }
  };

  const pendingIncomingCount = incomingRequests.filter((r) => r.status === 'PENDING').length;

  return (
    <div className="container" style={{ padding: '2rem 1rem', maxWidth: '44rem', margin: '0 auto' }}>
      <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: '1rem', marginBottom: '1.5rem' }}>
        <div>
          <h1 style={{ fontSize: '1.75rem', fontWeight: 800, letterSpacing: '-0.02em', margin: 0, color: 'var(--foreground)' }}>
            Money Requests
          </h1>
          <p style={{ fontSize: '0.875rem', color: 'var(--muted-foreground)', marginTop: '0.25rem' }}>
            Request funds, review incoming requests, and manage payments
          </p>
        </div>
        <Button variant="outline" size="sm" onClick={loadRequests}>
          <RefreshCwIcon size={14} />
          <span>Refresh</span>
        </Button>
      </div>

      {/* Tabs */}
      <div style={{ marginBottom: '1.5rem' }}>
        <Tabs
          activeTab={activeTab}
          onChange={(tab) => setActiveTab(tab as any)}
          tabs={[
            {
              id: 'incoming',
              label: 'Incoming',
              icon: <ArrowDownLeftIcon size={16} />,
              badge: pendingIncomingCount > 0 ? pendingIncomingCount : undefined,
            },
            {
              id: 'outgoing',
              label: 'Outgoing',
              icon: <SendIcon size={16} />,
              badge: outgoingRequests.length > 0 ? outgoingRequests.length : undefined,
            },
            {
              id: 'create',
              label: 'Create Request',
              icon: <SparklesIcon size={16} />,
            },
          ]}
        />
      </div>

      {/* ─── TAB: INCOMING REQUESTS ─── */}
      {activeTab === 'incoming' && (
        <div>
          {isListLoading ? (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '0.75rem' }}>
              <Skeleton height="5rem" />
              <Skeleton height="5rem" />
            </div>
          ) : incomingRequests.length === 0 ? (
            <Card style={{ textAlign: 'center', padding: '3rem 1rem' }}>
              <ArrowDownLeftIcon size={36} style={{ opacity: 0.4, margin: '0 auto 0.75rem auto' }} />
              <CardTitle style={{ fontSize: '1.125rem' }}>No incoming money requests</CardTitle>
              <CardDescription style={{ marginTop: '0.25rem' }}>
                When other users request demo funds from you, they will appear here for PIN approval.
              </CardDescription>
            </Card>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '0.75rem' }}>
              {incomingRequests.map((req) => {
                const isPending = req.status === 'PENDING';
                const displayAmount = req.amountDisplay || (Number(req.amountPoisha) / 100).toFixed(2);
                const expiryDate = new Date(req.expiresAt).toLocaleDateString('en-US', {
                  month: 'short',
                  day: 'numeric',
                });

                return (
                  <Card key={req.id}>
                    <div
                      style={{
                        padding: '1.25rem',
                        display: 'flex',
                        flexWrap: 'wrap',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        gap: '1rem',
                      }}
                    >
                      <div>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                          <span style={{ fontWeight: 700, fontSize: '1.125rem', color: 'var(--foreground)' }}>
                            {req.requesterEmail || req.requesterName || 'A User'}
                          </span>
                          <Badge
                            variant={
                              req.status === 'ACCEPTED'
                                ? 'success'
                                : req.status === 'DECLINED'
                                ? 'destructive'
                                : req.status === 'CANCELLED' || req.status === 'EXPIRED'
                                ? 'secondary'
                                : 'warning'
                            }
                            size="sm"
                          >
                            {req.status}
                          </Badge>
                        </div>
                        {req.note && (
                          <p style={{ fontSize: '0.875rem', color: 'var(--muted-foreground)', marginTop: '0.25rem' }}>
                            "{req.note}"
                          </p>
                        )}
                        <span style={{ fontSize: '0.75rem', color: 'var(--muted-foreground)', marginTop: '0.375rem', display: 'block' }}>
                          Ref: <code>{req.reference}</code> • Expires: {expiryDate}
                        </span>
                      </div>

                      <div style={{ display: 'flex', alignItems: 'center', gap: '1rem' }}>
                        <div style={{ textAlign: 'right' }}>
                          <span style={{ fontSize: '1.5rem', fontWeight: 800, color: 'var(--foreground)' }}>
                            ৳{displayAmount}
                          </span>
                        </div>

                        {isPending && (
                          <div style={{ display: 'flex', gap: '0.5rem' }}>
                            <Button
                              size="sm"
                              variant="outline"
                              onClick={() => setDecliningRequest(req)}
                              style={{ color: 'var(--destructive)' }}
                            >
                              Decline
                            </Button>
                            <Button
                              size="sm"
                              onClick={() => setAcceptingRequest(req)}
                            >
                              <LockIcon size={14} />
                              <span>Accept</span>
                            </Button>
                          </div>
                        )}
                      </div>
                    </div>
                  </Card>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* ─── TAB: OUTGOING REQUESTS ─── */}
      {activeTab === 'outgoing' && (
        <div>
          {isListLoading ? (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '0.75rem' }}>
              <Skeleton height="5rem" />
              <Skeleton height="5rem" />
            </div>
          ) : outgoingRequests.length === 0 ? (
            <Card style={{ textAlign: 'center', padding: '3rem 1rem' }}>
              <SendIcon size={36} style={{ opacity: 0.4, margin: '0 auto 0.75rem auto' }} />
              <CardTitle style={{ fontSize: '1.125rem' }}>No outgoing money requests</CardTitle>
              <CardDescription style={{ marginTop: '0.25rem' }}>
                You haven't requested money from any user yet.
              </CardDescription>
              <div style={{ marginTop: '1.25rem' }}>
                <Button size="sm" onClick={() => setActiveTab('create')}>
                  Create Request
                </Button>
              </div>
            </Card>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '0.75rem' }}>
              {outgoingRequests.map((req) => {
                const isPending = req.status === 'PENDING';
                const displayAmount = req.amountDisplay || (Number(req.amountPoisha) / 100).toFixed(2);

                return (
                  <Card key={req.id}>
                    <div
                      style={{
                        padding: '1.25rem',
                        display: 'flex',
                        flexWrap: 'wrap',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        gap: '1rem',
                      }}
                    >
                      <div>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                          <span style={{ fontWeight: 700, fontSize: '1.125rem', color: 'var(--foreground)' }}>
                            To: {req.payerEmail || req.payerName || 'User'}
                          </span>
                          <Badge
                            variant={
                              req.status === 'ACCEPTED'
                                ? 'success'
                                : req.status === 'DECLINED'
                                ? 'destructive'
                                : req.status === 'CANCELLED' || req.status === 'EXPIRED'
                                ? 'secondary'
                                : 'warning'
                            }
                            size="sm"
                          >
                            {req.status}
                          </Badge>
                        </div>
                        {req.note && (
                          <p style={{ fontSize: '0.875rem', color: 'var(--muted-foreground)', marginTop: '0.25rem' }}>
                            "{req.note}"
                          </p>
                        )}
                        <span style={{ fontSize: '0.75rem', color: 'var(--muted-foreground)', marginTop: '0.375rem', display: 'block' }}>
                          Ref: <code>{req.reference}</code> • Created: {new Date(req.createdAt).toLocaleDateString()}
                        </span>
                      </div>

                      <div style={{ display: 'flex', alignItems: 'center', gap: '1rem' }}>
                        <span style={{ fontSize: '1.5rem', fontWeight: 800, color: 'var(--foreground)' }}>
                          ৳{displayAmount}
                        </span>
                        {isPending && (
                          <Button
                            size="sm"
                            variant="destructive"
                            isLoading={isCancellingId === req.id}
                            disabled={isCancellingId === req.id}
                            onClick={() => handleCancelRequest(req.id)}
                          >
                            Cancel
                          </Button>
                        )}
                      </div>
                    </div>
                  </Card>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* ─── TAB: CREATE REQUEST ─── */}
      {activeTab === 'create' && (
        <Card>
          <CardHeader>
            <CardTitle>Request Funds</CardTitle>
            <CardDescription>
              Create a pending money request (7-day TTL). No funds move until the payer verifies their PIN.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <form onSubmit={handleCreateRequest} style={{ display: 'flex', flexDirection: 'column', gap: '1.25rem' }}>
              <div style={{ position: 'relative' }}>
                <Input
                  label="Payer Email Address"
                  type="email"
                  placeholder="payer@example.com"
                  value={payerEmail}
                  onChange={(e) => setPayerEmail(e.target.value)}
                  prefixElement={<SearchIcon size={16} />}
                  required
                />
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
                          setPayerEmail(u.email);
                          setSearchResults([]);
                        }}
                        style={{
                          padding: '0.625rem 1rem',
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'space-between',
                          cursor: 'pointer',
                          borderBottom: '1px solid var(--border)',
                        }}
                      >
                        <div>
                          <div style={{ fontWeight: 600, fontSize: '0.875rem' }}>{u.name}</div>
                          <div style={{ fontSize: '0.75rem', color: 'var(--muted-foreground)' }}>{u.email}</div>
                        </div>
                        <Badge variant="outline" size="sm">Select</Badge>
                      </div>
                    ))}
                  </div>
                )}
              </div>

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

              <Input
                label="Note / Purpose (Optional)"
                type="text"
                maxLength={280}
                placeholder="e.g. Shared grocery expense"
                value={note}
                onChange={(e) => setNote(e.target.value)}
                helperText={`${note.length}/280 characters`}
              />

              <Button
                type="submit"
                size="lg"
                isLoading={isCreating}
                disabled={!payerEmail || !amountBdt || isCreating}
                style={{ width: '100%', marginTop: '0.5rem' }}
              >
                <ArrowDownLeftIcon size={18} />
                <span>Send Money Request</span>
              </Button>
            </form>
          </CardContent>
        </Card>
      )}

      {/* Accept Dialog (Requires 6-Digit PIN) */}
      <Dialog
        isOpen={!!acceptingRequest}
        onClose={() => !isAccepting && setAcceptingRequest(null)}
        title="Accept Money Request"
        description="Enter your 6-digit transaction PIN to confirm payment"
      >
        {acceptingRequest && (
          <form onSubmit={handleAcceptRequest} style={{ display: 'flex', flexDirection: 'column', gap: '1.25rem' }}>
            <div
              style={{
                padding: '1.25rem',
                background: 'var(--secondary)',
                borderRadius: 'var(--radius)',
                border: '1px solid var(--border)',
                textAlign: 'center',
              }}
            >
              <span style={{ fontSize: '0.75rem', color: 'var(--muted-foreground)' }}>AMOUNT TO PAY</span>
              <div style={{ fontSize: '2rem', fontWeight: 800, color: 'var(--foreground)', margin: '0.25rem 0' }}>
                ৳{acceptingRequest.amountDisplay || (Number(acceptingRequest.amountPoisha) / 100).toFixed(2)}
              </div>
              <span style={{ fontSize: '0.8125rem', color: 'var(--primary)' }}>
                Pay to: {acceptingRequest.requesterEmail}
              </span>
            </div>

            <Input
              label="Enter 6-Digit PIN"
              type="password"
              inputMode="numeric"
              maxLength={6}
              placeholder="••••••"
              value={pin}
              onChange={(e) => setPin(e.target.value.replace(/\D/g, '').slice(0, 6))}
              prefixElement={<LockIcon size={16} />}
              required
              autoFocus
            />

            <div style={{ display: 'flex', gap: '0.75rem', marginTop: '0.5rem' }}>
              <Button
                type="button"
                variant="outline"
                onClick={() => setAcceptingRequest(null)}
                disabled={isAccepting}
                style={{ flex: 1 }}
              >
                Cancel
              </Button>
              <Button
                type="submit"
                isLoading={isAccepting}
                disabled={pin.length !== 6 || isAccepting}
                style={{ flex: 2 }}
              >
                <CheckCircleIcon size={18} />
                <span>Confirm Payment</span>
              </Button>
            </div>
          </form>
        )}
      </Dialog>

      {/* Decline Confirmation Dialog */}
      <Dialog
        isOpen={!!decliningRequest}
        onClose={() => !isDeclining && setDecliningRequest(null)}
        title="Decline Money Request"
        description="Are you sure you want to decline this request?"
      >
        {decliningRequest && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '1.25rem' }}>
            <p style={{ fontSize: '0.875rem', color: 'var(--foreground)' }}>
              You are declining a request for <strong>৳{decliningRequest.amountDisplay || (Number(decliningRequest.amountPoisha) / 100).toFixed(2)}</strong> from <strong>{decliningRequest.requesterEmail}</strong>.
            </p>

            <Input
              label="Reason (Optional)"
              type="text"
              placeholder="e.g. Already paid via other means"
              value={declineReason}
              onChange={(e) => setDeclineReason(e.target.value)}
            />

            <div style={{ display: 'flex', gap: '0.75rem' }}>
              <Button
                variant="outline"
                onClick={() => setDecliningRequest(null)}
                disabled={isDeclining}
                style={{ flex: 1 }}
              >
                Cancel
              </Button>
              <Button
                variant="destructive"
                isLoading={isDeclining}
                disabled={isDeclining}
                onClick={handleDeclineRequest}
                style={{ flex: 1 }}
              >
                Decline Request
              </Button>
            </div>
          </div>
        )}
      </Dialog>
    </div>
  );
}
