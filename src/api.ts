import type {
  AiDecisionExplanation,
  AuditLogEntry,
  AuthStatus,
  AuthUser,
  DashboardSnapshot,
  UserRole,
} from './types';

let memoryAuthToken: string | null = null;
let unauthorizedHandler: (() => void) | null = null;

export function setApiAuthToken(token: string | null): void {
  memoryAuthToken = token;
}

export function setOnUnauthorized(handler: (() => void) | null): void {
  unauthorizedHandler = handler;
}

async function requestJson<T>(url: string, options?: RequestInit): Promise<T> {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
  };
  if (memoryAuthToken) {
    headers.Authorization = `Bearer ${memoryAuthToken}`;
  }

  const response = await fetch(url, {
    ...options,
    headers: {
      ...headers,
      ...(options?.headers as Record<string, string> | undefined),
    },
  });

  const payload = await response.json();
  if (!response.ok) {
    if (response.status === 401 && memoryAuthToken && unauthorizedHandler) {
      unauthorizedHandler();
    }
    throw new Error(payload?.error || `Request failed (${response.status})`);
  }
  return payload as T;
}

export const medSupplyApi = {
  getAuthStatus: () => requestJson<AuthStatus>('/api/auth/status'),

  setupAdmin: (data: { name: string; email: string; password: string; passcode?: string }) =>
    requestJson<{ token: string; user: AuthUser }>('/api/auth/setup-admin', {
      method: 'POST',
      body: JSON.stringify(data),
    }),

  register: (data: { name: string; email: string; password: string }) =>
    requestJson<{ token: string; user: AuthUser }>('/api/auth/register', {
      method: 'POST',
      body: JSON.stringify(data),
    }),

  login: (data: { email: string; password: string }) =>
    requestJson<{ token: string; user: AuthUser }>('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify(data),
    }),

  logout: () =>
    requestJson<{ ok: boolean }>('/api/auth/logout', {
      method: 'POST',
    }),

  listUsers: () => requestJson<{ users: AuthUser[] }>('/api/users'),

  createUser: (data: { name: string; email: string; password: string; role: UserRole }) =>
    requestJson<{ user: AuthUser; users: AuthUser[] }>('/api/users', {
      method: 'POST',
      body: JSON.stringify(data),
    }),

  updateUserRole: (userId: string, role: UserRole) =>
    requestJson<{ user: AuthUser; users: AuthUser[] }>(`/api/users/${encodeURIComponent(userId)}/role`, {
      method: 'PATCH',
      body: JSON.stringify({ role }),
    }),

  getAuditLogs: () => requestJson<{ logs: AuditLogEntry[] }>('/api/audit-logs'),

  getDashboard: () => requestJson<DashboardSnapshot>('/api/dashboard'),

  addFacility: (data: {
    name: string;
    code: string;
    facilityType: string;
    region: string;
    coldChainCertified: boolean;
    defaultTransitDays: number;
  }) =>
    requestJson<DashboardSnapshot>('/api/facilities', {
      method: 'POST',
      body: JSON.stringify(data),
    }),

  addBatch: (data: {
    facilityId: string;
    medicineId: string;
    lotCode: string;
    quantity: number;
    dailyConsumptionRate: number;
    expiresInDays: number;
  }) =>
    requestJson<DashboardSnapshot>('/api/batches', {
      method: 'POST',
      body: JSON.stringify(data),
    }),

  recordUsage: (data: { facilityId: string; medicineId: string; unitsUsed: number }) =>
    requestJson<DashboardSnapshot>('/api/consumption', {
      method: 'POST',
      body: JSON.stringify(data),
    }),

  transferAction: (transferId: string, action: 'approve' | 'dispatch' | 'complete' | 'reject') =>
    requestJson<DashboardSnapshot>(`/api/transfers/${encodeURIComponent(transferId)}/action`, {
      method: 'POST',
      body: JSON.stringify({ action }),
    }),

  createOrder: (data: { facilityId: string; medicineId: string; quantity: number }) =>
    requestJson<DashboardSnapshot>('/api/orders', {
      method: 'POST',
      body: JSON.stringify(data),
    }),

  orderAction: (orderId: string, action: 'order' | 'receive') =>
    requestJson<DashboardSnapshot>(`/api/orders/${encodeURIComponent(orderId)}/action`, {
      method: 'POST',
      body: JSON.stringify({ action }),
    }),

  simulate: (body: { days?: number; reset?: boolean }) =>
    requestJson<DashboardSnapshot>('/api/simulate', {
      method: 'POST',
      body: JSON.stringify(body),
    }),

  explainDecision: (focus: {
    medicineId?: string;
    facilityId?: string;
    transferId?: string;
    question?: string;
  }) =>
    requestJson<AiDecisionExplanation>('/api/ai/explain', {
      method: 'POST',
      body: JSON.stringify(focus),
    }),

  askIntelligence: (question: string) =>
    requestJson<{ answer: string }>('/api/ai/ask', {
      method: 'POST',
      body: JSON.stringify({ question }),
    }),
};
