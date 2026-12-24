'use client';

import { useState } from 'react';
import { useTranslations } from 'next-intl';
import type { Course, CourseVersionDiff, CourseVersionSummary } from '@akechi/contracts';
import { useCan, useConfirm } from '@akechi/ui';
import { formatDateTime } from '../../../../../lib/format';
import { useRefresh } from '../../../../../lib/use-refresh';

/**
 * Course version history (E6) — a staff view of the snapshots captured each time this course was
 * published, plus a **Restore** action to roll the course's content back to any of them.
 *
 * The list is fetched server-side (the course page); the restore is a client mutation through the
 * `/api/courses/:id/versions/:version/restore` BFF proxy. Restore is UX-gated on
 * `course.course.update` and offered only while the course is a **draft** — the API enforces both
 * (and refuses a non-draft with 409), so this is affordance, not the boundary. Newest first,
 * newest marked "current". Everything is plain text, so nothing depends on colour (WCAG 2.2 AA).
 */
export function VersionHistoryPanel({
  course,
  versions,
}: {
  course: Course;
  versions: CourseVersionSummary[];
}) {
  const t = useTranslations('courseVersions');
  const tc = useTranslations('common');
  const confirm = useConfirm();
  const { refresh } = useRefresh();
  const { can } = useCan();
  const [restoring, setRestoring] = useState<number | null>(null);
  const [diffing, setDiffing] = useState<number | null>(null);
  const [diff, setDiff] = useState<{
    version: number;
    data: CourseVersionDiff | null;
    error: string | null;
  } | null>(null);

  const canRestore = can('course.course.update');
  const isDraft = course.status === 'DRAFT';

  async function restore(versionNumber: number) {
    // Not `tone="danger"` — restoring is recoverable (the current draft is itself versioned), and
    // colouring every confirm red teaches people to click through the colour.
    const ok = await confirm({
      title: t('restoreTitle', { number: versionNumber }),
      description: t('restoreConfirm', { number: versionNumber }),
      confirmLabel: t('restore'),
      cancelLabel: tc('cancel'),
    });
    if (!ok) return;
    setRestoring(versionNumber);
    try {
      const res = await fetch(`/api/courses/${course.id}/versions/${versionNumber}/restore`, {
        method: 'POST',
      });
      if (res.ok) refresh();
    } finally {
      setRestoring(null);
    }
  }

  // Compare a version with the one published before it (the next row down, since the list is
  // newest-first). Diffs from the older version → this one, so additions read as additions.
  async function compare(version: number, previous: number) {
    if (diff?.version === version) {
      setDiff(null); // toggle the open diff closed
      return;
    }
    setDiffing(version);
    try {
      const res = await fetch(`/api/courses/${course.id}/versions/${previous}/diff/${version}`);
      setDiff({
        version,
        data: res.ok ? ((await res.json()) as CourseVersionDiff) : null,
        error: res.ok ? null : t('diffError'),
      });
    } catch {
      setDiff({ version, data: null, error: t('diffError') });
    } finally {
      setDiffing(null);
    }
  }

  return (
    <section aria-labelledby="versions-heading" className="mx-auto mt-8 w-full max-w-3xl">
      <h2 id="versions-heading" className="mb-1 text-sm font-semibold text-fg">
        {t('title')}
      </h2>
      <p className="mb-3 text-xs text-fg-muted">{t('subtitle')}</p>

      {versions.length === 0 ? (
        <p className="rounded-md border border-dashed border-border px-3 py-4 text-sm text-fg-muted">
          {t('empty')}
        </p>
      ) : (
        <>
          {canRestore && !isDraft ? (
            <p className="mb-2 text-xs text-fg-muted">{t('restoreDraftOnly')}</p>
          ) : null}
          <ol className="space-y-2">
            {versions.map((v, i) => {
              const previous = versions[i + 1]; // the version published before this one (older)
              const open = diff?.version === v.versionNumber;
              return (
                <li key={v.id} className="rounded-lg border border-border bg-surface p-3">
                  <div className="flex items-center gap-3">
                    <div className="min-w-0 flex-1">
                      <div className="mb-1 flex items-baseline gap-2">
                        <span className="min-w-0 flex-1 truncate text-sm font-medium text-fg">
                          {t('version', { number: v.versionNumber })}
                          {i === 0 ? (
                            <span className="ms-2 text-xs font-normal text-fg-muted">{t('current')}</span>
                          ) : null}
                        </span>
                        <span className="shrink-0 text-xs tabular-nums text-fg-muted">
                          {formatDateTime(v.createdAt)}
                        </span>
                      </div>
                      <p className="truncate text-xs text-fg-muted">
                        {t('modules', { count: v.moduleCount })} · {t('units', { count: v.unitCount })} ·{' '}
                        {t('lessons', { count: v.lessonCount })}
                      </p>
                    </div>
                    {previous ? (
                      <button
                        type="button"
                        onClick={() => void compare(v.versionNumber, previous.versionNumber)}
                        disabled={diffing !== null}
                        aria-expanded={open}
                        className="shrink-0 rounded-md border border-border px-3 py-1.5 text-xs font-medium text-fg hover:bg-surface-muted disabled:cursor-not-allowed disabled:opacity-50"
                      >
                        {diffing === v.versionNumber
                          ? t('comparing')
                          : open
                            ? t('hideDiff')
                            : t('compare', { number: previous.versionNumber })}
                      </button>
                    ) : null}
                    {canRestore ? (
                      <button
                        type="button"
                        onClick={() => void restore(v.versionNumber)}
                        disabled={!isDraft || restoring !== null}
                        className="shrink-0 rounded-md border border-border px-3 py-1.5 text-xs font-medium text-fg hover:bg-surface-muted disabled:cursor-not-allowed disabled:opacity-50"
                      >
                        {restoring === v.versionNumber ? t('restoring') : t('restore')}
                      </button>
                    ) : null}
                  </div>
                  {open && previous ? (
                    <VersionDiffView
                      diff={diff.data}
                      error={diff.error}
                      from={previous.versionNumber}
                      to={v.versionNumber}
                    />
                  ) : null}
                </li>
              );
            })}
          </ol>
        </>
      )}
    </section>
  );
}

