'use client';

import { useState } from 'react';
import Link from 'next/link';
import { useTranslations } from 'next-intl';
import type { Route } from 'next';
import type { Lead, LeadList, Pipeline, SavedView, TaskList } from '@akechi/contracts';
import { LEAD_SOURCES } from './sources';
import { Button, Can, controlClass, DataTable, EmptyState, useConfirm } from '@akechi/ui';
import { ListPagination } from '../../../components/ui/list-pagination';
import { pageCountOf, pageHref } from '../../../lib/page-href';
import { problemMessage } from '../../../lib/problem';
import { useRefresh } from '../../../lib/use-refresh';
import { useTableLabels } from '../../../lib/use-table-labels';

const INPUT = controlClass('sm');

/** A link that reads as a secondary button. Matches `Button variant="secondary" size="sm"`. */
const LINK_BUTTON =
  'inline-flex h-9 items-center justify-center rounded border border-border bg-surface-muted px-3 text-small font-medium text-fg transition-colors hover:bg-surface focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand';

/**
 * The admissions board.
 *
 * **There is no drag-and-drop, deliberately.** A card moves through a "move to" control on the card
 * itself, which works from a keyboard, on a phone and with a screen reader — none of which HTML5
 * drag does (CLAUDE.md rule 15). A board that only a mouse can operate would fail the a11y gate
 * and, more to the point, fail the counsellor working from a phone between appointments.
 *
 * The lost-reason prompt lives here rather than in a dialog for the same reason: it is the API's
 * rule (a LOST stage requires a reason), so the UI asks for it inline and lets the API be the one
 * that refuses.
 */
export function CrmClient({
  view,
  pipeline,
  leads,
  tasks,
  members,
  courses,
  views,
  filters,
}: {
  view: 'board' | 'list' | 'tasks';
  pipeline: Pipeline | null;
  leads: LeadList;
  tasks: TaskList | null;
  members: { id: string; name: string }[];
  courses: { id: string; title: string }[];
  /** Saved filter sets for this screen (E24). Empty when the reader holds no `data.view.*` key. */
  views: SavedView[];
  filters: { q: string; stage: string; owner: string; source: string; kind: string };
}) {
  const t = useTranslations('crm');
  const [creating, setCreating] = useState(false);

  return (
    <section aria-labelledby="crm-heading" className="mx-auto w-full max-w-6xl">
      <header className="mb-6 flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 id="crm-heading" className="text-xl font-semibold text-fg">
            {t('title')}
          </h1>
          <p className="mt-1 text-sm text-fg-muted">{t('subtitle')}</p>
        </div>
        <div className="flex flex-wrap gap-2">
          {/* Real links, not buttons that navigate: middle-click, "open in new tab" and the status
              bar all matter on a page a counsellor lives in. `Button` renders a <button>, so it is
              deliberately not used here. */}
          <Can permission="crm.application.view">
            <Link href="/crm/applications" className={LINK_BUTTON}>
              {t('applications.link')}
            </Link>
          </Can>
          <Can permission="crm.pipeline.manage">
            <Link href="/crm/settings" className={LINK_BUTTON}>
              {t('settings.link')}
            </Link>
          </Can>
          <Can permission="crm.lead.create">
            <Button type="button" size="sm" onClick={() => setCreating((open) => !open)}>
              {creating ? t('cancelNew') : t('new')}
            </Button>
          </Can>
        </div>
      </header>

      <nav aria-label={t('views')} className="mb-4 flex gap-1 border-b border-border">
        {(['board', 'list', 'tasks'] as const).map((option) => (
          <Link
            key={option}
            href={`/crm?view=${option}`}
            aria-current={view === option ? 'page' : undefined}
            className={
              view === option
                ? 'border-b-2 border-brand px-3 py-2 text-sm font-medium text-fg'
                : 'border-b-2 border-transparent px-3 py-2 text-sm text-fg-muted hover:text-fg'
            }
          >
            {t(`view.${option}`)}
          </Link>
        ))}
      </nav>

      {creating ? <NewLeadForm courses={courses} onDone={() => setCreating(false)} /> : null}

      {view === 'tasks' ? (
        <TasksView tasks={tasks} />
      ) : (
        <>
          <Filters filters={filters} pipeline={pipeline} members={members} view={view} />
          {view === 'board' ? (
            <BoardView pipeline={pipeline} leads={leads.items} />
          ) : (
            <ListView leads={leads} pipeline={pipeline} members={members} views={views} filters={filters} />
          )}
        </>
      )}
    </section>
  );
}

