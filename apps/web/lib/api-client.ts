/**
 * Real Backend API Client for Demo Digital Wallet.
 * Communicates with the Express API (http://localhost:4000/api/v1) with cookie credentials.
 */

export const API_BASE_URL =
  process.env.NEXT_PUBLIC_API_URL || 'http://localhost:4000/api/v1';

export class ApiClientError extends Error {
  public code: string;
  public fieldErrors?: Record<string, string>;
  public requestId?: string;
  public status: number;

  constructor(message: string, status: number, code = 'ERROR', fieldErrors?: Record<string, string>, requestId?: string) {
    super(message);
    this.name = 'ApiClientError';
    this.status = status;
    this.code = code;
    this.fieldErrors = fieldErrors;
    this.requestId = requestId;
  }
}

export interface RequestOptions extends RequestInit {
  idempotencyKey?: string;
  params?: Record<string, string | number | boolean | undefined | null>;
}

async function request<T>(path: string, options: RequestOptions = {}): Promise<{ data: T; meta?: { requestId?: string } }> {
  const { idempotencyKey, params, headers = {}, ...rest } = options;

  let url = `${API_BASE_URL}${path}`;
  if (params) {
    const searchParams = new URLSearchParams();
    for (const [key, value] of Object.entries(params)) {
      if (value !== undefined && value !== null && value !== '') {
        searchParams.append(key, String(value));
      }
    }
    const qs = searchParams.toString();
    if (qs) {
      url += `?${qs}`;
    }
  }

  const reqHeaders = new Headers(headers);
  if (!reqHeaders.has('Content-Type') && !(rest.body instanceof FormData)) {
    reqHeaders.set('Content-Type', 'application/json');
  }
  if (idempotencyKey) {
    reqHeaders.set('Idempotency-Key', idempotencyKey);
  }

  const response = await fetch(url, {
    ...rest,
    headers: reqHeaders,
    credentials: 'include',
  });

  const contentType = response.headers.get('content-type');
  const isJson = contentType && contentType.includes('application/json');

  if (response.status === 204) {
    return { data: {} as T };
  }

  let body: any = null;
  if (isJson) {
    try {
      body = await response.json();
    } catch {
      body = null;
    }
  } else {
    const text = await response.text();
    if (!response.ok) {
      throw new ApiClientError(text || `HTTP ${response.status}`, response.status);
    }
    return { data: text as unknown as T };
  }

  if (!response.ok) {
    const errorObj = body?.error || {};
    const message = errorObj.message || body?.message || `Request failed with status ${response.status}`;
    const code = errorObj.code || 'UNKNOWN_ERROR';
    const fieldErrors = errorObj.fieldErrors;
    const requestId = body?.meta?.requestId;

    throw new ApiClientError(message, response.status, code, fieldErrors, requestId);
  }

  return {
    data: body?.data !== undefined ? body.data : body,
    meta: body?.meta,
  };
}

// ─── API Methods ─────────────────────────────────────────────────────────────

export interface UserProfile {
  id: string;
  name: string;
  email: string;
  avatarUrl: string | null;
  status: 'PENDING_PIN' | 'ACTIVE' | 'SUSPENDED' | 'CLOSED';
  pinConfigured: boolean;
  createdAt: string;
}

export interface WalletBalance {
  walletId: string;
  availableBalancePoisha: string;
  availableBalanceDisplay: string;
  currency: string;
  ledgerAccountId: string;
  version: string;
  updatedAt: string;
}

export interface TransferResult {
  transactionId: string;
  reference: string;
  status: string;
  direction: 'OUTGOING' | 'INCOMING';
  amountPoisha: string;
  currency: string;
  note: string | null;
  senderBalancePoisha: string;
  recipientBalancePoisha?: string;
  createdAt: string;
}

export interface TransactionSummary {
  id: string;
  reference: string;
  type: string;
  status: string;
  direction: 'INCOMING' | 'OUTGOING';
  amountPoisha: string;
  amountDisplay?: string;
  currency: string;
  counterpartyEmail?: string;
  counterpartyName?: string;
  senderEmail?: string;
  recipientEmail?: string;
  note: string | null;
  postedAt: string;
  createdAt: string;
  ledgerEntries?: Array<{
    id: string;
    accountCode: string;
    side: 'DEBIT' | 'CREDIT';
    amountPoisha: string;
    currency: string;
  }>;
}

export interface MoneyRequestSummary {
  id: string;
  reference: string;
  direction: 'INCOMING' | 'OUTGOING';
  amountPoisha: string;
  amountDisplay?: string;
  currency: string;
  note: string | null;
  status: 'PENDING' | 'ACCEPTED' | 'DECLINED' | 'CANCELLED' | 'EXPIRED';
  expiresAt: string;
  resolvedAt: string | null;
  createdAt: string;
  requesterEmail?: string;
  requesterName?: string;
  payerEmail?: string;
  payerName?: string;
}

export interface NotificationItem {
  notificationId: string;
  type: string;
  title: string;
  body: string;
  readAt: string | null;
  createdAt: string;
  entityType?: string;
  entityId?: string;
}

