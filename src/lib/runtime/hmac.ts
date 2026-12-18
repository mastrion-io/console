import { createHmac, timingSafeEqual } from 'node:crypto';
import type { AuditLedgerVerification } from './types';

export interface AuditReceiptEntry {
  timestamp: string;
  rawSha256: string;
  sanitizedSha256: string;
  hmacSignature: string;
  action?: string;
  version?: string;
}

const DEFAULT_AUDIT_HMAC_SECRET = 'mastrion-enterprise-audit-key-2026';

export function getAuditHmacSecret(overrideSecret?: string): string {
  return overrideSecret || process.env.MASTRION_AUDIT_HMAC_SECRET || DEFAULT_AUDIT_HMAC_SECRET;
}

/**
 * Verifies an audit receipt's HMAC-SHA256 signature against mastrion-core's canonical
 * payload format: `${timestamp}:${rawSha256}:${sanitizedSha256}`.
 */
export function verifyAuditReceipt(entry: AuditReceiptEntry, secret?: string): boolean {
  if (
    !entry ||
    typeof entry.timestamp !== 'string' ||
    typeof entry.rawSha256 !== 'string' ||
    typeof entry.sanitizedSha256 !== 'string' ||
    typeof entry.hmacSignature !== 'string' ||
    !entry.hmacSignature
  ) {
    return false;
  }

  const key = getAuditHmacSecret(secret);
  const payload = `${entry.timestamp}:${entry.rawSha256}:${entry.sanitizedSha256}`;
  const expectedHex = createHmac('sha256', key).update(payload).digest('hex');

  const expectedBuf = Buffer.from(expectedHex, 'utf8');
  const actualBuf = Buffer.from(entry.hmacSignature.toLowerCase(), 'utf8');

  if (expectedBuf.length !== actualBuf.length) {
    return false;
  }

  return timingSafeEqual(expectedBuf, actualBuf);
}

/**
 * Verifies all JSONL audit ledger entries using constant-time HMAC comparison.
 */
export function verifyAuditLedgerJsonl(jsonlText: string, secret?: string): AuditLedgerVerification {
  const lines = jsonlText
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);

  if (lines.length === 0) {
    return {
      status: 'absent',
      provenance: 'absent',
      totalEntries: 0,
      verifiedEntries: 0,
      invalidEntries: 0,
      lastTimestamp: null,
    };
  }

  let verifiedEntries = 0;
  let invalidEntries = 0;
  let lastTimestamp: string | null = null;

  for (const line of lines) {
    try {
      const parsed = JSON.parse(line) as AuditReceiptEntry;
      if (typeof parsed.timestamp === 'string' && parsed.timestamp) {
        lastTimestamp = parsed.timestamp;
      }
      if (verifyAuditReceipt(parsed, secret)) {
        verifiedEntries += 1;
      } else {
        invalidEntries += 1;
      }
    } catch {
      invalidEntries += 1;
    }
  }

  return {
    status: invalidEntries > 0 ? 'tampered' : 'verified',
    provenance: 'measured',
    totalEntries: lines.length,
    verifiedEntries,
    invalidEntries,
    lastTimestamp,
  };
}
