'use client';

import React, { useEffect, useState } from 'react';
import {
  ShieldAlert,
  Database,
  ShieldCheck,
  Activity,
  AlertTriangle,
  CheckCircle2,
} from 'lucide-react';
import { ProvenanceBadge, type BadgeProvenance } from './ProvenanceBadge';
import type { RuntimeSnapshot } from '@/lib/runtime/types';

function formatNumber(val: number | null): string {
  if (val === null) return '—';
  return val.toLocaleString();
}

function formatRatioPercent(val: number | null): string {
  if (val === null) return '—';
  return `${(val * 100).toFixed(1)}%`;
}

function formatUptime(seconds: number | null): string {
  if (seconds === null) return 'unreachable';
  if (seconds < 60) return `${Math.floor(seconds)}s`;
  const mins = Math.floor(seconds / 60);
  if (mins < 60) return `${mins}m`;
  const hrs = Math.floor(mins / 60);
  return `${hrs}h ${mins % 60}m`;
}

export function MicroMetricCards() {
  const [snapshot, setSnapshot] = useState<RuntimeSnapshot | null>(null);
  const [fetchError, setFetchError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;

    const load = async () => {
      try {
        const res = await fetch('/api/runtime', { cache: 'no-store' });
        if (!res.ok) {
          throw new Error(`HTTP ${res.status}`);
        }
        const data = (await res.json()) as RuntimeSnapshot;
        if (active) {
          setSnapshot(data);
          setFetchError(null);
        }
      } catch (err: any) {
        if (active) {
          setFetchError(err?.message || 'Failed to poll /api/runtime');
        }
      }
    };

    load();
    const intervalId = setInterval(load, 5000);
    return () => {
      active = false;
      clearInterval(intervalId);
    };
  }, []);

  const status = snapshot?.status ?? 'offline';
  const showDegradedBanner = snapshot !== null && status !== 'healthy';

  const ledgerBadge: BadgeProvenance =
    snapshot?.auditLedger.status === 'tampered'
      ? 'degraded'
      : snapshot?.auditLedger.provenance ?? 'absent';

  const cards: Array<{
    title: string;
    value: string;
    sub: string;
    detail: string;
    provenance: BadgeProvenance;
    icon: React.ComponentType<{ className?: string }>;
  }> = [
    {
      title: 'PII Scrubs Redacted',
      value: formatNumber(snapshot?.metrics.piiScrubsTotal.value ?? null),
      sub:
        snapshot?.metrics.piiScrubsTotal.provenance === 'measured'
          ? 'Live mastriond counter'
          : 'Awaiting live mastriond telemetry',
      detail:
        snapshot?.metrics.requestsTotal.value !== null &&
        snapshot?.metrics.requestsTotal.value !== undefined
          ? `${snapshot.metrics.requestsTotal.value.toLocaleString()} total requests`
          : 'mastrion_requests_total: —',
      provenance: snapshot?.metrics.piiScrubsTotal.provenance ?? 'absent',
      icon: ShieldAlert,
    },
    {
      title: 'Radix Tokens Reclaimed',
      value: formatNumber(snapshot?.metrics.tokensReclaimedTotal.value ?? null),
      sub:
        snapshot?.metrics.tokensReclaimedTotal.provenance === 'measured'
          ? 'Prefix cache deduplication'
          : 'Awaiting live mastriond telemetry',
      detail: 'mastrion_tokens_reclaimed_total',
      provenance: snapshot?.metrics.tokensReclaimedTotal.provenance ?? 'absent',
      icon: Database,
    },
    {
      title: 'Sovereignty Ratio',
      value: formatRatioPercent(snapshot?.metrics.sovereigntyRatio.value ?? null),
      sub:
        snapshot?.metrics.sovereigntyRatio.provenance === 'measured'
          ? 'Local vs total routed requests'
          : 'Awaiting live mastriond telemetry',
      detail: 'mastrion_sovereignty_ratio',
      provenance: snapshot?.metrics.sovereigntyRatio.provenance ?? 'absent',
      icon: ShieldCheck,
    },
    {
      title: 'HMAC Audit Ledger & Daemon',
      value:
        snapshot?.auditLedger.status === 'verified'
          ? `Verified (${snapshot.auditLedger.verifiedEntries})`
          : snapshot?.auditLedger.status === 'tampered'
          ? `Tampered (${snapshot.auditLedger.invalidEntries})`
          : 'Absent',
      sub: `Daemon ${status} • uptime ${formatUptime(snapshot?.healthz.uptimeSeconds ?? null)}`,
      detail: snapshot?.healthz.engine ?? 'mastriond unreachable',
      provenance: ledgerBadge,
      icon: Activity,
    },
  ];

  return (
    <div className="space-y-3">
      {showDegradedBanner && (
        <div
          role="status"
          className="p-3 rounded-xl border border-amber-300 dark:border-amber-800/80 bg-amber-50 dark:bg-amber-950/40 text-xs text-amber-800 dark:text-amber-200 flex flex-wrap items-center justify-between gap-2"
        >
          <div className="flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 shrink-0 text-amber-600 dark:text-amber-400" />
            <span className="font-semibold uppercase font-mono">{status}</span>
            <span>
              {status === 'offline'
                ? `mastriond unreachable at ${snapshot.daemonUrl} — showing absent provenance instead of synthetic KPIs.`
                : snapshot.auditLedger.status === 'tampered'
                ? 'Audit ledger HMAC verification failed for one or more entries.'
                : 'Partial runtime telemetry available from mastriond.'}
            </span>
          </div>
          <ProvenanceBadge provenance={status === 'offline' ? 'absent' : 'degraded'} />
        </div>
      )}

      {fetchError && (
        <div className="p-3 rounded-xl border border-rose-300 dark:border-rose-800/80 bg-rose-50 dark:bg-rose-950/40 text-xs text-rose-800 dark:text-rose-200">
          Runtime telemetry poll error: {fetchError}
        </div>
      )}

      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
        {cards.map((c) => {
          const Icon = c.icon;
          const isMeasured = c.provenance === 'measured';
          return (
            <div
              key={c.title}
              className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900/60 shadow-sm hover:border-slate-300 dark:hover:border-slate-700 transition-all flex flex-col justify-between"
            >
              <div>
                <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400 mb-2 gap-2">
                  <span className="font-medium flex items-center gap-1.5 text-slate-700 dark:text-slate-300">
                    <Icon className="w-4 h-4 text-brand-600 dark:text-brand-400" />
                    {c.title}
                  </span>
                  <ProvenanceBadge provenance={c.provenance} />
                </div>
                <div className="text-2xl font-bold font-mono text-slate-900 dark:text-white tracking-tight">
                  {c.value}
                </div>
                <div
                  className={`text-xs font-medium mt-1 flex items-center gap-1 ${
                    isMeasured
                      ? 'text-emerald-600 dark:text-emerald-400'
                      : 'text-slate-500 dark:text-slate-400'
                  }`}
                >
                  {isMeasured ? (
                    <CheckCircle2 className="w-3.5 h-3.5" />
                  ) : (
                    <AlertTriangle className="w-3.5 h-3.5" />
                  )}
                  {c.sub}
                </div>
              </div>
              <div className="mt-3 pt-2.5 border-t border-slate-100 dark:border-slate-800/80 text-[11px] font-mono text-slate-500 dark:text-slate-400 truncate">
                {c.detail}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