function Filters({
  filters,
  pipeline,
  members,
  view,
}: {
  filters: { q: string; stage: string; owner: string; source: string; kind: string };
  pipeline: Pipeline | null;
  members: { id: string; name: string }[];
  view: string;
}) {
  const t = useTranslations('crm');

  return (
    <form method="get" className="mb-4 flex flex-wrap items-end gap-2">
      <input type="hidden" name="view" value={view} />
      <div className="space-y-1.5">
        <label htmlFor="crm-q" className="block text-sm font-medium text-fg">
          {t('filter.search')}
        </label>
        <input id="crm-q" name="q" defaultValue={filters.q} className={`${INPUT} w-56`} />
      </div>
      {pipeline ? (
        <div className="space-y-1.5">
          <label htmlFor="crm-stage" className="block text-sm font-medium text-fg">
            {t('filter.stage')}
          </label>
          <select id="crm-stage" name="stage" defaultValue={filters.stage} className={`${INPUT} w-44`}>
            <option value="">{t('filter.any')}</option>
            {pipeline.stages.map((stage) => (
              <option key={stage.id} value={stage.id}>
                {stage.name}
              </option>
            ))}
          </select>
        </div>
      ) : null}
      {members.length > 0 ? (
        <div className="space-y-1.5">
          <label htmlFor="crm-owner" className="block text-sm font-medium text-fg">
            {t('filter.owner')}
          </label>
          <select id="crm-owner" name="owner" defaultValue={filters.owner} className={`${INPUT} w-44`}>
            <option value="">{t('filter.any')}</option>
            {members.map((member) => (
              <option key={member.id} value={member.id}>
                {member.name}
              </option>
            ))}
          </select>
        </div>
      ) : null}
      <div className="space-y-1.5">
        <label htmlFor="crm-source" className="block text-sm font-medium text-fg">
          {t('filter.source')}
        </label>
        <select id="crm-source" name="source" defaultValue={filters.source} className={`${INPUT} w-40`}>
          <option value="">{t('filter.any')}</option>
          {LEAD_SOURCES.map((source) => (
            <option key={source} value={source}>
              {t(`source.${source}`)}
            </option>
          ))}
        </select>
      </div>
      <Button type="submit" variant="secondary" size="sm">
        {t('filter.apply')}
      </Button>
    </form>
  );
}

