import { getTranslations } from 'next-intl/server';
import { Button, controlClass } from '@akechi/ui';

/**
 * Catalog search + filters.
 *
 * A plain `method="get"` form, deliberately: submitting rewrites the URL, the server re-renders
 * the list, and the whole thing works with JavaScript disabled and on a keyboard with no custom
 * handling. Every filter is a real form control with a real label — the browser's own behaviour
 * is the accessible behaviour here.
 *
 * `page` is intentionally absent from the form: changing a filter must return to page 1, and
 * omitting the field is what makes that happen.
 */
export async function CatalogFilters({
  q,
  level,
  categoryId,
  categories,
}: {
  q: string;
  level: string;
  categoryId: string;
  categories: { id: string; name: string }[];
}) {
  const t = await getTranslations('catalog');

  return (
    <form
      method="get"
      action="/courses"
      role="search"
      aria-label={t('filters.label')}
      className="mb-4 grid gap-3 rounded-lg border border-border bg-surface p-4 sm:grid-cols-3"
    >
      <div className="space-y-1.5 sm:col-span-3">
        <label htmlFor="catalog-q" className="block text-sm font-medium text-fg">
          {t('filters.search')}
        </label>
        <input
          id="catalog-q"
          name="q"
          type="search"
          defaultValue={q}
          placeholder={t('filters.searchPlaceholder')}
          className={controlClass('md')}
        />
      </div>

      <div className="space-y-1.5">
        <label htmlFor="catalog-level" className="block text-sm font-medium text-fg">
          {t('filters.level')}
        </label>
        <select id="catalog-level" name="level" defaultValue={level} className={controlClass('md')}>
          <option value="">{t('filters.anyLevel')}</option>
          <option value="BEGINNER">{t('level.BEGINNER')}</option>
          <option value="INTERMEDIATE">{t('level.INTERMEDIATE')}</option>
          <option value="ADVANCED">{t('level.ADVANCED')}</option>
        </select>
      </div>

      {categories.length > 0 ? (
        <div className="space-y-1.5">
          <label htmlFor="catalog-category" className="block text-sm font-medium text-fg">
            {t('filters.category')}
          </label>
          <select
            id="catalog-category"
            name="categoryId"
            defaultValue={categoryId}
            className={controlClass('md')}
          >
            <option value="">{t('filters.anyCategory')}</option>
            {categories.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>
        </div>
      ) : null}

      <div className="flex items-end">
        <Button type="submit" variant="secondary">
          {t('filters.apply')}
        </Button>
      </div>
    </form>
  );
}
