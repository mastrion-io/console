import {
  buildManifest,
  closePackFileName,
  findLedgerGap,
  hmacSha256Hex,
  sha256Hex,
  type AuditReceipt,
  type ClosePackDocument,
  type ClosePackPeriod,
  type CostCenterSummaryRow,
  type InvoiceSummaryRow,
  type SpendByModelRouteRow,
} from './close-pack';
import { appendAuditLedgerEntry, readAuditLedger } from './close-pack-store';
import {
  fetchMcoreCostCenters,
  fetchMcoreInvoices,
  type McoreClientOptions,
  type McoreCostCenterSnapshot,
  type McoreVendorInvoice,
} from './mcore-client';

export interface ClosePackRequestBody {
  periodStart?: unknown;
  periodEnd?: unknown;
}

interface ParsedPeriod {
  period: ClosePackPeriod;
  startMs: number;
  endMs: number;
}

export type ClosePackExportOutcome =
  | {
      ok: true;
      status: 200;
      document: ClosePackDocument;
      fileName: string;
      ledgerEntry: AuditReceipt;
    }
  | {
      ok: false;
      status: 400 | 409 | 503;
      body: Record<string, unknown>;
    };

export function resolveClosePackSecret(
  env: Record<string, string | undefined> = process.env,
): string | null {
  const raw = (
    env.MASTRION_CLOSE_PACK_SECRET ||
    env.MASTRION_LEDGER_HMAC_SECRET ||
    ''
  ).trim();
  return raw.length > 0 ? raw : null;
}

function parsePeriod(body: ClosePackRequestBody): ParsedPeriod | { error: string } {
  const { periodStart, periodEnd } = body;
  if (typeof periodStart !== 'string' || typeof periodEnd !== 'string') {
    return { error: 'periodStart and periodEnd are required ISO date strings' };
  }
  const startMs = Date.parse(periodStart);
  const endMs = Date.parse(periodEnd);
  if (Number.isNaN(startMs) || Number.isNaN(endMs)) {
    return { error: 'periodStart and periodEnd must be valid ISO dates' };
  }
  if (startMs > endMs) {
    return { error: 'periodStart must be before periodEnd' };
  }
  const label = periodStart.slice(0, 7);
  return {
    period: { periodStart, periodEnd, label },
    startMs,
    endMs,
  };
}

function inRange(iso: string, startMs: number, endMs: number): boolean {
  const ms = Date.parse(iso);
  return !Number.isNaN(ms) && ms >= startMs && ms <= endMs;
}

function round2(value: number): number {
  return Math.round(value * 100) / 100;
}

function mapMcoreInvoices(
  invoices: McoreVendorInvoice[],
  periodLabel: string,
): InvoiceSummaryRow[] {
  const rows: InvoiceSummaryRow[] = [];
  for (const inv of invoices) {
    if (inv.periodYYYYMM && inv.periodYYYYMM !== periodLabel) {
      continue;
    }
    const gross = round2(inv.amountEUR);
    const net = round2(gross / 1.19);
    const tax = round2(gross - net);
    rows.push({
      invoiceId: inv.id,
      costCenter: inv.costCenter || 'default',
      issuedAt: inv.recordedAtUTC || `${periodLabel}-01T00:00:00Z`,
      netAmountEur: net,
      taxAmountEur: tax,
      grossAmountEur: gross,
      status: 'open',
    });
  }
  return rows;
}

function summariseCostCenters(
  snapshots: McoreCostCenterSnapshot[],
  invoices: InvoiceSummaryRow[],
): CostCenterSummaryRow[] {
  const map = new Map<string, CostCenterSummaryRow>();

  for (const snap of snapshots) {
    const spend = round2(snap.monthlySpendEUR);
    const net = round2(spend / 1.19);
    const tax = round2(spend - net);
    map.set(snap.costCenter, {
      costCenter: snap.costCenter,
      invoiceCount: 0,
      netAmountEur: net,
      taxAmountEur: tax,
      grossAmountEur: spend,
    });
  }

  for (const invoice of invoices) {
    const existing = map.get(invoice.costCenter);
    if (existing) {
      existing.invoiceCount += 1;
      existing.netAmountEur = round2(existing.netAmountEur + invoice.netAmountEur);
      existing.taxAmountEur = round2(existing.taxAmountEur + invoice.taxAmountEur);
      existing.grossAmountEur = round2(existing.grossAmountEur + invoice.grossAmountEur);
    } else {
      map.set(invoice.costCenter, {
        costCenter: invoice.costCenter,
        invoiceCount: 1,
        netAmountEur: round2(invoice.netAmountEur),
        taxAmountEur: round2(invoice.taxAmountEur),
        grossAmountEur: round2(invoice.grossAmountEur),
      });
    }
  }

  return [...map.values()].sort((a, b) => a.costCenter.localeCompare(b.costCenter));
}

