import { NextResponse } from 'next/server';
import { collectRuntimeSnapshot } from '@/lib/runtime/collector';

export const dynamic = 'force-dynamic';

export async function GET() {
  const snapshot = await collectRuntimeSnapshot();
  return NextResponse.json(snapshot, {
    status: 200,
    headers: {
      'Cache-Control': 'no-store',
    },
  });
}
