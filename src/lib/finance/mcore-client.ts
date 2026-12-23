export interface McoreClientOptions {
  daemonUrl?: string;
  fetchImpl?: typeof fetch;
  timeoutMs?: number;
}

export interface McoreCostCenterSnapshot {
  costCenter: string;
  dailySpendEUR: number;
  monthlySpendEUR: number;
  dailyCapEUR: number;
  monthlyCapEUR: number;
  savedEUR: number;
  tripped: boolean;
  tripReason?: string;
}

export interface McoreCostCentersResponse {
  costCenters: McoreCostCenterSnapshot[];
  defaultDailyCapEUR: number;
  defaultMonthlyCapEUR: number;
  enforcementMode: string;
}

export interface McoreVendorInvoice {
  id: string;
  vendor?: string;
  costCenter?: string;
  periodYYYYMM?: string;
  amountEUR: number;
  recordedAtUTC?: string;
  note?: string;
}

export interface McoreInvoicesResponse {
  invoices: McoreVendorInvoice[];
}

export interface McoreArbitrageSummary {
  periodYYYYMM: string;
  totalDailySpendEUR: number;
  totalMonthlySpendEUR: number;
  totalSavedEUR: number;
  totalInvoicedEUR: number;
  trippedCostCenters: number;
  costCenters: McoreCostCenterSnapshot[];
}

export interface McoreClosePack {
  period: string;
  generatedAtUTC: string;
  costCenters: McoreCostCenterSnapshot[];
  invoices: McoreVendorInvoice[];
  totalDailySpendEUR: number;
  totalMonthlySpendEUR: number;
  totalSavedEUR: number;
  totalInvoicedEUR: number;
  sha256Digest: string;
  hmacSignature: string;
}

export interface McoreModelEntry {
  id: string;
  object?: string;
  owned_by?: string;
}

export interface McoreModelsResponse {
  object: string;
  data: McoreModelEntry[];
}

export interface McoreBudgetUpdatePayload {
  costCenter: string;
  dailyCapEUR: number;
  monthlyCapEUR?: number;
}

export interface McoreBudgetUpdateResponse {
  status: string;
  costCenters: McoreCostCenterSnapshot[];
}

export function resolveDaemonUrl(opts?: McoreClientOptions): string {
  return (opts?.daemonUrl || process.env.MASTRION_DAEMON_URL || 'http://127.0.0.1:8085').replace(
    /\/+$/,
    '',
  );
}

async function requestJson<T>(
  path: string,
  init: RequestInit,
  opts?: McoreClientOptions,
): Promise<T> {
  const fetchImpl = opts?.fetchImpl || globalThis.fetch;
  const timeoutMs = opts?.timeoutMs ?? 2000;
  const url = `${resolveDaemonUrl(opts)}${path}`;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const res = await fetchImpl(url, {
      ...init,
      cache: 'no-store',
      signal: controller.signal,
    });
    if (!res.ok) {
      let detail = '';
      try {
        detail = await res.text();
      } catch {
        detail = '';
      }
      throw new Error(
        `mastriond ${init.method || 'GET'} ${path} failed with HTTP ${res.status}${detail ? `: ${detail.slice(0, 200)}` : ''}`,
      );
    }
    return (await res.json()) as T;
  } finally {
    clearTimeout(timer);
  }
}

export async function fetchMcoreCostCenters(
  opts?: McoreClientOptions,
): Promise<McoreCostCentersResponse> {
  return requestJson<McoreCostCentersResponse>(
    '/api/v1/finops/cost-centers',
    { method: 'GET' },
    opts,
  );
}

export async function fetchMcoreInvoices(
  opts?: McoreClientOptions,
): Promise<McoreInvoicesResponse> {
  return requestJson<McoreInvoicesResponse>(
    '/api/v1/finops/invoices',
    { method: 'GET' },
    opts,
  );
}

export async function fetchMcoreArbitrage(
  opts?: McoreClientOptions,
): Promise<McoreArbitrageSummary> {
  return requestJson<McoreArbitrageSummary>(
    '/api/v1/finops/arbitrage',
    { method: 'GET' },
    opts,
  );
}

export async function fetchMcoreModels(
  opts?: McoreClientOptions,
): Promise<McoreModelsResponse> {
  return requestJson<McoreModelsResponse>('/v1/models', { method: 'GET' }, opts);
}

export async function updateMcoreBudget(
  payload: McoreBudgetUpdatePayload,
  opts?: McoreClientOptions,
): Promise<McoreBudgetUpdateResponse> {
  return requestJson<McoreBudgetUpdateResponse>(
    '/api/v1/finops/budgets',
    {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    },
    opts,
  );
}

export async function fetchMcoreClosePack(
  period: string,
  opts?: McoreClientOptions,
): Promise<McoreClosePack> {
  const qs = period ? `?period=${encodeURIComponent(period)}` : '';
  return requestJson<McoreClosePack>(
    `/api/v1/finops/close-pack${qs}`,
    { method: 'GET' },
    opts,
  );
}