/** Columns of cards. Counts come from the API's own live query, never from the page's array. */
function BoardView({ pipeline, leads }: { pipeline: Pipeline | null; leads: Lead[] }) {
  const t = useTranslations('crm');

  if (!pipeline) {
    return (
      <EmptyState
        title={t('noPipeline.title')}
        description={t('noPipeline.body')}
        action={{ label: t('settings.link'), href: '/crm/settings' }}
      />
    );
  }

  return (
    /*
      `[contain:paint]` is load-bearing, and not for performance.

      Without it this board slid the whole page sideways. At 320px the document's scrollable width
      was 1266 against a 320px viewport, and a horizontal swipe anywhere on the page moved the entire
      document — measured with a wheel gesture, after which the header's left edge sat at −600px.
      That is the exact failure `no-page-scroll.spec.ts` was written to catch, and it caught it
      only once that spec grew from 10 routes at 360px to 50 routes at 320px *and* 360px.

      The confusing part is that `overflow-x-auto` was already here and was working: measured
      `overflow-x: auto`, `width: 272px`, `scrollWidth: 1504`. The board scrolls. Its columns were
      counted in the *root's* scrollable overflow regardless. What actually fixes it was found by
      elimination rather than deduction, so here is the table rather than a confident sentence:

        display: none            → 320   (so it is definitely this element)
        width: 0                 → 1266  (so it is not a width-constraint problem)
        overflow-x: clip         → 1266  (stricter painting than `auto`, and still no)
        max-width: 100%          → 1266
        min-width: 0 on #main    → 1266
        contain: paint           → 320

      Only containment stops the contents contributing to an ancestor's scrollable overflow, which is
      what `contain: paint` is defined to do — the box's contents do not affect anything outside it.
      That makes it the honest declaration rather than a trick: a horizontally scrolling board is a
      self-contained region by intent, and this is that intent written down.

      It also establishes a containing block for fixed-position descendants. There are none here (the
      cards are static, and the drawer and toasts live in the shell), but a `position: fixed` child
      added inside this board later would anchor to the board rather than the viewport.
    */
    <div className="flex gap-4 overflow-x-auto pb-2 [contain:paint]">
      {pipeline.stages.map((stage) => {
        const inStage = leads.filter((lead) => lead.stageId === stage.id);
        return (
          <section
            key={stage.id}
            aria-label={t('columnLabel', { stage: stage.name, count: stage.leadCount })}
            className="w-72 shrink-0 rounded-lg border border-border bg-surface p-3"
          >
            <h2 className="flex items-baseline justify-between text-sm font-semibold text-fg">
              {stage.name}
              <span className="text-xs font-normal text-fg-muted">{stage.leadCount}</span>
            </h2>
            <ul className="mt-3 space-y-2">
              {inStage.map((lead) => (
                <li key={lead.id}>
                  <LeadCard lead={lead} pipeline={pipeline} />
                </li>
              ))}
            </ul>
            {inStage.length === 0 ? <p className="mt-3 text-xs text-fg-muted">{t('emptyColumn')}</p> : null}
          </section>
        );
      })}
    </div>
  );
}

