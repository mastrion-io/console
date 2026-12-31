export interface LatencyPoint {
  time: string;
  latencyMs: number;
  p50: number;
  p95: number;
  p99: number;
}

export interface ModelCacheStats {
  model: string;
  responses: number;
  totalTokensReclaimed: number;
  avgReclaimRatioPercent: number;
}

/**
 * Computes a linear-interpolated quantile (q in [0, 1]) over a pre-sorted
 * ascending numeric array. Returns null for empty arrays.
 */
export function computeQuantile(sortedValues: number[], q: number): number | null {
  if (sortedValues.length === 0) {
    return null;
  }
  const clampedQ = Math.min(1, Math.max(0, q));
  const idx = clampedQ * (sortedValues.length - 1);
  const lower = Math.floor(idx);
  const upper = Math.ceil(idx);
  if (lower === upper) {
    return Number(sortedValues[lower].toFixed(2));
  }
  const weight = idx - lower;
  const interpolated = sortedValues[lower] * (1 - weight) + sortedValues[upper] * weight;
  return Number(interpolated.toFixed(2));
}

export function appendLatencySample(
  samples: number[],
  nextMs: number,
  maxSamples = 30,
): {
  samples: number[];
  p50: number | null;
  p95: number | null;
  p99: number | null;
} {
  if (!Number.isFinite(nextMs) || nextMs < 0) {
    const sorted = [...samples].sort((a, b) => a - b);
    return {
      samples,
      p50: computeQuantile(sorted, 0.5),
      p95: computeQuantile(sorted, 0.95),
      p99: computeQuantile(sorted, 0.99),
    };
  }

  const next = [...samples, Number(nextMs.toFixed(2))];
  const trimmed = next.length > maxSamples ? next.slice(next.length - maxSamples) : next;
  const sorted = [...trimmed].sort((a, b) => a - b);

  return {
    samples: trimmed,
    p50: computeQuantile(sorted, 0.5),
    p95: computeQuantile(sorted, 0.95),
    p99: computeQuantile(sorted, 0.99),
  };
}

export function recordModelResponse(
  map: Record<string, ModelCacheStats>,
  event: {
    model?: string;
    tokensReclaimed?: number;
    reclaimRatioPercent?: number;
  },
): Record<string, ModelCacheStats> {
  const modelName = typeof event.model === 'string' && event.model.trim() !== ''
    ? event.model.trim()
    : 'unknown';
  const reclaimed =
    typeof event.tokensReclaimed === 'number' && Number.isFinite(event.tokensReclaimed)
      ? Math.max(0, event.tokensReclaimed)
      : 0;
  const ratio =
    typeof event.reclaimRatioPercent === 'number' && Number.isFinite(event.reclaimRatioPercent)
      ? Math.max(0, Math.min(100, event.reclaimRatioPercent))
      : 0;

  const prev = map[modelName];
  if (!prev) {
    return {
      ...map,
      [modelName]: {
        model: modelName,
        responses: 1,
        totalTokensReclaimed: reclaimed,
        avgReclaimRatioPercent: Number(ratio.toFixed(1)),
      },
    };
  }

  const responses = prev.responses + 1;
  const avgRatio = (prev.avgReclaimRatioPercent * prev.responses + ratio) / responses;

  return {
    ...map,
    [modelName]: {
      model: modelName,
      responses,
      totalTokensReclaimed: prev.totalTokensReclaimed + reclaimed,
      avgReclaimRatioPercent: Number(avgRatio.toFixed(1)),
    },
  };
}
