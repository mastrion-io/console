'use client';

import React, { useEffect, useRef, useState } from 'react';
import {
  AreaChart,
  Area,
  XAxis,
  YAxis,
  Tooltip,
  ResponsiveContainer,
  CartesianGrid,
} from 'recharts';
import { Activity, Clock } from 'lucide-react';
import { ProvenanceBadge } from './ProvenanceBadge';
import { appendLatencySample, type LatencyPoint } from '@/lib/runtime/telemetry-aggregator';

function formatMs(val: number | null): string {
  if (val === null) return '—';
  return `${val.toFixed(2)}ms`;
}

export function LiveLatencyChart() {
  const [points, setPoints] = useState<LatencyPoint[]>([]);
  const [quantiles, setQuantiles] = useState<{
    p50: number | null;
    p95: number | null;
    p99: number | null;
  }>({ p50: null, p95: null, p99: null });
  const [connected, setConnected] = useState(false);
  const samplesRef = useRef<number[]>([]);

  useEffect(() => {
    let eventSource: EventSource | null = null;
    let reconnectTimer: ReturnType<typeof setTimeout> | null = null;

    const pushSample = (rawMs: unknown) => {
      if (typeof rawMs !== 'number' || !Number.isFinite(rawMs) || rawMs < 0) {
        return;
      }
      const next = appendLatencySample(samplesRef.current, rawMs, 30);
      samplesRef.current = next.samples;
      setQuantiles({ p50: next.p50, p95: next.p95, p99: next.p99 });

      const point: LatencyPoint = {
        time: new Date().toLocaleTimeString([], {
          hour: '2-digit',
          minute: '2-digit',
          second: '2-digit',
        }),
        latencyMs: Number(rawMs.toFixed(2)),
        p50: next.p50 ?? 0,
        p95: next.p95 ?? 0,
        p99: next.p99 ?? 0,
      };
      setPoints((prev) => [...prev.slice(-29), point]);
    };

    const connect = () => {
      eventSource = new EventSource('/api/events');

      eventSource.addEventListener('connect', () => {
        setConnected(true);
      });

      eventSource.addEventListener('pii.scrubbed', (e: MessageEvent<string>) => {
        try {
          const payload = JSON.parse(e.data) as { latencyMs?: unknown };
          pushSample(payload.latencyMs);
        } catch {
          // Ignore malformed event payloads
        }
      });

      eventSource.addEventListener('model.response', (e: MessageEvent<string>) => {
        try {
          const payload = JSON.parse(e.data) as {
            latencyMs?: unknown;
            totalLatencyMs?: unknown;
          };
          pushSample(
            typeof payload.latencyMs === 'number'
              ? payload.latencyMs
              : payload.totalLatencyMs,
          );
        } catch {
          // Ignore malformed event payloads
        }
      });

      eventSource.onerror = () => {
        setConnected(false);
        if (eventSource) {
          eventSource.close();
        }
        reconnectTimer = setTimeout(connect, 3000);
      };
    };

    connect();

    return () => {
      if (eventSource) {
        eventSource.close();
      }
      if (reconnectTimer) {
        clearTimeout(reconnectTimer);
      }
    };
  }, []);

  const hasData = points.length > 0;

  return (
    <div className="p-5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900/60 shadow-sm transition-colors">
      <div className="flex flex-wrap items-center justify-between gap-2 mb-4">
        <div className="flex items-center gap-2">
          <Activity className="w-5 h-5 text-emerald-600 dark:text-emerald-400" />
          <h3 className="font-semibold text-sm text-slate-900 dark:text-slate-100">
            Live Socket Redaction Latency (ms)
          </h3>
          <ProvenanceBadge provenance={hasData ? 'measured' : 'absent'} />
        </div>
        <div className="flex items-center gap-3 text-xs font-mono">
          <span className="flex items-center gap-1.5 text-slate-600 dark:text-slate-400">
            <span className="w-2 h-2 rounded-full bg-emerald-500"></span> p50: {formatMs(quantiles.p50)}
          </span>
          <span className="flex items-center gap-1.5 text-slate-600 dark:text-slate-400">
            <span className="w-2 h-2 rounded-full bg-brand-500"></span> p95: {formatMs(quantiles.p95)}
          </span>
          <span className="flex items-center gap-1.5 text-slate-600 dark:text-slate-400">
            <span className="w-2 h-2 rounded-full bg-amber-500"></span> p99: {formatMs(quantiles.p99)}
          </span>
        </div>
      </div>

      <div className="h-[220px] w-full">
        {hasData ? (
          <ResponsiveContainer width="100%" height="100%">
            <AreaChart data={points}>
              <defs>
                <linearGradient id="p50Grad" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="5%" stopColor="#10b981" stopOpacity={0.3} />
                  <stop offset="95%" stopColor="#10b981" stopOpacity={0} />
                </linearGradient>
                <linearGradient id="p99Grad" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="5%" stopColor="#f59e0b" stopOpacity={0.2} />
                  <stop offset="95%" stopColor="#f59e0b" stopOpacity={0} />
                </linearGradient>
              </defs>
              <CartesianGrid strokeDasharray="3 3" stroke="#334155" opacity={0.2} />
              <XAxis dataKey="time" stroke="#64748b" fontSize={11} tickLine={false} />
              <YAxis stroke="#64748b" fontSize={11} tickLine={false} />
              <Tooltip
                contentStyle={{
                  backgroundColor: 'rgba(15, 23, 42, 0.95)',
                  borderColor: '#334155',
                  borderRadius: '8px',
                  color: '#fff',
                  fontSize: '12px',
                }}
              />
              <Area
                type="monotone"
                dataKey="p99"
                stroke="#f59e0b"
                strokeWidth={1.5}
                fillOpacity={1}
                fill="url(#p99Grad)"
              />
              <Area
                type="monotone"
                dataKey="p50"
                stroke="#10b981"
                strokeWidth={2}
                fillOpacity={1}
                fill="url(#p50Grad)"
              />
            </AreaChart>
          </ResponsiveContainer>
        ) : (
          <div className="h-full w-full flex items-center justify-center rounded-lg border border-dashed border-slate-200 dark:border-slate-800 text-xs text-slate-500 dark:text-slate-400">
            Awaiting live mastriond latency events on /api/events...
          </div>
        )}
      </div>

      <div className="mt-3 pt-3 border-t border-slate-100 dark:border-slate-800 flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
        <span className="flex items-center gap-1.5">
          <Clock className="w-3.5 h-3.5 text-slate-400" />
          {connected
            ? 'Streaming inline from mastriond /api/events'
            : 'Connecting to mastriond /api/events...'}
        </span>
        <span className="font-mono text-slate-600 dark:text-slate-300 font-medium">
          Samples: {points.length}
        </span>
      </div>
    </div>
  );
}
