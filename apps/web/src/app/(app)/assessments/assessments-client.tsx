'use client';

import { useState } from 'react';
import Link from 'next/link';
import type { Route } from 'next';
import { useRouter } from 'next/navigation';
import { useTranslations } from 'next-intl';
import type { AssessmentList, AssessmentStatus, AssessmentType } from '@akechi/contracts';
import { Button, Can, controlClass, Dialog, EmptyState, Field, Input, Select } from '@akechi/ui';
import { Icon } from '../../../components/ui/icon';
import { ListPagination } from '../../../components/ui/list-pagination';
import { pageCountOf, pageHref } from '../../../lib/page-href';
import { useFormErrors } from '../../../lib/use-form-errors';

const TYPES: AssessmentType[] = ['PRACTICE', 'GRADED', 'MOCK', 'MIDTERM', 'FINAL', 'SURVEY'];
const STATUSES: AssessmentStatus[] = ['DRAFT', 'PUBLISHED', 'CLOSED'];

/**
 * The staff list of papers: URL-driven filters, a row per assessment, and the create dialog.
 *
 * A row states the two things an author needs before opening it — what the paper is worth and
 * whether it is still editable — so the frozen ones are recognisable without a round trip.
 */
export function AssessmentsClient({
  initial,
  courses,
  filters,
}: {
  initial: AssessmentList;
  courses: { id: string; title: string }[];
  filters: { status: string; type: string; q: string };
}) {
  const t = useTranslations('assessments');
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const pageCount = pageCountOf(initial);
  const filtered = Boolean(filters.q || filters.status || filters.type);

  return (
    <section aria-labelledby="assessments-heading" className="mx-auto w-full max-w-3xl">
      <header className="mb-6 flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 id="assessments-heading" className="text-xl font-semibold text-fg">
            {t('title')}
          </h1>
          <p className="mt-1 text-sm text-fg-muted">{t('subtitle')}</p>
        </div>
        <Can permission="assess.assessment.create">
          <Button onClick={() => setOpen(true)}>
            <Icon name="Plus" size={16} />
            {t('create')}
          </Button>
        </Can>
      </header>

      {/* A plain GET form: submitting rewrites the URL and the server re-renders the list. */}
      <form
        method="get"
        role="search"
        aria-label={t('filters.label')}
        className="mb-4 grid gap-3 rounded-lg border border-border bg-surface p-4 sm:grid-cols-3"
      >
        <div className="space-y-1.5 sm:col-span-3">
          <label htmlFor="assessment-q" className="block text-sm font-medium text-fg">
            {t('filters.search')}
          </label>
          <input
            id="assessment-q"
            name="q"
            type="search"
            defaultValue={filters.q}
            className={controlClass('md')}
          />
        </div>
        <div className="space-y-1.5">
          <label htmlFor="assessment-status" className="block text-sm font-medium text-fg">
            {t('filters.status')}
          </label>
          <select
            id="assessment-status"
            name="status"
            defaultValue={filters.status}
            className={controlClass('md')}
          >
            <option value="">{t('filters.any')}</option>
            {STATUSES.map((status) => (
              <option key={status} value={status}>
                {t(`status.${status}`)}
              </option>
            ))}
          </select>
        </div>
        <div className="space-y-1.5">
          <label htmlFor="assessment-type" className="block text-sm font-medium text-fg">
            {t('filters.type')}
          </label>
          <select id="assessment-type" name="type" defaultValue={filters.type} className={controlClass('md')}>
            <option value="">{t('filters.any')}</option>
            {TYPES.map((type) => (
              <option key={type} value={type}>
                {t(`type.${type}`)}
              </option>
            ))}
          </select>
        </div>
        <div className="flex items-end">
          <Button type="submit" variant="secondary" className="w-full">
            {t('filters.apply')}
          </Button>
        </div>
      </form>

      {initial.items.length === 0 ? (
        <EmptyState
          title={filtered ? t('empty.filteredTitle') : t('empty.title')}
          description={filtered ? t('empty.filteredBody') : t('empty.body')}
          action={
            filtered
              ? { label: t('filters.clear'), href: '/assessments' }
              : { label: t('create'), onClick: () => setOpen(true) }
          }
        />
      ) : (
        <ul className="space-y-3">
          {initial.items.map((assessment) => (
            <li key={assessment.id} className="rounded-lg border border-border bg-surface">
              <div className="flex items-start gap-3 p-4">
                <Icon name="ClipboardCheck" size={18} className="mt-0.5 shrink-0 text-fg-muted" aria-hidden />
                <div className="min-w-0 flex-1">
                  <h2 className="text-sm font-semibold text-fg">
                    <Link
                      href={`/assessments/${assessment.id}` as Route}
                      className="rounded hover:text-brand hover:underline focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand"
                    >
                      {assessment.title}
                    </Link>
                  </h2>
                  <p className="mt-1 text-sm text-fg-muted">
                    {assessment.courseTitle ?? t('unknownCourse')} · {t(`type.${assessment.type}`)}
                  </p>
                  <p className="mt-2 flex flex-wrap gap-x-3 gap-y-1 text-xs text-fg-muted">
                    <span>{t('summary.questions', { count: assessment.questionCount })}</span>
                    <span>{t('summary.marks', { marks: assessment.totalMarks })}</span>
                    {assessment.timeLimitMinutes ? (
                      <span>{t('summary.minutes', { minutes: assessment.timeLimitMinutes })}</span>
                    ) : (
                      <span>{t('summary.untimed')}</span>
                    )}
                  </p>
                </div>
                <StatusBadge status={assessment.status} />
              </div>
            </li>
          ))}
        </ul>
      )}

      {/*
        This was the sentence "Page 1 of 5 · 98 in total" and nothing else — a statement that four
        more pages existed, with no way to reach any of them. At the default page size of 20, the
        21st paper an institute wrote could not be opened from this screen at all.
      */}
      <ListPagination
        page={initial.page}
        pageCount={pageCount}
        label={t('pagination')}
        hrefFor={(n) => pageHref('/assessments', filters, n)}
      />
      {pageCount > 1 ? (
        <p className="mt-2 text-center text-sm text-fg-muted">{t('total', { total: initial.total })}</p>
      ) : null}

      {open ? (
        <CreateDialog
          courses={courses}
          onClose={() => setOpen(false)}
          onCreated={(id) => {
            setOpen(false);
            router.push(`/assessments/${id}` as Route);
          }}
        />
      ) : null}
    </section>
  );
}

