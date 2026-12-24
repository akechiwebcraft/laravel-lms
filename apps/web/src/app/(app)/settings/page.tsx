import { getTranslations } from 'next-intl/server';
import { ErrorState } from '@akechi/ui';
import { readSession } from '../../../lib/server/session';
import { apiClient, ApiError } from '../../../lib/server/api-client';
import { LanguagePanel } from './language-panel';
import { NotificationPreferencesPanel } from './notification-preferences-panel';
import { SavedSearchesPanel } from './saved-searches-panel';
import { SecurityPanel } from './security-panel';

/**
 * Personal settings (E11.3) — every signed-in role has this page (nav permission null).
 * First resident: notification channel preferences. Server component fetches the
 * effective matrix with the session token; the client panel below mutates through the
 * BFF. Profile/password/MFA sections join here with their identity slices.
 */
export default async function SettingsPage() {
  const session = await readSession();
  if (!session) return null;

  const t = await getTranslations('settings');

  let preferences;
  try {
    preferences = await apiClient.getNotificationPreferences(session.accessToken);
  } catch (err) {
    if (err instanceof ApiError) return <ErrorState title={t('loadError')} />;
    return <ErrorState title={t('loadError')} />;
  }

  // Saved searches (E10.5) are supplementary: a role without `search.saved.view` gets a 403
  // here, and the right answer is to render the rest of the page rather than fail all of it.
  let savedSearches;
  try {
    savedSearches = await apiClient.listSavedSearches(session.accessToken);
  } catch {
    savedSearches = undefined;
  }

  // Account security. `me` supplies `mfaEnabled` (the panel must not guess at it) and the
  // session list is a separate call that may fail on its own without costing the panel.
  const [me, sessions] = await Promise.all([
    apiClient.me(session.accessToken).catch(() => null),
    apiClient.listSessions(session.accessToken).catch(() => null),
  ]);

  return (
    <div className="mx-auto max-w-2xl space-y-6">
      <div>
        <h1 className="text-xl font-semibold text-fg">{t('title')}</h1>
        <p className="mt-1 text-sm text-fg-muted">{t('subtitle')}</p>
      </div>
      {/*
        Language sits above the rest because it changes what the rest of this page says. `me.user`
        is the authority on the current locale rather than the session snapshot: the cookie holds
        what was true at sign-in, and this is the one screen that can make it stale.
      */}
      {me && <LanguagePanel current={me.user.locale} />}
      {me && <SecurityPanel user={me.user} sessions={sessions} />}
      <NotificationPreferencesPanel initial={preferences} />
      {savedSearches && <SavedSearchesPanel initial={savedSearches} />}
    </div>
  );
}
