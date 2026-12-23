import {
  fetchMcoreArbitrage,
  fetchMcoreCostCenters,
  fetchMcoreInvoices,
  fetchMcoreModels,
  type McoreClientOptions,
  type McoreCostCenterSnapshot,
  type McoreVendorInvoice,
} from './mcore-client';
import type {
  Budget,
  CostCenter,
  FinanceEnvelope,
  FinanceSource,
  Invoice,
  KpiSnapshot,
  ModelRoute,
} from './types';

function eurToCents(eur: number): number {
  if (!Number.isFinite(eur)) {
    return 0;
  }
  return Math.round(eur * 100);
}

function currentMonthBounds(now: Date): { periodStart: string; periodEnd: string } {
  const year = now.getUTCFullYear();
  const month = now.getUTCMonth();
  const start = new Date(Date.UTC(year, month, 1)).toISOString();
  const end = new Date(Date.UTC(year, month + 1, 0, 23, 59, 59)).toISOString();
  return { periodStart: start, periodEnd: end };
}

function envelope<T>(
  data: T,
  source: FinanceSource,
  asOf: string,
  degraded: boolean,
  error?: string,
): FinanceEnvelope<T> {
  return error ? { data, source, asOf, degraded, error } : { data, source, asOf, degraded };
}

function mapCostCenter(snap: McoreCostCenterSnapshot, asOf: string): CostCenter {
  return {
    id: snap.costCenter,
    name: snap.costCenter,
    owner: 'CostArbiter',
    monthlyBudgetCents: eurToCents(snap.monthlyCapEUR),
    monthToDateSpendCents: eurToCents(snap.monthlySpendEUR),
    source: 'finops',
    asOf,
  };
}

function mapBudget(snap: McoreCostCenterSnapshot, asOf: string): Budget {
  const bounds = currentMonthBounds(new Date(asOf));
  return {
    id: `budget-${snap.costCenter}`,
    costCenterId: snap.costCenter,
    periodStart: bounds.periodStart,
    periodEnd: bounds.periodEnd,
    limitCents: eurToCents(snap.monthlyCapEUR),
    spentCents: eurToCents(snap.monthlySpendEUR),
    breached: Boolean(snap.tripped),
    source: 'finops',
    asOf,
  };
}

function mapInvoice(inv: McoreVendorInvoice, asOf: string): Invoice {
  const grossCents = eurToCents(inv.amountEUR);
  const netCents = Math.round(grossCents / 1.19);
  const ustCents = grossCents - netCents;
  const issuedAt = inv.recordedAtUTC || (inv.periodYYYYMM ? `${inv.periodYYYYMM}-01T00:00:00Z` : asOf);

  return {
    id: inv.id,
    vendorId: inv.vendor || 'mastrion-vendor',
    issuedAt,
    dueAt: issuedAt,
    netCents,
    ustRatePercent: 19,
    ustCents,
    grossCents,
    currency: 'EUR',
    status: 'open',
    source: 'finops',
    asOf,
  };
}

export async function getKpis(
  opts?: McoreClientOptions,
): Promise<FinanceEnvelope<KpiSnapshot>> {
  const asOf = new Date().toISOString();
  try {
    const [arbitrage, invoicesRes] = await Promise.all([
      fetchMcoreArbitrage(opts),
      fetchMcoreInvoices(opts).catch(() => ({ invoices: [] as McoreVendorInvoice[] })),
    ]);

    const totalBudgetEur = arbitrage.costCenters.reduce((acc, cc) => acc + cc.monthlyCapEUR, 0);
    const utilization =
      totalBudgetEur > 0
        ? Math.round((arbitrage.totalMonthlySpendEUR / totalBudgetEur) * 1000) / 10
        : 0;
    const openInvoiceCents = invoicesRes.invoices.reduce(
      (acc, inv) => acc + eurToCents(inv.amountEUR),
      0,
    );

    return envelope(
      {
        monthToDateSpendCents: eurToCents(arbitrage.totalMonthlySpendEUR),
        forecastMonthEndCents: eurToCents(arbitrage.totalMonthlySpendEUR),
        budgetUtilizationPercent: utilization,
        openInvoiceCents,
        breachedBudgetCount: arbitrage.trippedCostCenters,
        currency: 'EUR',
        source: 'finops',
        asOf,
      },
      'finops',
      asOf,
      false,
    );
  } catch (err: any) {
    return envelope(
      {
        monthToDateSpendCents: 0,
        forecastMonthEndCents: 0,
        budgetUtilizationPercent: 0,
        openInvoiceCents: 0,
        breachedBudgetCount: 0,
        currency: 'EUR',
        source: 'finops',
        asOf,
      },
      'finops',
      asOf,
      true,
      err?.message || 'mastriond FinOps API unreachable',
    );
  }
}

export async function getCostCenters(
  opts?: McoreClientOptions,
): Promise<FinanceEnvelope<CostCenter[]>> {
  const asOf = new Date().toISOString();
  try {
    const res = await fetchMcoreCostCenters(opts);
    const items = (res.costCenters || []).map((cc) => mapCostCenter(cc, asOf));
    return envelope(items, 'finops', asOf, false);
  } catch (err: any) {
    return envelope([], 'finops', asOf, true, err?.message || 'mastriond FinOps API unreachable');
  }
}

export async function getCostCenter(
  id: string,
  opts?: McoreClientOptions,
): Promise<FinanceEnvelope<CostCenter> | null> {
  const res = await getCostCenters(opts);
  if (res.degraded) {
    return null;
  }
  const found = res.data.find((cc) => cc.id === id);
  if (!found) {
    return null;
  }
  return envelope(found, res.source, res.asOf, false);
}

export async function getBudgets(
  opts?: McoreClientOptions,
): Promise<FinanceEnvelope<Budget[]>> {
  const asOf = new Date().toISOString();
  try {
    const res = await fetchMcoreCostCenters(opts);
    const items = (res.costCenters || []).map((cc) => mapBudget(cc, asOf));
    return envelope(items, 'finops', asOf, false);
  } catch (err: any) {
    return envelope([], 'finops', asOf, true, err?.message || 'mastriond FinOps API unreachable');
  }
}

export async function getInvoices(
  opts?: McoreClientOptions,
): Promise<FinanceEnvelope<Invoice[]>> {
  const asOf = new Date().toISOString();
  try {
    const res = await fetchMcoreInvoices(opts);
    const items = (res.invoices || []).map((inv) => mapInvoice(inv, asOf));
    return envelope(items, 'finops', asOf, false);
  } catch (err: any) {
    return envelope([], 'finops', asOf, true, err?.message || 'mastriond FinOps API unreachable');
  }
}

export async function getModelRoutes(
  opts?: McoreClientOptions,
): Promise<FinanceEnvelope<ModelRoute[]>> {
  const asOf = new Date().toISOString();
  try {
    const res = await fetchMcoreModels(opts);
    const items: ModelRoute[] = (res.data || []).map((m) => ({
      id: m.id,
      name: m.id,
      provider: m.owned_by === 'mastrion-sovereign' ? 'local' : 'frontier',
      inputCostCentsPerMillionTokens: 0,
      outputCostCentsPerMillionTokens: 0,
      monthlyRequests: 0,
      source: 'finops',
      asOf,
    }));
    return envelope(items, 'finops', asOf, false);
  } catch (err: any) {
    return envelope([], 'finops', asOf, true, err?.message || 'mastriond models API unreachable');
  }
}
