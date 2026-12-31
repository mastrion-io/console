import { NextResponse } from 'next/server';
import { validateCapCents } from '@/lib/finance/budgets';
import { updateLiveBudgetCap } from '@/lib/finance/budgets-runtime';

export const dynamic = 'force-dynamic';

interface CapUpdateBody {
  capCents?: unknown;
}

interface CapUpdateSuccess {
  id: string;
  capCents: number;
  auditEntryId: string;
}

interface CapUpdateError {
  error: string;
  field?: 'capCents';
}

/**
 * POST /api/finance/budgets/[id]
 *
 * Validates a proposed daily cap and forwards it to mastriond's CostArbiter
 * (PUT /api/v1/finops/budgets). Returns 503 if mastriond is unreachable.
 */
export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> },
): Promise<NextResponse<CapUpdateSuccess | CapUpdateError>> {
  const { id } = await context.params;

  let body: CapUpdateBody;
  try {
    body = (await request.json()) as CapUpdateBody;
  } catch {
    return NextResponse.json(
      { error: 'Request body must be valid JSON.', field: 'capCents' },
      { status: 422 },
    );
  }

  const validation = validateCapCents(body.capCents);
  if (!validation.ok) {
    return NextResponse.json(
      { error: validation.error.message, field: validation.error.field },
      { status: 422 },
    );
  }

  try {
    await updateLiveBudgetCap(id, validation.capCents);
    return NextResponse.json(
      {
        id,
        capCents: validation.capCents,
        auditEntryId: `arbiter-${id}-${Date.now()}`,
      },
      { status: 200 },
    );
  } catch (err: any) {
    return NextResponse.json(
      {
        error:
          err?.message ||
          'Failed to persist budget cap to mastriond CostArbiter.',
      },
      { status: 503 },
    );
  }
}
