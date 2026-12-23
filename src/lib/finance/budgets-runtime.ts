import {
  HARD_CEILING_CENTS,
  validateCapCents,
  type BudgetsResponse,
  type CostCenterBudget,
} from './budgets';
import {
  fetchMcoreCostCenters,
  updateMcoreBudget,
  type McoreClientOptions,
  type McoreCostCenterSnapshot,
} from './mcore-client';

function eurToCents(eur: number): number {
  if (!Number.isFinite(eur)) {
    return 0;
  }
  return Math.round(eur * 100);
}

function mapSnapshotToBudget(snap: McoreCostCenterSnapshot): CostCenterBudget {
  const capCents = eurToCents(snap.dailyCapEUR);
  const spendTodayCents = eurToCents(snap.dailySpendEUR);
  return {
    id: snap.costCenter,
    costCenter: snap.costCenter,
    department: snap.costCenter,
    capCents,
    spendTodayCents,
    remainingCents: Math.max(0, capCents - spendTodayCents),
    breakerState: snap.tripped ? 'tripped' : 'closed',
    lastTripAt: null,
    reroutedRequests: 0,
  };
}

export async function loadLiveBudgets(
  opts?: McoreClientOptions,
): Promise<BudgetsResponse> {
  const generatedAt = new Date().toISOString();
  try {
    const res = await fetchMcoreCostCenters(opts);
    const budgets = (res.costCenters || []).map(mapSnapshotToBudget);
    return {
      source: 'runtime',
      generatedAt,
      hardCeilingCents: HARD_CEILING_CENTS,
      enforcementMode: res.enforcementMode,
      budgets,
    };
  } catch (err: any) {
    return {
      source: 'unavailable',
      generatedAt,
      hardCeilingCents: HARD_CEILING_CENTS,
      budgets: [],
      error: err?.message || 'mastriond CostArbiter is unreachable',
    };
  }
}

export async function updateLiveBudgetCap(
  costCenter: string,
  capCents: number,
  opts?: McoreClientOptions,
): Promise<{ costCenter: string; capCents: number; costCenters: McoreCostCenterSnapshot[] }> {
  const validation = validateCapCents(capCents);
  if (!validation.ok) {
    throw new Error(validation.error.message);
  }
  const dailyCapEUR = Number((validation.capCents / 100).toFixed(2));
  const res = await updateMcoreBudget({ costCenter, dailyCapEUR }, opts);
  return {
    costCenter,
    capCents: validation.capCents,
    costCenters: res.costCenters || [],
  };
}
