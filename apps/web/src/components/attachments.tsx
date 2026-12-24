'use client';

import { useRef, useState } from 'react';
import { useTranslations } from 'next-intl';
import type { Attachment } from '@akechi/contracts';
import { ATTACHMENT_ACCEPT_ATTRIBUTE, MAX_ATTACHMENT_BYTES } from '@akechi/contracts';
import { Button, controlClass } from '@akechi/ui';
import { problemFromText, problemMessage } from '../lib/problem';
import { useRefresh } from '../lib/use-refresh';

/**
 * The one file-upload control in the product, over the one upload path.
 *
 * Deliberately not a drag-and-drop surface. A drop zone is a mouse gesture with no keyboard
 * equivalent unless a second, equivalent control exists anyway — so this is the second control,
 * built first: a real `<input type="file">` with a visible label, which is reachable by keyboard,
 * announced properly by a screen reader, and works on a phone where there is nothing to drag.
 *
 * Every caller passes its own endpoints because access differs per surface: a learner's own
 * hand-in, an applicant's documents, a picture on a public website. The component knows how to
 * move bytes and render a list; it never decides who may.
 */
export interface AttachmentsProps {
  items: Attachment[];
  /** Where a POST with `multipart/form-data` and a `file` field goes. Omit to render read-only. */
  uploadUrl?: string;
  /** Given an attachment, where its bytes are. Omit to render names without download links. */
  downloadUrl?: (attachment: Attachment) => string;
  /** Given an attachment, where a DELETE goes. Omit to forbid removal on this surface. */
  deleteUrl?: (attachment: Attachment) => string;
  /** Ask for a caption alongside the file, and refuse to upload without one (gallery images). */
  captionRequired?: boolean;
  /** Wording for the upload button, so a hand-in does not say "Add document". */
  uploadLabel?: string;
  /** What to say when there are none. */
  emptyLabel?: string;
  /** Called after any successful change, in place of the default router refresh. */
  onChanged?: () => void;
}

