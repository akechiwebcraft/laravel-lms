import { getTranslations } from 'next-intl/server';
import { ErrorState } from '@akechi/ui';
import { readSession } from '../../../../lib/server/session';
import { apiClient, ApiError } from '../../../../lib/server/api-client';

/**
 * The SOC 2 evidence pack (E28).
 *
 * A server component with no client half, because there is nothing to press: it is a reading of
 * the institute's own tables at this moment.
 *
 * The screen's whole job is the split it renders. A **measured** control shows a number and names
 * the table it came from. An **unmeasured** one shows no number at all and says where the evidence
 * actually lives — because a compliance page that reported green for backups it never checked
 * would be pasted into a questionnaire by somebody who trusted it.
 */
export default async function EvidencePage() {
  const session = await readSession();
  if (!session) return null;

  const t = await getTranslations('evidence');

  let pack;
  try {
    pack = await apiClient.soc2Evidence(session.accessToken);
  } catch (err) {
    if (err instanceof ApiError && err.status === 403) {
      return <ErrorState title={t('noAccess.title')} description={t('noAccess.body')} />;
    }
    return <ErrorState title={t('loadError')} />;
  }

  const measured = pack.controls.filter((control) => control.state === 'measured');
  const unmeasured = pack.controls.filter((control) => control.state === 'unmeasured');

  return (
    <section aria-labelledby="evidence-heading" className="mx-auto w-full max-w-3xl">
      <header className="mb-6">
        <h1 id="evidence-heading" className="text-xl font-semibold text-fg">
          {t('title')}
        </h1>
        <p className="mt-1 text-sm text-fg-muted">{t('subtitle')}</p>
        <p className="mt-2 text-xs text-fg-muted">
          {t('generated', { at: new Date(pack.generatedAt).toLocaleString('en-IN') })}
        </p>
      </header>

      <h2 className="mb-2 text-sm font-semibold uppercase tracking-wide text-fg-muted">{t('measured')}</h2>
      <ul className="mb-8 space-y-2">
        {measured.map((control) => (
          <li
            key={control.key}
            className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-border bg-surface p-3"
          >
            <div className="min-w-0">
              <p className="font-medium text-fg">{t(`control.${control.key}` as 'control.ACCESS_CONTROL')}</p>
              <p className="text-xs text-fg-muted">
                {t('from', { source: control.source })}
                {control.at && ` · ${t('lastAt', { at: new Date(control.at).toLocaleDateString('en-IN') })}`}
              </p>
            </div>
            <p className="shrink-0 text-lg font-semibold text-fg">{control.value ?? '—'}</p>
          </li>
        ))}
      </ul>

      <h2 className="mb-2 text-sm font-semibold uppercase tracking-wide text-fg-muted">{t('unmeasured')}</h2>
      <p className="mb-2 text-sm text-fg-muted">{t('unmeasuredNote')}</p>
      <ul className="space-y-2">
        {unmeasured.map((control) => (
          <li key={control.key} className="rounded-lg border border-border bg-surface-muted p-3">
            <p className="font-medium text-fg">{t(`control.${control.key}` as 'control.BACKUP_RECOVERY')}</p>
            <p className="text-xs text-fg-muted">{t('evidenceLives', { where: control.source })}</p>
          </li>
        ))}
      </ul>

      <p className="mt-6 text-xs text-fg-muted">{t('honesty')}</p>
    </section>
  );
}