function LeadCard({ lead, pipeline }: { lead: Lead; pipeline: Pipeline }) {
  const t = useTranslations('crm');
  const tc = useTranslations('common');
  const { refresh, refreshing } = useRefresh();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pendingStage, setPendingStage] = useState<string | null>(null);
  const [reason, setReason] = useState('');

  async function move(stageId: string, lostReason?: string) {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(`/api/crm/leads/${lead.id}/move`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ stageId, lostReason: lostReason ?? null }),
      });
      if (!res.ok) throw new Error(await problemMessage(res));
      setPendingStage(null);
      setReason('');
      refresh();
    } catch (err) {
      setError(err instanceof Error && err.message ? err.message : tc('error'));
    } finally {
      setBusy(false);
    }
  }

  function onSelect(stageId: string) {
    if (!stageId || stageId === lead.stageId) return;
    const target = pipeline.stages.find((stage) => stage.id === stageId);
    // The API requires a reason for a LOST stage. Ask for it here rather than letting the save fail.
    if (target?.kind === 'LOST') setPendingStage(stageId);
    else void move(stageId);
  }

  return (
    // `bg-surface-bg`, not `bg-bg`: the preset has no bare `bg` colour, so the card was
    // transparent against its `bg-surface` column instead of reading as a card.
    <article className="rounded-md border border-border bg-surface-bg p-3">
      <h3 className="text-sm font-medium text-fg">
        <Link href={`/crm/leads/${lead.id}` as Route} className="hover:underline">
          {lead.name}
        </Link>
      </h3>
      <p className="mt-0.5 truncate text-xs text-fg-muted">{lead.email ?? lead.phone ?? '—'}</p>
      {lead.courseTitle ? <p className="mt-1 text-xs text-fg-muted">{lead.courseTitle}</p> : null}
      <p className="mt-1 text-xs text-fg-muted">
        {lead.ownerName ?? t('unassigned')} · {t(`source.${lead.source}`)}
      </p>
      {lead.overdueTasks > 0 ? (
        <p className="mt-1 text-xs font-medium text-danger-text">
          {t('overdueTasks', { count: lead.overdueTasks })}
        </p>
      ) : null}
      {lead.duplicateCount > 0 ? (
        <p className="mt-1 text-xs text-warning-text">{t('duplicates', { count: lead.duplicateCount })}</p>
      ) : null}

      <Can permission="crm.lead.update">
        <div className="mt-2">
          <label htmlFor={`move-${lead.id}`} className="sr-only">
            {t('moveTo', { name: lead.name })}
          </label>
          <select
            id={`move-${lead.id}`}
            value={lead.stageId}
            disabled={busy}
            onChange={(e) => onSelect(e.target.value)}
            className={controlClass('sm', 'w-full text-xs')}
          >
            {pipeline.stages.map((stage) => (
              <option key={stage.id} value={stage.id}>
                {stage.name}
              </option>
            ))}
          </select>
        </div>

        {pendingStage ? (
          <div className="mt-2 space-y-1.5">
            <label htmlFor={`reason-${lead.id}`} className="block text-xs font-medium text-fg">
              {t('lostReason')}
            </label>
            <input
              id={`reason-${lead.id}`}
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              className={controlClass('sm', 'w-full text-xs')}
            />
            <div className="flex gap-2">
              <Button
                type="button"
                size="sm"
                loading={busy || refreshing}
                onClick={() => void move(pendingStage, reason)}
              >
                {tc('save')}
              </Button>
              <Button type="button" size="sm" variant="ghost" onClick={() => setPendingStage(null)}>
                {tc('cancel')}
              </Button>
            </div>
          </div>
        ) : null}
      </Can>

      {error ? (
        <p role="alert" className="mt-2 text-xs text-danger-text">
          {error}
        </p>
      ) : null}
    </article>
  );
}

function ListView({
  leads,
  pipeline,
  members,
  views,
  filters,
}: {
  leads: LeadList;
  pipeline: Pipeline | null;
  members: { id: string; name: string }[];
  views: SavedView[];
  filters: Record<string, string>;
}) {
  const t = useTranslations('crm');
  const tableLabels = useTableLabels();
  const [selected, setSelected] = useState<string[]>([]);

  if (leads.items.length === 0) {
    return (
      <EmptyState
        title={t('empty.title')}
        description={t('empty.body')}
        action={{ label: t('view.board'), href: '/crm' }}
      />
    );
  }

  return (
    <div>
      <SavedViews views={views} filters={filters} />

      {/*
        Selection is `DataTable`'s now rather than hand-rolled. The version here kept an id array
        and a plain `checked={allSelected}` header box, which has no third state: with three of
        twenty-five leads picked the header rendered *empty*, so the obvious click — meaning "add
        the rest" — cleared the three instead. `indeterminate` is a DOM property with no HTML
        attribute, so it can only be set from an effect, which is why no hand-written table in this
        product ever had it.
      */}
      <DataTable
        rows={leads.items}
        rowId={(lead) => lead.id}
        rowLabel={(lead) => lead.name}
        caption={t('tableCaption')}
        captionHidden
        sortMode="server"
        labels={{ ...tableLabels, selectAll: t('selectAll') }}
        selected={new Set(selected)}
        onSelectedChange={(next) => setSelected([...next])}
        bulkActions={() => (
          <BulkBar selected={selected} pipeline={pipeline} members={members} onDone={() => setSelected([])} />
        )}
        columns={[
          {
            key: 'name',
            header: t('column.name'),
            cell: (lead) => (
              <Link href={`/crm/leads/${lead.id}` as Route} className="font-medium text-fg hover:underline">
                {lead.name}
              </Link>
            ),
          },
          {
            key: 'contact',
            header: t('column.contact'),
            cell: (lead) => <span className="text-fg-muted">{lead.email ?? lead.phone ?? '—'}</span>,
          },
          { key: 'stage', header: t('column.stage'), cell: (lead) => lead.stageName },
          {
            key: 'owner',
            header: t('column.owner'),
            cell: (lead) => <span className="text-fg-muted">{lead.ownerName ?? t('unassigned')}</span>,
          },
          {
            key: 'source',
            header: t('column.source'),
            hideBelow: 'lg',
            cell: (lead) => <span className="text-fg-muted">{t(`source.${lead.source}`)}</span>,
          },
          {
            key: 'followUp',
            header: t('column.followUp'),
            hideBelow: 'md',
            cell: (lead) => (
              <span className="text-fg-muted">
                {lead.nextFollowUpAt ? new Date(lead.nextFollowUpAt).toLocaleDateString() : '—'}
              </span>
            ),
          },
        ]}
      />
      <p className="p-3 text-xs text-fg-muted">
        {t('showing', { shown: leads.items.length, total: leads.total })}
      </p>

      {/*
        "Showing 25 of 340" used to be the entire affordance: it named 315 enquiries and offered no
        route to any of them. It stays, because the select-all checkbox above selects *this page*
        and a counsellor about to bulk-assign needs to know that — but it is now a caption on a list
        that can actually be walked.
      */}
      <ListPagination
        page={leads.page}
        pageCount={pageCountOf(leads)}
        label={t('pagination')}
        hrefFor={(n) => pageHref('/crm', { ...filters, view: 'list' }, n)}
      />
    </div>
  );
}

