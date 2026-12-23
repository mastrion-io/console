import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { loadLiveBudgets, updateLiveBudgetCap } from './budgets-runtime';

describe('budgets-runtime CostArbiter integration', () => {
  it('loads live cost-center budgets and breaker states from mastriond', async () => {
    const mockFetch: typeof fetch = async () =>
      new Response(
        JSON.stringify({
          costCenters: [
            {
              costCenter: 'platform-core',
              dailySpendEUR: 42.5,
              monthlySpendEUR: 310,
              dailyCapEUR: 250,
              monthlyCapEUR: 5000,
              savedEUR: 120,
              tripped: false,
            },
            {
              costCenter: 'ml-inference',
              dailySpendEUR: 260,
              monthlySpendEUR: 800,
              dailyCapEUR: 250,
              monthlyCapEUR: 5000,
              savedEUR: 19,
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

    const res = await loadLiveBudgets({
      daemonUrl: 'http://127.0.0.1:8085',
      fetchImpl: mockFetch,
    });

    assert.equal(res.source, 'runtime');
    assert.equal(res.enforcementMode, 'reroute');
    assert.equal(res.budgets.length, 2);
    assert.equal(res.budgets[0].capCents, 25000);
    assert.equal(res.budgets[0].spendTodayCents, 4250);
    assert.equal(res.budgets[0].breakerState, 'closed');
    assert.equal(res.budgets[1].breakerState, 'tripped');
    assert.equal(res.budgets[1].remainingCents, 0);
  });

  it('returns unavailable source and empty list when mastriond is unreachable', async () => {
    const failingFetch: typeof fetch = async () => {
      throw new Error('ECONNREFUSED');
    };

    const res = await loadLiveBudgets({
      daemonUrl: 'http://127.0.0.1:8085',
      fetchImpl: failingFetch,
    });

    assert.equal(res.source, 'unavailable');
    assert.deepEqual(res.budgets, []);
    assert.ok(res.error?.includes('ECONNREFUSED'));
  });

  it('forwards validated cap updates via PUT /api/v1/finops/budgets', async () => {
    let capturedMethod = '';
    let capturedBody = '';
    const mockFetch: typeof fetch = async (_input, init) => {
      capturedMethod = init?.method || '';
      capturedBody = String(init?.body || '');
      return new Response(
        JSON.stringify({ status: 'updated', costCenters: [] }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      );
    };

    const result = await updateLiveBudgetCap('platform-core', 30000, {
      daemonUrl: 'http://127.0.0.1:8085',
      fetchImpl: mockFetch,
    });

    assert.equal(capturedMethod, 'PUT');
    assert.deepEqual(JSON.parse(capturedBody), {
      costCenter: 'platform-core',
      dailyCapEUR: 300,
    });
    assert.equal(result.capCents, 30000);

    await assert.rejects(
      () =>
        updateLiveBudgetCap('platform-core', -100, {
          daemonUrl: 'http://127.0.0.1:8085',
          fetchImpl: mockFetch,
        }),
      /greater than zero/i,
    );
  });
});
