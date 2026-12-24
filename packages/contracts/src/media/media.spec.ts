import { describe, it, expect } from 'vitest';
import {
  parseVideoUrl,
  kindForContentType,
  isAcceptedMediaType,
  mediaPlaybackUrlSchema,
} from './media.schema';

describe('parseVideoUrl', () => {
  it('parses YouTube watch, short, embed and youtu.be forms to one embed URL', () => {
    const expected = 'https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ';
    for (const url of [
      'https://www.youtube.com/watch?v=dQw4w9WgXcQ',
      'https://youtube.com/watch?v=dQw4w9WgXcQ&t=30s',
      'https://youtu.be/dQw4w9WgXcQ',
      'https://www.youtube.com/embed/dQw4w9WgXcQ',
      'https://www.youtube.com/shorts/dQw4w9WgXcQ',
      'https://m.youtube.com/watch?v=dQw4w9WgXcQ',
    ]) {
      const parsed = parseVideoUrl(url);
      expect(parsed?.provider, url).toBe('YOUTUBE');
      expect(parsed?.videoId, url).toBe('dQw4w9WgXcQ');
      expect(parsed?.embedUrl, url).toBe(expected);
    }
  });

  it('parses Vimeo page and player URLs', () => {
    expect(parseVideoUrl('https://vimeo.com/76979871')?.embedUrl).toBe(
      'https://player.vimeo.com/video/76979871',
    );
    expect(parseVideoUrl('https://player.vimeo.com/video/76979871')?.provider).toBe('VIMEO');
  });

  it('rejects unknown hosts, non-http protocols and malformed ids', () => {
    expect(parseVideoUrl('https://example.com/watch?v=dQw4w9WgXcQ')).toBeNull();
    expect(parseVideoUrl('javascript:alert(1)')).toBeNull();
    expect(parseVideoUrl('not a url')).toBeNull();
    expect(parseVideoUrl('https://youtu.be/short')).toBeNull(); // id not 11 chars
    expect(parseVideoUrl('https://vimeo.com/notanumber')).toBeNull();
  });

  it('parses a direct video file link on any host as a FILE embed', () => {
    for (const ext of ['mp4', 'webm', 'ogv', 'ogg', 'MP4']) {
      const url = `https://cdn.example.com/lectures/week-1.${ext}`;
      const parsed = parseVideoUrl(url);
      expect(parsed?.provider, url).toBe('FILE');
      expect(parsed?.embedUrl, url).toBe(url);
      expect(parsed?.title, url).toBe(`week-1.${ext}`);
    }
  });

  it('still rejects a non-video file link on an arbitrary host', () => {
    expect(parseVideoUrl('https://example.com/lectures/week-1.pdf')).toBeNull();
    expect(parseVideoUrl('https://example.com/lectures/week-1')).toBeNull();
  });
});

describe('media type allowlist', () => {
  it('maps accepted types to kinds and rejects others', () => {
    expect(kindForContentType('video/mp4')).toBe('VIDEO');
    expect(kindForContentType('application/pdf')).toBe('DOCUMENT');
    expect(kindForContentType('application/x-msdownload')).toBeNull();
    expect(isAcceptedMediaType('image/png')).toBe(true);
    expect(isAcceptedMediaType('text/html')).toBe(false);
  });

  it('accepts Word (old and new format), plain text, and gif as document/image material', () => {
    expect(kindForContentType('application/msword')).toBe('DOCUMENT');
    expect(
      kindForContentType('application/vnd.openxmlformats-officedocument.wordprocessingml.document'),
    ).toBe('DOCUMENT');
    expect(kindForContentType('text/plain')).toBe('DOCUMENT');
    expect(kindForContentType('image/gif')).toBe('IMAGE');
  });
});

describe('mediaPlaybackUrlSchema', () => {
  const base = { mediaAssetId: '00000000-0000-0000-0000-0000000000a1', expiresInSeconds: 3600 };

  it('accepts a signed URL and a null (stream-through) URL', () => {
    expect(mediaPlaybackUrlSchema.parse({ ...base, url: 'https://cdn.example/x?sig=y' }).url).toBe(
      'https://cdn.example/x?sig=y',
    );
    expect(mediaPlaybackUrlSchema.parse({ ...base, url: null }).url).toBeNull();
  });

  it('rejects a non-URL string and a non-positive TTL', () => {
    expect(mediaPlaybackUrlSchema.safeParse({ ...base, url: 'not a url' }).success).toBe(false);
    expect(mediaPlaybackUrlSchema.safeParse({ ...base, url: null, expiresInSeconds: 0 }).success).toBe(false);
  });
});