/**
 * Saved views (E24) — a named set of filters, never a named set of rows.
 *
 * Each one is a link carrying the query string it saved, so opening a view goes through the same
 * filtering the screen already does. No second query path, and the URL stays shareable.
 */
function SavedViews({ views, filters }: { views: SavedView[]; filters: Record<string, string> }) {
  const t = useTranslations('views');
  const { refresh } = useRefresh();
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const active = Object.entries(filters).filter(([, value]) => value !== '' && value !== undefined);

  async function save(form: FormData) {
    setSaving(true);
    setError(null);
    try {
      const name = form.get('name');
      const res = await fetch('/api/platform/views', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          entity: 'leads',
          name: typeof name === 'string' ? name : '',
          filters: Object.fromEntries(active),
          isShared: form.get('isShared') === 'on',
        }),
      });
      if (!res.ok) throw new Error((await problemMessage(res)) || t('saveError'));
      refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : t('saveError'));
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="mb-3 flex flex-wrap items-center gap-2">
      <span className="text-xs font-medium uppercase tracking-wide text-fg-muted">{t('label')}</span>
      <Link href={'/crm?view=list'} className="text-sm text-fg-muted hover:underline">
        {t('none')}
      </Link>
      {views.map((saved) => (
        <Link
          key={saved.id}
          href={`/crm?view=list&${new URLSearchParams(saved.filters).toString()}` as Route}
          className="rounded-full border border-border px-2 py-0.5 text-sm text-fg hover:bg-surface-muted"
        >
          {saved.name}
        </Link>
      ))}

      {active.length > 0 && (
        <Can permission="data.view.create">
          <form action={save} className="flex items-center gap-2">
            <label htmlFor="view-name" className="sr-only">
              {t('name')}
            </label>
            <input id="view-name" name="name" required maxLength={80} className={`${INPUT} w-40`} />
            <label className="flex items-center gap-1 text-xs text-fg-muted">
              <input type="checkbox" name="isShared" className="size-4 rounded border-border" />
              {t('shared')}
            </label>
            <Button type="submit" variant="ghost" size="sm" disabled={saving}>
              {t('save')}
            </Button>
          </form>
        </Can>
      )}

      {error && (
        <p role="alert" className="text-sm text-danger-text">
          {error}
        </p>
      )}
    </div>
  );
}

