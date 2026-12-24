'use client';

import { createContext, useCallback, useContext, useEffect, useState } from 'react';
import Link from 'next/link';
import { useTranslations } from 'next-intl';
import type {
  AiProvenance,
  Caption,
  Chapter,
  Course,
  CourseModuleNode,
  CourseTree,
  LessonContent,
  LessonContentResult,
  LessonKind,
  LessonNode,
  MediaAsset,
  UnitNode,
} from '@akechi/contracts';
import { ACCEPTED_MEDIA_TYPES, formatChapterTime, parseTimecode } from '@akechi/contracts';
import { Button, Can, controlClass, EmptyState, Markdown, useCan, useConfirm } from '@akechi/ui';
import { Icon } from '../../../../../components/ui/icon';
import { problemMessage } from '../../../../../lib/problem';
import { useRefresh } from '../../../../../lib/use-refresh';

const LESSON_KINDS: LessonKind[] = ['VIDEO', 'TEXT', 'QUIZ', 'ASSIGNMENT', 'LIVE', 'FILE'];

/**
 * Course-wide context for the editor's leaves. The tree is four components deep by the time
 * it reaches a lesson, and the course title/level plus "may this deployment offer AI" are
 * needed only at that depth — threading them through every intermediate signature would make
 * three components carry props they never read.
 *
 * `aiAvailable` is decided by the server (`GET /ai/status`) and passed in: with no provider
 * configured, or a tenant past its budget, the affordance is absent rather than broken
 * (docs/13 rule 6).
 */
const AuthoringContext = createContext<{ course: Course; aiAvailable: boolean } | null>(null);

/**
 * Course outline editor. The tree is server-rendered and passed as `tree`; every mutation
 * posts to the allowlisted /api/structure BFF proxy and then calls refresh(), so
 * the component always renders fresh server state. Reordering is keyboard-accessible by
 * design — explicit Move up / Move down buttons, not drag-and-drop (CLAUDE.md rule 15).
 */
export function StructureEditor({
  course,
  tree,
  aiAvailable = false,
}: {
  course: Course;
  tree: CourseTree;
  aiAvailable?: boolean;
}) {
  const t = useTranslations('structure');
  const { refresh } = useRefresh();
  const { can } = useCan();

  async function mutate(path: string, method: 'POST' | 'PATCH' | 'DELETE', body?: unknown): Promise<boolean> {
    const res = await fetch(`/api/structure/${path}`, {
      method,
      headers: body ? { 'content-type': 'application/json' } : undefined,
      body: body ? JSON.stringify(body) : undefined,
    });
    if (res.ok) refresh();
    return res.ok;
  }

  function reorder(basePath: string, ids: string[], from: number, to: number): Promise<boolean> {
    const next = [...ids];
    const [moved] = next.splice(from, 1);
    if (moved === undefined) return Promise.resolve(false);
    next.splice(to, 0, moved);
    return mutate(`${basePath}/reorder`, 'POST', { orderedIds: next });
  }

  const moduleIds = tree.modules.map((m) => m.id);

  return (
    <AuthoringContext.Provider value={{ course, aiAvailable }}>
      <section aria-labelledby="outline-heading" className="mx-auto w-full max-w-3xl">
        <Link
          href="/admin/courses"
          className="mb-4 inline-flex items-center gap-1 text-sm text-fg-muted hover:text-fg"
        >
          <Icon name="ChevronDown" size={16} className="rotate-90" />
          {t('back')}
        </Link>
        <header className="mb-6">
          <h1 id="outline-heading" className="text-xl font-semibold text-fg">
            {course.title}
          </h1>
          <p className="mt-1 text-sm text-fg-muted">{t('title')}</p>
        </header>

        {tree.modules.length === 0 ? (
          <Can
            permission="course.module.create"
            fallback={
              <EmptyState
                title={t('empty.title')}
                description={t('empty.body')}
                action={{ label: t('back'), href: '/admin/courses' }}
              />
            }
          >
            <ModuleAdder
              courseId={course.id}
              onAdd={(title) => mutate(`courses/${course.id}/modules`, 'POST', { title })}
              emptyMode
            />
          </Can>
        ) : (
          <ol className="space-y-3">
            {tree.modules.map((module, mi) => (
              <li key={module.id} className="rounded-lg border border-border bg-surface">
                <NodeHeader
                  label={t('module')}
                  title={module.title}
                  level={2}
                  canEdit={can('course.module.update')}
                  canDelete={can('course.module.delete')}
                  onRename={(title) => mutate(`modules/${module.id}`, 'PATCH', { title })}
                  onDelete={() => mutate(`modules/${module.id}`, 'DELETE')}
                  confirmText={t('removeModuleConfirm')}
                  canMoveUp={mi > 0}
                  canMoveDown={mi < tree.modules.length - 1}
                  onMoveUp={() => reorder(`courses/${course.id}/modules`, moduleIds, mi, mi - 1)}
                  onMoveDown={() => reorder(`courses/${course.id}/modules`, moduleIds, mi, mi + 1)}
                />
                <ModuleBody module={module} mutate={mutate} reorder={reorder} />
              </li>
            ))}
          </ol>
        )}
        {tree.modules.length > 0 ? (
          <Can permission="course.module.create">
            <div className="mt-3">
              <ModuleAdder
                courseId={course.id}
                onAdd={(title) => mutate(`courses/${course.id}/modules`, 'POST', { title })}
              />
            </div>
          </Can>
        ) : null}
      </section>
    </AuthoringContext.Provider>
  );
}

