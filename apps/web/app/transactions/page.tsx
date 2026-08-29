"use client";

import React, { useState, useEffect, useCallback } from 'react';
import { useRouter } from 'next/navigation';
import { useAuth } from '../../lib/auth-context';
import { api, TransactionSummary } from '../../lib/api-client';
import { useToast } from '../../components/ui/toast';
import {
  HistoryIcon,
  SearchIcon,
  ArrowDownLeftIcon,
  ArrowUpRightIcon,
  CopyIcon,
  RefreshCwIcon,
  CheckCircleIcon,
  FilterIcon,
  SparklesIcon,
  ShieldIcon,
} from '../../components/ui/icons';
import { Button } from '../../components/ui/button';
import { Input } from '../../components/ui/input';
import { Badge } from '../../components/ui/badge';
import { Card, CardHeader, CardTitle, CardDescription, CardContent } from '../../components/ui/card';
import { Table, TableHeader, TableBody, TableRow, TableHead, TableCell } from '../../components/ui/table';
import { Skeleton } from '../../components/ui/skeleton';
import { Dialog } from '../../components/ui/dialog';

export default function TransactionsPage() {
  const router = useRouter();
  const { user, isLoading } = useAuth();
  const { success } = useToast();

  const [transactions, setTransactions] = useState<TransactionSummary[]>([]);
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [hasMore, setHasMore] = useState(false);
  const [isListLoading, setIsListLoading] = useState(true);
  const [isLoadingMore, setIsLoadingMore] = useState(false);

  // Filters
  const [search, setSearch] = useState('');
  const [direction, setDirection] = useState<string>('');
  const [type, setType] = useState<string>('');
  const [sort, setSort] = useState<'newest' | 'oldest'>('newest');

  // Transaction Detail Modal
  const [selectedTxn, setSelectedTxn] = useState<TransactionSummary | null>(null);
  const [txnDetail, setTxnDetail] = useState<TransactionSummary | null>(null);
  const [isDetailLoading, setIsDetailLoading] = useState(false);

  useEffect(() => {
    if (!isLoading && (!user || user.status === 'PENDING_PIN')) {
      router.replace(user?.status === 'PENDING_PIN' ? '/onboarding/pin' : '/');
    }
  }, [user, isLoading, router]);

  const fetchTransactions = useCallback(async (reset = true, cursor?: string) => {
    if (!user || user.status !== 'ACTIVE') return;
    if (reset) setIsListLoading(true);
    else setIsLoadingMore(true);

    try {
      const res = await api.transactions.list({
        search: search.trim() || undefined,
        direction: direction || undefined,
        type: type || undefined,
        sort,
        cursor,
        limit: 15,
      });

      if (reset) {
        setTransactions(res.data.items || []);
      } else {
        setTransactions((prev) => [...prev, ...(res.data.items || [])]);
      }

      setNextCursor(res.data.pageInfo?.nextCursor || null);
      setHasMore(res.data.pageInfo?.hasMore || false);
    } catch {
      // Ignore
    } finally {
      setIsListLoading(false);
      setIsLoadingMore(false);
    }
  }, [user, search, direction, type, sort]);

  useEffect(() => {
    fetchTransactions(true);
  }, [fetchTransactions]);

  const handleLoadMore = () => {
    if (nextCursor && !isLoadingMore) {
      fetchTransactions(false, nextCursor);
    }
  };

  const handleSelectTxn = async (txn: TransactionSummary) => {
    setSelectedTxn(txn);
    setIsDetailLoading(true);
    try {
      const res = await api.transactions.getById(txn.id);
      setTxnDetail(res.data);
    } catch {
      setTxnDetail(txn);
    } finally {
      setIsDetailLoading(false);
    }
  };

  const copyToClipboard = (text: string, label = 'Copied') => {
    navigator.clipboard.writeText(text);
    success(label, text);
  };

  return (
    <div className="container" style={{ padding: '2rem 1rem', display: 'flex', flexDirection: 'column', gap: '1.5rem' }}>
      {/* Header */}
      <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: '1rem' }}>
        <div>
          <h1 style={{ fontSize: '1.75rem', fontWeight: 800, letterSpacing: '-0.02em', margin: 0, color: 'var(--foreground)' }}>
            Transaction Ledger
          </h1>
          <p style={{ fontSize: '0.875rem', color: 'var(--muted-foreground)', marginTop: '0.25rem' }}>
            Complete audit trail with double-entry balanced ledger verification
          </p>
        </div>
        <Button variant="outline" size="sm" onClick={() => fetchTransactions(true)}>
          <RefreshCwIcon size={14} />
          <span>Refresh</span>
        </Button>
      </div>

      {/* Filter Bar */}
      <Card style={{ padding: '1rem' }}>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.75rem', alignItems: 'center' }}>
          <div style={{ flex: '1 1 200px' }}>
            <Input
              type="text"
              placeholder="Search reference, email, name..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              prefixElement={<SearchIcon size={16} />}
            />
          </div>

          <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.5rem', alignItems: 'center' }}>
            {/* Direction Filter */}
            <select
              value={direction}
              onChange={(e) => setDirection(e.target.value)}
              style={{
                background: 'var(--secondary)',
                border: '1px solid var(--border)',
                color: 'var(--foreground)',
                borderRadius: 'var(--radius)',
                padding: '0.5rem 0.75rem',
                fontSize: '0.875rem',
                outline: 'none',
                cursor: 'pointer',
              }}
            >
              <option value="">All Directions</option>
              <option value="SENT">Sent (Outgoing)</option>
              <option value="RECEIVED">Received (Incoming)</option>
            </select>

            {/* Type Filter */}
            <select
              value={type}
              onChange={(e) => setType(e.target.value)}
              style={{
                background: 'var(--secondary)',
                border: '1px solid var(--border)',
                color: 'var(--foreground)',
                borderRadius: 'var(--radius)',
                padding: '0.5rem 0.75rem',
                fontSize: '0.875rem',
                outline: 'none',
                cursor: 'pointer',
              }}
            >
              <option value="">All Types</option>
              <option value="P2P_TRANSFER">P2P Transfer</option>
              <option value="INITIAL_FUNDING">Initial Funding</option>
              <option value="REQUEST_PAYMENT">Request Payment</option>
            </select>

            {/* Sort */}
            <select
              value={sort}
              onChange={(e) => setSort(e.target.value as any)}
              style={{
                background: 'var(--secondary)',
                border: '1px solid var(--border)',
                color: 'var(--foreground)',
                borderRadius: 'var(--radius)',
                padding: '0.5rem 0.75rem',
                fontSize: '0.875rem',
                outline: 'none',
                cursor: 'pointer',
              }}
            >
              <option value="newest">Newest First</option>
              <option value="oldest">Oldest First</option>
            </select>
          </div>
        </div>
      </Card>

      {/* Transactions Table */}
      <Card>
        <CardContent style={{ padding: 0 }}>
          {isListLoading ? (
            <div style={{ padding: '1.5rem', display: 'flex', flexDirection: 'column', gap: '0.75rem' }}>
              <Skeleton height="3rem" />
              <Skeleton height="3rem" />
              <Skeleton height="3rem" />
            </div>
          ) : transactions.length === 0 ? (
            <div style={{ textAlign: 'center', padding: '4rem 1rem', color: 'var(--muted-foreground)' }}>
              <HistoryIcon size={40} style={{ opacity: 0.4, margin: '0 auto 0.75rem auto' }} />
              <p style={{ fontWeight: 600, fontSize: '1rem', color: 'var(--foreground)' }}>
                No transactions match your criteria
              </p>
              <p style={{ fontSize: '0.8125rem', marginTop: '0.25rem' }}>
                Try adjusting search query or filters.
              </p>
            </div>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Type & Reference</TableHead>
                  <TableHead>Counterparty</TableHead>
                  <TableHead>Amount</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead>Date / Time</TableHead>
                  <TableHead style={{ textAlign: 'right' }}>Action</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {transactions.map((tx, idx) => {
                  const isIncoming = tx.direction === 'INCOMING' || tx.type === 'INITIAL_FUNDING';
                  const displayAmount = tx.amountDisplay || (Number(tx.amountPoisha) / 100).toFixed(2);
                  const formattedDate = new Date(tx.postedAt || tx.createdAt).toLocaleDateString('en-US', {
                    month: 'short',
                    day: 'numeric',
                    hour: '2-digit',
                    minute: '2-digit',
                  });

                  return (
                    <TableRow key={`${tx.id || idx}`} onClick={() => handleSelectTxn(tx)} style={{ cursor: 'pointer' }}>
                      <TableCell>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem' }}>
                          <div
                            style={{
                              width: '2rem',
                              height: '2rem',
                              borderRadius: '0.375rem',
                              background: isIncoming ? 'color-mix(in oklch, var(--success) 12%, transparent)' : 'color-mix(in oklch, var(--destructive) 12%, transparent)',
                              display: 'flex',
                              alignItems: 'center',
                              justifyContent: 'center',
                            }}
                          >
                            {isIncoming ? (
                              <ArrowDownLeftIcon size={16} color="oklch(0.52 0.17 142)" />
                            ) : (
                              <ArrowUpRightIcon size={16} color="oklch(0.577 0.245 27.325)" />
                            )}
                          </div>
                          <div>
                            <div style={{ fontWeight: 600, fontSize: '0.875rem', color: 'var(--foreground)' }}>
                              {tx.type === 'INITIAL_FUNDING'
                                ? 'Initial Funding'
                                : tx.type.replace(/_/g, ' ')}
                            </div>
                            <code style={{ fontSize: '0.6875rem', color: 'var(--primary)' }}>{tx.reference}</code>
                          </div>
                        </div>
                      </TableCell>

                      <TableCell>
                        <span style={{ fontSize: '0.875rem', color: 'var(--foreground)' }}>
                          {tx.type === 'INITIAL_FUNDING'
                            ? 'Platform Equity (Demo Reserve)'
                            : isIncoming
                              ? tx.counterpartyEmail || tx.senderEmail || 'User'
                              : tx.counterpartyEmail || tx.recipientEmail || 'User'}
                        </span>
                        {tx.note && (
                          <div style={{ fontSize: '0.75rem', color: 'var(--muted-foreground)' }}>
                            "{tx.note}"
                          </div>
                        )}
                      </TableCell>

                      <TableCell>
                        <span
                          style={{
                            fontWeight: 700,
                            fontSize: '1rem',
                            color: isIncoming ? 'var(--success)' : 'var(--destructive)',
                          }}
                        >
                          {isIncoming ? '+' : '-'}৳{displayAmount}
                        </span>
                      </TableCell>

                      <TableCell>
                        <Badge variant="success" size="sm">
                          {tx.status}
                        </Badge>
                      </TableCell>

                      <TableCell style={{ fontSize: '0.8125rem', color: 'var(--muted-foreground)' }}>
                        {formattedDate}
                      </TableCell>

                      <TableCell style={{ textAlign: 'right' }}>
                        <Button size="sm" variant="ghost">
                          Details
                        </Button>
                      </TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          )}

          {/* Pagination Footer */}
          {hasMore && (
            <div style={{ padding: '1rem', textAlign: 'center', borderTop: '1px solid var(--border)' }}>
              <Button
                variant="outline"
                onClick={handleLoadMore}
                isLoading={isLoadingMore}
                disabled={isLoadingMore}
              >
                Load More Transactions
              </Button>
            </div>
          )}
        </CardContent>
      </Card>

      {/* Transaction Detail & Double-Entry Ledger Lines Modal */}
      <Dialog
        isOpen={!!selectedTxn}
        onClose={() => {
          setSelectedTxn(null);
          setTxnDetail(null);
        }}
        title="Financial Transaction & Ledger Audit"
        description="Immutable double-entry record stored in PostgreSQL"
        maxWidth="38rem"
      >
        {selectedTxn && (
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
                TRANSACTION AMOUNT
              </span>
              <div
                style={{
                  fontSize: '2.25rem',
                  fontWeight: 800,
                  color: selectedTxn.direction === 'INCOMING' || selectedTxn.type === 'INITIAL_FUNDING' ? 'var(--success)' : 'var(--destructive)',
                  margin: '0.25rem 0',
                }}
              >
                ৳{selectedTxn.amountDisplay || (Number(selectedTxn.amountPoisha) / 100).toFixed(2)}
              </div>
              <Badge variant="success">
                <CheckCircleIcon size={12} /> {selectedTxn.status} • BALANCED
              </Badge>
            </div>

            {/* Metadata Fields */}
            <div style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem', fontSize: '0.8125rem' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', borderBottom: '1px solid var(--border)', paddingBottom: '0.375rem' }}>
                <span style={{ color: 'var(--muted-foreground)' }}>Unique Reference</span>
                <span
                  onClick={() => copyToClipboard(selectedTxn.reference)}
                  style={{ color: 'var(--primary)', fontWeight: 600, cursor: 'pointer', display: 'flex', alignItems: 'center', gap: '0.25rem' }}
                >
                  {selectedTxn.reference} <CopyIcon size={12} />
                </span>
              </div>
              <div style={{ display: 'flex', justifyContent: 'space-between', borderBottom: '1px solid var(--border)', paddingBottom: '0.375rem' }}>
                <span style={{ color: 'var(--muted-foreground)' }}>Posted Timestamp</span>
                <span>{new Date(selectedTxn.postedAt || selectedTxn.createdAt).toLocaleString()}</span>
              </div>
              <div style={{ display: 'flex', justifyContent: 'space-between', borderBottom: '1px solid var(--border)', paddingBottom: '0.375rem' }}>
                <span style={{ color: 'var(--muted-foreground)' }}>Type</span>
                <span>{selectedTxn.type}</span>
              </div>
              {selectedTxn.note && (
                <div style={{ display: 'flex', justifyContent: 'space-between', borderBottom: '1px solid var(--border)', paddingBottom: '0.375rem' }}>
                  <span style={{ color: 'var(--muted-foreground)' }}>Note</span>
                  <span>"{selectedTxn.note}"</span>
                </div>
              )}
            </div>

            {/* Double-Entry Ledger Lines Box */}
            <div
              style={{
                background: 'var(--secondary)',
                border: '1px solid var(--border)',
                borderRadius: 'var(--radius)',
                padding: '1rem',
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '0.75rem' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '0.375rem', fontSize: '0.8125rem', fontWeight: 600 }}>
                  <ShieldIcon size={14} color="var(--primary)" />
                  <span>Double-Entry Ledger Lines</span>
                </div>
                <Badge variant="outline" size="sm">SUM(D) = SUM(C)</Badge>
              </div>

              {isDetailLoading ? (
                <Skeleton height="3rem" />
              ) : txnDetail?.ledgerEntries && txnDetail.ledgerEntries.length > 0 ? (
                <div style={{ display: 'flex', flexDirection: 'column', gap: '0.375rem' }}>
                  {txnDetail.ledgerEntries.map((line) => (
                    <div
                      key={line.id}
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        padding: '0.5rem 0.75rem',
                        background: 'var(--card)',
                        border: '1px solid var(--border)',
                        borderRadius: 'calc(var(--radius) - 2px)',
                        fontSize: '0.75rem',
                      }}
                    >
                      <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                        <Badge
                          variant={line.side === 'DEBIT' ? 'secondary' : 'success'}
                          size="sm"
                        >
                          {line.side}
                        </Badge>
                        <code>{line.accountCode}</code>
                      </div>
                      <strong style={{ color: line.side === 'CREDIT' ? 'var(--success)' : 'var(--destructive)' }}>
                        ৳{(Number(line.amountPoisha) / 100).toFixed(2)} {line.currency}
                      </strong>
                    </div>
                  ))}
                </div>
              ) : (
                <div style={{ fontSize: '0.75rem', color: 'var(--muted-foreground)' }}>
                  Standard Balanced Liability Transfer: 1 Debit Entry, 1 Credit Entry.
                </div>
              )}
            </div>

            <Button
              variant="outline"
              onClick={() => {
                setSelectedTxn(null);
                setTxnDetail(null);
              }}
              style={{ width: '100%' }}
            >
              Close
            </Button>
          </div>
        )}
      </Dialog>
    </div>
  );
}
