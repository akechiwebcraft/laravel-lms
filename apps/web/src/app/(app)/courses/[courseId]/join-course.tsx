'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { useTranslations } from 'next-intl';
import { Button, Can } from '@akechi/ui';
import { Icon } from '../../../../components/ui/icon';
import { problemMessage } from '../../../../lib/problem';

/**
 * Join an open course from the catalog (E8.8).
 *
 * `<Can>` hides the button from a role that cannot self-enrol at all — UX only; the API decides,
 * and it decides more than the permission: published, open, free, and not already joined. That is
 * why a failure here renders the server's own message rather than a generic one — "ask your
 * teacher for an invite code" is the useful sentence, and only the server knows it applies.
 *
 * On success the learner goes straight into the player: joining a course and then being left on
 * the marketing page for it is a dead end.
 */
export function JoinCourse({ courseId }: { courseId: string }) {
  const t = useTranslations('catalog');
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function join() {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(`/api/catalog/${courseId}/enrol`, { method: 'POST' });
      if (!res.ok) throw new Error(await problemMessage(res));
      // Navigate-then-refresh: the enrolment this request just created has to be visible on the
      // course we are pushing to, and that page may already be in the router cache from before
      // the learner had access. Not a `useRefresh()` case — we are leaving this button behind.
      router.push(`/learn/courses/${courseId}`);
      router.refresh();
    } catch (err) {
      setError(err instanceof Error && err.message ? err.message : t('joinError'));
      setBusy(false);
    }
  }

  return (
    <Can permission="learn.enrollment.self">
      <Button loading={busy} onClick={() => void join()}>
        <Icon name="Plus" size={16} />
        {t('join')}
      </Button>
      {error ? (
        <p className="mt-2 text-sm text-danger" role="alert">
          {error}
        </p>
      ) : null}
    </Can>
  );
}
