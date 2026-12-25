import { describe, expect, it } from 'vitest';

import type { Post } from '../adapters/types';
import {
  addBlacklistRuleSource,
  captureBlacklist,
  createBlacklistConfig,
  createBlacklistConfigFromText,
  filterBlacklistedPosts,
  getBlacklistRuleSources,
  isPostBlacklisted,
  normalizeBlacklistText,
  parseBlacklistRule,
  removeBlacklistRuleSource,
} from './blacklist';

function post(overrides: Partial<Post> = {}): Post {
  return {
    id: '1',
    raw: {},
    tags: ['cat_girl', 'solo'],
    rating: 'e',
    score: 12,
    ...overrides,
  } as Post;
}

function config(...sources: string[]) {
  return createBlacklistConfig(
    true,
    false,
    sources.map((source) => ({ source, enabled: true })),
  );
}

describe('Danbooru blacklist', () => {
  it('reuses uploader lookups including missing IDs only within one post match', () => {
    let reads = 0;
    let id: number | null = null;
    const item = post({ raw: { get uploader_id() { reads++; return id; } } });
    const rules = config('uploaderid:1', 'uploaderid:2', 'uploaderid:3 solo');
    expect(isPostBlacklisted(item, rules)).toBe(false);
    expect(reads).toBe(1);
    id = 3;
    expect(isPostBlacklisted(item, rules)).toBe(true);
    expect(reads).toBe(2);
  });

  it('keeps indexed literal matches equivalent to single-rule matching', () => {
    const item = post({ tags: ['Cat_Girl', 'a.b', '夏', 'Ä', 'K'] });
    for (const rule of ['cat_girl', '-CAT_GIRL', 'a.b', 'axb', '夏', 'ä', 'k', 'cat* -dog', '-dog a.b']) {
      expect(isPostBlacklisted(item, config('missing1', 'missing2', 'missing3', rule)))
        .toBe(isPostBlacklisted(item, config(rule)));
    }
  });

  it('uses AND within a rule and OR between rules', () => {
    expect(isPostBlacklisted(post(), config('cat* -1boy', 'dog rating:g'))).toBe(true);
    expect(isPostBlacklisted(post(), config('cat* 1boy', 'dog rating:g'))).toBe(false);
  });

  it('matches uploader IDs independently of artist tags and combines with other terms', () => {
    const uploaded = post({ raw: { uploader_id: 123 }, tags: ['artist', 'solo'] });
    expect(isPostBlacklisted(uploaded, config('uploaderid:123'))).toBe(true);
    expect(isPostBlacklisted(uploaded, config('uploaderid:456'))).toBe(false);
    expect(isPostBlacklisted(uploaded, config('uploaderid:123 solo'))).toBe(true);
    expect(isPostBlacklisted(uploaded, config('uploaderid:123 dog'))).toBe(false);
    expect(isPostBlacklisted(uploaded, config('-uploaderid:123'))).toBe(false);
    expect(isPostBlacklisted(uploaded, config('-uploaderid:456'))).toBe(true);
    expect(isPostBlacklisted(post({ raw: { uploader_id: '123' } }), config('uploaderid:123'))).toBe(true);
    expect(isPostBlacklisted(post({ tags: ['uploaderid:123'] }), config('uploaderid:123'))).toBe(false);
  });

  it.each([undefined, null, '', 0, -1, 'name', '123 456', '1.5'])('ignores missing or invalid uploader ID %s', (id) => {
    expect(isPostBlacklisted(post({ raw: { uploader_id: id } }), config('uploaderid:123'))).toBe(false);
  });

  it.each(['uploaderid:', 'uploaderid:0', 'uploaderid:-1', 'uploaderid:name', 'uploaderid:1.5'])('rejects malformed uploader rule %s', (rule) => {
    expect(parseBlacklistRule(rule)).toBeNull();
  });

  it('matches rating and score comparisons, including negative terms', () => {
    expect(isPostBlacklisted(post(), config('rating:e score:>=10'))).toBe(true);
    expect(isPostBlacklisted(post(), config('-rating:e'))).toBe(false);
    expect(isPostBlacklisted(post(), config('score:<12'))).toBe(false);
    expect(isPostBlacklisted(post(), config('score:12'))).toBe(true);
  });

  it.each([
    ['deleted', { is_deleted: true }],
    ['pending', { is_pending: true }],
    ['flagged', { is_flagged: true }],
    ['banned', { is_banned: true }],
    ['active', {}],
  ])('matches status:%s', (status, raw) => {
    expect(isPostBlacklisted(post({ raw }), config(`status:${status}`))).toBe(true);
  });

  it('skips disabled, malformed, and unsupported rules without partial matching', () => {
    const value = createBlacklistConfig(true, false, [
      { source: 'cat* user:someone', enabled: true },
      { source: 'cat*', enabled: false },
      { source: 'score:nope', enabled: true },
    ]);
    expect(value.rules).toEqual([]);
    expect(parseBlacklistRule('cat* user:someone')).toBeNull();
    expect(isPostBlacklisted(post(), value)).toBe(false);
  });

  it('does not hide posts when disabled or configured to blur images', () => {
    const rule = [{ source: 'cat*', enabled: true }];
    expect(isPostBlacklisted(post(), createBlacklistConfig(false, false, rule))).toBe(false);
    expect(isPostBlacklisted(post(), createBlacklistConfig(true, true, rule))).toBe(false);
  });

  it('rebuilds saved rules from Danbooru local rule state', () => {
    const values = new Map([
      ['blacklist.enabled:cat*', 'false'],
      ['blacklist.enabled:solo', 'true'],
    ]);
    const storage = { getItem: (key: string) => values.get(key) ?? null } as Storage;
    const value = createBlacklistConfigFromText('cat*\nsolo', storage);
    expect(value.rules.map((rule) => rule.source)).toEqual(['solo']);
    expect(isPostBlacklisted(post(), value)).toBe(true);
  });

  it('normalizes account rules to one trimmed non-empty rule per line', () => {
    expect(normalizeBlacklistText('  scat  \r\n\r\n guro ')).toBe('scat\nguro');
  });

  it('adds unique rules and removes them by their displayed index', () => {
    const added = addBlacklistRuleSource('cat\ndog', '  rating:e   score:<0 ');
    expect(added).toBe('cat\ndog\nrating:e score:<0');
    expect(addBlacklistRuleSource(added, 'dog')).toBe(added);
    expect(getBlacklistRuleSources(added)).toEqual(['cat', 'dog', 'rating:e score:<0']);
    expect(removeBlacklistRuleSource(added, 1)).toBe('cat\nrating:e score:<0');
  });

  it('re-filters the same cached posts after rules change', () => {
    const cached = [post({ id: '1', tags: ['scat'] }), post({ id: '2', tags: ['solo'] })];
    expect(filterBlacklistedPosts(cached, config('scat')).map((item) => item.id)).toEqual(['2']);
    expect(filterBlacklistedPosts(cached, config('solo')).map((item) => item.id)).toEqual(['1']);
  });
});

describe('blacklist capture', () => {
  function documentWithRules(sources: string[] | null): Document {
    const rows = (sources || []).map(source => ({
      dataset: {},
      querySelector: (selector: string) => selector === 'a[title]' ? { title: source } : { checked: false },
    }));
    const box = { querySelector: () => ({ checked: false, indeterminate: false }), querySelectorAll: () => rows };
    return { querySelector: () => sources === null ? null : box } as unknown as Document;
  }
  it('distinguishes a missing original component from an actual empty blacklist', () => {
    expect(captureBlacklist(documentWithRules(null))).toMatchObject({ available: false, text: '' });
    expect(captureBlacklist(documentWithRules([]))).toMatchObject({ available: true, text: '' });
  });
  it('captures server-rendered rule text even before frontend checkboxes initialize', () => {
    const result = captureBlacklist(documentWithRules(['cat*', 'rating:e']));
    expect(result.available).toBe(true);
    expect(result.text).toBe('cat*\nrating:e');
    expect(result.config.enabled).toBe(false);
  });
});