export async function executeClosePackExport(
  body: ClosePackRequestBody,
  actor: string,
  opts?: {
    env?: Record<string, string | undefined>;
    mcore?: McoreClientOptions;
  },
): Promise<ClosePackExportOutcome> {
  const signingSecret = resolveClosePackSecret(opts?.env ?? process.env);
  if (!signingSecret) {
    return {
      ok: false,
      status: 503,
      body: {
        error: 'SIGNING_SECRET_NOT_CONFIGURED',
        message:
          'MASTRION_CLOSE_PACK_SECRET (or MASTRION_LEDGER_HMAC_SECRET) must be configured to generate HMAC-signed close packs.',
      },
    };
  }

  const parsed = parsePeriod(body);
  if ('error' in parsed) {
    return {
      ok: false,
      status: 400,
      body: { error: parsed.error },
    };
  }

  const ledger = await readAuditLedger();

  const gap = findLedgerGap(ledger);
  if (gap) {
    return {
      ok: false,
      status: 409,
      body: {
        error: 'LEDGER_CHAIN_GAP',
        message: `Refusing to generate close pack: ledger chain breaks at line ${gap.breakAtSeq}. ${gap.reason}`,
        breakAtSeq: gap.breakAtSeq,
        reason: gap.reason,
      },
    };
  }

  const receiptsInRange = ledger.filter((receipt) =>
    inRange(receipt.recordedAt, parsed.startMs, parsed.endMs),
  );

  const [mcoreCostCenters, mcoreInvoices] = await Promise.all([
    fetchMcoreCostCenters(opts?.mcore).catch(() => ({
      costCenters: [] as McoreCostCenterSnapshot[],
      defaultDailyCapEUR: 0,
      defaultMonthlyCapEUR: 0,
      enforcementMode: 'reroute',
    })),
    fetchMcoreInvoices(opts?.mcore).catch(() => ({
      invoices: [] as McoreVendorInvoice[],
    })),
  ]);

  const invoices = mapMcoreInvoices(mcoreInvoices.invoices || [], parsed.period.label);
  const costCenters = summariseCostCenters(mcoreCostCenters.costCenters || [], invoices);
  const spendByModelRoute: SpendByModelRouteRow[] = [];

  const first = receiptsInRange.length > 0 ? receiptsInRange[0] : null;
  const last = receiptsInRange.length > 0 ? receiptsInRange[receiptsInRange.length - 1] : null;

  const base: Omit<ClosePackDocument, 'manifest'> = {
    schemaVersion: 1,
    documentType: 'mastrion.finance.close-pack',
    period: parsed.period,
    generatedAt: new Date().toISOString(),
    generatedBy: actor,
    costCenters,
    invoices,
    spendByModelRoute,
    auditReceipts: receiptsInRange,
    ledgerChain: {
      firstSeq: first ? first.seq : null,
      lastSeq: last ? last.seq : null,
      headHmac: last ? last.hmac : null,
    },
  };

  const manifest = buildManifest(base);
  const document: ClosePackDocument = { ...base, manifest };

  const nextSeq = ledger.length > 0 ? ledger[ledger.length - 1].seq + 1 : 1;
  const prevHmac = ledger.length > 0 ? ledger[ledger.length - 1].hmac : 'GENESIS';
  const recordedAt = new Date().toISOString();
  const payloadHash = sha256Hex(
    JSON.stringify({
      action: 'close-pack.exported',
      period: parsed.period,
      documentHash: manifest.documentHash,
    }),
  );
  const hmac = hmacSha256Hex(
    signingSecret,
    `${nextSeq}|${recordedAt}|${prevHmac}|${payloadHash}`,
  );

  const exportReceipt: AuditReceipt = {
    seq: nextSeq,
    recordedAt,
    actor: base.generatedBy,
    action: 'close-pack.exported',
    transactionId: `close-pack-${parsed.period.label}-${manifest.documentHash.slice(0, 12)}`,
    complianceStandards: ['EU-AI-Act-Art12', 'BaFin-BAIT'],
    payloadHash,
    hmac,
    prevHmac,
  };

  await appendAuditLedgerEntry(exportReceipt);

  return {
    ok: true,
    status: 200,
    document,
    fileName: closePackFileName(parsed.period),
    ledgerEntry: exportReceipt,
  };
}
