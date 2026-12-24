'use client';

import type { CustomFieldDefinition } from '@akechi/contracts';
import { controlClass } from '@akechi/ui';

const INPUT = controlClass('sm');

/**
 * Render an institute's own extra fields on a form (E27).
 *
 * The same definitions the API compiles its validation from drive this, which is the whole point
 * of docs/14 §5: there is one statement of what a tenant's fields accept, and the form cannot
 * drift from it. Archived fields are not rendered — they accept no new values — but their stored
 * values stay readable everywhere else.
 *
 * Values are collected by name through the surrounding `<form>`, so a screen adopting this needs
 * `readCustomFields(formData, definitions)` on submit and nothing else.
 */
export function CustomFields({
  definitions,
  values,
  idPrefix,
}: {
  definitions: CustomFieldDefinition[];
  values?: Record<string, unknown>;
  idPrefix: string;
}) {
  const live = definitions.filter((def) => !def.archived);
  if (live.length === 0) return null;

  return (
    <>
      {live.map((def) => {
        const id = `${idPrefix}-cf-${def.key}`;
        const current = values?.[def.key];

        return (
          <div key={def.key} className="space-y-1.5">
            <label htmlFor={id} className="block text-sm font-medium text-fg">
              {def.label}
              {def.required && <span aria-hidden> *</span>}
            </label>

            {def.kind === 'LONG_TEXT' ? (
              <textarea
                id={id}
                name={`cf.${def.key}`}
                rows={3}
                required={def.required}
                defaultValue={asText(current)}
                className={`${INPUT} h-auto py-2`}
              />
            ) : def.kind === 'BOOLEAN' ? (
              <input
                id={id}
                name={`cf.${def.key}`}
                type="checkbox"
                defaultChecked={current === true}
                className="h-4 w-4 rounded border-border"
              />
            ) : def.kind === 'SELECT' ? (
              <select
                id={id}
                name={`cf.${def.key}`}
                required={def.required}
                defaultValue={asText(current)}
                className={INPUT}
              >
                <option value="">—</option>
                {def.options.map((option) => (
                  <option key={option.value} value={option.value}>
                    {option.label}
                  </option>
                ))}
              </select>
            ) : def.kind === 'MULTI_SELECT' ? (
              <select
                id={id}
                name={`cf.${def.key}`}
                multiple
                required={def.required}
                defaultValue={Array.isArray(current) ? (current as string[]) : []}
                className={`${INPUT} h-auto py-1`}
              >
                {def.options.map((option) => (
                  <option key={option.value} value={option.value}>
                    {option.label}
                  </option>
                ))}
              </select>
            ) : (
              <input
                id={id}
                name={`cf.${def.key}`}
                type={inputType(def.kind)}
                required={def.required}
                defaultValue={asText(current)}
                className={INPUT}
              />
            )}

            {def.helpText && <p className="text-xs text-fg-muted">{def.helpText}</p>}
          </div>
        );
      })}
    </>
  );
}

/**
 * Collect the extra fields out of a submitted form.
 *
 * An empty optional field is **omitted** rather than sent as `""`: the compiled schema treats a
 * missing key as "not provided" and an empty string as a value that fails an email or a number,
 * so sending one would make every blank optional field a validation error.
 */
export function readCustomFields(
  form: FormData,
  definitions: CustomFieldDefinition[],
): Record<string, unknown> {
  const out: Record<string, unknown> = {};

  for (const def of definitions) {
    if (def.archived) continue;
    const name = `cf.${def.key}`;

    if (def.kind === 'BOOLEAN') {
      out[def.key] = form.get(name) === 'on';
      continue;
    }
    if (def.kind === 'MULTI_SELECT') {
      const chosen = form.getAll(name).filter((value): value is string => typeof value === 'string');
      if (chosen.length > 0) out[def.key] = chosen;
      continue;
    }

    const raw = form.get(name);
    if (typeof raw !== 'string' || raw === '') continue;
    out[def.key] = def.kind === 'NUMBER' ? Number(raw) : raw;
  }

  return out;
}

function inputType(kind: CustomFieldDefinition['kind']): string {
  switch (kind) {
    case 'NUMBER':
      return 'number';
    case 'DATE':
      return 'date';
    case 'EMAIL':
      return 'email';
    case 'URL':
      return 'url';
    default:
      return 'text';
  }
}

/**
 * A stored value as a text input shows it.
 *
 * Narrowed to the scalars a definition can actually produce rather than stringified blindly: an
 * object would render as `[object Object]`, which is worse than an empty box because it looks
 * like data.
 */
function asText(value: unknown): string {
  if (typeof value === 'string') return value;
  if (typeof value === 'number' || typeof value === 'boolean') return String(value);
  return '';
}
