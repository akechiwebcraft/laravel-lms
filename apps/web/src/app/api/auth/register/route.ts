import { NextResponse } from 'next/server';
import { apiClient, ApiError } from '../../../../lib/server/api-client';
import { writeSessionCookie } from '../../../../lib/server/session';
import { apiProblem, zodProblem } from '../../../../lib/server/problem-response';

interface Body {
  email?: unknown;
  password?: unknown;
  name?: unknown;
  phone?: unknown;
  roleKey?: unknown;
}

/**
 * BFF sign-up (FR-IDN-1).
 *
 * Creates the account against the tenant the API resolved from the host, then signs the
 * person straight in — the password it just set is the one `apiClient.login` uses, exactly
 * like the "new account" branch of invitation acceptance. A failure after the account is
 * created is a sign-in problem, not a sign-up problem, and is reported as such.
 */
export async function POST(req: Request) {
  let email: string;
  let password: string;
  let name: string;
  let phone: string;
  let roleKey: string;
  try {
    const body = (await req.json()) as Body;
    if (
      typeof body.email !== 'string' ||
      typeof body.password !== 'string' ||
      typeof body.name !== 'string' ||
      typeof body.phone !== 'string' ||
      typeof body.roleKey !== 'string' ||
      !body.email ||
      !body.password ||
      !body.name ||
      !body.phone ||
      !body.roleKey
    ) {
      return NextResponse.json({ error: 'Name, email, phone, password and role are required' }, { status: 400 });
    }
    // Format is validated (and normalised) by the API against the shared `registerSchema`.
    ({ email, password, name, phone, roleKey } = body as Record<
      'email' | 'password' | 'name' | 'phone' | 'roleKey',
      string
    >);
  } catch (err) {
    return zodProblem(err, 'Invalid request body');
  }

  try {
    const host = req.headers.get('host') ?? undefined;
    await apiClient.register(email, password, name, phone, roleKey, host);
  } catch (err) {
    if (err instanceof ApiError) {
      return apiProblem(err);
    }
    return NextResponse.json({ error: 'Sign-up is temporarily unavailable' }, { status: 502 });
  }

  try {
    const result = await apiClient.login(email, password);
    if (result.status !== 'authenticated' || !result.accessToken || !result.refreshToken) {
      // A brand-new account belongs to exactly one institute and has no MFA, so neither
      // other login branch is reachable here. If one ever is, sign-in is the safe fallback.
      return NextResponse.json({ status: 'registered', signInRequired: true });
    }

    const res = NextResponse.json({ status: 'authenticated', user: result.user });
    writeSessionCookie(res, {
      accessToken: result.accessToken,
      refreshToken: result.refreshToken,
      tenantId: result.tenantId,
    });
    return res;
  } catch {
    return NextResponse.json({ status: 'registered', signInRequired: true });
  }
}
