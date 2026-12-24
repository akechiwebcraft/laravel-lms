'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import type { Route } from 'next';
import { useRouter } from 'next/navigation';
import { useTranslations } from 'next-intl';
import {
  ACCESS_DAYS_MAX,
  type Category,
  type Course,
  type CourseLevel,
  type CourseList,
  fromMajor,
  money,
  format as formatMoney,
  toMajor,
} from '@akechi/contracts';
import {
  Button,
  Can,
  controlClass,
  DataTable,
  Dialog,
  EmptyState,
  Field,
  Input,
  Select,
  Textarea,
  useCan,
  useConfirm,
} from '@akechi/ui';
import { useTableLabels } from '../../../../lib/use-table-labels';
import { Icon } from '../../../../components/ui/icon';
import { ListPagination } from '../../../../components/ui/list-pagination';
import { formatDate } from '../../../../lib/format';
import { pageCountOf, pageHref } from '../../../../lib/page-href';
import { useFormErrors } from '../../../../lib/use-form-errors';
import { useRefresh } from '../../../../lib/use-refresh';

const LEVELS: CourseLevel[] = ['BEGINNER', 'INTERMEDIATE', 'ADVANCED'];

interface FormState {
  title: string;
  summary: string;
  description: string;
  level: CourseLevel;
  language: string;
  priceMajor: string;
  durationMinutes: string;
  accessDays: string;
  categoryId: string;
  selfEnrolment: boolean;
}

const EMPTY_FORM: FormState = {
  title: '',
  summary: '',
  description: '',
  level: 'BEGINNER',
  language: 'en',
  priceMajor: '',
  durationMinutes: '',
  accessDays: '',
  categoryId: '',
  selfEnrolment: false,
};

/**
 * Course management client. The list itself is server-rendered (RSC) and passed in as
 * `initial`; after any write we call `refresh()` so the server re-fetches and this component
 * re-renders from fresh props — no client-side cache to drift. The refresh runs in a transition
 * (`useRefresh`), so the button stays busy until the new rows are actually on screen rather than
 * until the request returns. Every mutating control is wrapped in `<Can>` (UX only; the API guard
 * is the real boundary).
 */
