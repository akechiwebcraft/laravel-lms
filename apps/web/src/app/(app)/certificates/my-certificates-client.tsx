'use client';

import { useTranslations } from 'next-intl';
import type { CertificateList } from '@akechi/contracts';
import { EmptyState } from '@akechi/ui';

/**
 * A learner's own certificates, printed from the wording frozen at issue — so what they see here
 * is exactly what a verifier sees, down to the sentence.
 */
export function MyCertificatesClient({ certificates }: { certificates: CertificateList }) {
  const t = useTranslations('certificates');

  if (certificates.items.length === 0) {
    return (
      <EmptyState
        title={t('mine.empty.title')}
        description={t('mine.empty.body')}
        action={{ label: t('mine.empty.action'), href: '/learn' }}
      />
    );
  }

  return (
    <section aria-labelledby="my-certificates-heading" className="mx-auto w-full max-w-3xl">
      <header className="mb-6">
        <h1 id="my-certificates-heading" className="text-xl font-semibold text-fg">
          {t('mine.title')}
        </h1>
        <p className="mt-1 text-sm text-fg-muted">{t('mine.subtitle')}</p>
      </header>

      <ul className="space-y-4">
        {certificates.items.map((certificate) => (
          <li key={certificate.id} className="rounded-lg border border-border bg-surface p-6 text-center">
            <h2 className="text-lg font-semibold text-fg">{certificate.title}</h2>
            <p className="mt-3 whitespace-pre-wrap text-sm text-fg">{certificate.body}</p>
            {certificate.signatoryName ? (
              <p className="mt-5 text-sm text-fg-muted">
                {certificate.signatoryName}
                {certificate.signatoryTitle ? ` · ${certificate.signatoryTitle}` : ''}
              </p>
            ) : null}
            <p className="mt-5 border-t border-border pt-3 font-mono text-xs text-fg-muted">
              {certificate.code}
            </p>
            {certificate.revokedAt ? (
              <p className="mt-2 text-sm text-danger">{t('mine.revoked')}</p>
            ) : (
              <a
                href={`/verify/${certificate.code}`}
                target="_blank"
                rel="noreferrer noopener"
                className="mt-2 inline-block rounded text-sm text-brand underline focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand"
              >
                {t('mine.share')}
              </a>
            )}
          </li>
        ))}
      </ul>
    </section>
  );
}
