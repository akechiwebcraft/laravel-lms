'use client';

import { useState } from 'react';
import { useTranslations } from 'next-intl';
import type { Attachment, SitePage, SitePost, SitePostKind, SiteSettings } from '@akechi/contracts';
import { slugify } from '@akechi/contracts';
import { Button, Can, controlClass, EmptyState, Field as UiField, Input } from '@akechi/ui';
import { problemMessage } from '../../../../lib/problem';
import { Attachments } from '../../../../components/attachments';
import { useRefresh } from '../../../../lib/use-refresh';

const INPUT = controlClass('sm');
const AREA =
  'w-full rounded-md border border-border bg-surface p-2 font-mono text-sm text-fg focus:border-brand focus:outline-none focus:ring-1 focus:ring-brand';

/**
 * The website editor (E21).
 *
 * Two things it insists on. The "put the site online" switch is separate from publishing any one
 * page, and the copy says so — an institute that publishes its first draft page has not
 * accidentally launched. And the body field is labelled Markdown, because that is what is stored:
 * anything that looks like HTML will appear on the site as the characters the author typed.
 */
export function SiteClient({
  settings,
  pages,
  posts,
  gallery,
  instituteSlug,
}: {
  settings: SiteSettings;
  pages: SitePage[];
  posts: SitePost[];
  gallery: Attachment[];
  instituteSlug: string;
}) {
  const t = useTranslations('site');
  const { refresh } = useRefresh();
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [editingPage, setEditingPage] = useState<SitePage | 'new' | null>(null);
  const [editingPost, setEditingPost] = useState<SitePost | 'new' | null>(null);

  async function send(path: string, method: string, body?: unknown, fallback = t('saveError')) {
    setError(null);
    try {
      const res = await fetch(`/api/cms/${path}`, {
        method,
        ...(body === undefined
          ? {}
          : { headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }),
      });
      if (!res.ok) throw new Error((await problemMessage(res)) || fallback);
      refresh();
      return true;
    } catch (err) {
      setError(err instanceof Error ? err.message : fallback);
      return false;
    }
  }

  return (
    <section aria-labelledby="site-heading" className="mx-auto w-full max-w-4xl">
      <header className="mb-6">
        <h1 id="site-heading" className="text-xl font-semibold text-fg">
          {t('title')}
        </h1>
        <p className="mt-1 text-sm text-fg-muted">{t('subtitle')}</p>
        {settings.isPublished && instituteSlug && (
          <p className="mt-2 text-sm">
            <a href={`/s/${instituteSlug}`} className="text-brand hover:underline">
              {t('viewPublic')}
            </a>
          </p>
        )}
      </header>

      {error && (
        <p
          role="alert"
          className="mb-4 rounded-md border border-danger/40 bg-danger/10 p-3 text-sm text-danger-text"
        >
          {error}
        </p>
      )}

      {/* ---- settings ---- */}
      <Can permission="cms.site.view">
        <form
          className="mb-8 space-y-4 rounded-lg border border-border bg-surface p-4"
          action={async (form) => {
            setBusy('settings');
            await send(
              'site',
              'PUT',
              {
                isPublished: form.get('isPublished') === 'on',
                tagline: text(form, 'tagline') || null,
                about: text(form, 'about') || null,
                contactEmail: text(form, 'contactEmail'),
                contactPhone: text(form, 'contactPhone') || null,
                address: text(form, 'address') || null,
                socialLinks: parseLinks(text(form, 'socialLinks')),
                seoTitle: text(form, 'seoTitle') || null,
                seoDesc: text(form, 'seoDesc') || null,
              },
              t('saveError'),
            );
            setBusy(null);
          }}
        >
          <h2 className="text-sm font-semibold uppercase tracking-wide text-fg-muted">
            {t('settings.title')}
          </h2>

          <label className="flex items-start gap-2 text-sm text-fg">
            <input
              type="checkbox"
              name="isPublished"
              defaultChecked={settings.isPublished}
              className="mt-0.5 size-4 rounded border-border"
            />
            <span>
              {t('settings.online')}
              <span className="block text-xs text-fg-muted">{t('settings.onlineNote')}</span>
            </span>
          </label>

          <Field
            id="tagline"
            name="tagline"
            label={t('settings.tagline')}
            defaultValue={settings.tagline ?? ''}
          />
          <div className="space-y-1.5">
            <label htmlFor="about" className="block text-sm font-medium text-fg">
              {t('settings.about')}
            </label>
            <textarea id="about" name="about" rows={4} defaultValue={settings.about ?? ''} className={AREA} />
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field
              id="contactEmail"
              name="contactEmail"
              type="email"
              label={t('settings.contactEmail')}
              defaultValue={settings.contactEmail ?? ''}
            />
            <Field
              id="contactPhone"
              name="contactPhone"
              type="tel"
              label={t('settings.contactPhone')}
              defaultValue={settings.contactPhone ?? ''}
            />
          </div>
          <Field
            id="address"
            name="address"
            label={t('settings.address')}
            defaultValue={settings.address ?? ''}
          />
          <div className="space-y-1.5">
            <label htmlFor="socialLinks" className="block text-sm font-medium text-fg">
              {t('settings.social')}
            </label>
            <textarea
              id="socialLinks"
              name="socialLinks"
              rows={3}
              defaultValue={Object.entries(settings.socialLinks)
                .map(([key, value]) => `${key}=${value}`)
                .join('\n')}
              className={AREA}
              placeholder="facebook=https://facebook.com/…"
            />
            <p className="text-xs text-fg-muted">{t('settings.socialNote')}</p>
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field
              id="seoTitle"
              name="seoTitle"
              label={t('settings.seoTitle')}
              defaultValue={settings.seoTitle ?? ''}
            />
            <Field
              id="seoDesc"
              name="seoDesc"
              label={t('settings.seoDesc')}
              defaultValue={settings.seoDesc ?? ''}
            />
          </div>

          <Can permission="cms.site.manage">
            <Button type="submit" disabled={busy === 'settings'}>
              {busy === 'settings' ? t('saving') : t('settings.save')}
            </Button>
          </Can>
        </form>
      </Can>

      {/* ---- pages ---- */}
      <div className="mb-4 flex items-center justify-between gap-3">
        <h2 className="text-sm font-semibold uppercase tracking-wide text-fg-muted">{t('pages.title')}</h2>
        <Can permission="cms.page.create">
          <Button
            type="button"
            variant="secondary"
            onClick={() => setEditingPage(editingPage ? null : 'new')}
          >
            {editingPage ? t('cancel') : t('pages.add')}
          </Button>
        </Can>
      </div>

      {editingPage && (
        <PageForm
          page={editingPage === 'new' ? null : editingPage}
          onCancel={() => setEditingPage(null)}
          onSubmit={async (values) => {
            const ok =
              editingPage === 'new'
                ? await send('pages', 'POST', values)
                : await send(`pages/${editingPage.id}`, 'PUT', values);
            if (ok) setEditingPage(null);
          }}
        />
      )}

      {pages.length === 0 ? (
        <EmptyState
          title={t('pages.empty.title')}
          description={t('pages.empty.body')}
          action={{ label: t('pages.add'), onClick: () => setEditingPage('new') }}
        />
      ) : (
        <ul className="mb-8 space-y-2">
          {pages.map((page) => (
            <li
              key={page.id}
              className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-border bg-surface p-3"
            >
              <div className="min-w-0">
                <p className="font-medium text-fg">{page.title}</p>
                <p className="text-xs text-fg-muted">
                  /{page.slug} · {t(`status.${page.status}` as 'status.DRAFT')}
                  {!page.showInNav && ` · ${t('pages.hiddenFromNav')}`}
                </p>
              </div>
              <div className="flex shrink-0 gap-2">
                <Can permission="cms.page.publish">
                  <Button
                    type="button"
                    variant="secondary"
                    onClick={() =>
                      void send(`pages/${page.id}/publish`, 'POST', {
                        published: page.status !== 'PUBLISHED',
                      })
                    }
                  >
                    {page.status === 'PUBLISHED' ? t('unpublish') : t('publish')}
                  </Button>
                </Can>
                <Can permission="cms.page.update">
                  <Button type="button" variant="ghost" onClick={() => setEditingPage(page)}>
                    {t('edit')}
                  </Button>
                </Can>
                <Can permission="cms.page.delete">
                  <Button
                    type="button"
                    variant="ghost"
                    onClick={() => void send(`pages/${page.id}`, 'DELETE')}
                  >
                    {t('delete')}
                  </Button>
                </Can>
              </div>
            </li>
          ))}
        </ul>
      )}

      {/* ---- posts, news and events ---- */}
      <div className="mb-4 flex items-center justify-between gap-3">
        <h2 className="text-sm font-semibold uppercase tracking-wide text-fg-muted">{t('posts.title')}</h2>
        <Can permission="cms.post.create">
          <Button
            type="button"
            variant="secondary"
            onClick={() => setEditingPost(editingPost ? null : 'new')}
          >
            {editingPost ? t('cancel') : t('posts.add')}
          </Button>
        </Can>
      </div>

      {editingPost && (
        <PostForm
          post={editingPost === 'new' ? null : editingPost}
          onCancel={() => setEditingPost(null)}
          onSubmit={async (values) => {
            const ok =
              editingPost === 'new'
                ? await send('posts', 'POST', values)
                : await send(`posts/${editingPost.id}`, 'PUT', values);
            if (ok) setEditingPost(null);
          }}
        />
      )}

      {posts.length === 0 ? (
        <EmptyState
          title={t('posts.empty.title')}
          description={t('posts.empty.body')}
          action={{ label: t('posts.add'), onClick: () => setEditingPost('new') }}
        />
      ) : (
        <ul className="space-y-2">
          {posts.map((post) => (
            <li
              key={post.id}
              className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-border bg-surface p-3"
            >
              <div className="min-w-0">
                <p className="font-medium text-fg">{post.title}</p>
                <p className="text-xs text-fg-muted">
                  {t(`kind.${post.kind}` as 'kind.POST')} · /{post.slug} ·{' '}
                  {t(`status.${post.status}` as 'status.DRAFT')}
                </p>
              </div>
              <div className="flex shrink-0 gap-2">
                <Can permission="cms.post.publish">
                  <Button
                    type="button"
                    variant="secondary"
                    onClick={() =>
                      void send(`posts/${post.id}/publish`, 'POST', {
                        published: post.status !== 'PUBLISHED',
                      })
                    }
                  >
                    {post.status === 'PUBLISHED' ? t('unpublish') : t('publish')}
                  </Button>
                </Can>
                <Can permission="cms.post.update">
                  <Button type="button" variant="ghost" onClick={() => setEditingPost(post)}>
                    {t('edit')}
                  </Button>
                </Can>
                <Can permission="cms.post.delete">
                  <Button
                    type="button"
                    variant="ghost"
                    onClick={() => void send(`posts/${post.id}`, 'DELETE')}
                  >
                    {t('delete')}
                  </Button>
                </Can>
              </div>
            </li>
          ))}
        </ul>
      )}

      {/* ---- gallery (FR-CMS-4) ---- */}
      <h2 className="mb-1 mt-10 text-sm font-semibold uppercase tracking-wide text-fg-muted">
        {t('gallery.title')}
      </h2>
      <p className="mb-4 text-sm text-fg-muted">{t('gallery.subtitle')}</p>
      <Can
        permission="cms.site.manage"
        fallback={<Attachments items={gallery} emptyLabel={t('gallery.empty')} />}
      >
        {/*
          A description is required, and the component enforces it before the upload leaves the
          browser as well as the API refusing it: this is the one surface where a picture reaches
          people with no session, and an image with no text alternative fails WCAG 1.1.1.
        */}
        <Attachments
          items={gallery}
          uploadUrl="/api/cms/gallery"
          deleteUrl={(image) => `/api/cms/gallery/${image.id}`}
          captionRequired
          uploadLabel={t('gallery.add')}
          emptyLabel={t('gallery.empty')}
        />
      </Can>
    </section>
  );
}