export function CoursesClient({
  initial,
  categories,
  activeCategoryId,
  autoCreate = false,
}: {
  initial: CourseList;
  categories: Category[];
  activeCategoryId: string | null;
  /** Open the create dialog on arrival — the `/courses` catalog's "Create course" entry point. */
  autoCreate?: boolean;
}) {
  const t = useTranslations('courses');
  const tc = useTranslations('common');
  const tableLabels = useTableLabels();
  // Both: `router` navigates (the category filter is a URL change), `refresh` re-renders the
  // current URL after a write. Different jobs that happen to live on the same object.
  const router = useRouter();
  const { refresh } = useRefresh();
  const { can } = useCan();
  const courses = initial.items;

  const [editing, setEditing] = useState<Course | null>(null);
  const [open, setOpen] = useState(false);

  function onFilterChange(value: string) {
    router.push(value ? `/admin/courses?categoryId=${value}` : '/admin/courses');
  }

  function openCreate() {
    setEditing(null);
    setOpen(true);
  }

  useEffect(() => {
    // `?create=1` only ever opens the dialog — it never submits on somebody's behalf — so
    // a visitor who reached it without `course.course.create` (a stale link, a shared
    // bookmark) sees the page exactly as if they had arrived without the param, not a
    // dialog whose submit is guaranteed to 403.
    if (autoCreate && can('course.course.create')) openCreate();
    // Replace, not push: landing here is not a step worth a back-button entry, and a
    // dialog re-opening every time the back button is pressed would be its own bug.
    if (autoCreate) router.replace('/admin/courses');
    // Intentionally once on mount — this mirrors the query string at the moment the page
    // was requested, not a value that should reopen the dialog on every re-render.
  }, []);

  function openEdit(course: Course) {
    setEditing(course);
    setOpen(true);
  }

  return (
    <section aria-labelledby="courses-heading" className="mx-auto w-full max-w-5xl">
      <header className="mb-6 flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 id="courses-heading" className="text-xl font-semibold text-fg">
            {t('title')}
          </h1>
          <p className="mt-1 text-sm text-fg-muted">
            {t('subtitle')} · {t('count', { count: initial.total })}
          </p>
        </div>
        <div className="flex items-center gap-2">
          {categories.length > 0 ? (
            <>
              <label htmlFor="course-category-filter" className="sr-only">
                {t('table.category')}
              </label>
              <select
                id="course-category-filter"
                value={activeCategoryId ?? ''}
                onChange={(e) => onFilterChange(e.target.value)}
                className={controlClass('sm')}
              >
                <option value="">{t('allCategories')}</option>
                {categories.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
            </>
          ) : null}
          <Can permission="course.course.create">
            <Button size="sm" onClick={openCreate}>
              <Icon name="Plus" size={16} />
              {t('new')}
            </Button>
          </Can>
        </div>
      </header>

      {courses.length === 0 ? (
        <Can
          permission="course.course.create"
          fallback={
            <EmptyState
              title={t('empty.title')}
              description={t('empty.body')}
              action={{ label: tc('retry'), onClick: () => refresh() }}
            />
          }
        >
          <EmptyState
            title={t('empty.title')}
            description={t('empty.body')}
            action={{ label: t('empty.cta'), onClick: openCreate }}
          />
        </Can>
      ) : (
        /*
          Seven columns at a 40rem minimum was the widest grid in the product — on a 360px phone
          more of it was off-screen than on it. `sortMode` is `'server'` because this list is
          paginated by the API: sorting it in memory would reorder the fifty rows this page holds
          and present the result as if it had sorted all of them.
        */
        <DataTable
          rows={courses}
          rowId={(course) => course.id}
          rowLabel={(course) => course.title}
          caption={t('title')}
          captionHidden
          sortMode="server"
          labels={tableLabels}
          columns={[
            {
              key: 'title',
              header: t('table.title'),
              cell: (course) => (
                <>
                  <Link
                    href={`/admin/courses/${course.id}` as Route}
                    className="text-fg hover:text-brand hover:underline focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand"
                  >
                    {course.title}
                  </Link>
                  <span className="block text-xs font-normal text-fg-muted">/{course.slug}</span>
                </>
              ),
            },
            {
              key: 'category',
              header: t('table.category'),
              cell: (course) => (
                <span className="text-fg-muted">{course.categoryName ?? t('uncategorised')}</span>
              ),
            },
            {
              key: 'level',
              header: t('table.level'),
              hideBelow: 'lg',
              cell: (course) => <span className="text-fg-muted">{t(`level.${course.level}`)}</span>,
            },
            {
              key: 'status',
              header: t('table.status'),
              cell: (course) => (
                <span className="inline-flex items-center rounded-full bg-surface-muted px-2 py-0.5 text-xs text-fg">
                  {t(`status.${course.status}`)}
                </span>
              ),
            },
            {
              key: 'price',
              header: t('table.price'),
              numeric: true,
              align: 'right',
              cell: (course) => formatMoney(money(course.priceMinor, course.currency)),
            },
            {
              key: 'updated',
              header: t('table.updated'),
              hideBelow: 'lg',
              cell: (course) => <span className="text-fg-muted">{formatDate(course.updatedAt)}</span>,
            },
            {
              key: 'actions',
              header: t('table.actions'),
              align: 'right',
              cell: (course) => <CourseActions course={course} onEdit={() => openEdit(course)} />,
            },
          ]}
        />
      )}

      {/*
        The header has always said "· 63 courses" while the table showed 50 and the page had no
        second page to go to. The count was right and the list was a lie.
      */}
      <ListPagination
        page={initial.page}
        pageCount={pageCountOf(initial)}
        label={t('pagination')}
        hrefFor={(n) => pageHref('/admin/courses', { categoryId: activeCategoryId }, n)}
      />

      {open ? (
        <CourseDialog
          course={editing}
          categories={categories}
          onClose={() => setOpen(false)}
          onSaved={() => {
            setOpen(false);
            refresh();
          }}
        />
      ) : null}
    </section>
  );
}

/**
 * The per-row controls. Was `CourseRow` and owned the whole `<tr>`; `DataTable` owns that now.
 *
 * Still a component rather than JSX inlined into `cell`, so each row keeps its own `busy` flag —
 * a delete in flight must disable the button on that row alone.
 */
function CourseActions({ course, onEdit }: { course: Course; onEdit: () => void }) {
  const t = useTranslations('courses');
  const { refresh, refreshing } = useRefresh();
  const tc = useTranslations('common');
  const confirm = useConfirm();
  const [busy, setBusy] = useState(false);

  async function onDelete() {
    const ok = await confirm({
      title: t('delete.title', { title: course.title }),
      description: t('delete.confirm'),
      confirmLabel: t('delete.action'),
      cancelLabel: tc('cancel'),
      tone: 'danger',
    });
    if (!ok) return;
    setBusy(true);
    try {
      const res = await fetch(`/api/courses/${course.id}`, { method: 'DELETE' });
      if (res.ok) refresh();
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="flex items-center justify-end gap-1">
      <Can permission="course.course.update">
        <Button
          size="sm"
          variant="ghost"
          onClick={onEdit}
          aria-label={`${t('form.editTitle')}: ${course.title}`}
        >
          <Icon name="FileEdit" size={16} />
        </Button>
      </Can>
      <Can permission="course.course.delete">
        <Button
          size="sm"
          variant="ghost"
          loading={busy || refreshing}
          onClick={() => void onDelete()}
          aria-label={`${t('delete.action')}: ${course.title}`}
        >
          <Icon name="Trash2" size={16} />
        </Button>
      </Can>
    </div>
  );
}

/**
 * The course form.
 *
 * The comment that stood here claimed this was "hand-rolled with the dialog contract" and listed
 * five things it did. It did three. There was no focus trap and no focus restoration, so
 * `aria-modal="true"` — a promise to assistive tech that the rest of the page is inert — was
 * simply untrue: Tab walked straight out into a page a screen-reader user had been told was
 * empty, and closing dropped a keyboard user at the top of the document. That is the second time
 * in this codebase a comment has asserted a contract the code underneath did not implement.
 */
function CourseDialog({
  course,
  categories,
  onClose,
  onSaved,
}: {
  course: Course | null;
  categories: Category[];
  onClose: () => void;
  onSaved: () => void;
}) {
  const t = useTranslations('courses');
  const tc = useTranslations('common');
  const isEdit = course !== null;
  const [form, setForm] = useState<FormState>(() =>
    course
      ? {
          title: course.title,
          summary: course.summary ?? '',
          description: course.description ?? '',
          level: course.level,
          language: course.language,
          priceMajor: course.priceMinor ? String(toMajor(money(course.priceMinor, course.currency))) : '',
          durationMinutes: course.durationMinutes != null ? String(course.durationMinutes) : '',
          accessDays: course.accessDays != null ? String(course.accessDays) : '',
          categoryId: course.categoryId ?? '',
          selfEnrolment: course.selfEnrolment,
        }
      : EMPTY_FORM,
  );
  const [busy, setBusy] = useState(false);
  const { message: error, fieldError, capture, fail, reset } = useFormErrors();

  function set<K extends keyof FormState>(key: K, value: FormState[K]) {
    setForm((f) => ({ ...f, [key]: value }));
  }

  function submit(e: React.FormEvent) {
    e.preventDefault();
    void save();
  }

  async function save() {
    setBusy(true);
    reset();
    const currency = course?.currency ?? 'INR';
    const priceMajor = form.priceMajor ? Number(form.priceMajor) : 0;
    const payload = {
      title: form.title,
      summary: form.summary || null,
      description: form.description || null,
      level: form.level,
      language: form.language,
      priceMinor: fromMajor(priceMajor, currency).amountMinor,
      currency,
      durationMinutes: form.durationMinutes ? Number(form.durationMinutes) : null,
      // Empty means no limit (lifetime access), which the API stores as null.
      accessDays: form.accessDays ? Number(form.accessDays) : null,
      categoryId: form.categoryId || null,
      selfEnrolment: form.selfEnrolment,
    };
    try {
      const res = await fetch(isEdit ? `/api/courses/${course.id}` : '/api/courses', {
        method: isEdit ? 'PATCH' : 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(payload),
      });
      if (!res.ok) {
        // This used to read `data.error` — a key the API has never sent. `ProblemFilter` puts the
        // sentence in `title` and the per-field detail in `errors[]`, so every failure here, from
        // a two-character name to a duplicate slug, surfaced as the generic "Something went wrong".
        if (!(await capture(res))) fail(tc('error'));
        return;
      }
      onSaved();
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
      title={isEdit ? t('form.editTitle') : t('form.createTitle')}
      closeLabel={tc('close')}
      footer={
        <>
          <Button type="button" variant="secondary" onClick={onClose}>
            {tc('cancel')}
          </Button>
          <Button type="submit" form="course-form" loading={busy}>
            {busy ? t('saving') : tc('save')}
          </Button>
        </>
      }
    >
      {error ? (
        <p role="alert" className="mb-3 text-sm text-danger-text">
          {error}
        </p>
      ) : null}

      <form id="course-form" onSubmit={submit} className="space-y-4">
        <Field label={t('form.title')} required error={fieldError('title')}>
          <Input
            required
            minLength={3}
            value={form.title}
            onChange={(e) => set('title', e.target.value)}
            placeholder={t('form.titlePlaceholder')}
          />
        </Field>

        <Field label={t('form.summary')} error={fieldError('summary')}>
          <Input value={form.summary} onChange={(e) => set('summary', e.target.value)} />
        </Field>

        <Field label={t('form.description')} error={fieldError('description')}>
          <Textarea rows={3} value={form.description} onChange={(e) => set('description', e.target.value)} />
        </Field>

        {categories.length > 0 ? (
          <Field label={t('form.category')} error={fieldError('categoryId')}>
            <Select value={form.categoryId} onChange={(e) => set('categoryId', e.target.value)}>
              <option value="">{t('uncategorised')}</option>
              {categories.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </Select>
          </Field>
        ) : null}

        {/* One column below 640px: two number inputs side by side at 360px leaves each about
            140px wide, which is not enough for a price with a currency in front of it. */}
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <Field label={t('form.level')} error={fieldError('level')}>
            <Select value={form.level} onChange={(e) => set('level', e.target.value as CourseLevel)}>
              {LEVELS.map((l) => (
                <option key={l} value={l}>
                  {t(`level.${l}`)}
                </option>
              ))}
            </Select>
          </Field>
          <Field label={t('form.language')} error={fieldError('language')}>
            <Input value={form.language} onChange={(e) => set('language', e.target.value)} />
          </Field>
          <Field label={t('form.price')} error={fieldError('priceMinor')}>
            <Input
              type="number"
              min={0}
              step="0.01"
              value={form.priceMajor}
              onChange={(e) => set('priceMajor', e.target.value)}
            />
          </Field>
          <Field label={t('form.duration')} error={fieldError('durationMinutes')}>
            <Input
              type="number"
              min={0}
              value={form.durationMinutes}
              onChange={(e) => set('durationMinutes', e.target.value)}
            />
          </Field>
        </div>

        <Field label={t('form.courseDuration')} hint={t('form.courseDurationHint')} error={fieldError('accessDays')}>
          <Input
            type="number"
            min={1}
            max={ACCESS_DAYS_MAX}
            step={1}
            inputMode="numeric"
            value={form.accessDays}
            onChange={(e) => set('accessDays', e.target.value)}
          />
        </Field>

        {/*
          Catalog self-enrolment (E8.8). A checkbox, not a switch, because it is a form field
          saved with the rest of the dialog — a switch implies it takes effect on toggle. The
          API refuses this on a paid course, and the hint says so before the save does.
        */}
        <div className="rounded-md border border-border p-3">
          <label htmlFor="self-enrolment" className="flex items-start gap-2 text-sm text-fg">
            <input
              id="self-enrolment"
              type="checkbox"
              checked={form.selfEnrolment}
              onChange={(e) => set('selfEnrolment', e.target.checked)}
              className="mt-0.5 h-4 w-4 rounded border-border text-brand focus:ring-1 focus:ring-brand"
            />
            <span>
              {t('form.selfEnrolment')}
              <span className="mt-0.5 block text-xs text-fg-muted">{t('form.selfEnrolmentHint')}</span>
            </span>
          </label>
        </div>
      </form>
    </Dialog>
  );
}
