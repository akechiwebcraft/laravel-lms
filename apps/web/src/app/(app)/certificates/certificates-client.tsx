'use client';

import { useState } from 'react';
import { useTranslations } from 'next-intl';
import type { CertificateList, CertificateTemplate } from '@akechi/contracts';
import { Button, Can, Dialog, EmptyState, Field, Input, Select, usePrompt } from '@akechi/ui';
import { Icon } from '../../../components/ui/icon';
import { problemMessage } from '../../../lib/problem';
import { useRefresh } from '../../../lib/use-refresh';
import { TemplateEditor } from './template-editor';
import { useFormErrors } from '../../../lib/use-form-errors';

/**
 * The staff view: the wording templates, everything issued, and the two acts that matter —
 * issuing (refused unless the learner has completed the course) and revoking (which keeps the
 * record, because a certificate withdrawn is not a certificate that never existed).
 */
export function CertificatesClient({
  certificates,
  templates,
  courses,
}: {
  certificates: CertificateList;
  templates: CertificateTemplate[];
  courses: { id: string; title: string }[];
}) {
  const t = useTranslations('certificates');
  const tc = useTranslations('common');
  const prompt = usePrompt();
  const { refresh, refreshing } = useRefresh();
  const [issuing, setIssuing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // `null` = closed, `'new'` = creating, otherwise the template being edited.
  const [editing, setEditing] = useState<string | null>(null);

  async function removeTemplate(id: string) {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(`/api/cert/certificate-templates/${id}`, { method: 'DELETE' });
      if (!res.ok) throw new Error(await problemMessage(res));
      refresh();
    } catch (err) {
      setError(err instanceof Error && err.message ? err.message : tc('error'));
    } finally {
      setBusy(false);
    }
  }

  async function revoke(id: string) {
    // The reason is recorded and shown on the public verification page, so it is worth a field
    // that can actually be required. `window.prompt` accepted a single space, and on the mobile
    // browsers that suppress it entirely returned null — the button simply did nothing.
    const reason = await prompt({
      title: t('revokeTitle'),
      description: t('revokeBody'),
      label: t('revokePrompt'),
      multiline: true,
      minLength: 3,
      confirmLabel: t('revoke'),
      cancelLabel: tc('cancel'),
      tone: 'danger',
    });
    if (!reason) return;
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(`/api/cert/certificates/${id}/revoke`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ reason }),
      });
      if (!res.ok) throw new Error(await problemMessage(res));
      refresh();
    } catch (err) {
      setError(err instanceof Error && err.message ? err.message : tc('error'));
    } finally {
      setBusy(false);
    }
  }

  return (
    <section aria-labelledby="certificates-heading" className="mx-auto w-full max-w-3xl">
      <header className="mb-6 flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 id="certificates-heading" className="text-xl font-semibold text-fg">
            {t('title')}
          </h1>
          <p className="mt-1 text-sm text-fg-muted">{t('subtitle')}</p>
        </div>
        <Can permission="cert.certificate.issue">
          <Button onClick={() => setIssuing(true)} disabled={templates.length === 0}>
            <Icon name="Award" size={16} />
            {t('issue')}
          </Button>
        </Can>
      </header>

      {error ? (
        <p role="alert" className="mb-4 rounded-md border border-danger/40 p-3 text-sm text-danger">
          {error}
        </p>
      ) : null}

      <section aria-labelledby="templates-heading" className="mb-8">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <h2 id="templates-heading" className="text-sm font-semibold text-fg">
            {t('templates')}
          </h2>
          <Can permission="cert.template.manage">
            <Button
              size="sm"
              variant="secondary"
              onClick={() => setEditing(editing === 'new' ? null : 'new')}
            >
              {t('newTemplate')}
            </Button>
          </Can>
        </div>

        {templates.length === 0 && editing !== 'new' ? (
          // Not an aside: with no template nothing can be issued at all, so this names the next
          // step rather than reporting an empty list.
          <p className="text-sm text-fg-muted">{t('noTemplates')}</p>
        ) : null}

        {editing === 'new' ? (
          <div className="mb-3">
            <TemplateEditor template={null} onDone={() => setEditing(null)} />
          </div>
        ) : null}

        {templates.length > 0 ? (
          <ul className="space-y-2">
            {templates.map((template) =>
              editing === template.id ? (
                <li key={template.id}>
                  <TemplateEditor template={template} onDone={() => setEditing(null)} />
                </li>
              ) : (
                <li key={template.id} className="rounded-lg border border-border bg-surface p-3">
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="text-sm font-medium text-fg">{template.name}</p>
                      <p className="mt-1 text-sm text-fg-muted">{template.title}</p>
                      <p className="mt-1 text-xs text-fg-muted">
                        {t('issuedCount', { count: template.issuedCount })}
                      </p>
                    </div>
                    <Can permission="cert.template.manage">
                      <div className="flex shrink-0 gap-2">
                        <Button size="sm" variant="secondary" onClick={() => setEditing(template.id)}>
                          {t('editTemplate')}
                        </Button>
                        {/* Removing a template never touches what it has already produced —
                            the wording lives on each issued certificate. */}
                        <Button
                          size="sm"
                          variant="secondary"
                          loading={busy || refreshing}
                          onClick={() => void removeTemplate(template.id)}
                        >
                          {tc('delete')}
                        </Button>
                      </div>
                    </Can>
                  </div>
                </li>
              ),
            )}
          </ul>
        ) : null}
      </section>

      <h2 className="mb-3 text-sm font-semibold text-fg">{t('issued')}</h2>
      {certificates.items.length === 0 ? (
        <EmptyState
          title={t('empty.title')}
          description={t('empty.body')}
          action={{ label: t('issue'), onClick: () => setIssuing(true) }}
        />
      ) : (
        <ul className="space-y-3">
          {certificates.items.map((certificate) => (
            <li key={certificate.id} className="rounded-lg border border-border bg-surface p-4">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="min-w-0">
                  <p className="text-sm font-semibold text-fg">{certificate.learnerName}</p>
                  <p className="mt-1 text-sm text-fg-muted">{certificate.courseTitle}</p>
                  <p className="mt-2 font-mono text-xs text-fg-muted">{certificate.code}</p>
                  <p className="mt-1 text-xs text-fg-muted">
                    {t('issuedOn', { date: new Date(certificate.issuedAt).toLocaleDateString() })}
                  </p>
                  {certificate.revokedAt ? (
                    <p className="mt-1 text-xs text-danger">
                      {t('revokedOn', {
                        date: new Date(certificate.revokedAt).toLocaleDateString(),
                        reason: certificate.revokedReason ?? '',
                      })}
                    </p>
                  ) : null}
                </div>
                <div className="flex shrink-0 items-center gap-2">
                  <a
                    href={`/verify/${certificate.code}`}
                    target="_blank"
                    rel="noreferrer noopener"
                    className="rounded text-sm text-brand underline focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand"
                  >
                    {t('verifyLink')}
                  </a>
                  {!certificate.revokedAt ? (
                    <Can permission="cert.certificate.revoke">
                      <Button
                        size="sm"
                        variant="ghost"
                        loading={busy || refreshing}
                        onClick={() => void revoke(certificate.id)}
                      >
                        {t('revoke')}
                      </Button>
                    </Can>
                  ) : null}
                </div>
              </div>
            </li>
          ))}
        </ul>
      )}

      {issuing ? (
        <IssueDialog
          templates={templates}
          courses={courses}
          onClose={() => setIssuing(false)}
          onIssued={() => {
            setIssuing(false);
            refresh();
          }}
        />
      ) : null}
    </section>
  );
}