function ModuleBody({
  module,
  mutate,
  reorder,
}: {
  module: CourseModuleNode;
  mutate: (path: string, method: 'POST' | 'PATCH' | 'DELETE', body?: unknown) => Promise<boolean>;
  reorder: (basePath: string, ids: string[], from: number, to: number) => Promise<boolean>;
}) {
  const t = useTranslations('structure');
  const { can } = useCan();
  const unitIds = module.units.map((u) => u.id);

  return (
    <div className="border-t border-border px-3 py-3">
      <ol className="space-y-2">
        {module.units.map((unit, ui) => (
          <li key={unit.id} className="rounded-md bg-surface-muted/60 p-2">
            <NodeHeader
              label={t('unit')}
              title={unit.title}
              level={3}
              canEdit={can('course.unit.update')}
              canDelete={can('course.unit.delete')}
              onRename={(title) => mutate(`units/${unit.id}`, 'PATCH', { title })}
              onDelete={() => mutate(`units/${unit.id}`, 'DELETE')}
              confirmText={t('removeUnitConfirm')}
              canMoveUp={ui > 0}
              canMoveDown={ui < module.units.length - 1}
              onMoveUp={() => reorder(`modules/${module.id}/units`, unitIds, ui, ui - 1)}
              onMoveDown={() => reorder(`modules/${module.id}/units`, unitIds, ui, ui + 1)}
            />
            <UnitBody unit={unit} mutate={mutate} reorder={reorder} />
          </li>
        ))}
      </ol>
      <Can permission="course.unit.create">
        <div className="mt-2">
          <InlineAdder
            label={t('addUnit')}
            placeholder={t('newUnit')}
            onAdd={(title) => mutate(`modules/${module.id}/units`, 'POST', { title })}
          />
        </div>
      </Can>
    </div>
  );
}

function UnitBody({
  unit,
  mutate,
  reorder,
}: {
  unit: UnitNode;
  mutate: (path: string, method: 'POST' | 'PATCH' | 'DELETE', body?: unknown) => Promise<boolean>;
  reorder: (basePath: string, ids: string[], from: number, to: number) => Promise<boolean>;
}) {
  const { can } = useCan();
  const lessonIds = unit.lessons.map((l) => l.id);

  return (
    <div className="mt-2 ps-2">
      <ul className="space-y-1">
        {unit.lessons.map((lesson, li) => (
          <li key={lesson.id}>
            <LessonRow
              lesson={lesson}
              canEdit={can('course.lesson.update')}
              canDelete={can('course.lesson.delete')}
              onRename={(title) => mutate(`lessons/${lesson.id}`, 'PATCH', { title })}
              onDelete={() => mutate(`lessons/${lesson.id}`, 'DELETE')}
              canMoveUp={li > 0}
              canMoveDown={li < unit.lessons.length - 1}
              onMoveUp={() => reorder(`units/${unit.id}/lessons`, lessonIds, li, li - 1)}
              onMoveDown={() => reorder(`units/${unit.id}/lessons`, lessonIds, li, li + 1)}
            />
            <LessonContentEditor lessonId={lesson.id} lessonTitle={lesson.title} lessonKind={lesson.kind} />
            <Can permission="content.media.view">
              <LessonMedia lessonId={lesson.id} />
            </Can>
          </li>
        ))}
      </ul>
      <Can permission="course.lesson.create">
        <div className="mt-1.5">
          <LessonAdder onAdd={(title, kind) => mutate(`units/${unit.id}/lessons`, 'POST', { title, kind })} />
        </div>
      </Can>
    </div>
  );
}

function LessonRow({
  lesson,
  canEdit,
  canDelete,
  onRename,
  onDelete,
  canMoveUp,
  canMoveDown,
  onMoveUp,
  onMoveDown,
}: {
  lesson: LessonNode;
  canEdit: boolean;
  canDelete: boolean;
  onRename: (title: string) => Promise<boolean>;
  onDelete: () => Promise<boolean>;
  canMoveUp: boolean;
  canMoveDown: boolean;
  onMoveUp: () => Promise<boolean>;
  onMoveDown: () => Promise<boolean>;
}) {
  const t = useTranslations('structure');
  const [editing, setEditing] = useState(false);
  const [value, setValue] = useState(lesson.title);

  return (
    <div className="flex items-center gap-2 rounded px-2 py-1.5 hover:bg-surface-muted">
      <Icon name="FileEdit" size={14} className="shrink-0 text-fg-muted" aria-hidden />
      {editing ? (
        <RenameField
          value={value}
          onChange={setValue}
          onSave={async () => {
            if (await onRename(value)) setEditing(false);
          }}
          onCancel={() => {
            setValue(lesson.title);
            setEditing(false);
          }}
        />
      ) : (
        <>
          <span className="flex-1 text-sm text-fg">{lesson.title}</span>
          <span className="rounded bg-surface-muted px-1.5 py-0.5 text-xs text-fg">
            {t(`kind.${lesson.kind}`)}
          </span>
          {lesson.isPreview ? (
            <span className="rounded bg-surface-muted px-1.5 py-0.5 text-xs text-fg">{t('preview')}</span>
          ) : null}
          <MoveControls
            canMoveUp={canMoveUp}
            canMoveDown={canMoveDown}
            onMoveUp={onMoveUp}
            onMoveDown={onMoveDown}
            what={lesson.title}
          />
          {canEdit ? (
            <Button
              size="sm"
              variant="ghost"
              onClick={() => setEditing(true)}
              aria-label={`${t('rename')}: ${lesson.title}`}
            >
              <Icon name="FileEdit" size={14} />
            </Button>
          ) : null}
          {canDelete ? (
            <ConfirmDelete
              onDelete={onDelete}
              confirmText={t('removeLessonConfirm')}
              label={`${t('remove')}: ${lesson.title}`}
            />
          ) : null}
        </>
      )}
    </div>
  );
}

