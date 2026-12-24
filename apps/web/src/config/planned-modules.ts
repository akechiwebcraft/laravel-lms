/**
 * Nav destinations whose module is specified but not built.
 *
 * The navigation registry has always listed the whole product — that is deliberate, it is the
 * roadmap made visible — but every entry a user could *see* and click led to a 404, because
 * permission gating is not the same as existence. An institute admin holds
 * `identity.user.view`, so "Students" and "Teachers" were visible and broken.
 *
 * Rule 16 already says what to render instead: `<ModuleStub />`, which states plainly that the
 * module is not built and simulates nothing. This registry is the single place that knows which
 * destinations are in that state, and the roadmap phase each is planned for; the page files are
 * three lines each.
 *
 * Deleting an entry from here is part of building the module.
 */
export interface PlannedModule {
  /** i18n key under the `planned` namespace, holding `title` and `description`. */
  key: string;
  /** Roadmap phase from docs/10-ROADMAP.md, shown to set expectations honestly. */
  phase: string;
}

/**
 * Empty, and that is the intended end state — every nav destination now leads somewhere real.
 * `/students` and `/teachers` were the last two entries and became directories in their own
 * right once E25 gave the product staff records and roles to build them from.
 *
 * The registry stays because the *rule* stays: the navigation lists the whole product, so the
 * next module specified before it is built goes here rather than shipping as a 404.
 */
export const PLANNED_MODULES: Record<string, PlannedModule> = {};
