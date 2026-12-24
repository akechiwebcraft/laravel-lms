'use client';

import { useTranslations } from 'next-intl';
import type { TeacherDirectory, TeacherDirectoryEntry } from '@akechi/contracts';
import { DataTable, type Column } from '@akechi/ui';
import { useTableLabels } from '@/lib/use-table-labels';

/**
 * The teacher directory as a real table.
 *
 * Split out of the page for the same reason `LearnersTable` is: `DataTable` takes render
 * functions and a function cannot cross the server/client boundary, so the page keeps the
 * fetching and this owns the presentation.
 *
 * `sortMode` is `'client'` and that is correct here — `GET /users/teachers` returns the whole
 * filtered directory with no paging, so this component genuinely holds every row. On a
 * server-paginated list the same setting would sort one page while appearing to sort everything,
 * which is why the prop is required rather than defaulted.
 */
export function TeachersTable({ directory }: { directory: TeacherDirectory }) {
  const t = useTranslations('teachers');
  const labels = useTableLabels();

  const columns: Column<TeacherDirectoryEntry>[] = [
    {
      key: 'name',
      header: t('column.name'),
      sortValue: (teacher) => teacher.name,
      cell: (teacher) => (
        <>
          <span className="block font-medium text-fg">{teacher.name}</span>
          <span className="block text-xs text-fg-muted">{teacher.email}</span>
        </>
      ),
    },
    {
      key: 'roles',
      header: t('column.roles'),
      cell: (teacher) => <span className="text-fg-muted">{teacher.roles.join(', ')}</span>,
    },
    ...(directory.includesCourses
      ? ([
          {
            key: 'courses',
            header: t('column.courses'),
            numeric: true,
            align: 'right',
            sortValue: (teacher) => teacher.authoredCourses,
            cell: (teacher) => teacher.authoredCourses,
          },
        ] satisfies Column<TeacherDirectoryEntry>[])
      : []),
    {
      key: 'status',
      header: t('column.status'),
      sortValue: (teacher) => teacher.membershipStatus,
      cell: (teacher) => <span className="text-fg-muted">{t(`status.${teacher.membershipStatus}`)}</span>,
    },
  ];

  return (
    <DataTable
      rows={directory.items}
      columns={columns}
      rowId={(teacher) => teacher.id}
      rowLabel={(teacher) => teacher.name}
      caption={t('tableCaption')}
      captionHidden
      sortMode="client"
      labels={labels}
    />
  );
}
