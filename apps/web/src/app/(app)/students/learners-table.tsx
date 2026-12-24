'use client';

import { useTranslations } from 'next-intl';
import type { LearnerDirectory } from '@akechi/contracts';
import { DataTable, type Column } from '@akechi/ui';
import { useTableLabels } from '@/lib/use-table-labels';

type Learner = LearnerDirectory['items'][number];

/**
 * The learner directory as a real table.
 *
 * A client component because `DataTable` takes render functions (`cell`, `sortValue`) and a
 * function cannot cross the server/client boundary — the page stays a server component and does
 * the fetching, and this owns only the presentation. That split is the same one every other
 * `*-client.tsx` in this app makes.
 *
 * **`sortMode` is `'client'` and that is correct here**, which is worth stating because it is
 * the wrong answer almost everywhere else: `GET /users/learners` returns the whole filtered
 * directory with no paging, so the component genuinely holds every row. On a server-paginated
 * list the same setting would sort one page while appearing to sort everything.
 *
 * Sorting these columns at all is new. The hand-written table had none — as did all fifteen
 * others — so "who has finished the fewest courses", the question this screen exists to answer,
 * could only be answered by reading every row.
 */
export function LearnersTable({ directory }: { directory: LearnerDirectory }) {
  const t = useTranslations('learners');
  const tableLabels = useTableLabels();

  const columns: Column<Learner>[] = [
    {
      key: 'name',
      header: t('column.name'),
      sortValue: (learner) => learner.name,
      cell: (learner) => (
        <>
          <span className="block font-medium text-fg">{learner.name}</span>
          <span className="block text-xs text-fg-muted">{learner.email}</span>
        </>
      ),
    },
    ...(directory.includesLearning
      ? ([
          {
            key: 'active',
            header: t('column.active'),
            numeric: true,
            align: 'right',
            sortValue: (learner) => learner.activeCourses,
            cell: (learner) => learner.activeCourses,
          },
          {
            key: 'completed',
            header: t('column.completed'),
            numeric: true,
            align: 'right',
            sortValue: (learner) => learner.completedCourses,
            cell: (learner) => learner.completedCourses,
          },
          {
            key: 'progress',
            header: t('column.progress'),
            numeric: true,
            align: 'right',
            // Null sorts last in BOTH directions (see lib/table.ts) — "nothing enrolled to
            // average over" must never be presented as the lowest score when someone sorts to
            // find learners who are struggling.
            sortValue: (learner) => learner.progressPercent,
            cell: (learner) =>
              learner.progressPercent === null ? (
                <span className="text-fg-muted">{t('noProgress')}</span>
              ) : (
                t('percent', { value: learner.progressPercent })
              ),
          },
        ] satisfies Column<Learner>[])
      : []),
    {
      key: 'status',
      header: t('column.status'),
      sortValue: (learner) => learner.membershipStatus,
      cell: (learner) => <span className="text-fg-muted">{t(`status.${learner.membershipStatus}`)}</span>,
    },
  ];

  return (
    <DataTable
      rows={directory.items}
      columns={columns}
      rowId={(learner) => learner.id}
      rowLabel={(learner) => learner.name}
      caption={t('tableCaption')}
      captionHidden
      sortMode="client"
      labels={{ ...tableLabels, sortBy: t('sortBy') }}
    />
  );
}
