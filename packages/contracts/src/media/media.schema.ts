import { z } from 'zod';

/**
 * Media assets (E7.1) — files uploaded and attached to a lesson (video, audio, document,
 * image). The bytes live in object storage (a provider-neutral adapter: local disk in dev,
 * S3-compatible/Azure Blob in prod); this contract describes the metadata row and the
 * limits the API and the upload form share.
 *
 * Transcoding, captions, chapters and streaming analytics are later E7 slices — an upload
 * here goes straight to READY. `status` exists now so those slices can move an asset through
 * PENDING → READY without a schema change.
 */

export const mediaKindSchema = z.enum(['VIDEO', 'AUDIO', 'DOCUMENT', 'IMAGE']);
export type MediaKind = z.infer<typeof mediaKindSchema>;

export const mediaStatusSchema = z.enum(['PENDING', 'READY', 'FAILED']);
export type MediaStatus = z.infer<typeof mediaStatusSchema>;

/** Where a media asset's content lives: bytes we host, or a link to an external provider. */
export const mediaSourceSchema = z.enum(['UPLOAD', 'EXTERNAL']);
export type MediaSource = z.infer<typeof mediaSourceSchema>;

/**
 * Supported external video sources. YOUTUBE/VIMEO are iframe-embedded players; FILE is a direct
 * link to a video file (`.mp4`/`.webm`/`.ogv`) played through the same native `<video>` element an
 * upload uses — no iframe, no third-party player, so it gets resume/chapters/notes/completion for
 * free rather than needing its own integration. Self-hosting/transcoding is deferred (E7.later).
 */
export const videoProviderSchema = z.enum(['YOUTUBE', 'VIMEO', 'FILE']);
export type VideoProvider = z.infer<typeof videoProviderSchema>;

/**
 * The allowlist of content types we accept, each mapped to its display kind. This is the
 * single source of truth: the API rejects anything absent here (a defence against uploading
 * executables dressed as videos), and the upload form derives its `accept` attribute from it.
 *
 * Document types mirror `ACCEPTED_ATTACHMENT_TYPES` (`packages/contracts/src/common/
 * attachment.schema.ts`) rather than inventing a second list: a lesson's reading material and an
 * assignment hand-in are the same underlying files (Word, plain text, PDF), so one allowlist of
 * "documents we consider safe" is enough — the two schemas differ in which kinds they carry
 * (lesson media adds video/audio; attachments add spreadsheets/zip), not in what a document is.
 */
export const ACCEPTED_MEDIA_TYPES: Readonly<Record<string, MediaKind>> = {
  'video/mp4': 'VIDEO',
  'video/webm': 'VIDEO',
  'audio/mpeg': 'AUDIO',
  'audio/mp4': 'AUDIO',
  'audio/webm': 'AUDIO',
  'application/pdf': 'DOCUMENT',
  'application/msword': 'DOCUMENT',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document': 'DOCUMENT',
  'text/plain': 'DOCUMENT',
  'image/png': 'IMAGE',
  'image/jpeg': 'IMAGE',
  'image/webp': 'IMAGE',
  'image/gif': 'IMAGE',
};

/** Upper bound enforced by the API (multer limit) and advertised to the client. */
export const MAX_MEDIA_BYTES = 50 * 1024 * 1024; // 50 MB — a first-slice cap; large video moves to a job later.

export function kindForContentType(contentType: string): MediaKind | null {
  return ACCEPTED_MEDIA_TYPES[contentType] ?? null;
}

export function isAcceptedMediaType(contentType: string): boolean {
  return contentType in ACCEPTED_MEDIA_TYPES;
}

export const mediaAssetSchema = z.object({
  id: z.string().uuid(),
  lessonId: z.string().uuid().nullable(),
  filename: z.string(),
  contentType: z.string(),
  kind: mediaKindSchema,
  sizeBytes: z.number().int().nonnegative(),
  status: mediaStatusSchema,
  source: mediaSourceSchema,
  /** For EXTERNAL assets: the original provider URL. Null for uploads. */
  externalUrl: z.string().nullable(),
  /** For EXTERNAL video: the normalized player URL to embed. Null for uploads. */
  embedUrl: z.string().nullable(),
  /** For EXTERNAL video: which kind of embed this is — null for uploads. */
  provider: videoProviderSchema.nullable(),
  /**
   * For EXTERNAL YOUTUBE/VIMEO: the provider's own video id, which the IFrame/Player SDK
   * constructs its embed from directly (as opposed to `embedUrl`, which a plain `<iframe src>`
   * uses). Null for uploads and for FILE links, which have no such id.
   */
  videoId: z.string().nullable(),
  createdAt: z.string(),
});

