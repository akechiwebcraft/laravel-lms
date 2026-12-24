import Link from 'next/link';
import type { Route } from 'next';
import { getTranslations } from 'next-intl/server';
import type { DashboardWidget } from '@akechi/contracts';
import { money, format as formatMoney } from '@akechi/contracts';

/**
 * The institute's numbers, exactly as the API chose to send them.
 *
 * `GET /analytics/dashboard` has returned permission-trimmed widgets since E20 and nothing had
 * ever rendered them — a widget the caller may not see is *absent* from the payload rather than
 * blanked, so this component does no gating of its own and must not start: re-checking here
 * would only add a second, weaker opinion about a decision the server already made properly.
 *
 * Each widget carries its own i18n key, so adding one on the server needs no change here — only
 * a message. An unknown key renders its raw value rather than throwing, because a missing
 * translation should cost a label, not the page.
 */
export async function InsightWidgets({ widgets }: { widgets: DashboardWidget[] }) {
  const t = await getTranslations('dashboard');
  const tw = await getTranslations();

  return (
    <section aria-labelledby="dashboard-insights">
      <h2 id="dashboard-insights" className="mb-3 text-sm font-semibold text-fg">
        {t('insights')}
      </h2>
      <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {widgets.map((w) => {
          const body = (
            <>
              <p className="text-xs font-medium uppercase tracking-wide text-fg-muted">
                {safe(tw, w.labelKey)}
              </p>
              {/*
                `tabular-nums` so a column of figures does not jitter as values change, and a
                null value reads as an em dash rather than "0" — "we could not compute this"
                and "this is zero" are different facts and only one of them is ever true.
              */}
              <p className="mt-1 text-2xl font-semibold tabular-nums text-fg">{render(w)}</p>
              {w.captionKey ? <p className="mt-1 text-xs text-fg-muted">{safe(tw, w.captionKey)}</p> : null}
            </>
          );

          return (
            <li key={w.key}>
              {w.href ? (
                <Link
                  href={w.href as Route}
                  className="block h-full rounded-lg border border-border bg-surface p-4 transition-colors hover:border-brand focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand"
                >
                  {body}
                </Link>
              ) : (
                <div className="h-full rounded-lg border border-border bg-surface p-4">{body}</div>
              )}
            </li>
          );
        })}
      </ul>
    </section>
  );
}

function render(w: DashboardWidget): string {
  if (w.value === null) return '—';
  if (w.kind === 'percent') return `${Math.round(w.value)}%`;
  if (w.kind === 'money') return formatMoney(money(w.value, w.currency ?? 'INR'));
  return String(w.value);
}

/**
 * A translation that falls back to its own key.
 *
 * next-intl throws on a missing message, which on a server component means the whole page 500s.
 * A widget added to the server catalogue before its label reaches `messages/` is a routine
 * ordering accident and must not be able to take the landing page down with it.
 */
function safe(t: (key: string) => string, key: string): string {
  try {
    return t(key);
  } catch {
    return key;
  }
}
