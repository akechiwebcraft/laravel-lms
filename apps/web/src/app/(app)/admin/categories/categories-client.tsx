'use client';

import { useState } from 'react';
import { useTranslations } from 'next-intl';
import type { Category } from '@akechi/contracts';
import { Button, Can, DataTable, Dialog, EmptyState, Field, Input, Textarea, useConfirm } from '@akechi/ui';
import { Icon } from '../../../../components/ui/icon';
import { useFormErrors } from '../../../../lib/use-form-errors';
import { useRefresh } from '../../../../lib/use-refresh';
import { useTableLabels } from '../../../../lib/use-table-labels';

/**
 * Category management. List is server-rendered and passed as `initial`; writes post to the
 * /api/categories BFF and then refreshes the server render. Mutating controls are `<Can>`-gated (UX
 * only — the API guard is the boundary).
 */
export function CategoriesClient({ initial }: { initial: Category[] }) {
  const t = useTranslations('categories');
  const tableLabels = useTableLabels();
  const { refresh } = useRefresh();
  const [editing, setEditing] = useState<Category | null>(null);
  const [open, setOpen] = useState(false);

  function openCreate() {
    setEditing(null);
    setOpen(true);
  }
  function openEdit(category: Category) {
    setEditing(category);
    setOpen(true);
  }

  return (
    <section aria-labelledby="categories-heading" className="mx-auto w-full max-w-3xl">
      <header className="mb-6 flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 id="categories-heading" className="text-xl font-semibold text-fg">
            {t('title')}
          </h1>
          <p className="mt-1 text-sm text-fg-muted">
            {t('subtitle')} · {t('count', { count: initial.length })}
          </p>
        </div>
        <Can permission="course.category.create">
          <Button size="sm" onClick={openCreate}>
            <Icon name="Plus" size={16} />
            {t('new')}
          </Button>
        </Can>
      </header>

      {initial.length === 0 ? (
        <Can
          permission="course.category.create"
          fallback={
            <EmptyState
              title={t('empty.title')}
              description={t('empty.body')}
              action={{ label: t('title'), onClick: () => refresh() }}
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
          The scroll region, the tab stop and the 32rem minimum width are all gone with the
          hand-written table. `DataTable` still ships the tab stop for the wide case, but below
          `sm` it stops being a grid at all: one card per category, every column shown. The note
          that used to live here explained how a keyboard user could reach the half of the table
          that sat off a 360px screen — a fair fix for the wrong problem.
        */
        <DataTable
          rows={initial}
          rowId={(category) => category.id}
          rowLabel={(category) => category.name}
          caption={t('title')}
          captionHidden
          sortMode="client"
          labels={tableLabels}
          columns={[
            {
              key: 'name',
              header: t('table.name'),
              sortValue: (category) => category.name,
              cell: (category) => (
                <>
                  {category.name}
                  <span className="block text-xs font-normal text-fg-muted">/{category.slug}</span>
                </>
              ),
            },
            {
              key: 'courses',
              header: t('table.courses'),
              numeric: true,
              align: 'right',
              sortValue: (category) => category.courseCount,
              cell: (category) => (
                <span className="text-fg-muted">{t('courseCount', { count: category.courseCount })}</span>
              ),
            },
            {
              key: 'actions',
              header: t('table.actions'),
              align: 'right',
              cell: (category) => <CategoryActions category={category} onEdit={() => openEdit(category)} />,
            },
          ]}
        />
      )}

      {open ? (
        <CategoryDialog
          category={editing}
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
 * The per-row controls, still their own component.
 *
 * It was `CategoryRow` and rendered the whole `<tr>`; now it renders only the buttons, because
 * `DataTable` owns the row markup. Keeping it a component rather than inlining the JSX into the
 * `cell` function is what lets each row hold its own `busy` state and its own `useConfirm` — a
 * delete in progress must disable one row's button, not every row's.
 */
function CategoryActions({ category, onEdit }: { category: Category; onEdit: () => void }) {
  const t = useTranslations('categories');
  const { refresh, refreshing } = useRefresh();
  const tc = useTranslations('common');
  const confirm = useConfirm();
  const [busy, setBusy] = useState(false);

  async function onDelete() {
    const ok = await confirm({
      title: t('delete.title', { name: category.name }),
      description: t('delete.confirm'),
      confirmLabel: t('delete.action'),
      cancelLabel: tc('cancel'),
      tone: 'danger',
    });
    if (!ok) return;
    setBusy(true);
    try {
      const res = await fetch(`/api/categories/${category.id}`, { method: 'DELETE' });
      if (res.ok) refresh();
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="flex items-center justify-end gap-1">
      <Can permission="course.category.update">
        <Button
          size="sm"
          variant="ghost"
          onClick={onEdit}
          aria-label={`${t('form.editTitle')}: ${category.name}`}
        >
          <Icon name="FileEdit" size={16} />
        </Button>
      </Can>
      <Can permission="course.category.delete">
        <Button
          size="sm"
          variant="ghost"
          // `refreshing` too: the delete request finishing is not the row disappearing. Without
          // it the spinner stops while the row is still on screen, which reads as a failed
          // delete and invites a second press.
          loading={busy || refreshing}
          onClick={() => void onDelete()}
          aria-label={`${t('delete.action')}: ${category.name}`}
        >
          <Icon name="Trash2" size={16} />
        </Button>
      </Can>
    </div>
  );
}

function CategoryDialog({
  category,
  onClose,
  onSaved,
}: {
  category: Category | null;
  onClose: () => void;
  onSaved: () => void;
}) {
  const t = useTranslations('categories');
  const tc = useTranslations('common');
  const isEdit = category !== null;
  const [name, setName] = useState(category?.name ?? '');
  const [description, setDescription] = useState('');
  const [busy, setBusy] = useState(false);
  const { message: error, fieldError, capture, fail, reset } = useFormErrors();

  function submit(e: React.FormEvent) {
    e.preventDefault();
    void save();
  }

  async function save() {
    setBusy(true);
    reset();
    const payload = { name, description: description || null };
    try {
      const res = await fetch(isEdit ? `/api/categories/${category.id}` : '/api/categories', {
        method: isEdit ? 'PATCH' : 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(payload),
      });
      if (!res.ok) {
        // Same defect as the course dialog: this read `data.error`, which the API never sends.
        // A duplicate category name came back as "Something went wrong" instead of "Already taken"
        // on the name field — and the API had said exactly that.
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
      size="sm"
      footer={
        <>
          <Button type="button" variant="secondary" onClick={onClose}>
            {tc('cancel')}
          </Button>
          {/* `form` rather than nesting: the footer is a sibling of the body inside <Dialog>. */}
          <Button type="submit" form="category-form" loading={busy}>
            {tc('save')}
          </Button>
        </>
      }
    >
      {error ? (
        <p role="alert" className="mb-3 text-sm text-danger-text">
          {error}
        </p>
      ) : null}

      <form id="category-form" onSubmit={submit} className="space-y-4">
        <Field label={t('form.name')} required error={fieldError('name')}>
          <Input
            required
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder={t('form.namePlaceholder')}
          />
        </Field>
        <Field label={t('form.description')} error={fieldError('description')}>
          <Textarea rows={2} value={description} onChange={(e) => setDescription(e.target.value)} />
        </Field>
      </form>
    </Dialog>
  );
}