/** Header for a module or unit: editable title + move + delete. */
function NodeHeader({
  label,
  title,
  level,
  canEdit,
  canDelete,
  onRename,
  onDelete,
  confirmText,
  canMoveUp,
  canMoveDown,
  onMoveUp,
  onMoveDown,
}: {
  label: string;
  title: string;
  level: 2 | 3;
  canEdit: boolean;
  canDelete: boolean;
  onRename: (title: string) => Promise<boolean>;
  onDelete: () => Promise<boolean>;
  confirmText: string;
  canMoveUp: boolean;
  canMoveDown: boolean;
  onMoveUp: () => Promise<boolean>;
  onMoveDown: () => Promise<boolean>;
}) {
  const t = useTranslations('structure');
  const [editing, setEditing] = useState(false);
  const [value, setValue] = useState(title);
  const Heading = level === 2 ? 'h2' : 'h3';

  return (
    <div className="flex items-center gap-2 px-3 py-2.5">
      {editing ? (
        <RenameField
          value={value}
          onChange={setValue}
          onSave={async () => {
            if (await onRename(value)) setEditing(false);
          }}
          onCancel={() => {
            setValue(title);
            setEditing(false);
          }}
        />
      ) : (
        <>
          <div className="flex-1">
            <span className="text-xs uppercase tracking-wide text-fg-muted">{label}</span>
            <Heading
              className={level === 2 ? 'text-sm font-semibold text-fg' : 'text-sm font-medium text-fg'}
            >
              {title}
            </Heading>
          </div>
          <MoveControls
            canMoveUp={canMoveUp}
            canMoveDown={canMoveDown}
            onMoveUp={onMoveUp}
            onMoveDown={onMoveDown}
            what={title}
          />
          {canEdit ? (
            <Button
              size="sm"
              variant="ghost"
              onClick={() => setEditing(true)}
              aria-label={`${t('rename')}: ${title}`}
            >
              <Icon name="FileEdit" size={15} />
            </Button>
          ) : null}
          {canDelete ? (
            <ConfirmDelete onDelete={onDelete} confirmText={confirmText} label={`${t('remove')}: ${title}`} />
          ) : null}
        </>
      )}
    </div>
  );
}

function MoveControls({
  canMoveUp,
  canMoveDown,
  onMoveUp,
  onMoveDown,
  what,
}: {
  canMoveUp: boolean;
  canMoveDown: boolean;
  onMoveUp: () => Promise<boolean>;
  onMoveDown: () => Promise<boolean>;
  what: string;
}) {
  const t = useTranslations('structure');
  return (
    <div className="flex items-center">
      <Button
        size="sm"
        variant="ghost"
        disabled={!canMoveUp}
        onClick={() => void onMoveUp()}
        aria-label={`${t('moveUp')}: ${what}`}
      >
        <Icon name="ChevronDown" size={15} className="rotate-180" />
      </Button>
      <Button
        size="sm"
        variant="ghost"
        disabled={!canMoveDown}
        onClick={() => void onMoveDown()}
        aria-label={`${t('moveDown')}: ${what}`}
      >
        <Icon name="ChevronDown" size={15} />
      </Button>
    </div>
  );
}

function ConfirmDelete({
  onDelete,
  confirmText,
  label,
}: {
  onDelete: () => Promise<boolean>;
  confirmText: string;
  label: string;
}) {
  const tc = useTranslations('common');
  const confirm = useConfirm();
  const [busy, setBusy] = useState(false);
  return (
    <Button
      size="sm"
      variant="ghost"
      loading={busy}
      aria-label={label}
      onClick={() => {
        void (async () => {
          // `label` is already the specific one ("Delete module: Week 3") — it has to be, because
          // it is this icon button's accessible name. So the dialog is titled with it and needs
          // no new copy, and every caller of ConfirmDelete gets a named dialog for free.
          if (
            !(await confirm({
              title: label,
              description: confirmText,
              confirmLabel: tc('delete'),
              cancelLabel: tc('cancel'),
              tone: 'danger',
            }))
          )
            return;
          setBusy(true);
          void onDelete().finally(() => setBusy(false));
        })();
      }}
    >
      <Icon name="Trash2" size={15} />
    </Button>
  );
}

function RenameField({
  value,
  onChange,
  onSave,
  onCancel,
}: {
  value: string;
  onChange: (v: string) => void;
  onSave: () => void | Promise<void>;
  onCancel: () => void;
}) {
  const tc = useTranslations('common');
  return (
    <form
      className="flex flex-1 items-center gap-2"
      onSubmit={(e) => {
        e.preventDefault();
        void onSave();
      }}
    >
      <input
        autoFocus
        aria-label={tc('edit')}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Escape') onCancel();
        }}
        className={controlClass('sm', 'flex-1')}
      />
      <Button size="sm" type="submit">
        {tc('save')}
      </Button>
      <Button size="sm" variant="ghost" type="button" onClick={onCancel}>
        {tc('cancel')}
      </Button>
    </form>
  );
}

function InlineAdder({
  label,
  placeholder,
  onAdd,
}: {
  label: string;
  placeholder: string;
  onAdd: (title: string) => Promise<boolean>;
}) {
  const [open, setOpen] = useState(false);
  const [title, setTitle] = useState('');
  const [busy, setBusy] = useState(false);

  if (!open) {
    return (
      <Button size="sm" variant="secondary" onClick={() => setOpen(true)}>
        <Icon name="Plus" size={15} />
        {label}
      </Button>
    );
  }
  return (
    <form
      className="flex items-center gap-2"
      onSubmit={(e) => {
        e.preventDefault();
        if (!title.trim()) return;
        setBusy(true);
        void onAdd(title.trim()).then((ok) => {
          if (ok) {
            setTitle('');
            setOpen(false);
          }
          setBusy(false);
        });
      }}
    >
      <input
        autoFocus
        aria-label={label}
        placeholder={placeholder}
        value={title}
        onChange={(e) => setTitle(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Escape') setOpen(false);
        }}
        className={controlClass('sm', 'flex-1')}
      />
      <Button size="sm" type="submit" loading={busy}>
        {label}
      </Button>
    </form>
  );
}

