import type { InvitationPreview } from '@akechi/contracts';
import { getTranslations } from 'next-intl/server';
import { apiClient } from '../../../../lib/server/api-client';
import { AcceptInvitationForm } from './accept-invitation-form';

/**
 * Accept an invitation.
 *
 * The link is looked up server-side before anything is rendered, so the page can name the
 * institute and the address being joined — an invitation that just said "set a password"
 * asks people to trust an unlabelled form. The lookup is also what decides the shape of
 * the form: a brand-new address signs up, an address that already has an account only
 * gains a membership and must not be offered a new password.
 *
 * An invalid, expired, revoked or already-used token renders the same dead-end for all four
 * cases, because the API refuses to distinguish them.
 */
export default async function AcceptInvitationPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const t = await getTranslations();

  let preview: InvitationPreview;
  try {
    preview = await apiClient.previewInvitation(decodeURIComponent(token));
  } catch {
    return (
      <div className="w-full max-w-sm">
        <div className="mb-8 text-center">
          <span className="text-2xl font-bold text-brand">{t('common.appName')}</span>
        </div>
        <h1 className="mb-1 text-lg font-semibold text-fg">{t('auth.inviteInvalidTitle')}</h1>
        <p className="mb-4 text-sm text-fg-muted">{t('auth.inviteInvalidBody')}</p>
        <a href="/login" className="text-sm font-medium text-brand-600">
          {t('auth.backToSignIn')}
        </a>
      </div>
    );
  }

  return <AcceptInvitationForm token={decodeURIComponent(token)} preview={preview} />;
}
