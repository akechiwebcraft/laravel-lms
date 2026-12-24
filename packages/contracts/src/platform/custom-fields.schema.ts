import { z } from 'zod';

/**
 * Custom fields (E27) — the design in `docs/14-CUSTOM-FIELDS-DESIGN.md`, built.
 *
 * The whole feature turns on one function: `customFieldsSchema`, which compiles a tenant's field
 * definitions into a Zod object. The API parses writes with it and the form renders from the same
 * definitions, so there is exactly one statement anywhere in the codebase of what a tenant's extra
 * fields accept — the rule every other shape in this product already follows.
 */

export const customFieldEntitySchema = z.enum(['COURSE', 'LEAD', 'STAFF']);
export type CustomFieldEntity = z.infer<typeof customFieldEntitySchema>;

export const customFieldKindSchema = z.enum([
  'TEXT',
  'LONG_TEXT',
  'NUMBER',
  'BOOLEAN',
  'DATE',
  'SELECT',
  'MULTI_SELECT',
  'EMAIL',
  'URL',
]);
export type CustomFieldKind = z.infer<typeof customFieldKindSchema>;

export const customFieldOptionSchema = z.object({ value: z.string().min(1), label: z.string().min(1) });
export type CustomFieldOption = z.infer<typeof customFieldOptionSchema>;

export const customFieldDefinitionSchema = z.object({
  id: z.string().uuid(),
  entity: customFieldEntitySchema,
  key: z.string(),
  label: z.string(),
  kind: customFieldKindSchema,
  helpText: z.string().nullable(),
  required: z.boolean(),
  options: z.array(customFieldOptionSchema),
  validation: z.object({
    min: z.number().optional(),
    max: z.number().optional(),
    maxLength: z.number().optional(),
  }),
  position: z.number().int(),
  archived: z.boolean(),
});
export type CustomFieldDefinition = z.infer<typeof customFieldDefinitionSchema>;

export const customFieldListSchema = z.object({ items: z.array(customFieldDefinitionSchema) });
export type CustomFieldList = z.infer<typeof customFieldListSchema>;

// ---- limits (docs/14 §4; each one exists for a reason stated there) ----

/** A form with 51 extra fields is a data-modelling problem, not a limit problem. */
export const MAX_FIELDS_PER_ENTITY = 50;
/** Keys are stored on every row; long ones are pure overhead multiplied by row count. */
export const MAX_KEY_LENGTH = 40;
/** An unbounded JSONB column is a way to store a file in a row. */
export const MAX_VALUE_BYTES = 4096;
/** Fifty 4 KB fields would be 200 KB of JSONB that Postgres TOASTs and de-TOASTs on every read. */
export const MAX_ROW_BYTES = 65536;
/** Beyond this it is a lookup table, and that is the RELATION kind this version does not have. */
export const MAX_FIELD_OPTIONS = 200;

/** A key is a JSONB key: lowercase, no dots (they would read as a path), stable forever. */
export const customFieldKeySchema = z
  .string()
  .trim()
  .min(1)
  .max(MAX_KEY_LENGTH)
  .regex(/^[a-z][a-z0-9_]*$/, 'Use lowercase letters, numbers and underscores, starting with a letter');

export const writeCustomFieldSchema = z
  .object({
    entity: customFieldEntitySchema,
    key: customFieldKeySchema,
    label: z.string().trim().min(1).max(120),
    kind: customFieldKindSchema,
    helpText: z.string().trim().max(300).nullish(),
    required: z.boolean().default(false),
    options: z.array(customFieldOptionSchema).max(MAX_FIELD_OPTIONS).default([]),
    validation: z
      .object({
        min: z.number().optional(),
        max: z.number().optional(),
        maxLength: z.number().int().positive().optional(),
      })
      .default({}),
    position: z.number().int().min(0).max(999).default(0),
  })
  .superRefine((value, ctx) => {
    const choosable = value.kind === 'SELECT' || value.kind === 'MULTI_SELECT';
    if (choosable && value.options.length === 0) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['options'],
        message: 'A choice field needs at least one option',
      });
    }
    if (!choosable && value.options.length > 0) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['options'],
        message: 'Only choice fields have options',
      });
    }
    const seen = new Set(value.options.map((option) => option.value));
    if (seen.size !== value.options.length) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['options'], message: 'Two options share a value' });
    }
  });
