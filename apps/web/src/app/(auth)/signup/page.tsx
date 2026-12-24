import { getTranslations } from 'next-intl/server';
import { headers } from 'next/headers';
import type { RegisterableRole } from '@akechi/contracts';
import { apiClient } from '../../../lib/server/api-client';
import { SignupForm } from './signup-form';

/**
 * Sign-up (FR-IDN-1).
 *
 * A server component so the page can ask the API which roles this tenant's sign-up form
 * may offer before rendering the select — the same reason `LoginPage` asks for the OAuth
 * providers first. An empty list means this address has no institute resolved (the
 * platform's own root domain, for instance): the form still renders, `SignupForm` says so,
 * and nothing is fabricated in its place (CLAUDE.md rule 16).
 */
export default async function SignupPage() {
  const t = await getTranslations('auth');

  let roles: RegisterableRole[] = [];
  try {
    // The BFF's own call to the API always goes to one fixed internal address, so the
    // visitor's real host has to be forwarded explicitly — see `apiClient.registerableRoles`.
    const host = (await headers()).get('host') ?? undefined;
    ({ roles } = await apiClient.registerableRoles(host));
  } catch {
    // Falls through to the empty list — SignupForm renders its own "not available here" state.
  }

  return <SignupForm roles={roles} unavailableMessage={roles.length === 0 ? t('signUpUnavailable') : undefined} />;
}
