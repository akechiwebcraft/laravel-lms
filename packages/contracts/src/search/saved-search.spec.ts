import { describe, expect, it } from 'vitest';
import { searchQuerySchema, suggestQuerySchema } from './search.schema';
import {
  SAVED_SEARCH_NAME_MAX,
  createSavedSearchSchema,
  savedSearchSchema,
  updateSavedSearchSchema,
} from './saved-search.schema';

describe('createSavedSearchSchema', () => {
  it('defaults a new saved search to private', () => {
    expect(createSavedSearchSchema.parse({ name: 'My drafts', query: 'thermo' }).visibility).toBe('PRIVATE');
  });

  it('trims the name and refuses an empty or over-long one', () => {
    expect(createSavedSearchSchema.parse({ name: '  Drafts  ', query: 'ab' }).name).toBe('Drafts');
    expect(createSavedSearchSchema.safeParse({ name: '   ', query: 'ab' }).success).toBe(false);
    const long = 'x'.repeat(SAVED_SEARCH_NAME_MAX + 1);
    expect(createSavedSearchSchema.safeParse({ name: long, query: 'ab' }).success).toBe(false);
  });

  it('accepts exactly the queries live search accepts, and no others', () => {
    // The saved query borrows the live bound rather than declaring its own. If these ever
    // disagree, a user can save a search that `GET /search` will then refuse to run.
    for (const q of ['ab', 'x'.repeat(100), 'a', 'x'.repeat(101), '']) {
      const live = searchQuerySchema.safeParse({ q }).success;
      const saved = createSavedSearchSchema.safeParse({ name: 'n', query: q }).success;
      expect(saved, `query ${JSON.stringify(q.slice(0, 12))}`).toBe(live);
    }
  });

  it('rejects a visibility outside the two states', () => {
    expect(createSavedSearchSchema.safeParse({ name: 'n', query: 'ab', visibility: 'TENANT' }).success).toBe(
      false,
    );
  });
});

describe('updateSavedSearchSchema', () => {
  it('allows a single-field patch', () => {
    expect(updateSavedSearchSchema.parse({ visibility: 'SHARED' })).toEqual({ visibility: 'SHARED' });
    expect(updateSavedSearchSchema.parse({ name: 'Renamed' }).name).toBe('Renamed');
  });

  it('refuses an empty patch rather than silently doing nothing', () => {
    expect(updateSavedSearchSchema.safeParse({}).success).toBe(false);
  });
});

describe('savedSearchSchema', () => {
  it('carries the ownership flag the client uses to decide which controls to show', () => {
    const parsed = savedSearchSchema.parse({
      id: '00000000-0000-4000-8000-000000000001',
      name: 'Shared one',
      query: 'optics',
      visibility: 'SHARED',
      isMine: false,
      ownerName: 'Meera Iyer',
      createdAt: '2026-07-26T10:00:00.000Z',
    });
    expect(parsed.isMine).toBe(false);
    expect(parsed.ownerName).toBe('Meera Iyer');
  });
});

describe('suggestQuerySchema', () => {
  it('completes from a single character, unlike search', () => {
    expect(suggestQuerySchema.parse({ q: 'a' }).q).toBe('a');
    expect(searchQuerySchema.safeParse({ q: 'a' }).success).toBe(false);
  });

  it('defaults to a small limit and caps it well below search’s', () => {
    expect(suggestQuerySchema.parse({ q: 'ab' }).limit).toBe(5);
    expect(suggestQuerySchema.parse({ q: 'ab', limit: '10' }).limit).toBe(10);
    expect(suggestQuerySchema.safeParse({ q: 'ab', limit: 11 }).success).toBe(false);
  });

  it('refuses an empty or whitespace-only query', () => {
    expect(suggestQuerySchema.safeParse({ q: '' }).success).toBe(false);
    expect(suggestQuerySchema.safeParse({ q: '   ' }).success).toBe(false);
  });
});
