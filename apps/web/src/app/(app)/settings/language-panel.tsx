'use client';

import { useState } from 'react';
import { useTranslations } from 'next-intl';
import { COUNTRY_DEFINITIONS, countryForLocale, localeDefinition, type LocaleTag } from '@akechi/contracts';
import { Button, Field, Select } from '@akechi/ui';
import { useFormErrors } from '../../../lib/use-form-errors';
import { useRefresh } from '../../../lib/use-refresh';

/**
 * Country first, then language.
 *
 * One flat list of eight locales would ask a learner to know that `ar-AE` and `ar-EG` read the
 * same words, and that "English (India)" is a different choice from "English (UK)". Asking for the
 * country first turns that into two short lists where every option is obviously about them — and
 * the country is the part that also decides how dates and numbers are written.
 *
 * Changing the language reloads the page rather than swapping strings in place. The catalog is
 * loaded on the server for the whole render tree, so a client-side swap would leave every
 * server-rendered string in the old language until the next navigation; `refresh()` re-renders the
 * route against the locale that was just saved.
 */
export function LanguagePanel({ current }: { current: string }) {
  const t = useTranslations('settings.language');
  const tc = useTranslations('common');
  const { refresh, refreshing } = useRefresh();
  const { message: error, fieldError, capture, fail, reset } = useFormErrors();

  const [country, setCountry] = useState(() => countryForLocale(current)?.code ?? 'IN');
  const [locale, setLocale] = useState<string>(current);
  const [saved, setSaved] = useState(false);
  const [busy, setBusy] = useState(false);

  // No `!` needed anywhere here: `COUNTRY_DEFINITIONS` is declared `as const satisfies`, so the
  // type is a non-empty tuple and TypeScript already knows `[0]` exists.
  const selectedCountry = COUNTRY_DEFINITIONS.find((c) => c.code === country) ?? COUNTRY_DEFINITIONS[0];
  const languages = selectedCountry.locales;
  // Switching to a country that does not offer the selected language moves to its first — which is
  // why each country's list is ordered with the most likely language at the front.
  const effectiveLocale = (languages as readonly string[]).includes(locale) ? locale : languages[0];

  /** Only English is complete today; the others fall back to it for anything untranslated. */
  const partial = !effectiveLocale.startsWith('en');

  function changeCountry(code: string) {
    setCountry(code);
    setSaved(false);
    const next = COUNTRY_DEFINITIONS.find((c) => c.code === code)?.locales[0];
    if (next) setLocale(next);
  }

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    setBusy(true);
    setSaved(false);
    reset();
    try {
      const res = await fetch('/api/account/locale', {
        method: 'PATCH',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ locale: effectiveLocale as LocaleTag }),
      });
      if (!res.ok) {
        await capture(res);
        return;
      }
      setSaved(true);
      // The whole tree re-renders from the server in the new language, including this panel.
      refresh();
    } catch {
      fail(t('error'));
    } finally {
      setBusy(false);
    }
  }

  return (
    <section aria-labelledby="language-heading" className="rounded-lg border border-border bg-surface p-4">
      <h2 id="language-heading" className="text-sm font-semibold text-fg">
        {t('title')}
      </h2>
      <p className="mt-1 text-sm text-fg-muted">{t('hint')}</p>

      {error ? (
        <p role="alert" className="mt-3 text-sm text-danger-text">
          {error}
        </p>
      ) : null}
      {saved ? (
        <p role="status" className="mt-3 text-sm text-fg">
          {t('saved')}
        </p>
      ) : null}

      <form onSubmit={(e) => void submit(e)} className="mt-4 grid gap-3 sm:grid-cols-2">
        <Field label={t('country')}>
          <Select value={country} onChange={(e) => changeCountry(e.target.value)}>
            {COUNTRY_DEFINITIONS.map((option) => (
              <option key={option.code} value={option.code}>
                {option.name}
              </option>
            ))}
          </Select>
        </Field>

        <Field label={t('language')} error={fieldError('locale')}>
          <Select
            value={effectiveLocale}
            onChange={(e) => {
              setLocale(e.target.value);
              setSaved(false);
            }}
          >
            {languages.map((tag) => (
              <option key={tag} value={tag}>
                {/* The language's own name, not its English one: someone looking for their
                    language recognises "العربية" faster than "Arabic". */}
                {localeDefinition(tag)?.nativeName ?? tag}
              </option>
            ))}
          </Select>
        </Field>

        {partial ? (
          /*
            Said plainly rather than discovered. These catalogs cover the surfaces a learner and a
            teacher live in; the rest falls back to English. Announcing that is the honest version
            of a half-translated interface — the alternative is someone assuming the product is
            broken when a settings page appears in a second language.
          */
          <p className="text-xs text-fg-muted sm:col-span-2">
            <strong className="font-medium text-fg">{t('partialTitle')}</strong> {t('partialBody')}
          </p>
        ) : null}

        <div className="sm:col-span-2">
          <Button type="submit" loading={busy || refreshing} disabled={effectiveLocale === current}>
            {busy ? tc('loading') : t('save')}
          </Button>
        </div>
      </form>
    </section>
  );
}
