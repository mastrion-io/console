import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { parsePrometheusMetrics } from './prometheus';
import { verifyAuditLedgerJsonl, verifyAuditReceipt } from './hmac';
import { collectRuntimeSnapshot } from './collector';

const SAMPLE_PROMETHEUS = `
# HELP mastrion_tokens_reclaimed_total Total tokens reclaimed by prefix cache
# TYPE mastrion_tokens_reclaimed_total counter
mastrion_tokens_reclaimed_total 4200

# HELP mastrion_pii_scrubs_total Total PII entities intercepted and redacted
# TYPE mastrion_pii_scrubs_total counter
mastrion_pii_scrubs_total 17

# HELP mastrion_requests_total Total requests processed by waypoint
# TYPE mastrion_requests_total counter
mastrion_requests_total 25

# HELP mastrion_sovereignty_ratio Airgap sovereignty compliance ratio
# TYPE mastrion_sovereignty_ratio gauge
mastrion_sovereignty_ratio 0.9200
`;

const VALID_RECEIPT = {
  action: 'PII_REDACTED',
  complianceStandards: ['EU-AI-Act-Art12', 'BaFin-BAIT', 'NIST-AI-RMF-1.0'],
  hmacSignature: '64d6558334eef750c51212db1b38a1339dc5ac924b976f6ee397355d1a41ca66',
  latencyMs: 0.08525,
  rawSha256: 'd587cb71db8d11f18535f25cb66f39808aa090e2d355811837a1583a275415d7',
  sanitizedSha256: '049549e01d1ed79f5c11a144aa26fbb068ae1e55ffb763f6b25b335fe2544ca5',
  timestamp: '2026-11-06T21:18:23Z',
  version: 'mastrion.io/audit/v1alpha1',
};

describe('parsePrometheusMetrics', () => {
  it('parses counters and gauges while ignoring comments', () => {
    const parsed = parsePrometheusMetrics(SAMPLE_PROMETHEUS);
    assert.equal(parsed.mastrion_tokens_reclaimed_total, 4200);
    assert.equal(parsed.mastrion_pii_scrubs_total, 17);
    assert.equal(parsed.mastrion_requests_total, 25);
    assert.equal(parsed.mastrion_sovereignty_ratio, 0.92);
  });
});

describe('HMAC audit ledger verification', () => {
  it('verifies a genuine receipt from mastrion-core', () => {
    assert.equal(verifyAuditReceipt(VALID_RECEIPT), true);
  });

  it('rejects a tampered signature or hash', () => {
    assert.equal(
      verifyAuditReceipt({
        ...VALID_RECEIPT,
        hmacSignature: '0'.repeat(64),
      }),
      false
    );
    assert.equal(
      verifyAuditReceipt({
        ...VALID_RECEIPT,
        rawSha256: 'f'.repeat(64),
      }),
      false
    );
  });

  it('classifies JSONL ledgers as verified, tampered, or absent', () => {
    const validRes = verifyAuditLedgerJsonl(JSON.stringify(VALID_RECEIPT) + '\n');
    assert.equal(validRes.status, 'verified');
    assert.equal(validRes.provenance, 'measured');
    assert.equal(validRes.verifiedEntries, 1);
    assert.equal(validRes.invalidEntries, 0);

    const tamperedRes = verifyAuditLedgerJsonl(
      JSON.stringify({ ...VALID_RECEIPT, hmacSignature: 'deadbeef'.repeat(8) }) + '\n'
    );
    assert.equal(tamperedRes.status, 'tampered');
    assert.equal(tamperedRes.invalidEntries, 1);

    const emptyRes = verifyAuditLedgerJsonl('');
    assert.equal(emptyRes.status, 'absent');
    assert.equal(emptyRes.provenance, 'absent');
  });
});

describe('collectRuntimeSnapshot', () => {
  it('returns measured metrics and healthy status when mastriond responds', async () => {
    const mockFetch: typeof fetch = async (input) => {
      const url = String(input);
      if (url.endsWith('/healthz')) {
        return new Response(
          JSON.stringify({
            status: 'HEALTHY',
            engine: 'mastriond-go-ambient-waypoint-v1alpha1',
            uptimeSeconds: 120.5,
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      if (url.endsWith('/metrics')) {
        return new Response(SAMPLE_PROMETHEUS, {
          status: 200,
          headers: { 'Content-Type': 'text/plain' },
        });
      }
      return new Response('Not found', { status: 404 });
    };

    const snapshot = await collectRuntimeSnapshot({
      daemonUrl: 'http://127.0.0.1:8085',
      fetchImpl: mockFetch,
    });

    assert.equal(snapshot.status, 'healthy');
    assert.equal(snapshot.healthz.reachable, true);
    assert.equal(snapshot.healthz.provenance, 'measured');
    assert.equal(snapshot.healthz.uptimeSeconds, 120.5);
    assert.equal(snapshot.metrics.piiScrubsTotal.value, 17);
    assert.equal(snapshot.metrics.piiScrubsTotal.provenance, 'measured');
    assert.equal(snapshot.metrics.tokensReclaimedTotal.value, 4200);
    assert.equal(snapshot.metrics.sovereigntyRatio.value, 0.92);
  });

  it('returns offline status and absent provenance when mastriond is unreachable', async () => {
    const failingFetch: typeof fetch = async () => {
      throw new Error('ECONNREFUSED');
    };

    const snapshot = await collectRuntimeSnapshot({
      daemonUrl: 'http://127.0.0.1:8085',
      fetchImpl: failingFetch,
    });

    assert.equal(snapshot.status, 'offline');
    assert.equal(snapshot.healthz.reachable, false);
    assert.equal(snapshot.healthz.provenance, 'absent');
    assert.equal(snapshot.metrics.piiScrubsTotal.value, null);
    assert.equal(snapshot.metrics.piiScrubsTotal.provenance, 'absent');
    assert.equal(snapshot.metrics.tokensReclaimedTotal.value, null);
    assert.equal(snapshot.metrics.sovereigntyRatio.value, null);
  });
});
