'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { useTranslations } from 'next-intl';
import {
  COURSE_TRANSITIONS,
  availableTransitions,
  type Course,
  type CourseTransition,
} from '@akechi/contracts';
import { Button, useCan } from '@akechi/ui';
import { useRefresh } from '../../../../../lib/use-refresh';

/**
 * Course publishing controls. The buttons offered are exactly the transitions legal from
 * the current status (`availableTransitions`) AND permitted for this user (`can`) — the
 * same `COURSE_TRANSITIONS` table the API enforces, so the UI can never present an action
 * the server would reject. This is UX gating only; the API guard is the real boundary.
 */
export function CourseLifecycle({ course }: { course: Course }) {
  const t = useTranslations('courses');
  const router = useRouter();
  const { refresh, refreshing } = useRefresh();
  const { can } = useCan();
  const [busy, setBusy] = useState<CourseTransition | null>(null);
  const [duplicating, setDuplicating] = useState(false);

  const actions = availableTransitions(course.status).filter((a) => can(COURSE_TRANSITIONS[a].permission));
  // Duplicating authors a fresh course, so it is gated on the same permission as creating one.
  const canDuplicate = can('course.course.create');

  async function run(action: CourseTransition) {
    setBusy(action);
    try {
      const res = await fetch(`/api/courses/${course.id}/${action}`, { method: 'POST' });
      if (res.ok) refresh();
    } finally {
      setBusy(null);
    }
  }

  async function duplicate() {
    setDuplicating(true);
    try {
      const res = await fetch(`/api/courses/${course.id}/duplicate`, { method: 'POST' });
      if (res.ok) {
        const created = (await res.json()) as { id: string };
        // Land on the new draft so staff can pick up editing it straight away.
        router.push(`/admin/courses/${created.id}`);
      }
    } finally {
      setDuplicating(false);
    }
  }

  return (
    <div className="mb-6 flex flex-wrap items-center gap-3 rounded-lg border border-border bg-surface px-4 py-3">
      <span className="text-sm text-fg-muted">{t('currentStatus')}:</span>
      <span className="rounded-full bg-surface-muted px-2.5 py-0.5 text-sm font-medium text-fg">
        {t(`status.${course.status}`)}
      </span>
      {actions.length > 0 || canDuplicate ? (
        <div className="ml-auto flex flex-wrap gap-2">
          {actions.map((a) => (
            <Button
              key={a}
              size="sm"
              variant={a === 'approve' || a === 'publish' ? 'primary' : 'secondary'}
              loading={busy === a || refreshing}
              onClick={() => void run(a)}
            >
              {t(`transition.${a}`)}
            </Button>
          ))}
          {canDuplicate ? (
            <Button size="sm" variant="secondary" loading={duplicating} onClick={() => void duplicate()}>
              {t('duplicate')}
            </Button>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
