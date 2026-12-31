import { NextResponse } from 'next/server';
import type { BudgetsResponse } from '@/lib/finance/budgets';
import { loadLiveBudgets } from '@/lib/finance/budgets-runtime';

export const dynamic = 'force-dynamic';

/**
 * GET /api/finance/budgets
 *
 * Reads per cost center cap, spend, and breaker state from the live mastriond
 * CostArbiter runtime (/api/v1/finops/cost-centers). Returns HTTP 503 when
 * mastriond is unreachable instead of serving synthetic fixtures.
 */
export async function GET(): Promise<NextResponse<BudgetsResponse>> {
  const payload = await loadLiveBudgets();
  if (payload.source !== 'runtime') {
    return NextResponse.json(payload, { status: 503 });
  }
  return NextResponse.json(payload, { status: 200 });
}