/**
 * The bulk action bar (E24).
 *
 * Each control is gated on the key that action itself needs — `crm.lead.assign` to reassign,
 * `crm.lead.delete` to delete — because a bulk action is the authority of the actions it performs.
 * The API checks the same keys; this only decides what to offer.
 *
 * The result is reported per row ("48 updated, 2 could not be") rather than as a silent success,
 * so a selection containing something already closed does not look like it worked.
 */
function BulkBar({
  selected,
  pipeline,
  members,
  onDone,
}: {
  selected: string[];
  pipeline: Pipeline | null;
  members: { id: string; name: string }[];
  onDone: () => void;
}) {
  const t = useTranslations('bulk');
  const tc = useTranslations('common');
  const confirm = useConfirm();
  const { refresh, refreshing } = useRefresh();
  const [message, setMessage] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function run(action: Record<string, unknown>) {
    setBusy(true);
    setMessage(null);
    try {
      const res = await fetch('/api/platform/crm/leads/bulk', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ ids: selected, action }),
      });
      if (!res.ok) throw new Error((await problemMessage(res)) || t('error'));
      const body = (await res.json()) as { data?: { succeeded: number; failed: { id: string }[] } };
      const result = body.data ?? { succeeded: 0, failed: [] };
      setMessage(
        result.failed.length === 0
          ? t('done', { succeeded: result.succeeded })
          : t('partial', { succeeded: result.succeeded, failed: result.failed.length }),
      );
      refresh();
      if (result.failed.length === 0) onDone();
    } catch (err) {
      setMessage(err instanceof Error ? err.message : t('error'));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div
      role="region"
      aria-label={t('selected', { count: selected.length })}
      className="mb-3 flex flex-wrap items-center gap-3 rounded-lg border border-brand/40 bg-brand/5 p-3"
    >
      <span className="text-sm font-medium text-fg">{t('selected', { count: selected.length })}</span>

      <Can permission="crm.lead.assign">
        <label className="flex items-center gap-1.5 text-sm text-fg-muted">
          <span className="sr-only">{t('assign')}</span>
          <select
            className={`${INPUT} w-40`}
            defaultValue=""
            disabled={busy || refreshing}
            onChange={(event) => {
              const value = event.target.value;
              if (value === '') return;
              void run({ action: 'assign', ownerId: value === '__none' ? null : value });
            }}
          >
            <option value="">{t('assign')}</option>
            <option value="__none">{t('unassign')}</option>
            {members.map((member) => (
              <option key={member.id} value={member.id}>
                {member.name}
              </option>
            ))}
          </select>
        </label>
      </Can>

      {pipeline && (
        <Can permission="crm.lead.update">
          <label className="flex items-center gap-1.5 text-sm text-fg-muted">
            <span className="sr-only">{t('move')}</span>
            <select
              className={`${INPUT} w-40`}
              defaultValue=""
              disabled={busy || refreshing}
              onChange={(event) => {
                const stageId = event.target.value;
                if (stageId === '') return;
                void run({ action: 'move', stageId });
              }}
            >
              <option value="">{t('move')}</option>
              {/* Lost stages are absent: the API requires a reason for one, and there is no
                  sensible reason to invent for fifty enquiries at once. Losing an enquiry stays a
                  deliberate act on the board, one at a time, with a reason attached. */}
              {pipeline.stages
                .filter((stage) => stage.kind !== 'LOST')
                .map((stage) => (
                  <option key={stage.id} value={stage.id}>
                    {stage.name}
                  </option>
                ))}
            </select>
          </label>
        </Can>
      )}

      <Can permission="crm.lead.delete">
        <Button
          type="button"
          variant="ghost"
          size="sm"
          disabled={busy || refreshing}
          onClick={() => {
            void (async () => {
              // The count belongs in the title, where it is read first. Deleting a selection is
              // the one bulk action here that cannot be undone by re-running it with different
              // arguments, so it is also the only one that asks.
              const ok = await confirm({
                title: t('confirmDelete', { count: selected.length }),
                description: t('confirmDeleteBody'),
                confirmLabel: t('delete'),
                cancelLabel: tc('cancel'),
                tone: 'danger',
              });
              if (ok) await run({ action: 'delete' });
            })();
          }}
        >
          {t('delete')}
        </Button>
      </Can>

      <Button type="button" variant="ghost" size="sm" onClick={onDone}>
        {t('clear')}
      </Button>

      {message && (
        <p role="status" className="text-sm text-fg-muted">
          {message}
        </p>
      )}
    </div>
  );
}