export const api = {
  // Auth
  auth: {
    getGoogleStartUrl: () => `${API_BASE_URL}/auth/google/start`,
    devLogin: (email: string, name?: string) =>
      request<{
        user: UserProfile;
        isNewUser: boolean;
        sessionType: string;
        accessToken: string;
        redirectTo: string;
      }>('/auth/dev-login', {
        method: 'POST',
        body: JSON.stringify({ email, name }),
      }),
    refresh: () => request<{ accessToken: string; sessionType: string }>('/auth/refresh', { method: 'POST' }),
    logout: () => request<void>('/auth/logout', { method: 'POST' }),
  },

  // Me
  me: {
    get: () => request<UserProfile>('/me', { method: 'GET' }),
    update: (name: string) => request<UserProfile>('/me', { method: 'PATCH', body: JSON.stringify({ name }) }),
  },

  // Security & PIN
  security: {
    setupPin: (pin: string, confirmPin: string, idempotencyKey: string) =>
      request<{ initialFundingReference: string; balancePoisha: string; currency: string }>(
        '/security/pin/setup',
        {
          method: 'POST',
          body: JSON.stringify({ pin, confirmPin }),
          idempotencyKey,
        },
      ),
    changePin: (currentPin: string, newPin: string, confirmPin?: string) =>
      request<{ changedAt: string }>('/security/pin/change', {
        method: 'POST',
        body: JSON.stringify({ currentPin, newPin, confirmPin: confirmPin || newPin }),
      }),
    startPinReset: (email: string) =>
      request<{ status: string; resetToken?: string }>('/security/pin/reset/start', {
        method: 'POST',
        body: JSON.stringify({ email }),
      }),
    completePinReset: (resetToken: string, newPin: string, confirmPin?: string) =>
      request<{ status: string }>('/security/pin/reset/complete', {
        method: 'POST',
        body: JSON.stringify({ resetToken, newPin, confirmPin: confirmPin || newPin }),
      }),
  },

  // Wallet
  wallet: {
    getBalance: () => request<WalletBalance>('/wallet/balance', { method: 'GET' }),
  },

  // User search
  users: {
    search: (email: string) =>
      request<Array<{ id: string; name: string; email: string; avatarUrl: string | null }>>(
        '/users/search',
        { method: 'GET', params: { email } },
      ),
  },

  // Transfers
  transfers: {
    send: (recipientEmail: string, amountPoisha: string, note?: string, idempotencyKey?: string) =>
      request<TransferResult>('/transfers', {
        method: 'POST',
        body: JSON.stringify({
          recipientEmail,
          amount: amountPoisha,
          note: note || undefined,
        }),
        idempotencyKey: idempotencyKey || crypto.randomUUID(),
      }),
  },

  // Transactions
  transactions: {
    list: (params: {
      cursor?: string;
      limit?: number;
      direction?: string;
      type?: string;
      from?: string;
      to?: string;
      search?: string;
      minAmountPoisha?: string;
      maxAmountPoisha?: string;
      sort?: 'newest' | 'oldest';
    } = {}) =>
      request<{
        items: TransactionSummary[];
        pageInfo: { nextCursor: string | null; hasMore: boolean; total?: number };
      }>('/transactions', { method: 'GET', params }),

    getById: (transactionId: string) =>
      request<TransactionSummary>(`/transactions/${transactionId}`, { method: 'GET' }),
  },

  // Money Requests
  moneyRequests: {
    create: (recipientEmail: string, amountPoisha: string, note?: string) =>
      request<MoneyRequestSummary>('/money-requests', {
        method: 'POST',
        body: JSON.stringify({
          recipientEmail,
          amount: amountPoisha,
          note: note || undefined,
        }),
      }),

    list: (params: {
      box?: 'incoming' | 'outgoing';
      direction?: 'SENT' | 'RECEIVED';
      status?: string;
      cursor?: string;
      limit?: number;
    } = {}) =>
      request<{
        items: MoneyRequestSummary[];
        pageInfo: { nextCursor: string | null; hasMore: boolean };
      }>('/money-requests', { method: 'GET', params }),

    getById: (requestId: string) =>
      request<MoneyRequestSummary>(`/money-requests/${requestId}`, { method: 'GET' }),

    accept: (requestId: string, pin: string, idempotencyKey?: string) =>
      request<{ transaction: any; resultingBalancePoisha: string }>(
        `/money-requests/${requestId}/accept`,
        {
          method: 'POST',
          body: JSON.stringify({ pin }),
          idempotencyKey: idempotencyKey || crypto.randomUUID(),
        },
      ),

    decline: (requestId: string, reason?: string) =>
      request<MoneyRequestSummary>(`/money-requests/${requestId}/decline`, {
        method: 'POST',
        body: JSON.stringify({ reason }),
      }),

    cancel: (requestId: string) =>
      request<MoneyRequestSummary>(`/money-requests/${requestId}/cancel`, {
        method: 'POST',
      }),
  },

  // Notifications
  notifications: {
    list: (params: { cursor?: string; limit?: number } = {}) =>
      request<{
        items: NotificationItem[];
        unreadCount: number;
        pageInfo: { nextCursor: string | null; hasMore: boolean };
      }>('/notifications', { method: 'GET', params }),

    getUnreadCount: () =>
      request<{ unreadCount: number }>('/notifications/unread-count', { method: 'GET' }),

    markAsRead: (notificationId: string) =>
      request<NotificationItem>(`/notifications/${notificationId}/read`, { method: 'PATCH' }),

    markAllAsRead: () =>
      request<{ updatedCount: number; unreadCount: number }>('/notifications/read-all', {
        method: 'POST',
      }),
  },

  // Operations & Health
  ops: {
    getLiveHealth: () => request<{ status: string; timestamp: string }>('/ops/health/live', { method: 'GET' }),
    getReadyHealth: () =>
      request<{
        status: string;
        checks: Record<string, string | number>;
        meta: { timestamp: string };
      }>('/ops/health/ready', { method: 'GET' }),
    getMetrics: () => request<any>('/ops/metrics', { method: 'GET', headers: { Accept: 'application/json' } }),
  },
};
