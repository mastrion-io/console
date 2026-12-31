'use client';

import React, { useEffect, useState } from 'react';
import { Database, Cpu } from 'lucide-react';
import { ProvenanceBadge } from './ProvenanceBadge';
import {
  recordModelResponse,
  type ModelCacheStats,
} from '@/lib/runtime/telemetry-aggregator';
import type { RuntimeSnapshot } from '@/lib/runtime/types';

export function RadixCacheReclaimMonitor() {
  const [tokensReclaimed, setTokensReclaimed] = useState<number | null>(null);
  const [requestsTotal, setRequestsTotal] = useState<number | null>(null);
  const [modelStats, setModelStats] = useState<Record<string, ModelCacheStats>>({});

  useEffect(() => {
    let active = true;

    const loadRuntime = async () => {
      try {
        const res = await fetch('/api/runtime', { cache: 'no-store' });
        if (!res.ok) {
          return;
        }
        const snap = (await res.json()) as RuntimeSnapshot;
        if (!active) {
          return;
        }
        setTokensReclaimed(
          snap.metrics.tokensReclaimedTotal.provenance === 'measured'
            ? snap.metrics.tokensReclaimedTotal.value
            : null,
        );
        setRequestsTotal(
          snap.metrics.requestsTotal.provenance === 'measured'
            ? snap.metrics.requestsTotal.value
            : null,
        );
      } catch {
        // Leave null when runtime is unreachable
      }
    };

    loadRuntime();
    const pollId = setInterval(loadRuntime, 5000);

    let eventSource: EventSource | null = null;
    let reconnectTimer: ReturnType<typeof setTimeout> | null = null;

    const connect = () => {
      eventSource = new EventSource('/api/events');
      eventSource.addEventListener('model.response', (e: MessageEvent<string>) => {
        try {
          const payload = JSON.parse(e.data) as {
            model?: string;
            tokensReclaimed?: number;
            reclaimRatioPercent?: number;
          };
          setModelStats((prev) => recordModelResponse(prev, payload));
        } catch {
          // Ignore malformed event payloads
        }
      });

      eventSource.onerror = () => {
        if (eventSource) {
          eventSource.close();
        }
        reconnectTimer = setTimeout(connect, 3000);
      };
    };

    connect();

    return () => {
      active = false;
      clearInterval(pollId);
      if (eventSource) {
        eventSource.close();
      }
      if (reconnectTimer) {
        clearTimeout(reconnectTimer);
      }
    };
  }, []);

  const rows = Object.values(modelStats).sort(
    (a, b) => b.totalTokensReclaimed - a.totalTokensReclaimed,
  );
  const aggregateReclaimPercent =
    rows.length > 0
      ? Number(
          (
            rows.reduce((sum, r) => sum + r.avgReclaimRatioPercent, 0) / rows.length
          ).toFixed(1),
        )
      : null;
  const hasMeasuredData = tokensReclaimed !== null || rows.length > 0;

  return (
    <div className="p-5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900/60 shadow-sm transition-colors">
      <div className="flex flex-wrap items-center justify-between gap-2 mb-4">
        <div className="flex items-center gap-2">
          <Database className="w-5 h-5 text-brand-600 dark:text-brand-400" />
          <h3 className="font-semibold text-sm text-slate-900 dark:text-slate-100">
            Radix-Tree KV Prefix Cache FinOps
          </h3>
          <ProvenanceBadge provenance={hasMeasuredData ? 'measured' : 'absent'} />
        </div>
        <span className="text-xs font-mono font-medium text-emerald-600 dark:text-emerald-400 bg-emerald-50 dark:bg-emerald-950/60 border border-emerald-200 dark:border-emerald-800 px-2 py-0.5 rounded">
          {aggregateReclaimPercent !== null
            ? `${aggregateReclaimPercent}% Avg Reclaim`
            : 'Reclaim: —'}
        </span>
      </div>

      <div className="space-y-4">
        <div className="space-y-1.5">
          <div className="flex justify-between text-xs text-slate-600 dark:text-slate-400">
            <span>Live Reclaimed Prefix Tokens</span>
            <span className="font-mono text-slate-900 dark:text-slate-200 font-medium">
              {tokensReclaimed !== null ? `${tokensReclaimed.toLocaleString()} tokens` : '—'}
              {requestsTotal !== null ? ` • ${requestsTotal.toLocaleString()} reqs` : ''}
            </span>
          </div>
          <div className="w-full h-2.5 bg-slate-100 dark:bg-slate-800 rounded-full overflow-hidden flex">
            <div
              className="bg-brand-500 h-full transition-all"
              style={{
                width: `${aggregateReclaimPercent !== null ? aggregateReclaimPercent : 0}%`,
              }}
            ></div>
          </div>
        </div>

        <div className="pt-2">
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400 font-mono">
                <th className="pb-2">MODEL ARCHITECTURE</th>
                <th className="pb-2">RESPONSES</th>
                <th className="pb-2">RECLAIMED TOKENS</th>
                <th className="pb-2">AVG RECLAIM</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800/60 font-mono">
              {rows.length > 0 ? (
                rows.map((m) => (
                  <tr key={m.model} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                    <td className="py-2 font-medium text-slate-800 dark:text-slate-200 flex items-center gap-2">
                      <Cpu className="w-3.5 h-3.5 text-brand-600 dark:text-brand-400" />
                      {m.model}
                    </td>
                    <td className="py-2 text-slate-600 dark:text-slate-400">{m.responses}</td>
                    <td className="py-2 text-slate-600 dark:text-slate-400">
                      {m.totalTokensReclaimed.toLocaleString()}
                    </td>
                    <td className="py-2 text-emerald-600 dark:text-emerald-400 font-semibold">
                      {m.avgReclaimRatioPercent}%
                    </td>
                  </tr>
                ))
              ) : (
                <tr>
                  <td
                    colSpan={4}
                    className="py-6 text-center text-slate-400 dark:text-slate-500 font-sans italic"
                  >
                    Awaiting live model.response events from mastriond...
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