/** The follow-up inbox (FR-CRM-4): overdue first, because that is what an inbox is for. */
function TasksView({ tasks }: { tasks: TaskList | null }) {
  const t = useTranslations('crm');
  const tc = useTranslations('common');
  const { refresh, refreshing } = useRefresh();
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  if (!tasks) {
    return (
      <EmptyState
        title={t('tasks.noAccess.title')}
        description={t('tasks.noAccess.body')}
        action={{ label: t('view.board'), href: '/crm' }}
      />
    );
  }
  if (tasks.items.length === 0) {
    return (
      <EmptyState
        title={t('tasks.empty.title')}
        description={t('tasks.empty.body')}
        action={{ label: t('view.board'), href: '/crm' }}
      />
    );
  }

  async function complete(id: string) {
    setBusy(id);
    setError(null);
    try {
      const res = await fetch(`/api/crm/tasks/${id}`, {
        method: 'PATCH',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ completed: true }),
      });
      if (!res.ok) throw new Error(await problemMessage(res));
      refresh();
    } catch (err) {
      setError(err instanceof Error && err.message ? err.message : tc('error'));
    } finally {
      setBusy(null);
    }
  }

  const order = { OVERDUE: 0, DUE_TODAY: 1, UPCOMING: 2, DONE: 3 };
  const sorted = [...tasks.items].sort((a, b) => order[a.state] - order[b.state]);

  return (
    <div>
      <p className="mb-3 text-sm text-fg-muted">
        {t('tasks.summary', { overdue: tasks.overdue, dueToday: tasks.dueToday })}
      </p>
      {error ? (
        <p role="alert" className="mb-2 text-sm text-danger-text">
          {error}
        </p>
      ) : null}
      <ul className="space-y-2">
        {sorted.map((task) => (
          <li
            key={task.id}
            className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-border p-3"
          >
            <div>
              <p className="text-sm font-medium text-fg">{task.title}</p>
              <p className="text-xs text-fg-muted">
                <Link href={`/crm/leads/${task.leadId}` as Route} className="hover:underline">
                  {task.leadName}
                </Link>
                {' · '}
                {new Date(task.dueAt).toLocaleString()}
                {task.assigneeName ? ` · ${task.assigneeName}` : ''}
              </p>
            </div>
            <div className="flex items-center gap-3">
              <span
                className={
                  task.state === 'OVERDUE'
                    ? 'text-xs font-medium text-danger-text'
                    : task.state === 'DUE_TODAY'
                      ? 'text-xs font-medium text-warning-text'
                      : 'text-xs text-fg-muted'
                }
              >
                {t(`tasks.state.${task.state}`)}
              </span>
              <Can permission="crm.task.update">
                <Button
                  type="button"
                  size="sm"
                  variant="secondary"
                  loading={busy === task.id || refreshing}
                  onClick={() => void complete(task.id)}
                >
                  {t('tasks.done')}
                </Button>
              </Can>
            </div>
          </li>
        ))}
      </ul>
    </div>
  );
}

