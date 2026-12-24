'use client';

import { useTranslations } from 'next-intl';
import type { TableLabels } from '@akechi/ui';

/**
 * The nine strings every `<DataTable>` says out loud, translated once.
 *
 * `DataTable.labels` is required and complete — it used to be `Partial` with English defaults,
 * which meant a caller who passed nothing, or passed one label and inherited eight, shipped
 * English into every locale from inside the design system. Making it required moves the problem
 * to the call sites, and fourteen call sites each spelling out nine keys is how a catalog grows
 * fourteen near-identical namespaces that drift.
 *
 * So the strings live in one `table` namespace and this hook assembles them. A table with nothing
 * special to say passes `labels={useTableLabels()}`; one that wants a domain-specific verb spreads
 * over it: `{...useTableLabels(), sortBy: t('sortBy')}`.
 */
export function useTableLabels(): TableLabels {
  const t = useTranslations('table');

  return {
    selectAll: t('selectAll'),
    selectRow: t('selectRow'),
    selectedCount: t('selectedCount'),
    sortBy: t('sortBy'),
    rowsPerPage: t('rowsPerPage'),
    page: t('page'),
    previous: t('previous'),
    next: t('next'),
    showing: t('showing'),
  };
}