function ModuleAdder({
  courseId,
  onAdd,
  emptyMode,
}: {
  courseId: string;
  onAdd: (title: string) => Promise<boolean>;
  emptyMode?: boolean;
}) {
  const t = useTranslations('structure');
  void courseId;
  if (emptyMode) {
    return (
      <div className="rounded-lg border border-dashed border-border p-6">
        <p className="mb-3 text-center text-sm text-fg-muted">{t('empty.body')}</p>
        <div className="flex justify-center">
          <InlineAdder label={t('addModule')} placeholder={t('newModule')} onAdd={onAdd} />
        </div>
      </div>
    );
  }
  return <InlineAdder label={t('addModule')} placeholder={t('newModule')} onAdd={onAdd} />;
}

/**
 * The lesson's written content (E9.7) — the reading a TEXT lesson delivers, and the notes a
 * video lesson often carries beside it.
 *
 * Markdown **source** is edited in a plain textarea and stored as source; the Preview tab
 * renders it with the same `<Markdown>` component the learner sees, so what an author checks
 * is what a learner gets. There is no rich-text editor and no HTML anywhere in the path —
 * see `packages/ui/src/components/markdown.tsx` for why that is a security property, not a
 * shortcut.
 *
 * Lazy: nothing is fetched until the author opens the panel, so a 200-lesson outline does not
 * pull 200 readings. Read is gated by the page's own `course.course.view`; saving is gated on
 * `course.lesson.update` here and enforced by the API.
 */
function LessonContentEditor({
  lessonId,
  lessonTitle,
  lessonKind,
}: {
  lessonId: string;
  lessonTitle: string;
  lessonKind: LessonKind;
}) {
  const t = useTranslations('lessonContent');
  const tc = useTranslations('common');
  const confirm = useConfirm();
  const { can } = useCan();
  const authoring = useContext(AuthoringContext);
  const [open, setOpen] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const [body, setBody] = useState('');
  const [saved, setSaved] = useState('');
  const [preview, setPreview] = useState(false);
  const [busy, setBusy] = useState(false);
  const [suggesting, setSuggesting] = useState(false);
  const [suggested, setSuggested] = useState<AiProvenance | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [status, setStatus] = useState<string | null>(null);

  const canEdit = can('course.lesson.update');
  const dirty = body !== saved;

  /**
   * Warn before losing unsaved lesson copy.
   *
   * This editor holds the only draft of whatever a teacher has just written — there is no
   * autosave here, unlike the assessment sitting — so closing the tab discarded it outright.
   * Lesson bodies are long-form Markdown that people write in one sitting; losing one to a
   * stray ⌘W is the kind of thing that stops someone trusting the editor at all.
   *
   * Bound to `dirty` so the prompt appears only when there is genuinely something to lose. A
   * confirmation that fires on every close teaches people to dismiss it without reading, which
   * is worse than not having one.
   */
  useEffect(() => {
    if (!dirty) return;
    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = '';
      return '';
    };
    window.addEventListener('beforeunload', onBeforeUnload);
    return () => window.removeEventListener('beforeunload', onBeforeUnload);
  }, [dirty]);

  // Offered only where it can actually work AND be used: a provider is configured, the
  // teacher may ask for a generation, and they may save the result. A suggestion someone
  // cannot save is a dead end, so the button is absent rather than disabled.
  const canSuggest = Boolean(authoring?.aiAvailable) && can('ai.generate.content') && canEdit;

  async function load() {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(`/api/structure/lessons/${lessonId}/content`);
      if (!res.ok) throw new Error();
      const json = (await res.json()) as { data: LessonContent };
      setBody(json.data.body ?? '');
      setSaved(json.data.body ?? '');
      setLoaded(true);
    } catch {
      setError(t('loadError'));
    } finally {
      setBusy(false);
    }
  }

  function toggle() {
    const next = !open;
    setOpen(next);
    if (next && !loaded) void load();
  }

  /**
   * Ask for a suggested reading (E12.3). The result replaces the editor's text as **unsaved**
   * work — the same draft→apply seam E12.2 built for outlines: generation never writes, and
   * the teacher's ordinary Save (`course.lesson.update`) is still the only way a learner ever
   * sees this. Existing content is confirmed before being overwritten, since a generation is
   * a suggestion and their own writing is not.
   */
  async function suggest() {
    if (
      body.trim() &&
      !(await confirm({
        title: t('suggestReplaceTitle'),
        description: t('suggestReplaceConfirm'),
        confirmLabel: t('suggestReplace'),
        cancelLabel: tc('cancel'),
      }))
    )
      return;
    setSuggesting(true);
    setError(null);
    setStatus(null);
    try {
      const res = await fetch('/api/ai/lesson-content', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          lessonTitle,
          level: authoring?.course.level ?? 'BEGINNER',
          kind: lessonKind,
          ...(authoring?.course.title ? { courseTitle: authoring.course.title } : {}),
        }),
      });
      if (!res.ok) throw new Error(await problemMessage(res));
      const json = (await res.json()) as LessonContentResult;
      setBody(json.body);
      setSuggested(json.provenance);
      setPreview(false);
    } catch (e) {
      setError(e instanceof Error && e.message ? e.message : t('suggestError'));
    } finally {
      setSuggesting(false);
    }
  }

  async function save() {
    setBusy(true);
    setError(null);
    setStatus(null);
    try {
      const res = await fetch(`/api/structure/lessons/${lessonId}/content`, {
        method: 'PUT',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ body: body.trim() ? body : null }),
      });
      if (!res.ok) throw new Error(await problemMessage(res));
      const json = (await res.json()) as { data: LessonContent };
      const next = json.data.body ?? '';
      setBody(next);
      setSaved(next);
      setSuggested(null); // saved text is the author's, whatever first drafted it
      setStatus(t('saved'));
    } catch (e) {
      setError(e instanceof Error && e.message ? e.message : t('saveError'));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="ms-6 mt-1">
      <button
        type="button"
        onClick={toggle}
        aria-expanded={open}
        className="inline-flex items-center gap-1 text-xs text-fg-muted hover:text-fg"
      >
        <Icon name="ChevronDown" size={12} className={open ? '' : '-rotate-90'} aria-hidden />
        {t('title')}
        {loaded ? ` (${saved ? t('present') : t('none')})` : null}
      </button>
      {open ? (
        <div className="mt-1.5 rounded-md border border-border bg-surface-muted/40 p-2">
          {error ? (
            <p className="mb-2 text-xs text-danger" role="alert">
              {error}
            </p>
          ) : null}

          {preview ? (
            body.trim() ? (
              <div className="rounded-md border border-border bg-surface p-2">
                <Markdown source={body} />
              </div>
            ) : (
              <p className="text-xs text-fg-muted">{t('previewEmpty')}</p>
            )
          ) : (
            <>
              <label className="sr-only" htmlFor={`lesson-body-${lessonId}`}>
                {`${t('label')}: ${lessonTitle}`}
              </label>
              <textarea
                id={`lesson-body-${lessonId}`}
                rows={8}
                value={body}
                disabled={!canEdit || busy}
                onChange={(e) => setBody(e.target.value)}
                placeholder={t('placeholder')}
                className="w-full rounded-md border border-border bg-surface p-2 font-mono text-xs text-fg focus:border-brand focus:outline-none focus:ring-1 focus:ring-brand disabled:opacity-60"
              />
              <p className="mt-1 text-caption text-fg-muted">{t('syntaxHint')}</p>
            </>
          )}

          {suggested ? (
            <p className="mt-1.5 flex flex-wrap items-center gap-1 text-caption text-fg-muted" role="status">
              <Icon name="Sparkles" size={12} aria-hidden />
              {t('suggestedBy', { provider: suggested.provider, model: suggested.model })}
              {suggested.cached ? ` · ${t('suggestFromCache')}` : null}
              {` · ${t('suggestDraftNote')}`}
            </p>
          ) : null}

          <div className="mt-2 flex flex-wrap items-center gap-2">
            {canEdit ? (
              <Button size="sm" loading={busy} disabled={!dirty} onClick={() => void save()}>
                {tc('save')}
              </Button>
            ) : (
              <p className="text-xs text-fg-muted">{t('readOnly')}</p>
            )}
            <Button size="sm" variant="ghost" aria-pressed={preview} onClick={() => setPreview((p) => !p)}>
              {preview ? t('edit') : t('preview')}
            </Button>
            {canSuggest ? (
              <Button size="sm" variant="ghost" loading={suggesting} onClick={() => void suggest()}>
                <Icon name="Sparkles" size={13} aria-hidden />
                {suggesting ? t('suggesting') : t('suggest')}
              </Button>
            ) : null}
            {/* Unsaved work is stated plainly rather than guarded by a dialog the author didn't ask for. */}
            {dirty ? <span className="text-xs text-fg-muted">{t('unsaved')}</span> : null}
            {status ? (
              <span className="text-xs text-fg-muted" role="status">
                {status}
              </span>
            ) : null}
          </div>
        </div>
      ) : null}
    </div>
  );
}