/**
 * The inline diff between two versions. Change type is carried by a text label (Added/Removed/
 * Changed), never colour alone (WCAG 2.2 AA). Everything is plain text; the outline path already
 * reads as a breadcrumb. Loading is handled by the caller (button label); this renders the result.
 */
function VersionDiffView({
  diff,
  error,
  from,
  to,
}: {
  diff: CourseVersionDiff | null;
  error: string | null;
  from: number;
  to: number;
}) {
  const t = useTranslations('courseVersions');
  const changeLabel: Record<CourseVersionDiff['outline'][number]['change'], string> = {
    added: t('changeAdded'),
    removed: t('changeRemoved'),
    modified: t('changeModified'),
  };

  if (error) return <p className="mt-3 border-t border-border pt-3 text-xs text-danger">{error}</p>;
  if (!diff) return null;

  return (
    <div className="mt-3 border-t border-border pt-3">
      <p className="mb-2 text-xs font-medium text-fg-muted">{t('diffFromTo', { from, to })}</p>
      {diff.identical ? (
        <p className="text-xs text-fg-muted">{t('diffIdentical')}</p>
      ) : (
        <div className="space-y-3">
          {diff.metadata.length > 0 ? (
            <div>
              <p className="mb-1 text-xs font-semibold uppercase tracking-wide text-fg-muted">
                {t('diffSettings')}
              </p>
              <ul className="space-y-1">
                {diff.metadata.map((m) => (
                  <li key={m.field} className="text-xs text-fg">
                    <span className="font-medium">{m.field}</span>:{' '}
                    <span className="text-fg-muted">{m.from ?? '∅'}</span> → <span>{m.to ?? '∅'}</span>
                  </li>
                ))}
              </ul>
            </div>
          ) : null}
          {diff.outline.length > 0 ? (
            <div>
              <p className="mb-1 text-xs font-semibold uppercase tracking-wide text-fg-muted">
                {t('diffOutline')}
              </p>
              <ul className="space-y-1">
                {diff.outline.map((o, idx) => (
                  <li key={`${o.path}-${idx}`} className="text-xs text-fg">
                    <span className="me-1.5 rounded border border-border px-1 py-0.5 text-caption font-medium uppercase text-fg-muted">
                      {changeLabel[o.change]}
                    </span>
                    <span>{o.path}</span>
                    {o.detail ? <span className="text-fg-muted"> — {o.detail}</span> : null}
                  </li>
                ))}
              </ul>
            </div>
          ) : null}
        </div>
      )}
    </div>
  );
}
