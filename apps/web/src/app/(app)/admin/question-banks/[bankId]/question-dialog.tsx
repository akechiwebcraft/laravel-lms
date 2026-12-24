'use client';

import { useState } from 'react';
import { useTranslations } from 'next-intl';
import {
  MAX_OPTIONS,
  OPTION_TYPES,
  SEQUENCE_TYPES,
  blanksInStem,
  type AssessmentQuestion,
  type QuestionDifficulty,
  type QuestionType,
  createQuestionSchema,
} from '@akechi/contracts';
import { Button, Dialog, Field, Input, Select, Textarea } from '@akechi/ui';
import { Icon } from '../../../../../components/ui/icon';
import { useFormErrors } from '../../../../../lib/use-form-errors';

const TYPES: QuestionType[] = [
  'MCQ',
  'MSQ',
  'TRUE_FALSE',
  'NUMERIC',
  'SHORT_ANSWER',
  'ORDERING',
  'MATCH',
  'FILL_BLANK',
  'ESSAY',
];
const DIFFICULTIES: QuestionDifficulty[] = ['EASY', 'MEDIUM', 'HARD'];

interface OptionDraft {
  text: string;
  isCorrect: boolean;
  /** MATCH: the right-hand item of the pair. */
  matchText: string;
  /** FILL_BLANK: which gap in the stem this accepted answer is for. */
  blankIndex: number;
}

/**
 * The question editor.
 *
 * The form is **type-driven**: choosing a type changes which fields exist, because the contract's
 * rules are per type (an MCQ needs options and exactly one key; a numeric question needs an
 * expected value; an essay needs neither). It validates with the *same* `createQuestionSchema` the
 * API parses (CLAUDE.md rule 11), so the author sees "Mark the correct answer" before the round
 * trip and never sees a rule the server would apply but the form did not.
 *
 * Switching to TRUE_FALSE seeds True/False rather than leaving two blank rows — the two options
 * are the type, not a choice.
 */