const MEDIA_ACCEPT = Object.keys(ACCEPTED_MEDIA_TYPES).join(',');

/**
 * Media attached to a lesson (E7.1). Lazy-loads on first open (a big outline shouldn't fetch
 * media for every lesson up front), then uploads via the allowlisted /api/media BFF proxy.
 * Upload and delete are permission-gated; the list itself only renders inside a
 * `content.media.view` <Can> in the parent.
 */
function LessonMedia({ lessonId }: { lessonId: string }) {
  const t = useTranslations('media');
  const tc = useTranslations('common');
  const confirm = useConfirm();
  const { can } = useCan();
  const [open, setOpen] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const [items, setItems] = useState<MediaAsset[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [showLink, setShowLink] = useState(false);
  const [linkUrl, setLinkUrl] = useState('');

  async function load() {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(`/api/media/lessons/${lessonId}/media`);
      if (!res.ok) throw new Error();
      const json = (await res.json()) as { data: MediaAsset[] };
      setItems(json.data);
      setLoaded(true);
    } catch {
      setError(t('loadError'));
    } finally {
      setBusy(false);
    }
  }

  function toggle() {
    const next = !open;
    setOpen(next);
    if (next && !loaded) void load();
  }

  async function upload(files: FileList | null) {
    const file = files?.[0];
    if (!file) return;
    setBusy(true);
    setError(null);
    const form = new FormData();
    form.append('file', file);
    try {
      const res = await fetch(`/api/media/lessons/${lessonId}/media`, { method: 'POST', body: form });
      if (!res.ok) throw new Error(await problemMessage(res));
      await load();
    } catch (e) {
      setError(e instanceof Error && e.message ? e.message : t('uploadError'));
    } finally {
      setBusy(false);
    }
  }

  async function remove(id: string) {
    const ok = await confirm({
      title: t('remove'),
      description: t('removeConfirm'),
      confirmLabel: tc('delete'),
      cancelLabel: tc('cancel'),
      tone: 'danger',
    });
    if (!ok) return;
    setBusy(true);
    try {
      const res = await fetch(`/api/media/media/${id}`, { method: 'DELETE' });
      if (res.ok) setItems((prev) => prev.filter((m) => m.id !== id));
    } finally {
      setBusy(false);
    }
  }

  async function addExternal() {
    const url = linkUrl.trim();
    if (!url) return;
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(`/api/media/lessons/${lessonId}/media/external`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ url }),
      });
      if (!res.ok) throw new Error(await problemMessage(res));
      setLinkUrl('');
      setShowLink(false);
      await load();
    } catch (e) {
      setError(e instanceof Error && e.message ? e.message : t('linkError'));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="ms-6 mt-1">
      <button
        type="button"
        onClick={toggle}
        aria-expanded={open}
        className="inline-flex items-center gap-1 text-xs text-fg-muted hover:text-fg"
      >
        <Icon name="ChevronDown" size={12} className={open ? '' : '-rotate-90'} aria-hidden />
        {t('title')}
        {loaded ? ` (${items.length})` : null}
      </button>
      {open ? (
        <div className="mt-1.5 rounded-md border border-border bg-surface-muted/40 p-2">
          {error ? (
            <p className="mb-2 text-xs text-danger" role="alert">
              {error}
            </p>
          ) : null}
          {loaded && !busy && items.length === 0 ? (
            <p className="text-xs text-fg-muted">{t('empty')}</p>
          ) : (
            <ul className="space-y-1">
              {items.map((m) => (
                <MediaItem
                  key={m.id}
                  media={m}
                  canDelete={can('content.media.delete')}
                  onRemove={() => remove(m.id)}
                />
              ))}
            </ul>
          )}
          <Can permission="content.media.upload">
            <div className="mt-2 flex flex-wrap items-center gap-2">
              <label className="inline-flex cursor-pointer items-center gap-1 rounded-md border border-border bg-surface px-2 py-1 text-xs text-fg hover:bg-surface-muted">
                <Icon name="Plus" size={12} aria-hidden />
                {busy ? t('uploading') : t('upload')}
                <input
                  type="file"
                  accept={MEDIA_ACCEPT}
                  className="sr-only"
                  disabled={busy}
                  onChange={(e) => {
                    void upload(e.target.files);
                    e.target.value = '';
                  }}
                />
              </label>
              {showLink ? (
                <form
                  className="flex flex-1 flex-wrap items-center gap-2"
                  onSubmit={(e) => {
                    e.preventDefault();
                    void addExternal();
                  }}
                >
                  <input
                    autoFocus
                    type="url"
                    aria-label={t('videoUrl')}
                    placeholder={t('videoUrlPlaceholder')}
                    value={linkUrl}
                    onChange={(e) => setLinkUrl(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Escape') setShowLink(false);
                    }}
                    className={controlClass('sm', 'min-w-[14rem] flex-1 text-xs')}
                  />
                  <Button size="sm" type="submit" loading={busy}>
                    {t('addLink')}
                  </Button>
                </form>
              ) : (
                <Button size="sm" variant="ghost" onClick={() => setShowLink(true)}>
                  <Icon name="Video" size={12} />
                  {t('addLink')}
                </Button>
              )}
            </div>
          </Can>
        </div>
      ) : null}
    </div>
  );
}

