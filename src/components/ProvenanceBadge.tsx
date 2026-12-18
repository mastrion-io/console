'use client';

import React from 'react';
import type { Provenance } from '@/lib/runtime/types';

export type BadgeProvenance = Provenance | 'degraded';

const STYLES: Record<BadgeProvenance, string> = {
  measured:
    'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/60 dark:text-emerald-300 dark:border-emerald-800/70',
  stub:
    'bg-amber-50 text-amber-700 border-amber-200 dark:bg-amber-950/60 dark:text-amber-300 dark:border-amber-800/70',
  degraded:
    'bg-amber-50 text-amber-700 border-amber-200 dark:bg-amber-950/60 dark:text-amber-300 dark:border-amber-800/70',
  absent:
    'bg-slate-100 text-slate-600 border-slate-200 dark:bg-slate-800/80 dark:text-slate-300 dark:border-slate-700',
};

export function ProvenanceBadge({ provenance }: { provenance: BadgeProvenance }) {
  return (
    <span
      className={`text-[10px] uppercase font-mono px-1.5 py-0.5 rounded border ${STYLES[provenance]}`}
      data-provenance={provenance}
    >
      {provenance}
    </span>
  );
}