export function Attachments({
  items,
  uploadUrl,
  downloadUrl,
  deleteUrl,
  captionRequired = false,
  uploadLabel,
  emptyLabel,
  onChanged,
}: AttachmentsProps) {
  const t = useTranslations('attachments');
  const tc = useTranslations('common');
  const { refresh, refreshing } = useRefresh();
  const inputRef = useRef<HTMLInputElement>(null);
  /** The in-flight upload, so Cancel has something to abort. */
  const xhrRef = useRef<XMLHttpRequest | null>(null);
  const [caption, setCaption] = useState('');
  const [busy, setBusy] = useState(false);
  /** 0–100 while uploading; null when idle, or when the length is not computable. */
  const [progress, setProgress] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);

  function changed() {
    if (onChanged) onChanged();
    else refresh();
  }

  async function upload(file: File) {
    setError(null);
    // Checked here as well as on the server: an oversized upload refused after the bytes have
    // crossed the network is a worse experience for exactly the people on the worst connections.
    if (file.size > MAX_ATTACHMENT_BYTES) {
      setError(t('tooLarge', { mb: Math.floor(MAX_ATTACHMENT_BYTES / (1024 * 1024)) }));
      return;
    }
    if (captionRequired && !caption.trim()) {
      setError(t('captionRequired'));
      return;
    }

    setBusy(true);
    setProgress(0);
    try {
      const body = new FormData();
      body.append('file', file);
      if (caption.trim()) body.append('caption', caption.trim());
      await send(uploadUrl ?? '', body);
      setCaption('');
      if (inputRef.current) inputRef.current.value = '';
      changed();
    } catch (err) {
      setError(err instanceof Error && err.message ? err.message : tc('error'));
    } finally {
      setBusy(false);
      setProgress(null);
      xhrRef.current = null;
    }
  }

  /**
   * POST the file, reporting how far it has got.
   *
   * `XMLHttpRequest` rather than `fetch`, for the one thing it still does better: `fetch` has
   * no upload-progress event at all (request streaming exists but is HTTP/2-only, Chromium-only
   * and one-way), so a `fetch` upload can only ever say "uploading…" and then stop saying it.
   * On a 25MB hand-in over a phone connection that is a minute of a static label, which reads
   * as a hung page — people re-pick the file and start again, doubling the load that was
   * already the problem.
   *
   * The instance is kept on a ref so Cancel can abort it. Aborting mid-flight is the other
   * thing missing here: without it the only way out of a slow upload was to leave the page.
   */
  function send(url: string, body: FormData): Promise<void> {
    return new Promise((resolve, reject) => {
      const xhr = new XMLHttpRequest();
      xhrRef.current = xhr;
      xhr.open('POST', url);

      xhr.upload.addEventListener('progress', (e) => {
        // `lengthComputable` is false when the body is chunked; leaving progress at null then
        // is honest — an indeterminate bar that pretends to know is worse than none.
        if (e.lengthComputable) setProgress(Math.round((e.loaded / e.total) * 100));
      });

      xhr.addEventListener('load', () => {
        if (xhr.status >= 200 && xhr.status < 300) {
          resolve();
          return;
        }
        // Same problem+json shape the fetch path read, parsed from the raw text this time.
        reject(new Error(problemFromText(xhr.responseText) ?? tc('error')));
      });
      xhr.addEventListener('error', () => reject(new Error(tc('error'))));
      xhr.addEventListener('abort', () => reject(new Error(t('cancelled'))));

      xhr.send(body);
    });
  }

  async function remove(attachment: Attachment) {
    setError(null);
    setBusy(true);
    try {
      const res = await fetch(deleteUrl?.(attachment) ?? '', { method: 'DELETE' });
      if (!res.ok) throw new Error(await problemMessage(res));
      changed();
    } catch (err) {
      setError(err instanceof Error && err.message ? err.message : tc('error'));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-3">
      {items.length === 0 ? (
        <p className="text-sm text-fg-muted">{emptyLabel ?? t('none')}</p>
      ) : (
        <ul className="divide-y divide-border rounded-md border border-border">
          {items.map((attachment) => (
            <li key={attachment.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 px-3 py-2">
              <span className="min-w-0 flex-1 text-sm text-fg">
                {downloadUrl ? (
                  <a
                    href={downloadUrl(attachment)}
                    className="break-all underline decoration-border underline-offset-2 hover:text-brand"
                  >
                    {attachment.filename}
                  </a>
                ) : (
                  <span className="break-all">{attachment.filename}</span>
                )}
                {attachment.caption ? (
                  <span className="block text-xs text-fg-muted">{attachment.caption}</span>
                ) : null}
              </span>
              <span className="text-xs text-fg-muted">{formatSize(attachment.sizeBytes)}</span>
              {deleteUrl ? (
                <Button
                  type="button"
                  variant="ghost"
                  onClick={() => void remove(attachment)}
                  disabled={busy || refreshing}
                  aria-label={t('removeNamed', { filename: attachment.filename })}
                >
                  {tc('remove')}
                </Button>
              ) : null}
            </li>
          ))}
        </ul>
      )}

      {uploadUrl ? (
        <div className="space-y-2">
          {captionRequired ? (
            <>
              <label htmlFor="attachment-caption" className="block text-sm font-medium text-fg">
                {t('caption')}
              </label>
              <input
                id="attachment-caption"
                value={caption}
                onChange={(event) => setCaption(event.target.value)}
                maxLength={300}
                aria-describedby="attachment-caption-hint"
                className={controlClass('md', 'w-full')}
              />
              <p id="attachment-caption-hint" className="text-xs text-fg-muted">
                {t('captionHint')}
              </p>
            </>
          ) : null}

          <label htmlFor="attachment-file" className="block text-sm font-medium text-fg">
            {uploadLabel ?? t('addFile')}
          </label>
          <input
            ref={inputRef}
            id="attachment-file"
            type="file"
            accept={ATTACHMENT_ACCEPT_ATTRIBUTE}
            disabled={busy || refreshing}
            onChange={(event) => {
              const file = event.target.files?.[0];
              if (file) void upload(file);
            }}
            className="block w-full text-sm text-fg file:me-3 file:rounded-md file:border file:border-border file:bg-surface file:px-3 file:py-2 file:text-sm file:text-fg hover:file:bg-surface-muted"
          />
          <p className="text-xs text-fg-muted">
            {t('limit', { mb: Math.floor(MAX_ATTACHMENT_BYTES / (1024 * 1024)) })}
          </p>
        </div>
      ) : null}

      {busy ? (
        <div className="space-y-1.5">
          <div className="flex items-center justify-between gap-3">
            {/*
              The percentage is announced, but only at the ends and not on every tick: an
              `aria-live` region updating 100 times mid-upload would talk over everything else
              a screen-reader user is doing. The visual bar carries the granularity; the live
              text carries the fact that something is happening.
            */}
            <p role="status" className="text-sm text-fg-muted">
              {progress === null ? t('uploading') : t('uploadingPercent', { percent: progress })}
            </p>
            <Button
              type="button"
              size="sm"
              variant="ghost"
              onClick={() => xhrRef.current?.abort()}
              disabled={progress === null}
            >
              {tc('cancel')}
            </Button>
          </div>
          {progress === null ? null : (
            <progress
              value={progress}
              max={100}
              aria-label={t('uploadProgress')}
              className="h-1.5 w-full overflow-hidden rounded-full [&::-moz-progress-bar]:bg-brand [&::-webkit-progress-bar]:rounded-full [&::-webkit-progress-bar]:bg-surface-muted [&::-webkit-progress-value]:rounded-full [&::-webkit-progress-value]:bg-brand"
            />
          )}
        </div>
      ) : null}
      {error ? (
        <p role="alert" className="text-sm text-danger-text">
          {error}
        </p>
      ) : null}
    </div>
  );
}

/** Whole KB/MB, because a byte count is not what anyone is asking when they look at a file list. */
function formatSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}
