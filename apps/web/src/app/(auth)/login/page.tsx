import { getTranslations } from 'next-intl/server';
import type { OAuthProviderKey } from '@akechi/contracts';
import { apiClient } from '../../../lib/server/api-client';
import { LoginForm } from './login-form';

/**
 * Sign-in.
 *
 * A server component so the page can ask the API which OAuth providers are actually
 * configured before rendering any of them — a "Continue with Google" button with no
 * credentials behind it is a button that only ever fails (CLAUDE.md rule 16). The form
 * itself is a client component; this shell just supplies that answer and any message
 * handed back by a redirect (a failed OAuth handoff, for instance).
 */
export default async function LoginPage({
  searchParams,
}: {
  searchParams: Promise<{ error?: string; reason?: string }>;
}) {
  const { error, reason } = await searchParams;
  const t = await getTranslations('auth');

  /*
   * Say why they are here.
   *
   * The middleware now ends a session on the idle limit or the absolute cap, and being returned
   * to a sign-in form with no explanation is indistinguishable from being signed out by a bug —
   * people retry, then assume the product logged them out at random. The reason comes from the
   * redirect, and only two values are honoured: anything else is ignored rather than echoed, so
   * the query string cannot be used to put arbitrary text on the sign-in page.
   */
  const timeoutMessage =
    reason === 'idle' ? t('signedOutIdle') : reason === 'expired' ? t('signedOutExpired') : undefined;

  let providers: OAuthProviderKey[] = [];
  try {
    ({ providers } = await apiClient.oauthProviders());
  } catch {
    // The password form is the one thing that must always render. If the API cannot be
    // reached the submit will report it; hiding the providers is the right degradation.
  }

  return <LoginForm providers={providers} initialError={error} notice={timeoutMessage} />;
}
