import { describe, expect, it } from 'vitest';
import { getDetailsTag, getFavoriteSearchTag, getRequestTags, parseSearchOrder } from './search';

describe('post sorting', () => {
  it('removes all orders without dropping exclusions, groups or filters', () => {
    expect(parseSearchOrder(' ORDER:score ( sky ~blue ) -cloud rating:g  order:favcount ')).toEqual({
      filters: '( sky ~blue ) -cloud rating:g', order: 'order:favcount',
    });
  });

  it('leaves quoted values and unrelated terms intact', () => {
    const filters = 'source:"a  order:score b" border:blue ordfav:Alice';
    expect(parseSearchOrder(filters)).toEqual({ filters, order: '' });
  });

  it('distinguishes site-wide and custom sorts from newest', () => {
    expect(parseSearchOrder('ORDER:RANK')).toEqual({ filters: '', order: 'order:rank' });
    expect(parseSearchOrder('sky order:random')).toEqual({ filters: 'sky', order: 'order:random' });
    expect(parseSearchOrder('')).toEqual({ filters: '', order: '' });
  });
});

describe('favorite search shortcut', () => {
  it('uses the signed-in username', () => {
    expect(getFavoriteSearchTag('42', '  My Name  ', false)).toBe('ordfav:My_Name');
  });
  it('does not search without a signed-in username', () => {
    expect(getFavoriteSearchTag('', 'My_Name', false)).toBe('');
    expect(getFavoriteSearchTag('42', '', false)).toBe('');
    expect(getFavoriteSearchTag('42', 'My_Name', true)).toBe('');
  });
});

describe('NSFW request restriction', () => {
  it.each(['', 'a b', 'rating:e', 'a or b', 'source:"a b"'])('preserves %s when disabled', (tags) => {
    expect(getRequestTags(tags, false)).toBe(tags);
  });
  it('restricts an empty search', () => {
    expect(getRequestTags('  ', true)).toBe('rating:g');
  });
  it.each(['a b', 'a or b', '( a or b ) -c', 'rating:e', 'rating:g', 'source:"a b"'])('intersects the whole query %s with General', (tags) => {
    expect(getRequestTags(tags, true)).toBe('( ' + tags + ' ) rating:g');
  });
});

describe('tag details', () => {
  it('accepts one literal tag alongside sorting and rating filters', () => {
    expect(getDetailsTag(' rating:g  foo_(artist) order:score ')).toBe('foo_(artist)');
    expect(getDetailsTag(':)')).toBe(':)');
    for (const query of ['', 'sky clouds', 'order:rank', 'ordfav:user', '-sky', '~sky', 'sky*', 'rating:g']) {
      expect(getDetailsTag(query)).toBe('');
    }
  });
});
