import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  appendLatencySample,
  computeQuantile,
  recordModelResponse,
} from './telemetry-aggregator';

describe('computeQuantile', () => {
  it('returns null for empty array and exact quantiles for sorted values', () => {
    assert.equal(computeQuantile([], 0.5), null);
    assert.equal(computeQuantile([1.2, 1.5, 2.0, 2.4, 3.0], 0.5), 2.0);
    assert.equal(computeQuantile([1, 2, 3, 4], 0.95), 3.85);
  });
});

describe('appendLatencySample', () => {
  it('maintains bounded sample window and computes p50/p95/p99', () => {
    let samples: number[] = [];
    for (const val of [1.0, 2.0, 3.0, 4.0]) {
      const res = appendLatencySample(samples, val, 3);
      samples = res.samples;
    }
    assert.deepEqual(samples, [2.0, 3.0, 4.0]);
    const last = appendLatencySample(samples, 5.0, 3);
    assert.deepEqual(last.samples, [3.0, 4.0, 5.0]);
    assert.equal(last.p50, 4.0);
    assert.ok(last.p95 !== null && last.p95 >= 4.0);
    assert.ok(last.p99 !== null && last.p99 >= last.p95);
  });
});

describe('recordModelResponse', () => {
  it('aggregates response counts, reclaimed tokens, and average reclaim ratio per model', () => {
    let map = recordModelResponse(
      {},
      { model: 'deepseek-r1:1.5b', tokensReclaimed: 120, reclaimRatioPercent: 60 },
    );
    map = recordModelResponse(map, {
      model: 'deepseek-r1:1.5b',
      tokensReclaimed: 80,
      reclaimRatioPercent: 80,
    });
    assert.equal(map['deepseek-r1:1.5b'].responses, 2);
    assert.equal(map['deepseek-r1:1.5b'].totalTokensReclaimed, 200);
    assert.equal(map['deepseek-r1:1.5b'].avgReclaimRatioPercent, 70);
  });
});
