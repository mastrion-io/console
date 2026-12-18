export type Provenance = 'measured' | 'stub' | 'absent';

export type RuntimeHealthStatus = 'healthy' | 'degraded' | 'offline';

export interface ProvenanceMetric {
  value: number | null;
  provenance: Provenance;
  unit?: string;
}

export interface AuditLedgerVerification {
  status: 'verified' | 'tampered' | 'absent';
  provenance: Provenance;
  totalEntries: number;
  verifiedEntries: number;
  invalidEntries: number;
  lastTimestamp: string | null;
  error?: string;
}

export interface RuntimeSnapshot {
  status: RuntimeHealthStatus;
  daemonUrl: string;
  checkedAt: string;
  healthz: {
    reachable: boolean;
    engine: string | null;
    uptimeSeconds: number | null;
    provenance: Provenance;
    error?: string;
  };
  metrics: {
    piiScrubsTotal: ProvenanceMetric;
    tokensReclaimedTotal: ProvenanceMetric;
    requestsTotal: ProvenanceMetric;
    sovereigntyRatio: ProvenanceMetric;
  };
  auditLedger: AuditLedgerVerification;
}
