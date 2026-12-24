import { NextRequest, NextResponse } from 'next/server';
import { withCognitoTransaction } from '@/lib/cognito-identity';

function json(data: unknown, status = 200) {
  return NextResponse.json(data, { status });
}

function errorStatus(error: unknown) {
  const message = error instanceof Error ? error.message : '';
  const code = typeof error === 'object' && error !== null && 'code' in error
    ? String((error as { code?: unknown }).code ?? '')
    : '';
  if (code === '42501') return 403;
  if (code === '22023' || code === '22P02') return 400;
  if (code === '23505') return 409;
  if (/unauthorized|authentication required|invalid token|token expired/i.test(message)) return 401;
  if (/not authorized|permission denied|42501/i.test(message)) return 403;
  if (/not found/i.test(message)) return 404;
  if (/invalid|must be|22023/i.test(message)) return 400;
  return 500;
}

export async function PATCH(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const token = request.cookies.get('hrms_access_token')?.value;
  if (!token) return json({ error: 'Unauthorized' }, 401);

  try {
    const { id } = await params;
    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(id)) {
      return json({ error: 'Invalid profile change request ID.' }, 400);
    }

    const body = await request.json();
    const { status, rejectionReason } = body ?? {};
    if (!['approved', 'rejected'].includes(status)) {
      return json({ error: 'Invalid status' }, 400);
    }
    if (rejectionReason != null && typeof rejectionReason !== 'string') {
      return json({ error: 'rejectionReason must be text.' }, 400);
    }

    const result = await withCognitoTransaction(token, async (client) => {
      const query = await client.query<{ result: any }>(
        `SELECT public.review_profile_change_request_data(
          $1::uuid, $2::text, $3::text
        ) AS result`,
        [id, status, rejectionReason?.trim() || null]
      );
      return query.rows[0]?.result;
    });

    if (!result?.success) {
      return json({ error: result?.message || 'Profile change request not found' }, 404);
    }

    return json({
      success: true,
      notificationCreated: Boolean(result.notificationCreated),
    });
  } catch (error: unknown) {
    console.error('PATCH profile change request error:', error);
    return json({
      error: error instanceof Error ? error.message : 'Failed to process request',
    }, errorStatus(error));
  }
}
