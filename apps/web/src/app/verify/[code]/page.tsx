import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import { apiClient } from '../../../lib/server/api-client';

/**
 * Public certificate verification (E17).
 *
 * The only page in the product with no session behind it: whoever holds the code is usually an
 * employer, not a user of this LMS. It renders exactly what the API returns — what was certified,
 * to whom, when, and whether it still stands — and deliberately nothing else.
 *
 * An unknown code and a revoked one both render, with different words. "Nothing found" and
 * "withdrawn" mean very different things to the person checking.
 */
export const metadata: Metadata = { robots: { index: false, follow: false } };

export default async function VerifyCertificatePage({ params }: { params: Promise<{ code: string }> }) {
  const t = await getTranslations('verify');
  const { code } = await params;

  const result = await apiClient.verifyCertificate(code).catch(() => null);

  return (
    <main className="mx-auto flex min-h-screen w-full max-w-lg flex-col justify-center px-4 py-10">
      <section aria-labelledby="verify-heading" className="rounded-lg border border-border bg-surface p-6">
        <h1 id="verify-heading" className="text-lg font-semibold text-fg">
          {t('title')}
        </h1>

        {!result || !result.valid ? (
          <>
            <p className="mt-3 text-sm font-medium text-danger">{t('notValid')}</p>
            <p className="mt-1 text-sm text-fg-muted">{result?.reason ?? t('unavailable')}</p>
            {result?.revokedAt ? (
              <p className="mt-3 text-sm text-fg-muted">
                {t('revokedOn', { date: new Date(result.revokedAt).toLocaleDateString() })}
              </p>
            ) : null}
          </>
        ) : (
          <>
            <p className="mt-3 text-sm font-medium text-success">{t('valid')}</p>
            <dl className="mt-4 space-y-3 text-sm">
              <div>
                <dt className="text-fg-muted">{t('learner')}</dt>
                <dd className="font-medium text-fg">{result.learnerName}</dd>
              </div>
              <div>
                <dt className="text-fg-muted">{t('course')}</dt>
                <dd className="font-medium text-fg">{result.courseTitle}</dd>
              </div>
              <div>
                <dt className="text-fg-muted">{t('issued')}</dt>
                <dd className="font-medium text-fg">
                  {result.issuedAt ? new Date(result.issuedAt).toLocaleDateString() : ''}
                </dd>
              </div>
            </dl>
          </>
        )}

        <p className="mt-6 border-t border-border pt-4 font-mono text-xs text-fg-muted">
          {t('code', { code })}
        </p>
      </section>
    </main>
  );
}