/**
 * One media row. Uploaded video/audio plays inline (with caption tracks); uploaded files link
 * to the streaming content endpoint; external videos reveal a titled iframe player. Every
 * player sits behind a Preview toggle so a lesson with several videos doesn't load them all.
 */
function MediaItem({
  media,
  canDelete,
  onRemove,
}: {
  media: MediaAsset;
  canDelete: boolean;
  onRemove: () => Promise<void> | void;
}) {
  const t = useTranslations('media');
  const [preview, setPreview] = useState(false);
  // A direct file link plays through the same native `<video>` as an upload (no iframe, no
  // provider SDK); only YouTube/Vimeo are genuine iframe embeds.
  const isFileLink = media.source === 'EXTERNAL' && media.provider === 'FILE';
  const isEmbed = media.source === 'EXTERNAL' && media.provider !== 'FILE' && Boolean(media.embedUrl);
  const isPlayable = isFileLink || (media.source === 'UPLOAD' && (media.kind === 'VIDEO' || media.kind === 'AUDIO'));
  const canPreview = isEmbed || isPlayable;

  return (
    <li className="text-xs">
      <div className="flex items-center gap-2">
        <Icon
          name={isEmbed || isFileLink || media.kind === 'VIDEO' ? 'Video' : 'FileEdit'}
          size={12}
          className="shrink-0 text-fg-muted"
          aria-hidden
        />
        <a
          href={
            media.source === 'EXTERNAL' ? (media.externalUrl ?? '#') : `/api/media/media/${media.id}/content`
          }
          target="_blank"
          rel="noopener noreferrer"
          className="flex-1 truncate text-fg underline-offset-2 hover:underline"
        >
          {media.filename}
        </a>
        <span className="rounded bg-surface-muted px-1 py-0.5 text-fg">{t(`kind.${media.kind}`)}</span>
        {media.source === 'EXTERNAL' ? null : (
          <span className="text-fg-muted">{formatBytes(media.sizeBytes)}</span>
        )}
        {canPreview ? (
          <Button size="sm" variant="ghost" aria-expanded={preview} onClick={() => setPreview((p) => !p)}>
            {t('preview')}
          </Button>
        ) : null}
        {canDelete ? (
          <Button
            size="sm"
            variant="ghost"
            aria-label={`${t('remove')}: ${media.filename}`}
            onClick={() => void onRemove()}
          >
            <Icon name="Trash2" size={12} />
          </Button>
        ) : null}
      </div>

      {preview && isEmbed && media.embedUrl ? (
        <div className="mt-1.5 aspect-video w-full max-w-md overflow-hidden rounded border border-border">
          <iframe
            src={media.embedUrl}
            title={media.filename}
            className="h-full w-full"
            allow="encrypted-media; picture-in-picture; fullscreen"
            allowFullScreen
            loading="lazy"
          />
        </div>
      ) : null}

      {preview && isPlayable ? <PlayerWithCaptions media={media} /> : null}
    </li>
  );
}

