import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { describe, it } from 'node:test';
import { verifyClosePack } from './close-pack';
import {
  executeClosePackExport,
  resolveClosePackSecret,
} from './close-pack-exporter';

describe('close-pack production HMAC secret enforcement', () => {
  it('returns null when neither production secret env var is set', () => {
    assert.equal(resolveClosePackSecret({}), null);
    assert.equal(
      resolveClosePackSecret({ MASTRION_CLOSE_PACK_SECRET: '   ' }),
      null,
    );
    assert.equal(
      resolveClosePackSecret({ MASTRION_CLOSE_PACK_SECRET: 'prod-key-123' }),
      'prod-key-123',
    );
  });

  it('returns HTTP 503 SIGNING_SECRET_NOT_CONFIGURED when secret is missing', async () => {
    const outcome = await executeClosePackExport(
      {
        periodStart: '2026-12-01T00:00:00.000Z',
        periodEnd: '2026-12-31T23:59:59.000Z',
      },
      'finance.console@mastrion.eu',
      { env: {} },
    );
    assert.equal(outcome.ok, false);
    if (!outcome.ok) {
      assert.equal(outcome.status, 503);
      assert.equal(outcome.body.error, 'SIGNING_SECRET_NOT_CONFIGURED');
    }
  });

  it('signs and verifies close pack when production secret is configured', async () => {
    const tempDir = await mkdtemp(path.join(os.tmpdir(), 'mastrion-close-pack-test-'));
    const ledgerFile = path.join(tempDir, 'audit-ledger.jsonl');
    const prevLedgerPath = process.env.MASTRION_AUDIT_LEDGER_PATH;
    process.env.MASTRION_AUDIT_LEDGER_PATH = ledgerFile;

    const mockFetch: typeof fetch = async () =>
      new Response(JSON.stringify({ costCenters: [], invoices: [] }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });

    try {
      const outcome = await executeClosePackExport(
        {
          periodStart: '2026-12-01T00:00:00.000Z',
          periodEnd: '2026-12-31T23:59:59.000Z',
        },
        'finance.console@mastrion.eu',
        {
          env: { MASTRION_CLOSE_PACK_SECRET: 'test-production-hmac-secret-2026' },
          mcore: { daemonUrl: 'http://127.0.0.1:8085', fetchImpl: mockFetch },
        },
      );
      assert.equal(outcome.ok, true);
      if (outcome.ok) {
        assert.equal(outcome.status, 200);
        assert.ok(outcome.ledgerEntry.hmac.length === 64);
        const verified = verifyClosePack(outcome.document);
        assert.equal(verified.passed, true);
      }
    } finally {
      if (prevLedgerPath !== undefined) {
        process.env.MASTRION_AUDIT_LEDGER_PATH = prevLedgerPath;
      } else {
        delete process.env.MASTRION_AUDIT_LEDGER_PATH;
      }
      await rm(tempDir, { recursive: true, force: true });
    }
  });
});
