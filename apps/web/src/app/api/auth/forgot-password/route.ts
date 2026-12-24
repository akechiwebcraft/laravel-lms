import { NextResponse } from 'next/server';
import { apiClient, ApiError } from '../../../../lib/server/api-client';
import { zodProblem } from '../../../../lib/server/problem-response';

/**
 * BFF "send me a reset link".
 *
 * The response is the same whether or not the address has an account — the API is
 * deliberately built that way, and this route must not undo it by mapping a 404 or a
 * mail failure to something the page would render differently. A transport failure is
 * the one honest exception: we could not even ask, so we say so.
 */
export async function POST(req: Request) {
  let email: string;
  try {
    const body = (await req.json()) as { email?: unknown };
    if (typeof body.email !== 'string' || !body.email) {
      return NextResponse.json({ error: 'Enter your email address' }, { status: 400 });
    }
    email = body.email;
  } catch (err) {
    return zodProblem(err, 'Invalid request body');
  }

  try {
    await apiClient.forgotPassword(email);
    return NextResponse.json({ sent: true });
  } catch (err) {
    // 422 means the address is not a valid email — that is about the input, not about
    // whether an account exists, so it is safe to pass back.
    if (err instanceof ApiError && err.status === 422) {
      return NextResponse.json({ error: 'Enter a valid email address' }, { status: 422 });
    }
    return NextResponse.json(
      { error: 'We could not send the email just now. Try again in a moment.' },
      { status: 502 },
    );
  }
}