/**
 * Inline player for hosted video/audio plus its caption tracks (E7.3).
 *
 * Captions are fetched only when the player is opened, and rendered as real `<track>`
 * elements so the browser's own subtitle UI and keyboard controls do the work — WCAG 2.2
 * §1.2.2 is satisfied by the platform, not by a bespoke overlay we would have to make
 * accessible ourselves.
 */
function PlayerWithCaptions({ media }: { media: MediaAsset }) {
  const t = useTranslations('media');
  const tc = useTranslations('common');
  const confirm = useConfirm();
  const { can } = useCan();
  const [tracks, setTracks] = useState<Caption[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const [language, setLanguage] = useState('en');
  const [label, setLabel] = useState('English');

  const load = useCallback(async () => {
    try {
      const res = await fetch(`/api/media/media/${media.id}/captions`);
      if (!res.ok) throw new Error();
      setTracks(((await res.json()) as { data: Caption[] }).data);
    } catch {
      setError(t('captionsLoadError'));
    }
  }, [media.id, t]);

  useEffect(() => {
    void load();
  }, [load]);

  async function addCaption(files: FileList | null) {
    const file = files?.[0];
    if (!file) return;
    setBusy(true);
    setError(null);
    const form = new FormData();
    form.append('language', language);
    form.append('label', label);
    form.append('file', file);
    try {
      const res = await fetch(`/api/media/media/${media.id}/captions`, { method: 'POST', body: form });
      if (!res.ok) throw new Error(await problemMessage(res));
      setAdding(false);
      await load();
    } catch (e) {
      setError(e instanceof Error && e.message ? e.message : t('captionError'));
    } finally {
      setBusy(false);
    }
  }

  async function removeCaption(id: string) {
    const ok = await confirm({
      title: t('captionRemove'),
      description: t('captionRemoveConfirm'),
      confirmLabel: tc('delete'),
      cancelLabel: tc('cancel'),
      tone: 'danger',
    });
    if (!ok) return;
    const res = await fetch(`/api/media/captions/${id}`, { method: 'DELETE' });
    if (res.ok) setTracks((prev) => prev.filter((c) => c.id !== id));
  }

  // A direct file link hosts no bytes of ours — play it straight from where it lives, not
  // through the (upload-only) streaming endpoint.
  const src = media.source === 'EXTERNAL' ? (media.externalUrl ?? '') : `/api/media/media/${media.id}/content`;

  return (
    <div className="mt-1.5 w-full max-w-md">
      {media.kind === 'VIDEO' ? (
        // Caption <track>s are rendered from `tracks` below. An asset with none yet is exactly
        // what the caption uploader underneath exists to fix.
        <video
          controls
          preload="metadata"
          className="w-full rounded border border-border"
          title={media.filename}
        >
          <source src={src} type={media.contentType} />
          {tracks.map((c) => (
            <track
              key={c.id}
              kind="captions"
              src={`/api/media/captions/${c.id}/content`}
              srcLang={c.language}
              label={c.label}
            />
          ))}
        </video>
      ) : (
        <audio controls preload="metadata" className="w-full" title={media.filename}>
          <source src={src} type={media.contentType} />
          {tracks.map((c) => (
            <track
              key={c.id}
              kind="captions"
              src={`/api/media/captions/${c.id}/content`}
              srcLang={c.language}
              label={c.label}
            />
          ))}
        </audio>
      )}

      <div className="mt-1.5">
        <p className="text-fg-muted">{t('captions')}</p>
        {error ? (
          <p className="text-danger" role="alert">
            {error}
          </p>
        ) : null}
        {tracks.length === 0 ? (
          <p className="text-fg-muted">{t('captionsEmpty')}</p>
        ) : (
          <ul className="mt-1 space-y-0.5">
            {tracks.map((c) => (
              <li key={c.id} className="flex items-center gap-2">
                <span className="flex-1 text-fg">
                  {c.label} <span className="text-fg-muted">({c.language})</span>
                </span>
                {can('content.caption.update') ? (
                  <Button
                    size="sm"
                    variant="ghost"
                    aria-label={`${t('captionRemove')}: ${c.label}`}
                    onClick={() => void removeCaption(c.id)}
                  >
                    <Icon name="Trash2" size={12} />
                  </Button>
                ) : null}
              </li>
            ))}
          </ul>
        )}

        <Can permission="content.caption.update">
          {adding ? (
            <div className="mt-1.5 flex flex-wrap items-center gap-2">
              <input
                aria-label={t('captionLanguage')}
                placeholder="en"
                value={language}
                onChange={(e) => setLanguage(e.target.value)}
                className={controlClass('sm', 'w-16 text-xs')}
              />
              <input
                aria-label={t('captionLabel')}
                placeholder="English"
                value={label}
                onChange={(e) => setLabel(e.target.value)}
                className={controlClass('sm', 'w-28 text-xs')}
              />
              <label className="inline-flex cursor-pointer items-center gap-1 rounded-md border border-border bg-surface px-2 py-1 text-xs text-fg hover:bg-surface-muted">
                <Icon name="Plus" size={12} aria-hidden />
                {busy ? t('uploading') : t('captionFile')}
                <input
                  type="file"
                  accept="text/vtt,.vtt"
                  className="sr-only"
                  disabled={busy}
                  onChange={(e) => {
                    void addCaption(e.target.files);
                    e.target.value = '';
                  }}
                />
              </label>
              <Button size="sm" variant="ghost" type="button" onClick={() => setAdding(false)}>
                {tc('cancel')}
              </Button>
            </div>
          ) : (
            <Button size="sm" variant="ghost" onClick={() => setAdding(true)}>
              <Icon name="Plus" size={12} />
              {t('addCaption')}
            </Button>
          )}
        </Can>
      </div>

      {media.kind === 'VIDEO' ? <ChaptersEditor media={media} /> : null}
    </div>
  );
}

/**
 * Chapter markers for a hosted video (E7.4). The author types a title and a timecode (`1:30`);
 * the learner gets a clickable list that jumps the player to that offset. Chapters are video-only
 * (the server enforces the same), so this is rendered only for VIDEO assets.
 */
function ChaptersEditor({ media }: { media: MediaAsset }) {
  const t = useTranslations('chapters');
  const { can } = useCan();
  const [chapters, setChapters] = useState<Chapter[]>([]);
  const [title, setTitle] = useState('');
  const [time, setTime] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const res = await fetch(`/api/media/media/${media.id}/chapters`);
      if (!res.ok) throw new Error();
      setChapters(((await res.json()) as { data: Chapter[] }).data);
    } catch {
      setError(t('loadError'));
    }
  }, [media.id, t]);

  useEffect(() => {
    void load();
  }, [load]);

  async function add(e: React.FormEvent) {
    e.preventDefault();
    const startSeconds = parseTimecode(time);
    if (!title.trim() || startSeconds === null) {
      setError(t('badTime'));
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(`/api/media/media/${media.id}/chapters`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ title: title.trim(), startSeconds }),
      });
      if (!res.ok) throw new Error(await problemMessage(res));
      setTitle('');
      setTime('');
      await load();
    } catch (err) {
      setError(err instanceof Error && err.message ? err.message : t('addError'));
    } finally {
      setBusy(false);
    }
  }

  async function remove(id: string) {
    const res = await fetch(`/api/media/chapters/${id}`, { method: 'DELETE' });
    if (res.ok) setChapters((prev) => prev.filter((c) => c.id !== id));
  }

  return (
    <div className="mt-2">
      <p className="text-fg-muted">{t('title')}</p>
      {error ? (
        <p className="text-danger" role="alert">
          {error}
        </p>
      ) : null}
      {chapters.length === 0 ? (
        <p className="text-fg-muted">{t('empty')}</p>
      ) : (
        <ul className="mt-1 space-y-0.5">
          {chapters.map((c) => (
            <li key={c.id} className="flex items-center gap-2">
              <span className="w-12 shrink-0 font-mono text-fg-muted">
                {formatChapterTime(c.startSeconds)}
              </span>
              <span className="flex-1 truncate text-fg">{c.title}</span>
              {can('content.chapter.update') ? (
                <Button
                  size="sm"
                  variant="ghost"
                  aria-label={`${t('remove')}: ${c.title}`}
                  onClick={() => void remove(c.id)}
                >
                  <Icon name="Trash2" size={12} />
                </Button>
              ) : null}
            </li>
          ))}
        </ul>
      )}

      <Can permission="content.chapter.update">
        <form className="mt-1.5 flex flex-wrap items-center gap-2" onSubmit={(e) => void add(e)}>
          <input
            aria-label={t('timeLabel')}
            placeholder={t('timePlaceholder')}
            value={time}
            onChange={(e) => setTime(e.target.value)}
            className={controlClass('sm', 'w-20 font-mono text-xs')}
          />
          <input
            aria-label={t('titleLabel')}
            placeholder={t('titlePlaceholder')}
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            className={controlClass('sm', 'min-w-[10rem] flex-1 text-xs')}
          />
          <Button
            size="sm"
            variant="ghost"
            type="submit"
            loading={busy}
            disabled={!title.trim() || !time.trim()}
          >
            <Icon name="Plus" size={12} />
            {t('add')}
          </Button>
        </form>
      </Can>
    </div>
  );
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function LessonAdder({ onAdd }: { onAdd: (title: string, kind: LessonKind) => Promise<boolean> }) {
  const t = useTranslations('structure');
  const [open, setOpen] = useState(false);
  const [title, setTitle] = useState('');
  const [kind, setKind] = useState<LessonKind>('TEXT');
  const [busy, setBusy] = useState(false);

  if (!open) {
    return (
      <Button size="sm" variant="ghost" onClick={() => setOpen(true)}>
        <Icon name="Plus" size={14} />
        {t('addLesson')}
      </Button>
    );
  }
  return (
    <form
      className="flex flex-wrap items-center gap-2"
      onSubmit={(e) => {
        e.preventDefault();
        if (!title.trim()) return;
        setBusy(true);
        void onAdd(title.trim(), kind).then((ok) => {
          if (ok) {
            setTitle('');
            setOpen(false);
          }
          setBusy(false);
        });
      }}
    >
      <input
        autoFocus
        aria-label={t('addLesson')}
        placeholder={t('newLesson')}
        value={title}
        onChange={(e) => setTitle(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Escape') setOpen(false);
        }}
        className={controlClass('sm', 'min-w-[12rem] flex-1')}
      />
      <label className="sr-only" htmlFor="lesson-kind">
        {t('lesson')}
      </label>
      <select
        id="lesson-kind"
        value={kind}
        onChange={(e) => setKind(e.target.value as LessonKind)}
        className={controlClass('sm')}
      >
        {LESSON_KINDS.map((k) => (
          <option key={k} value={k}>
            {t(`kind.${k}`)}
          </option>
        ))}
      </select>
      <Button size="sm" type="submit" loading={busy}>
        {t('addLesson')}
      </Button>
    </form>
  );
}
