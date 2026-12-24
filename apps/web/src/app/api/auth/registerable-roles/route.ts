import { NextResponse } from 'next/server';
import { apiClient, ApiError } from '../../../../lib/server/api-client';
import { apiProblem } from '../../../../lib/server/problem-response';

/** Which roles the sign-up form on this tenant's own address may offer. */
export async function GET(req: Request) {
  try {
    const host = req.headers.get('host') ?? undefined;
    const result = await apiClient.registerableRoles(host);
    return NextResponse.json(result);
  } catch (err) {
    if (err instanceof ApiError) {
      return apiProblem(err);
    }
    return NextResponse.json({ error: 'Sign-up is temporarily unavailable' }, { status: 502 });
  }
}