export function QuestionDialog({
  bankId,
  question,
  onClose,
  onSaved,
}: {
  bankId: string;
  question: AssessmentQuestion | null;
  onClose: () => void;
  onSaved: () => void;
}) {
  const t = useTranslations('questionBanks');
  const tc = useTranslations('common');
  const isEdit = question !== null;

  const [type, setType] = useState<QuestionType>(question?.type ?? 'MCQ');
  const [stem, setStem] = useState(question?.stem ?? '');
  const [marks, setMarks] = useState(String(question?.marks ?? 1));
  const [negativeMarks, setNegativeMarks] = useState(String(question?.negativeMarks ?? 0));
  const [difficulty, setDifficulty] = useState<QuestionDifficulty>(question?.difficulty ?? 'MEDIUM');
  const [tags, setTags] = useState((question?.tags ?? []).join(', '));
  const [solution, setSolution] = useState(question?.solution ?? '');
  const [options, setOptions] = useState<OptionDraft[]>(
    question && question.options.length > 0
      ? question.options.map((o) => ({
          text: o.text,
          isCorrect: o.isCorrect,
          matchText: o.matchText ?? '',
          // FILL_BLANK stores the gap in `position`; every other type numbers by order.
          blankIndex: question.type === 'FILL_BLANK' ? o.position : 1,
        }))
      : [blankOption(), blankOption()],
  );
  const [numericAnswer, setNumericAnswer] = useState(
    question?.numericAnswer != null ? String(question.numericAnswer) : '',
  );
  const [numericTolerance, setNumericTolerance] = useState(
    question?.numericTolerance != null ? String(question.numericTolerance) : '',
  );
  const [acceptedAnswers, setAcceptedAnswers] = useState((question?.acceptedAnswers ?? []).join('\n'));
  const [busy, setBusy] = useState(false);
  const { message: error, fieldError, capture, captureZod, fail, reset } = useFormErrors();

  // The local Escape listener and the auto-focus into the stem are gone: <Dialog> owns both, and
  // two handlers on the same key is one of them being wrong later. It focuses the panel rather
  // than the first field on purpose — landing mid-form skips the heading that says what the form
  // is for.

  function changeType(next: QuestionType) {
    setType(next);
    if (next === 'TRUE_FALSE') {
      setOptions([
        { ...blankOption(), text: t('trueLabel'), isCorrect: true },
        { ...blankOption(), text: t('falseLabel') },
      ]);
    } else if (SEQUENCE_TYPES.includes(next)) {
      // The order is the key for these, so a tick left over from an MCQ would be refused by the
      // contract with a message about a control the author can no longer see. Cleared here.
      setOptions((prev) =>
        (prev.length >= 2 ? prev : [blankOption(), blankOption()]).map((option) => ({
          ...option,
          isCorrect: false,
        })),
      );
    } else if (OPTION_TYPES.includes(next) && options.length < 2) {
      setOptions([blankOption(), blankOption()]);
    } else if (next === 'FILL_BLANK' && options.length === 0) {
      setOptions([blankOption()]);
    }
  }

  function toggleCorrect(index: number) {
    setOptions((prev) =>
      prev.map((option, i) =>
        // MSQ is the type that means "more than one"; every other option type has a single key,
        // so ticking one unticks the rest instead of letting the form build an invalid question.
        i === index
          ? { ...option, isCorrect: !option.isCorrect }
          : type === 'MSQ'
            ? option
            : { ...option, isCorrect: false },
      ),
    );
  }

  function payload() {
    const usesOptions = OPTION_TYPES.includes(type) || SEQUENCE_TYPES.includes(type) || type === 'FILL_BLANK';
    return {
      type,
      stem,
      marks: Number(marks || 0),
      negativeMarks: Number(negativeMarks || 0),
      difficulty,
      tags: tags
        .split(',')
        .map((tag) => tag.trim())
        .filter(Boolean),
      solution: solution || null,
      options: usesOptions
        ? options.map((o) => ({
            text: o.text.trim(),
            isCorrect: o.isCorrect,
            matchText: type === 'MATCH' ? o.matchText.trim() : null,
            blankIndex: type === 'FILL_BLANK' ? o.blankIndex : null,
          }))
        : [],
      numericAnswer: type === 'NUMERIC' && numericAnswer !== '' ? Number(numericAnswer) : null,
      numericTolerance: type === 'NUMERIC' && numericTolerance !== '' ? Number(numericTolerance) : null,
      acceptedAnswers:
        type === 'SHORT_ANSWER'
          ? acceptedAnswers
              .split('\n')
              .map((a) => a.trim())
              .filter(Boolean)
          : [],
    };
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    reset();

    // Same schema the API parses: the author gets the real message, not a guess at it.
    const parsed = createQuestionSchema.safeParse(payload());
    if (!parsed.success) {
      // Through the same state as a server failure, so the field detail is retained rather than
      // reduced to `issues[0]`. This body is still hand-rolled labels rather than `<Field>`s — the
      // migration is what makes those messages visible per input; the wiring is now waiting for it.
      captureZod(parsed.error);
      return;
    }

    setBusy(true);
    try {
      const res = await fetch(
        isEdit ? `/api/assess/questions/${question.id}` : `/api/assess/question-banks/${bankId}/questions`,
        {
          method: isEdit ? 'PATCH' : 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify(parsed.data),
        },
      );
      if (!res.ok) {
        await capture(res);
        return;
      }
      onSaved();
    } catch {
      fail(tc('error'));
    } finally {
      setBusy(false);
    }
  }

  const usesOptions = OPTION_TYPES.includes(type);
  const isSequence = SEQUENCE_TYPES.includes(type);
  /** FILL_BLANK: the gaps the stem currently declares. The stem is the source of truth. */
  const gaps = type === 'FILL_BLANK' ? blanksInStem(stem) : [];

  /*
   * Every control is a `<Field>` now, including the repeated ones.
   *
   * This was deferred twice on a stated condition: the wiring "only pays off once this form has
   * per-field validation to describe". It does now — `createQuestionSchema` is parsed here before
   * submitting and `captureZod` keeps every issue with the path that names it, so a rule like
   * "mark the correct answer" or "option 3 cannot be empty" has somewhere exact to land.
   *
   * The repeated groups are what made this worth doing rather than tidy-up. An author building a
   * six-option MSQ, a matching set or a fill-in-the-blank question got one sentence at the top of
   * the dialog naming a row by index — "options.4.text: required" — and had to count. Each row now
   * carries its own message, and a rule about the *set* rather than a row (`options`) is announced
   * against the group, because it belongs to no single input.
   *
   * The hand-rolled control class is gone with it: `<Field>` owns `aria-invalid`,
   * `aria-describedby` and the error styling, so the announced state and the red border cannot
   * disagree — which they could while every one of these inputs pasted the same 180-character
   * Tailwind string.
   */
  return (
    <Dialog
      open
      onClose={onClose}
      title={isEdit ? t('form.editQuestion') : t('form.newQuestion')}
      closeLabel={tc('close')}
      footer={
        <>
          <Button type="button" variant="secondary" onClick={onClose}>
            {tc('cancel')}
          </Button>
          <Button type="submit" form="question-form" loading={busy}>
            {tc('save')}
          </Button>
        </>
      }
    >
      {error ? (
        <p role="alert" className="mb-3 text-sm text-danger-text">
          {error}
        </p>
      ) : null}

      <form id="question-form" onSubmit={(e) => void submit(e)} className="space-y-4">
        <Field label={t('form.stem')} required error={fieldError('stem')}>
          <Textarea required rows={3} value={stem} onChange={(e) => setStem(e.target.value)} />
        </Field>

        <div className="grid grid-cols-2 gap-4">
          <Field label={t('form.type')} error={fieldError('type')}>
            <Select value={type} onChange={(e) => changeType(e.target.value as QuestionType)}>
              {TYPES.map((option) => (
                <option key={option} value={option}>
                  {t(`type.${option}`)}
                </option>
              ))}
            </Select>
          </Field>
          <Field label={t('form.difficulty')} error={fieldError('difficulty')}>
            <Select value={difficulty} onChange={(e) => setDifficulty(e.target.value as QuestionDifficulty)}>
              {DIFFICULTIES.map((option) => (
                <option key={option} value={option}>
                  {t(`difficulty.${option}`)}
                </option>
              ))}
            </Select>
          </Field>
          <Field label={t('form.marks')} error={fieldError('marks')}>
            <Input
              type="number"
              min={0}
              step="0.25"
              value={marks}
              onChange={(e) => setMarks(e.target.value)}
            />
          </Field>
          <Field label={t('form.negativeMarks')} error={fieldError('negativeMarks')}>
            <Input
              type="number"
              min={0}
              step="0.25"
              value={negativeMarks}
              onChange={(e) => setNegativeMarks(e.target.value)}
            />
          </Field>
        </div>

        {usesOptions ? (
          <fieldset className="space-y-2">
            <legend className="text-sm font-medium text-fg">{t('form.options')}</legend>
            <p className="text-xs text-fg-muted">
              {type === 'MSQ' ? t('form.optionsHintMulti') : t('form.optionsHintSingle')}
            </p>
            {/*
              A rule about the *set* — "mark exactly one correct answer" — has nowhere to live on a
              single row, so it is announced against the group it is about.
            */}
            <GroupError message={fieldError('options')} />
            {options.map((option, index) => (
              <div key={index} className="flex items-start gap-2">
                <input
                  id={`option-correct-${index}`}
                  type="checkbox"
                  checked={option.isCorrect}
                  onChange={() => toggleCorrect(index)}
                  className="mt-3 h-4 w-4 rounded border-border text-brand focus:ring-1 focus:ring-brand"
                />
                <label htmlFor={`option-correct-${index}`} className="sr-only">
                  {t('form.markCorrect', { position: index + 1 })}
                </label>
                <Field
                  label={t('form.optionText', { position: index + 1 })}
                  labelHidden
                  error={fieldError(`options.${index}.text`)}
                  className="flex-1"
                >
                  <Input
                    value={option.text}
                    disabled={type === 'TRUE_FALSE'}
                    onChange={(e) =>
                      setOptions((prev) =>
                        prev.map((o, i) => (i === index ? { ...o, text: e.target.value } : o)),
                      )
                    }
                    className="disabled:opacity-70"
                  />
                </Field>
                {type !== 'TRUE_FALSE' && options.length > 2 ? (
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    aria-label={t('form.removeOption', { position: index + 1 })}
                    onClick={() => setOptions((prev) => prev.filter((_, i) => i !== index))}
                  >
                    <Icon name="X" size={16} />
                  </Button>
                ) : null}
              </div>
            ))}
            {type !== 'TRUE_FALSE' && options.length < MAX_OPTIONS ? (
              <Button
                type="button"
                size="sm"
                variant="secondary"
                onClick={() => setOptions((prev) => [...prev, blankOption()])}
              >
                <Icon name="Plus" size={14} />
                {t('form.addOption')}
              </Button>
            ) : null}
          </fieldset>
        ) : null}

        {isSequence ? (
          <fieldset className="space-y-2">
            <legend className="text-sm font-medium text-fg">
              {type === 'MATCH' ? t('form.pairs') : t('form.items')}
            </legend>
            <p className="text-xs text-fg-muted">
              {type === 'MATCH' ? t('form.pairsHint') : t('form.itemsHint')}
            </p>
            <GroupError message={fieldError('options')} />
            {options.map((option, index) => (
              <div key={index} className="flex items-start gap-2">
                <span aria-hidden="true" className="mt-2.5 w-5 shrink-0 text-xs text-fg-muted">
                  {index + 1}.
                </span>
                <div className={type === 'MATCH' ? 'grid flex-1 gap-2 sm:grid-cols-2' : 'flex-1'}>
                  <Field
                    label={
                      type === 'MATCH'
                        ? t('form.pairLeft', { position: index + 1 })
                        : t('form.itemText', { position: index + 1 })
                    }
                    labelHidden
                    error={fieldError(`options.${index}.text`)}
                  >
                    <Input
                      value={option.text}
                      onChange={(e) =>
                        setOptions((prev) =>
                          prev.map((o, i) => (i === index ? { ...o, text: e.target.value } : o)),
                        )
                      }
                    />
                  </Field>
                  {type === 'MATCH' ? (
                    <Field
                      label={t('form.pairRight', { position: index + 1 })}
                      labelHidden
                      error={fieldError(`options.${index}.matchText`)}
                    >
                      <Input
                        value={option.matchText}
                        onChange={(e) =>
                          setOptions((prev) =>
                            prev.map((o, i) => (i === index ? { ...o, matchText: e.target.value } : o)),
                          )
                        }
                      />
                    </Field>
                  ) : null}
                </div>
                {options.length > 2 ? (
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    aria-label={t('form.removeOption', { position: index + 1 })}
                    onClick={() => setOptions((prev) => prev.filter((_, i) => i !== index))}
                  >
                    <Icon name="X" size={16} />
                  </Button>
                ) : null}
              </div>
            ))}
            {options.length < MAX_OPTIONS ? (
              <Button
                type="button"
                size="sm"
                variant="secondary"
                onClick={() => setOptions((prev) => [...prev, blankOption()])}
              >
                <Icon name="Plus" size={14} />
                {type === 'MATCH' ? t('form.addPair') : t('form.addItem')}
              </Button>
            ) : null}
          </fieldset>
        ) : null}

        {type === 'FILL_BLANK' ? (
          <fieldset className="space-y-2">
            <legend className="text-sm font-medium text-fg">{t('form.blanks')}</legend>
            <p className="text-xs text-fg-muted">{t('form.blanksHint')}</p>
            {gaps.length === 0 ? <p className="text-sm text-fg-muted">{t('form.noBlanks')}</p> : null}
            <GroupError message={fieldError('options')} />
            {options.map((option, index) => (
              <div key={index} className="flex items-start gap-2">
                <Field
                  label={t('form.blankFor', { position: index + 1 })}
                  labelHidden
                  error={fieldError(`options.${index}.blankIndex`)}
                  className="w-24 shrink-0"
                >
                  <Select
                    value={option.blankIndex}
                    onChange={(e) =>
                      setOptions((prev) =>
                        prev.map((o, i) => (i === index ? { ...o, blankIndex: Number(e.target.value) } : o)),
                      )
                    }
                  >
                    {(gaps.length > 0 ? gaps : [1]).map((gap) => (
                      <option key={gap} value={gap}>
                        {t('form.gap', { n: gap })}
                      </option>
                    ))}
                  </Select>
                </Field>
                <Field
                  label={t('form.blankAnswer', { position: index + 1 })}
                  labelHidden
                  error={fieldError(`options.${index}.text`)}
                  className="flex-1"
                >
                  <Input
                    value={option.text}
                    onChange={(e) =>
                      setOptions((prev) =>
                        prev.map((o, i) => (i === index ? { ...o, text: e.target.value } : o)),
                      )
                    }
                  />
                </Field>
                {options.length > 1 ? (
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    aria-label={t('form.removeOption', { position: index + 1 })}
                    onClick={() => setOptions((prev) => prev.filter((_, i) => i !== index))}
                  >
                    <Icon name="X" size={16} />
                  </Button>
                ) : null}
              </div>
            ))}
            {options.length < MAX_OPTIONS ? (
              <Button
                type="button"
                size="sm"
                variant="secondary"
                onClick={() => setOptions((prev) => [...prev, blankOption(gaps[0] ?? 1)])}
              >
                <Icon name="Plus" size={14} />
                {t('form.addAcceptedAnswer')}
              </Button>
            ) : null}
          </fieldset>
        ) : null}

        {type === 'NUMERIC' ? (
          <div className="grid grid-cols-2 gap-4">
            <Field label={t('form.numericAnswer')} error={fieldError('numericAnswer')}>
              <Input
                type="number"
                step="0.01"
                value={numericAnswer}
                onChange={(e) => setNumericAnswer(e.target.value)}
              />
            </Field>
            <Field label={t('form.numericTolerance')} error={fieldError('numericTolerance')}>
              <Input
                type="number"
                step="0.01"
                min={0}
                value={numericTolerance}
                onChange={(e) => setNumericTolerance(e.target.value)}
              />
            </Field>
          </div>
        ) : null}

        {type === 'SHORT_ANSWER' ? (
          // The hint moves into `<Field hint>`, which is what actually ties it to the control with
          // `aria-describedby`. As a loose `<p>` underneath, the one sentence explaining that each
          // line is a separate accepted answer was visible only to people who could see it.
          <Field
            label={t('form.acceptedAnswers')}
            hint={t('form.acceptedAnswersHint')}
            error={fieldError('acceptedAnswers')}
          >
            <Textarea rows={3} value={acceptedAnswers} onChange={(e) => setAcceptedAnswers(e.target.value)} />
          </Field>
        ) : null}

        <Field label={t('form.tags')} hint={t('form.tagsHint')} error={fieldError('tags')}>
          <Input value={tags} onChange={(e) => setTags(e.target.value)} />
        </Field>

        <Field label={t('form.solution')} error={fieldError('solution')}>
          <Textarea rows={2} value={solution} onChange={(e) => setSolution(e.target.value)} />
        </Field>
      </form>
    </Dialog>
  );
}

/**
 * An error about a repeated group rather than one of its rows.
 *
 * `<Field>` cannot carry this: "mark exactly one correct answer" is a fact about the whole set of
 * options, so attaching it to any single input would be a lie about which one is wrong. It sits
 * inside the `<fieldset>` the legend already names, and `role="alert"` announces it on submit —
 * the same treatment a row-level message gets, because it is equally the reason the save failed.
 */
function GroupError({ message }: { message?: string }) {
  if (!message) return null;
  return (
    <p role="alert" className="text-xs font-medium text-danger-text">
      {message}
    </p>
  );
}

/** A fresh option row. `blankIndex` only means anything on FILL_BLANK; it is 1 elsewhere. */
function blankOption(blankIndex = 1): OptionDraft {
  return { text: '', isCorrect: false, matchText: '', blankIndex };
}
