'use client';

import { useState } from 'react';
import { useTranslations } from 'next-intl';
import { renderCertificateText, type CertificateTemplate } from '@akechi/contracts';
import { Button, controlClass } from '@akechi/ui';
import { problemMessage } from '../../../lib/problem';
import { useRefresh } from '../../../lib/use-refresh';

const inputClass = controlClass('md');

/**
 * Writing the wording a certificate will carry (E17).
 *
 * This form is what was missing: the API, the permission and the BFF route for
 * `cert.template.manage` all existed, and there was no way to reach them — so on a fresh
 * institute the templates list was empty, "Issue" was disabled, and the whole module was
 * unreachable through the product.
 *
 * The preview runs the *same* `renderCertificateText` the issued certificate does, over sample
 * values. A preview produced by a second implementation is worse than none, because it is
 * believed.
 *
 * Editing a template does not change certificates already issued: the wording is copied onto the
 * row at issue. That is stated in the panel rather than left to be discovered, because the
 * opposite assumption — "fix the typo and every certificate updates" — is the reasonable one.
 */
export function TemplateEditor({
  template,
  onDone,
}: {
  template: CertificateTemplate | null;
  onDone: () => void;
}) {
  const t = useTranslations('certificates');
  const tc = useTranslations('common');
  const { refresh, refreshing } = useRefresh();

  const [name, setName] = useState(template?.name ?? '');
  const [title, setTitle] = useState(template?.title ?? '');
  const [body, setBody] = useState(
    template?.body ??
      'This is to certify that {{learner}} has successfully completed {{course}} on {{date}}.',
  );
  const [signatoryName, setSignatoryName] = useState(template?.signatoryName ?? '');
  const [signatoryTitle, setSignatoryTitle] = useState(template?.signatoryTitle ?? '');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const preview = renderCertificateText(body, {
    learner: t('preview.learner'),
    course: t('preview.course'),
    date: new Date().toLocaleDateString(),
    code: 'ABCD1234EFGH',
  });

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(
        template ? `/api/cert/certificate-templates/${template.id}` : '/api/cert/certificate-templates',
        {
          method: template ? 'PATCH' : 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({
            name,
            title,
            body,
            signatoryName: signatoryName.trim() || null,
            signatoryTitle: signatoryTitle.trim() || null,
          }),
        },
      );
      if (!res.ok) throw new Error(await problemMessage(res));
      onDone();
      refresh();
    } catch (err) {
      setError(err instanceof Error && err.message ? err.message : tc('error'));
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={(event) => void submit(event)} className="rounded-lg border border-border bg-surface p-4">
      <h3 className="text-sm font-semibold text-fg">{template ? t('editTemplate') : t('newTemplate')}</h3>

      {error ? (
        <p role="alert" className="mt-3 text-sm text-danger-text">
          {error}
        </p>
      ) : null}

      <div className="mt-3 space-y-3">
        <div>
          <label htmlFor="template-name" className="mb-1 block text-sm font-medium text-fg">
            {t('form.name')}
          </label>
          <input
            id="template-name"
            className={inputClass}
            value={name}
            onChange={(event) => setName(event.target.value)}
            required
            minLength={3}
            maxLength={160}
          />
          <p className="mt-1 text-xs text-fg-muted">{t('form.nameHint')}</p>
        </div>

        <div>
          <label htmlFor="template-title" className="mb-1 block text-sm font-medium text-fg">
            {t('form.title')}
          </label>
          <input
            id="template-title"
            className={inputClass}
            value={title}
            onChange={(event) => setTitle(event.target.value)}
            required
            minLength={3}
            maxLength={200}
          />
        </div>

        <div>
          <label htmlFor="template-body" className="mb-1 block text-sm font-medium text-fg">
            {t('form.body')}
          </label>
          <textarea
            id="template-body"
            className="min-h-28 w-full rounded-md border border-border bg-surface p-3 text-sm text-fg focus:border-brand focus:outline-none focus:ring-1 focus:ring-brand"
            value={body}
            onChange={(event) => setBody(event.target.value)}
            required
            minLength={10}
            maxLength={2000}
            aria-describedby="template-body-hint"
          />
          <p id="template-body-hint" className="mt-1 text-xs text-fg-muted">
            {t('form.bodyHint')}
          </p>
        </div>

        <div className="grid gap-3 sm:grid-cols-2">
          <div>
            <label htmlFor="template-signatory" className="mb-1 block text-sm font-medium text-fg">
              {t('form.signatoryName')}
            </label>
            <input
              id="template-signatory"
              className={inputClass}
              value={signatoryName}
              onChange={(event) => setSignatoryName(event.target.value)}
              maxLength={160}
            />
          </div>
          <div>
            <label htmlFor="template-signatory-title" className="mb-1 block text-sm font-medium text-fg">
              {t('form.signatoryTitle')}
            </label>
            <input
              id="template-signatory-title"
              className={inputClass}
              value={signatoryTitle}
              onChange={(event) => setSignatoryTitle(event.target.value)}
              maxLength={160}
            />
          </div>
        </div>
      </div>

      <section aria-labelledby="template-preview-heading" className="mt-4 border-t border-border pt-4">
        <h4
          id="template-preview-heading"
          className="text-xs font-semibold uppercase tracking-wide text-fg-muted"
        >
          {t('form.preview')}
        </h4>
        <div className="mt-2 rounded-md border border-border p-4 text-center">
          <p className="text-base font-semibold text-fg">{title || t('form.titlePlaceholder')}</p>
          <p className="mt-2 whitespace-pre-wrap text-sm text-fg">{preview}</p>
          {signatoryName ? (
            <p className="mt-4 text-sm text-fg-muted">
              {signatoryName}
              {signatoryTitle ? ` · ${signatoryTitle}` : ''}
            </p>
          ) : null}
        </div>
        <p className="mt-2 text-xs text-fg-muted">{t('form.frozenNote')}</p>
      </section>

      <div className="mt-4 flex gap-2">
        <Button type="submit" size="sm" loading={busy || refreshing}>
          {template ? t('form.save') : t('form.create')}
        </Button>
        <Button type="button" size="sm" variant="secondary" onClick={onDone}>
          {tc('cancel')}
        </Button>
      </div>
    </form>
  );
}