/**
 * A labelled text input for this screen's uncontrolled forms.
 *
 * This used to be a second `Field` — a local component with its own label markup and its own
 * pasted control class, shadowing the one in `@akechi/ui` that exists precisely so a screen does
 * not grow its own. The visible result was the same; what it could not do was carry an error,
 * because it had no `aria-invalid`/`aria-describedby` wiring to carry one with.
 *
 * It is now a thin adapter over the real primitive: the design system owns the markup, and this
 * keeps the `id`/`name` shape the FormData-driven forms below already pass.
 */
function Field({
  id,
  name,
  label,
  defaultValue,
  type = 'text',
  required = false,
  error,
}: {
  id: string;
  name: string;
  label: string;
  defaultValue?: string;
  type?: string;
  required?: boolean;
  error?: string;
}) {
  return (
    <UiField label={label} required={required} error={error}>
      <Input id={id} name={name} type={type} defaultValue={defaultValue} />
    </UiField>
  );
}

function PageForm({
  page,
  onCancel,
  onSubmit,
}: {
  page: SitePage | null;
  onCancel: () => void;
  onSubmit: (values: Record<string, unknown>) => Promise<void>;
}) {
  const t = useTranslations('site');
  const [slug, setSlug] = useState(page?.slug ?? '');
  const [saving, setSaving] = useState(false);

  return (
    <form
      className="mb-4 space-y-4 rounded-lg border border-border bg-surface p-4"
      aria-label={page ? t('pages.editing', { title: page.title }) : t('pages.add')}
      action={async (form) => {
        setSaving(true);
        await onSubmit({
          slug,
          title: text(form, 'title'),
          body: text(form, 'body') || null,
          showInNav: form.get('showInNav') === 'on',
          position: Number(text(form, 'position') || 0),
          seoTitle: text(form, 'seoTitle') || null,
          seoDesc: text(form, 'seoDesc') || null,
        });
        setSaving(false);
      }}
    >
      <div className="grid gap-3 sm:grid-cols-2">
        <div className="space-y-1.5">
          <label htmlFor="page-title" className="block text-sm font-medium text-fg">
            {t('pages.pageTitle')}
          </label>
          <input
            id="page-title"
            name="title"
            required
            defaultValue={page?.title ?? ''}
            className={INPUT}
            // Typing a title fills the URL for a new page and leaves an existing one alone: a
            // published page's URL is a promise to everyone who linked to it.
            onChange={(event) => {
              if (!page) setSlug(slugify(event.target.value));
            }}
          />
        </div>
        <div className="space-y-1.5">
          <label htmlFor="page-slug" className="block text-sm font-medium text-fg">
            {t('pages.url')}
          </label>
          <input
            id="page-slug"
            required
            value={slug}
            onChange={(event) => setSlug(event.target.value)}
            className={INPUT}
          />
        </div>
      </div>

      <div className="space-y-1.5">
        <label htmlFor="page-body" className="block text-sm font-medium text-fg">
          {t('body')}
        </label>
        <textarea id="page-body" name="body" rows={10} defaultValue={page?.body ?? ''} className={AREA} />
        <p className="text-xs text-fg-muted">{t('bodyNote')}</p>
      </div>

      <div className="grid gap-3 sm:grid-cols-2">
        <Field
          id="page-seo-title"
          name="seoTitle"
          label={t('settings.seoTitle')}
          defaultValue={page?.seoTitle ?? ''}
        />
        <Field
          id="page-seo-desc"
          name="seoDesc"
          label={t('settings.seoDesc')}
          defaultValue={page?.seoDesc ?? ''}
        />
      </div>

      <div className="flex flex-wrap items-end gap-4">
        <label className="flex items-center gap-2 text-sm text-fg">
          <input
            type="checkbox"
            name="showInNav"
            defaultChecked={page?.showInNav ?? true}
            className="size-4 rounded border-border"
          />
          {t('pages.showInNav')}
        </label>
        <div className="w-24 space-y-1.5">
          <label htmlFor="page-position" className="block text-sm font-medium text-fg">
            {t('pages.position')}
          </label>
          <input
            id="page-position"
            name="position"
            type="number"
            min={0}
            max={999}
            defaultValue={page?.position ?? 0}
            className={INPUT}
          />
        </div>
      </div>

      <div className="flex gap-2">
        <Button type="submit" disabled={saving}>
          {saving ? t('saving') : t('save')}
        </Button>
        <Button type="button" variant="ghost" onClick={onCancel}>
          {t('cancel')}
        </Button>
      </div>
    </form>
  );
}