export type MediaAsset = z.infer<typeof mediaAssetSchema>;

// ---- Playback URL (signed direct download, E7 storage) ----

/**
 * How long a signed playback URL is valid. One hour comfortably covers watching a lesson while
 * keeping the leaked-URL window small; the player re-requests on each open, so it is never stale.
 */
export const PLAYBACK_URL_TTL_SECONDS = 60 * 60;

/**
 * The result of asking "how should the client fetch this asset's bytes?". When the storage driver
 * can presign (S3 / Azure Blob in production), `url` is a time-limited direct link the browser can
 * hit without touching the API — offloading the bytes. When it can't (the local-disk dev driver) or
 * the asset is an external embed, `url` is null and the caller streams through the API `/content`
 * route as before. Either way the endpoint is permission-gated, so only an authorized caller ever
 * receives a signed URL.
 */
export const mediaPlaybackUrlSchema = z.object({
  mediaAssetId: z.string().uuid(),
  url: z.string().url().nullable(),
  expiresInSeconds: z.number().int().positive(),
});
export type MediaPlaybackUrl = z.infer<typeof mediaPlaybackUrlSchema>;

// ---- External video (E7.2) ----

export const createExternalVideoSchema = z.object({
  url: z.string().url('Enter a valid video URL'),
});
export type CreateExternalVideoDto = z.infer<typeof createExternalVideoSchema>;

export interface ParsedVideo {
  provider: VideoProvider;
  videoId: string;
  /** Canonical, embeddable player URL (privacy-friendly host where available). */
  embedUrl: string;
  /** A best-effort display title; the real title needs a provider API call (deferred). */
  title: string;
}

/**
 * Parse a YouTube/Vimeo watch/share/embed URL into a provider + id + embed URL. Returns null
 * for anything we don't recognise, so the API and the form reject it identically. Pure and
 * unit-tested — no network calls (fetching the real title is a later slice).
 */
export function parseVideoUrl(raw: string): ParsedVideo | null {
  let url: URL;
  try {
    url = new URL(raw.trim());
  } catch {
    return null;
  }
  if (url.protocol !== 'https:' && url.protocol !== 'http:') return null;
  const host = url.hostname.replace(/^www\./, '').toLowerCase();

  if (host === 'youtu.be') {
    return youtube(url.pathname.slice(1).split('/')[0] ?? '');
  }
  if (host === 'youtube.com' || host === 'm.youtube.com' || host === 'music.youtube.com') {
    if (url.pathname === '/watch') return youtube(url.searchParams.get('v') ?? '');
    const m = url.pathname.match(/^\/(?:embed|shorts|v)\/([^/?]+)/);
    return m?.[1] ? youtube(m[1]) : null;
  }
  if (host === 'vimeo.com') {
    const m = url.pathname.match(/^\/(\d+)/);
    return m?.[1] ? vimeo(m[1]) : null;
  }
  if (host === 'player.vimeo.com') {
    const m = url.pathname.match(/^\/video\/(\d+)/);
    return m?.[1] ? vimeo(m[1]) : null;
  }
  const fileMatch = url.pathname.match(/\.(mp4|webm|ogv|ogg)$/i);
  if (fileMatch) return file(url);
  return null;
}

/** A direct link to a video file — no iframe, no provider SDK, just a `<video src>`. */
function file(url: URL): ParsedVideo {
  const name = url.pathname.split('/').pop() || 'video';
  return {
    provider: 'FILE',
    videoId: url.href,
    embedUrl: url.href,
    title: decodeURIComponent(name),
  };
}

function youtube(id: string): ParsedVideo | null {
  if (!/^[A-Za-z0-9_-]{11}$/.test(id)) return null;
  // youtube-nocookie serves the same player without setting cookies until playback.
  return {
    provider: 'YOUTUBE',
    videoId: id,
    embedUrl: `https://www.youtube-nocookie.com/embed/${id}`,
    title: `YouTube video (${id})`,
  };
}

function vimeo(id: string): ParsedVideo | null {
  if (!/^\d+$/.test(id)) return null;
  return {
    provider: 'VIMEO',
    videoId: id,
    embedUrl: `https://player.vimeo.com/video/${id}`,
    title: `Vimeo video (${id})`,
  };
}

/**
 * Renaming an asset (`content.media.update`).
 *
 * Only the filename. Everything else about an upload — its bytes, content type, size, storage key
 * — is a fact about what was uploaded rather than a preference, and a field that appeared to let
 * someone change the content type would misrepresent what the server does with the file.
 */
export const updateMediaSchema = z.object({
  filename: z.string().min(1).max(255),
});

export type UpdateMediaDto = z.infer<typeof updateMediaSchema>;