function NewLeadForm({ courses, onDone }: { courses: { id: string; title: string }[]; onDone: () => void }) {
  const t = useTranslations('crm');
  const tc = useTranslations('common');
  const { refresh, refreshing } = useRefresh();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit(form: FormData) {
    setBusy(true);
    setError(null);
    // `FormData.get` returns `string | File | null`; a `File` here would stringify to
    // "[object File]" and be sent as a name. Reading it as a string or nothing is the honest form.
    const text = (key: string): string => {
      const value = form.get(key);
      return typeof value === 'string' ? value : '';
    };
    try {
      const res = await fetch('/api/crm/leads', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          name: text('name'),
          email: text('email') || null,
          phone: text('phone') || null,
          source: text('source') || 'OTHER',
          sourceDetail: text('sourceDetail') || null,
          courseId: text('courseId') || null,
        }),
      });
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
    <form
      action={submit}
      className="mb-4 rounded-lg border border-border p-4"
      aria-label={t('newForm.title')}
    >
      <h2 className="text-sm font-semibold text-fg">{t('newForm.title')}</h2>
      <p className="mt-1 text-xs text-fg-muted">{t('newForm.help')}</p>
      {error ? (
        <p role="alert" className="mt-2 text-sm text-danger-text">
          {error}
        </p>
      ) : null}
      <div className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        <div className="space-y-1.5">
          <label htmlFor="lead-name" className="block text-sm font-medium text-fg">
            {t('newForm.name')}
          </label>
          <input id="lead-name" name="name" required className={INPUT} />
        </div>
        <div className="space-y-1.5">
          <label htmlFor="lead-email" className="block text-sm font-medium text-fg">
            {t('newForm.email')}
          </label>
          <input id="lead-email" name="email" type="email" className={INPUT} />
        </div>
        <div className="space-y-1.5">
          <label htmlFor="lead-phone" className="block text-sm font-medium text-fg">
            {t('newForm.phone')}
          </label>
          {/*
            `type="tel"` is about the keyboard, not validation: on a phone it swaps a full QWERTY
            layout for a numeric keypad. This is the field a counsellor fills in while on the call,
            more than any other in the product, and it was showing them letters.

            Deliberately no `autoComplete`: these are somebody else's details being entered by
            staff, so offering the counsellor's own saved phone number would be wrong. That
            distinction is why the raw "16 autoComplete attributes across 107 fields" figure in the
            first audit was misleading — the fields where autofill genuinely applies (sign-in,
            password reset, MFA) already had it.
          */}
          <input id="lead-phone" name="phone" type="tel" inputMode="tel" className={INPUT} />
        </div>
        <div className="space-y-1.5">
          <label htmlFor="lead-source" className="block text-sm font-medium text-fg">
            {t('newForm.source')}
          </label>
          <select id="lead-source" name="source" defaultValue="PHONE" className={INPUT}>
            {LEAD_SOURCES.map((source) => (
              <option key={source} value={source}>
                {t(`source.${source}`)}
              </option>
            ))}
          </select>
        </div>
        <div className="space-y-1.5">
          <label htmlFor="lead-detail" className="block text-sm font-medium text-fg">
            {t('newForm.sourceDetail')}
          </label>
          <input id="lead-detail" name="sourceDetail" className={INPUT} />
        </div>
        {courses.length > 0 ? (
          <div className="space-y-1.5">
            <label htmlFor="lead-course" className="block text-sm font-medium text-fg">
              {t('newForm.course')}
            </label>
            <select id="lead-course" name="courseId" defaultValue="" className={INPUT}>
              <option value="">{t('newForm.noCourse')}</option>
              {courses.map((course) => (
                <option key={course.id} value={course.id}>
                  {course.title}
                </option>
              ))}
            </select>
          </div>
        ) : null}
      </div>
      <div className="mt-3 flex gap-2">
        <Button type="submit" size="sm" loading={busy || refreshing}>
          {tc('save')}
        </Button>
        <Button type="button" size="sm" variant="ghost" onClick={onDone}>
          {tc('cancel')}
        </Button>
      </div>
    </form>
  );
}
