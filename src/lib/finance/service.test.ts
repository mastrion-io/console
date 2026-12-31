import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  getBudgets,
  getCostCenter,
  getCostCenters,
  getInvoices,
  getKpis,
  getModelRoutes,
} from './service';

function createMockFetch(): typeof fetch {
  return async (input) => {
    const url = String(input);
    if (url.endsWith('/api/v1/finops/cost-centers')) {
      return new Response(
        JSON.stringify({
          costCenters: [
            {
              costCenter: 'platform-core',
              dailySpendEUR: 12.5,
              monthlySpendEUR: 140.25,
              dailyCapEUR: 250,
              monthlyCapEUR: 5000,
              savedEUR: 88.4,
              tripped: false,
            },
            {
              costCenter: 'finops-risk',
              dailySpendEUR: 260,
              monthlySpendEUR: 420,
              dailyCapEUR: 250,
              monthlyCapEUR: 5000,
              savedEUR: 15,
              tripped: true,
              tripReason: 'daily_cap_exceeded',
            },
          ],
          defaultDailyCapEUR: 250,
          defaultMonthlyCapEUR: 5000,
          enforcementMode: 'reroute',
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      );
    }
    if (url.endsWith('/api/v1/finops/arbitrage')) {
      return new Response(
        JSON.stringify({
          periodYYYYMM: '2026-12',
          totalDailySpendEUR: 272.5,
          totalMonthlySpendEUR: 560.25,
          totalSavedEUR: 103.4,
          totalInvoicedEUR: 119,
          trippedCostCenters: 1,
          costCenters: [
            {
              costCenter: 'platform-core',
              dailySpendEUR: 12.5,
              monthlySpendEUR: 140.25,
              dailyCapEUR: 250,
              monthlyCapEUR: 5000,
              savedEUR: 88.4,
              tripped: false,
            },
            {
              costCenter: 'finops-risk',
              dailySpendEUR: 260,
              monthlySpendEUR: 420,
              dailyCapEUR: 250,
              monthlyCapEUR: 5000,
              savedEUR: 15,
              tripped: true,
            },
          ],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      );
    }
    if (url.endsWith('/api/v1/finops/invoices')) {
      return new Response(
        JSON.stringify({
          invoices: [
            {
              id: 'inv-live-1',
              vendor: 'hetzner',
              costCenter: 'platform-core',
              periodYYYYMM: '2026-12',
              amountEUR: 119,
              recordedAtUTC: '2026-12-20T10:00:00Z',
            },
          ],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      );
    }
    if (url.endsWith('/v1/models')) {
      return new Response(
        JSON.stringify({
          object: 'list',
          data: [
            { id: 'deepseek-r1:1.5b', object: 'model', owned_by: 'mastrion-sovereign' },
          ],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      );
    }
    return new Response('Not found', { status: 404 });
  };
}

describe('finance/service.ts live mastriond integration', () => {
  it('maps live cost centers, budgets, invoices, KPIs, and model routes without fixtures', async () => {
    const opts = { daemonUrl: 'http://127.0.0.1:8085', fetchImpl: createMockFetch() };

    const [kpis, costCenters, budgets, invoices, routes, singleCc] = await Promise.all([
      getKpis(opts),
      getCostCenters(opts),
      getBudgets(opts),
      getInvoices(opts),
      getModelRoutes(opts),
      getCostCenter('platform-core', opts),
    ]);

    assert.equal(kpis.degraded, false);
    assert.equal(kpis.source, 'finops');
    assert.equal(kpis.data.monthToDateSpendCents, 56025);
    assert.equal(kpis.data.breachedBudgetCount, 1);
    assert.equal(kpis.data.openInvoiceCents, 11900);

    assert.equal(costCenters.data.length, 2);
    assert.equal(costCenters.data[0].id, 'platform-core');
    assert.equal(costCenters.data.some((c) => c.id === 'cc-eng'), false);

    assert.equal(budgets.data.length, 2);
    assert.equal(budgets.data[1].breached, true);

    assert.equal(invoices.data.length, 1);
    assert.equal(invoices.data[0].id, 'inv-live-1');
    assert.equal(invoices.data[0].grossCents, 11900);

    assert.equal(routes.data.length, 1);
    assert.equal(routes.data[0].provider, 'local');

    assert.ok(singleCc !== null);
    assert.equal(singleCc.data.id, 'platform-core');
  });

  it('returns degraded empty states instead of static fixtures when mastriond is unreachable', async () => {
    const failingFetch: typeof fetch = async () => {
      throw new Error('ECONNREFUSED');
    };
    const opts = { daemonUrl: 'http://127.0.0.1:8085', fetchImpl: failingFetch };

    const [kpis, costCenters, budgets, invoices, routes, singleCc] = await Promise.all([
      getKpis(opts),
      getCostCenters(opts),
      getBudgets(opts),
      getInvoices(opts),
      getModelRoutes(opts),
      getCostCenter('cc-eng', opts),
    ]);

    assert.equal(kpis.degraded, true);
    assert.equal(kpis.data.monthToDateSpendCents, 0);
    assert.ok(kpis.error?.includes('ECONNREFUSED'));

    assert.equal(costCenters.degraded, true);
    assert.deepEqual(costCenters.data, []);

    assert.equal(budgets.degraded, true);
    assert.deepEqual(budgets.data, []);

    assert.equal(invoices.degraded, true);
    assert.deepEqual(invoices.data, []);

    assert.equal(routes.degraded, true);
    assert.deepEqual(routes.data, []);

    assert.equal(singleCc, null);
  });
});
