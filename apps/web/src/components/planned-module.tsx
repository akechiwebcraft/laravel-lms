import { getTranslations } from 'next-intl/server';
import { ModuleStub } from '@akechi/ui';
import { PLANNED_MODULES } from '../config/planned-modules';

/**
 * The page body for a nav destination whose module is not built.
 *
 * One component, one registry, so the alternative — fourteen slightly different "coming soon"
 * pages that drift — never gets started. Copy lives in i18n like everything else; the roadmap
 * phase comes from the registry.
 */
export async function PlannedModule({ path }: { path: keyof typeof PLANNED_MODULES }) {
  const entry = PLANNED_MODULES[path];
  const t = await getTranslations('planned');

  // A path missing from the registry is a programming error, not a user-facing state; render
  // the generic stub rather than crashing a page that is meant to be reassuring.
  if (!entry) {
    return <ModuleStub title={t('genericTitle')} description={t('genericDescription')} />;
  }

  return (
    <div className="mx-auto w-full max-w-2xl">
      <ModuleStub
        title={t(`${entry.key}.title` as 'catalog.title')}
        description={t(`${entry.key}.description` as 'catalog.description')}
        plannedPhase={entry.phase}
      />
    </div>
  );
}
