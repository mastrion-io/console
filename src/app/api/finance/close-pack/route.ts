import { NextResponse } from 'next/server';
import {
  executeClosePackExport,
  type ClosePackRequestBody,
} from '@/lib/finance/close-pack-exporter';

export const dynamic = 'force-dynamic';

function resolveActor(request: Request): string {
  const header = request.headers.get('x-mastrion-actor');
  if (header && header.trim() !== '') {
    return header.trim();
  }
  return 'finance.console@mastrion.eu';
}

export async function POST(request: Request): Promise<NextResponse> {
  let body: ClosePackRequestBody;
  try {
    body = (await request.json()) as ClosePackRequestBody;
  } catch {
    return NextResponse.json({ error: 'Request body must be valid JSON' }, { status: 400 });
  }

  const outcome = await executeClosePackExport(body, resolveActor(request));
  if (!outcome.ok) {
    return NextResponse.json(outcome.body, { status: outcome.status });
  }

  return NextResponse.json(
    {
      document: outcome.document,
      fileName: outcome.fileName,
      ledgerEntry: outcome.ledgerEntry,
    },
    {
      status: 200,
      headers: {
        'X-Mastrion-Signature': `sha256=${outcome.ledgerEntry.hmac}`,
      },
    },
  );
}