function PostForm({
  post,
  onCancel,
  onSubmit,
}: {
  post: SitePost | null;
  onCancel: () => void;
  onSubmit: (values: Record<string, unknown>) => Promise<void>;
}) {
  const t = useTranslations('site');
  const [slug, setSlug] = useState(post?.slug ?? '');
  const [kind, setKind] = useState<SitePostKind>(post?.kind ?? 'POST');
  const [saving, setSaving] = useState(false);

  return (
    <form
      className="mb-4 space-y-4 rounded-lg border border-border bg-surface p-4"
      aria-label={post ? t('posts.editing', { title: post.title }) : t('posts.add')}
      action={async (form) => {
        setSaving(true);
        const eventAt = text(form, 'eventAt');
        await onSubmit({
          kind,
          slug,
          title: text(form, 'title'),
          excerpt: text(form, 'excerpt') || null,
          body: text(form, 'body') || null,
          tags: text(form, 'tags')
            .split(',')
            .map((tag) => tag.trim())
            .filter(Boolean),
          // Only an event carries these; the contract refuses them on anything else, and the
          // fields are not rendered for anything else either.
          eventAt: kind === 'EVENT' && eventAt ? new Date(eventAt).toISOString() : null,
          location: kind === 'EVENT' ? text(form, 'location') || null : null,
          seoTitle: text(form, 'seoTitle') || null,
          seoDesc: text(form, 'seoDesc') || null,
        });
        setSaving(false);
      }}
    >
      <div className="grid gap-3 sm:grid-cols-3">
        <div className="space-y-1.5">
          <label htmlFor="post-kind" className="block text-sm font-medium text-fg">
            {t('posts.kind')}
          </label>
          <select
            id="post-kind"
            className={INPUT}
            value={kind}
            onChange={(event) => setKind(event.target.value as SitePostKind)}
          >
            <option value="POST">{t('kind.POST')}</option>
            <option value="NEWS">{t('kind.NEWS')}</option>
            <option value="EVENT">{t('kind.EVENT')}</option>
          </select>
        </div>
        <div className="space-y-1.5">
          <label htmlFor="post-title" className="block text-sm font-medium text-fg">
            {t('posts.postTitle')}
          </label>
          <input
            id="post-title"
            name="title"
            required
            defaultValue={post?.title ?? ''}
            className={INPUT}
            onChange={(event) => {
              if (!post) setSlug(slugify(event.target.value));
            }}
          />
        </div>
        <div className="space-y-1.5">
          <label htmlFor="post-slug" className="block text-sm font-medium text-fg">
            {t('pages.url')}
          </label>
          <input
            id="post-slug"
            required
            value={slug}
            onChange={(event) => setSlug(event.target.value)}
            className={INPUT}
          />
        </div>
      </div>

      <Field id="post-excerpt" name="excerpt" label={t('posts.excerpt')} defaultValue={post?.excerpt ?? ''} />

      <div className="space-y-1.5">
        <label htmlFor="post-body" className="block text-sm font-medium text-fg">
          {t('body')}
        </label>
        <textarea id="post-body" name="body" rows={10} defaultValue={post?.body ?? ''} className={AREA} />
        <p className="text-xs text-fg-muted">{t('bodyNote')}</p>
      </div>

      {kind === 'EVENT' && (
        <div className="grid gap-3 sm:grid-cols-2">
          <div className="space-y-1.5">
            <label htmlFor="post-event-at" className="block text-sm font-medium text-fg">
              {t('posts.eventAt')}
            </label>
            <input
              id="post-event-at"
              name="eventAt"
              type="datetime-local"
              required
              defaultValue={post?.eventAt ? post.eventAt.slice(0, 16) : ''}
              className={INPUT}
            />
          </div>
          <Field
            id="post-location"
            name="location"
            label={t('posts.location')}
            defaultValue={post?.location ?? ''}
          />
        </div>
      )}

      <Field id="post-tags" name="tags" label={t('posts.tags')} defaultValue={post?.tags.join(', ') ?? ''} />

      <div className="grid gap-3 sm:grid-cols-2">
        <Field
          id="post-seo-title"
          name="seoTitle"
          label={t('settings.seoTitle')}
          defaultValue={post?.seoTitle ?? ''}
        />
        <Field
          id="post-seo-desc"
          name="seoDesc"
          label={t('settings.seoDesc')}
          defaultValue={post?.seoDesc ?? ''}
        />
      </div>

      <div className="flex gap-2">
        <Button type="submit" disabled={saving}>
          {saving ? t('saving') : t('save')}
        </Button>
        <Button type="button" variant="ghost" onClick={onCancel}>
          {t('cancel')}
        </Button>
      </div>
    </form>
  );
}

/** A form value as text. A `File` has no place in any of these fields, so it reads as empty. */
function text(form: FormData, key: string): string {
  const value = form.get(key);
  return typeof value === 'string' ? value : '';
}

/** `key=url` per line — the smallest editor for an open-ended map that needs no new component. */
function parseLinks(raw: string): Record<string, string> {
  const links: Record<string, string> = {};
  for (const line of raw.split('\n')) {
    const [key, ...rest] = line.split('=');
    const url = rest.join('=').trim();
    if (key?.trim() && url) links[key.trim()] = url;
  }
  return links;
}