export function StatusBadge({ status }: { status: AssessmentStatus }) {
  const t = useTranslations('assessments');
  const tone =
    status === 'PUBLISHED'
      ? 'border-success/40 text-success'
      : status === 'CLOSED'
        ? 'border-border text-fg-muted'
        : 'border-warning/40 text-warning';
  return (
    <span className={`shrink-0 rounded-full border px-2 py-0.5 text-xs font-medium ${tone}`}>
      {t(`status.${status}`)}
    </span>
  );
}

function CreateDialog({
  courses,
  onClose,
  onCreated,
}: {
  courses: { id: string; title: string }[];
  onClose: () => void;
  onCreated: (id: string) => void;
}) {
  const t = useTranslations('assessments');
  const tc = useTranslations('common');
  const [title, setTitle] = useState('');
  const [courseId, setCourseId] = useState(courses[0]?.id ?? '');
  const [type, setType] = useState<AssessmentType>('GRADED');
  const [busy, setBusy] = useState(false);
  const { message: error, fieldError, capture, fail, reset } = useFormErrors();

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    reset();
    try {
      const res = await fetch('/api/assess/assessments', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ courseId, title, type }),
      });
      if (!res.ok) {
        // Capture rather than throw: the response names the field, and a thrown string can only
        // carry the sentence. The catch below now only sees transport failures.
        await capture(res);
        return;
      }
      // The API answers in the standard envelope; the BFF is a pipe and does not unwrap it.
      const created = (await res.json()) as { data: { id: string } };
      onCreated(created.data.id);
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
      title={t('form.createTitle')}
      closeLabel={tc('close')}
      size="sm"
      footer={
        courses.length === 0 ? (
          <Button type="button" variant="secondary" onClick={onClose}>
            {tc('close')}
          </Button>
        ) : (
          <>
            <Button type="button" variant="secondary" onClick={onClose}>
              {tc('cancel')}
            </Button>
            <Button type="submit" form="assessment-form" loading={busy} disabled={title.trim().length < 3}>
              {tc('save')}
            </Button>
          </>
        )
      }
    >
      {error ? (
        <p role="alert" className="mb-3 text-sm text-danger-text">
          {error}
        </p>
      ) : null}

      {courses.length === 0 ? (
        // Honest rather than an empty picker: a paper examines a course, so with no course in
        // reach there is nothing to create.
        <p className="text-sm text-fg-muted">{t('form.noCourses')}</p>
      ) : (
        <form id="assessment-form" onSubmit={(e) => void submit(e)} className="space-y-4">
          <Field label={t('form.name')} required error={fieldError('title')}>
            <Input required minLength={3} value={title} onChange={(e) => setTitle(e.target.value)} />
          </Field>
          <Field label={t('form.course')} error={fieldError('courseId')}>
            <Select value={courseId} onChange={(e) => setCourseId(e.target.value)}>
              {courses.map((course) => (
                <option key={course.id} value={course.id}>
                  {course.title}
                </option>
              ))}
            </Select>
          </Field>
          <Field label={t('form.type')} error={fieldError('type')}>
            <Select value={type} onChange={(e) => setType(e.target.value as AssessmentType)}>
              {TYPES.map((option) => (
                <option key={option} value={option}>
                  {t(`type.${option}`)}
                </option>
              ))}
            </Select>
          </Field>
        </form>
      )}
    </Dialog>
  );
}
