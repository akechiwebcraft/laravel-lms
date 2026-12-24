'use client';

import { useState } from 'react';
import Link from 'next/link';
import type { Route } from 'next';
import { useRouter } from 'next/navigation';
import { useTranslations } from 'next-intl';
import type { AssignmentList, AssignmentStatus, AssignmentType, SubmissionKind } from '@akechi/contracts';
import { Button, Can, controlClass, Dialog, EmptyState, Field, Input, Select } from '@akechi/ui';
import { Icon } from '../../../components/ui/icon';
import { ListPagination } from '../../../components/ui/list-pagination';
import { pageCountOf, pageHref } from '../../../lib/page-href';
import { useFormErrors } from '../../../lib/use-form-errors';

const TYPES: AssignmentType[] = ['ASSIGNMENT', 'PROJECT', 'LAB', 'CASE_STUDY', 'HOMEWORK'];
const KINDS: SubmissionKind[] = ['TEXT', 'URL', 'FILE'];
const STATUSES: AssignmentStatus[] = ['DRAFT', 'PUBLISHED', 'CLOSED'];

/** The staff list of assignments: filters, a row each, and the create dialog. */
export function AssignmentsClient({
  initial,
  courses,
  filters,
}: {
  initial: AssignmentList;
  courses: { id: string; title: string }[];
  filters: { status: string; q: string };
}) {
  const t = useTranslations('assignments');
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const filtered = Boolean(filters.q || filters.status);

  return (
    <section aria-labelledby="assignments-heading" className="mx-auto w-full max-w-3xl">
      <header className="mb-6 flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 id="assignments-heading" className="text-xl font-semibold text-fg">
            {t('title')}
          </h1>
          <p className="mt-1 text-sm text-fg-muted">{t('subtitle')}</p>
        </div>
        <Can permission="assign.assignment.create">
          <Button onClick={() => setOpen(true)}>
            <Icon name="Plus" size={16} />
            {t('create')}
          </Button>
        </Can>
      </header>

      <form
        method="get"
        role="search"
        aria-label={t('filters.label')}
        className="mb-4 grid gap-3 rounded-lg border border-border bg-surface p-4 sm:grid-cols-3"
      >
        <div className="space-y-1.5 sm:col-span-2">
          <label htmlFor="assignment-q" className="block text-sm font-medium text-fg">
            {t('filters.search')}
          </label>
          <input
            id="assignment-q"
            name="q"
            type="search"
            defaultValue={filters.q}
            className={controlClass('md')}
          />
        </div>
        <div className="space-y-1.5">
          <label htmlFor="assignment-status" className="block text-sm font-medium text-fg">
            {t('filters.status')}
          </label>
          <select
            id="assignment-status"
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
        <div className="sm:col-span-3 sm:justify-self-end">
          <Button type="submit" variant="secondary">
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
              ? { label: t('filters.clear'), href: '/assignments' }
              : { label: t('create'), onClick: () => setOpen(true) }
          }
        />
      ) : (
        <ul className="space-y-3">
          {initial.items.map((assignment) => (
            <li key={assignment.id} className="rounded-lg border border-border bg-surface p-4">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="min-w-0">
                  <h2 className="text-sm font-semibold text-fg">
                    <Link
                      href={`/assignments/${assignment.id}` as Route}
                      className="rounded hover:text-brand hover:underline focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand"
                    >
                      {assignment.title}
                    </Link>
                  </h2>
                  <p className="mt-1 text-sm text-fg-muted">
                    {assignment.courseTitle ?? ''} · {t(`type.${assignment.type}`)}
                  </p>
                  <p className="mt-2 flex flex-wrap gap-x-3 gap-y-1 text-xs text-fg-muted">
                    <span>{t('outOf', { marks: assignment.maxMarks })}</span>
                    <span>
                      {assignment.dueAt
                        ? t('dueOn', { date: new Date(assignment.dueAt).toLocaleDateString() })
                        : t('noDeadline')}
                    </span>
                    <span>
                      {t('gradedOf', {
                        graded: assignment.gradedCount,
                        total: assignment.submissionCount,
                      })}
                    </span>
                  </p>
                </div>
                <span className="shrink-0 rounded-full border border-border px-2 py-0.5 text-xs font-medium text-fg-muted">
                  {t(`status.${assignment.status}`)}
                </span>
              </div>
            </li>
          ))}
        </ul>
      )}

      <ListPagination
        page={initial.page}
        pageCount={pageCountOf(initial)}
        label={t('pagination')}
        hrefFor={(n) => pageHref('/assignments', filters, n)}
      />

      {open ? (
        <CreateDialog
          courses={courses}
          onClose={() => setOpen(false)}
          onCreated={(id) => {
            setOpen(false);
            router.push(`/assignments/${id}` as Route);
          }}
        />
      ) : null}
    </section>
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
  const t = useTranslations('assignments');
  const tc = useTranslations('common');
  const [title, setTitle] = useState('');
  const [courseId, setCourseId] = useState(courses[0]?.id ?? '');
  const [type, setType] = useState<AssignmentType>('ASSIGNMENT');
  const [submissionKind, setSubmissionKind] = useState<SubmissionKind>('TEXT');
  const [maxMarks, setMaxMarks] = useState('10');
  const [busy, setBusy] = useState(false);
  const { message: error, fieldError, capture, fail, reset } = useFormErrors();

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    reset();
    try {
      const res = await fetch('/api/assign/assignments', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        // No deadline yet, so the late policy has to be ALLOWED — the contract refuses a blocking
        // policy with nothing to enforce, and the detail page is where a due date is set.
        body: JSON.stringify({
          courseId,
          title,
          type,
          submissionKind,
          maxMarks: Number(maxMarks),
          latePolicy: 'ALLOWED',
        }),
      });
      if (!res.ok) {
        // Capture rather than throw: the response names the field, and a thrown string can only
        // carry the sentence. The catch below now only sees transport failures.
        await capture(res);
        return;
      }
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
        // No footer at all when there is nothing to submit: a Save button beside "you have no
        // courses" is a control that cannot do anything, which reads as a fault rather than as
        // a precondition.
        courses.length === 0 ? (
          <Button type="button" variant="secondary" onClick={onClose}>
            {tc('close')}
          </Button>
        ) : (
          <>
            <Button type="button" variant="secondary" onClick={onClose}>
              {tc('cancel')}
            </Button>
            <Button type="submit" form="assignment-form" loading={busy} disabled={title.trim().length < 3}>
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
        <p className="text-sm text-fg-muted">{t('form.noCourses')}</p>
      ) : (
        <form id="assignment-form" onSubmit={(e) => void submit(e)} className="space-y-4">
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
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label={t('form.type')} error={fieldError('type')}>
              <Select value={type} onChange={(e) => setType(e.target.value as AssignmentType)}>
                {TYPES.map((option) => (
                  <option key={option} value={option}>
                    {t(`type.${option}`)}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label={t('form.submissionKind')} error={fieldError('submissionKind')}>
              <Select
                value={submissionKind}
                onChange={(e) => setSubmissionKind(e.target.value as SubmissionKind)}
              >
                {KINDS.map((option) => (
                  <option key={option} value={option}>
                    {t(`kind.${option}`)}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label={t('form.maxMarks')} error={fieldError('maxMarks')}>
              <Input
                type="number"
                min={1}
                step="0.5"
                value={maxMarks}
                onChange={(e) => setMaxMarks(e.target.value)}
              />
            </Field>
          </div>
        </form>
      )}
    </Dialog>
  );
}
