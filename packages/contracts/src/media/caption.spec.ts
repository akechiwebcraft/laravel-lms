import { describe, it, expect } from 'vitest';
import { createCaptionSchema, isValidWebVtt, languageTagSchema } from './caption.schema';

describe('isValidWebVtt', () => {
  it('accepts a well-formed WebVTT header, with or without a BOM', () => {
    expect(isValidWebVtt('WEBVTT\n\n00:00:01.000 --> 00:00:02.000\nHello')).toBe(true);
    expect(isValidWebVtt('WEBVTT')).toBe(true);
    expect(isValidWebVtt('WEBVTT - With a title\n')).toBe(true);
    expect(isValidWebVtt('﻿WEBVTT\n')).toBe(true);
  });

  it('rejects SRT and anything else mislabelled as a caption file', () => {
    // An .srt renamed to .vtt is the classic mistake — it would upload fine and then show
    // learners an empty subtitle menu.
    expect(isValidWebVtt('1\n00:00:01,000 --> 00:00:02,000\nHello')).toBe(false);
    expect(isValidWebVtt('<html>')).toBe(false);
    expect(isValidWebVtt('')).toBe(false);
    expect(isValidWebVtt('WEBVTTX')).toBe(false);
  });
});

describe('caption metadata', () => {
  it('accepts sensible BCP-47 tags and rejects junk', () => {
    for (const ok of ['en', 'hi', 'en-IN', 'zh-Hans-CN']) {
      expect(languageTagSchema.safeParse(ok).success, ok).toBe(true);
    }
    for (const bad of ['e', 'english language', '../../etc', '']) {
      expect(languageTagSchema.safeParse(bad).success, bad).toBe(false);
    }
  });

  it('requires a non-empty label', () => {
    expect(createCaptionSchema.safeParse({ language: 'en', label: 'English' }).success).toBe(true);
    expect(createCaptionSchema.safeParse({ language: 'en', label: '' }).success).toBe(false);
  });
});