function IssueDialog({
  templates,
  courses,
  onClose,
  onIssued,
}: {
  templates: CertificateTemplate[];
  courses: { id: string; title: string }[];
  onClose: () => void;
  onIssued: () => void;
}) {
  const t = useTranslations('certificates');
  const tc = useTranslations('common');
  const [courseId, setCourseId] = useState(courses[0]?.id ?? '');
  const [templateId, setTemplateId] = useState(templates[0]?.id ?? '');
  const [userId, setUserId] = useState('');
  const [busy, setBusy] = useState(false);
  const { message: error, fieldError, capture, fail, reset } = useFormErrors();

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    reset();
    try {
      const res = await fetch('/api/cert/certificates', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ courseId, templateId, userId }),
      });
      if (!res.ok) {
        await capture(res);
        return;
      }
      onIssued();
    } catch {
      fail(tc('error'));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog
      open
      onClose={onClose}
      title={t('issueTitle')}
      closeLabel={tc('close')}
      size="sm"
      footer={
        <>
          <Button type="button" variant="secondary" onClick={onClose}>
            {tc('cancel')}
          </Button>
          <Button
            type="submit"
            form="issue-cert-form"
            loading={busy}
            disabled={!userId || !templateId || !courseId}
          >
            {t('issue')}
          </Button>
        </>
      }
    >
      {error ? (
        <p role="alert" className="mb-3 text-sm text-danger-text">
          {error}
        </p>
      ) : null}

      <form id="issue-cert-form" onSubmit={(e) => void submit(e)} className="space-y-4">
        <Field label={t('form.course')} error={fieldError('courseId')}>
          <Select value={courseId} onChange={(e) => setCourseId(e.target.value)}>
            {courses.map((course) => (
              <option key={course.id} value={course.id}>
                {course.title}
              </option>
            ))}
          </Select>
        </Field>
        <Field label={t('form.template')} error={fieldError('templateId')}>
          <Select value={templateId} onChange={(e) => setTemplateId(e.target.value)}>
            {templates.map((template) => (
              <option key={template.id} value={template.id}>
                {template.name}
              </option>
            ))}
          </Select>
        </Field>
        {/*
          The hint moves into `<Field hint>`, which is what actually connects it to the input via
          `aria-describedby`. As a loose `<p>` underneath it was invisible to a screen reader —
          the one instruction saying what this field wants, readable only if you could see it.
        */}
        <Field label={t('form.learner')} hint={t('form.learnerHint')} required error={fieldError('userId')}>
          <Input required value={userId} onChange={(e) => setUserId(e.target.value)} />
        </Field>
      </form>
    </Dialog>
  );
}