export type WriteCustomFieldDto = z.infer<typeof writeCustomFieldSchema>;

/**
 * Editing a definition. The **key is absent on purpose**: renaming it would orphan every value
 * already stored under the old one, so it is fixed at creation like a column name.
 */
export const updateCustomFieldSchema = writeCustomFieldSchema
  .innerType()
  .omit({ entity: true, key: true, kind: true })
  .extend({ archived: z.boolean().default(false) });
export type UpdateCustomFieldDto = z.infer<typeof updateCustomFieldSchema>;

// ---- the compiler ----

/** One field's accepted shape. */
function kindSchema(def: CustomFieldDefinition): z.ZodTypeAny {
  const values = def.options.map((option) => option.value);
  switch (def.kind) {
    case 'TEXT':
      return z
        .string()
        .trim()
        .max(def.validation.maxLength ?? 500);
    case 'LONG_TEXT':
      return z
        .string()
        .trim()
        .max(def.validation.maxLength ?? 4000);
    case 'NUMBER': {
      let schema = z.number();
      if (def.validation.min !== undefined) schema = schema.min(def.validation.min);
      if (def.validation.max !== undefined) schema = schema.max(def.validation.max);
      return schema;
    }
    case 'BOOLEAN':
      return z.boolean();
    case 'DATE':
      return z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use YYYY-MM-DD');
    case 'EMAIL':
      return z.string().trim().email();
    case 'URL':
      return z.string().trim().url();
    case 'SELECT':
      // An empty list would compile to `z.enum([])`, which accepts nothing and reports a
      // confusing error; a definition with no options is refused at write time anyway.
      return values.length > 0 ? z.enum(values as [string, ...string[]]) : z.never();
    case 'MULTI_SELECT':
      return values.length > 0
        ? z.array(z.enum(values as [string, ...string[]])).max(MAX_FIELD_OPTIONS)
        : z.never();
  }
}

/**
 * Compile a tenant's definitions into the schema their values are parsed with.
 *
 * Three rules fall out of this, each of which is a bug somebody would otherwise write (docs/14 §5):
 *
 *  1. **Unknown keys are rejected, not merged.** `.strict()` is the whole point: a passthrough
 *     turns the column into a junk drawer that no form can render and no export includes.
 *  2. **Archived fields accept no new values** but their stored ones stay readable — reads use no
 *     schema at all, so archiving never makes history unreadable.
 *  3. **A required field is required.** Which means adding one to an entity that already has rows
 *     makes the *next edit* of each of those rows demand a value. That is the honest behaviour:
 *     the alternative is a required field that is quietly optional for old records.
 */
export function customFieldsSchema(defs: CustomFieldDefinition[]): z.ZodType<Record<string, unknown>> {
  const shape: z.ZodRawShape = {};
  for (const def of defs) {
    if (def.archived) continue;
    shape[def.key] = def.required ? kindSchema(def) : kindSchema(def).optional();
  }
  return z.object(shape).strict();
}

/**
 * The size guard, applied after the shape is known to be right.
 *
 * Checked per value *and* per row: fifty fields that are individually fine can still add up to a
 * row Postgres has to TOAST on every read.
 */
export function customFieldsWithinLimits(
  values: Record<string, unknown>,
): { ok: true } | { ok: false; key: string | null } {
  // TextEncoder rather than Buffer: this file is imported by the browser form as well as by the
  // API, and `Buffer` does not exist there.
  const bytes = (value: unknown) => new TextEncoder().encode(JSON.stringify(value) ?? '').length;

  for (const [key, value] of Object.entries(values)) {
    if (bytes(value) > MAX_VALUE_BYTES) return { ok: false, key };
  }
  if (bytes(values) > MAX_ROW_BYTES) return { ok: false, key: null };
  return { ok: true };
}
