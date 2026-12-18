import { readFile } from 'node:fs/promises';
import { verifyAuditLedgerJsonl } from './hmac';
import { parsePrometheusMetrics } from './prometheus';
import type {
  AuditLedgerVerification,
  ProvenanceMetric,
  RuntimeHealthStatus,
  RuntimeSnapshot,
} from './types';

export interface CollectRuntimeOptions {
  daemonUrl?: string;
  auditLedgerPath?: string;
  hmacSecret?: string;
  fetchImpl?: typeof fetch;
  timeoutMs?: number;
}

function absentMetric(unit?: string): ProvenanceMetric {
  return { value: null, provenance: 'absent', unit };
}

function measuredMetric(value: number | undefined, unit?: string): ProvenanceMetric {
  if (typeof value === 'number' && Number.isFinite(value)) {
    return { value, provenance: 'measured', unit };
  }
  return absentMetric(unit);
}

async function fetchWithTimeout(
  fetchImpl: typeof fetch,
  url: string,
  timeoutMs: number
): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetchImpl(url, {
      method: 'GET',
      cache: 'no-store',
      signal: controller.signal,
    });
  } finally {
    clearTimeout(timer);
  }
}

async function readAndVerifyLedger(
  auditLedgerPath: string | undefined,
  hmacSecret?: string
): Promise<AuditLedgerVerification> {
  if (!auditLedgerPath) {
    return {
      status: 'absent',
      provenance: 'absent',
      totalEntries: 0,
      verifiedEntries: 0,
      invalidEntries: 0,
      lastTimestamp: null,
    };
  }

  try {
    const content = await readFile(auditLedgerPath, 'utf8');
    return verifyAuditLedgerJsonl(content, hmacSecret);
  } catch (err: any) {
    if (err?.code === 'ENOENT') {
      return {
        status: 'absent',
        provenance: 'absent',
        totalEntries: 0,
        verifiedEntries: 0,
        invalidEntries: 0,
        lastTimestamp: null,
      };
    }
    return {
      status: 'absent',
      provenance: 'absent',
      totalEntries: 0,
      verifiedEntries: 0,
      invalidEntries: 0,
      lastTimestamp: null,
      error: err?.message || 'Failed to read audit ledger',
    };
  }
}

export async function collectRuntimeSnapshot(
  opts?: CollectRuntimeOptions
): Promise<RuntimeSnapshot> {
  const daemonUrl = (opts?.daemonUrl || process.env.MASTRION_DAEMON_URL || 'http://127.0.0.1:8085').replace(
    /\/+$/,
    ''
  );
  const auditLedgerPath = opts?.auditLedgerPath ?? process.env.MASTRION_AUDIT_LEDGER_PATH;
  const fetchImpl = opts?.fetchImpl || globalThis.fetch;
  const timeoutMs = opts?.timeoutMs ?? 2000;

  const [healthResult, metricsResult, auditLedger] = await Promise.all([
    fetchWithTimeout(fetchImpl, `${daemonUrl}/healthz`, timeoutMs)
      .then(async (res) => {
        if (!res.ok) {
          throw new Error(`HTTP ${res.status}`);
        }
        return (await res.json()) as Record<string, unknown>;
      })
      .catch((err: any) => ({ __error: err?.message || 'unreachable' })),
    fetchWithTimeout(fetchImpl, `${daemonUrl}/metrics`, timeoutMs)
      .then(async (res) => {
        if (!res.ok) {
          throw new Error(`HTTP ${res.status}`);
        }
        return parsePrometheusMetrics(await res.text());
      })
      .catch((err: any) => ({ __error: err?.message || 'unreachable' })),
    readAndVerifyLedger(auditLedgerPath, opts?.hmacSecret),
  ]);

  const healthOk = !('__error' in healthResult);
  const metricsOk = !('__error' in metricsResult);

  const healthz: RuntimeSnapshot['healthz'] = healthOk
    ? {
        reachable: true,
        engine: typeof healthResult.engine === 'string' ? healthResult.engine : null,
        uptimeSeconds:
          typeof healthResult.uptimeSeconds === 'number' && Number.isFinite(healthResult.uptimeSeconds)
            ? healthResult.uptimeSeconds
            : null,
        provenance: 'measured',
      }
    : {
        reachable: false,
        engine: null,
        uptimeSeconds: null,
        provenance: 'absent',
        error: String(healthResult.__error),
      };

  const parsedMetrics = metricsOk ? (metricsResult as Record<string, number>) : {};

  const metrics: RuntimeSnapshot['metrics'] = metricsOk
    ? {
        piiScrubsTotal: measuredMetric(parsedMetrics.mastrion_pii_scrubs_total, 'count'),
        tokensReclaimedTotal: measuredMetric(parsedMetrics.mastrion_tokens_reclaimed_total, 'tokens'),
        requestsTotal: measuredMetric(parsedMetrics.mastrion_requests_total, 'count'),
        sovereigntyRatio: measuredMetric(parsedMetrics.mastrion_sovereignty_ratio, 'ratio'),
      }
    : {
        piiScrubsTotal: absentMetric('count'),
        tokensReclaimedTotal: absentMetric('tokens'),
        requestsTotal: absentMetric('count'),
        sovereigntyRatio: absentMetric('ratio'),
      };

  let status: RuntimeHealthStatus;
  if (!healthOk && !metricsOk) {
    status = 'offline';
  } else if (healthOk && metricsOk && auditLedger.status !== 'tampered') {
    status = 'healthy';
  } else {
    status = 'degraded';
  }

  return {
    status,
    daemonUrl,
    checkedAt: new Date().toISOString(),
    healthz,
    metrics,
    auditLedger,
  };
}
