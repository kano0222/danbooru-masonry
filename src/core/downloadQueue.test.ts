import { describe, expect, it, vi } from 'vitest';
import type { Post } from '../adapters/types';
import { ApiError } from '../utils/fetch';
import { checkpointQueue, readQueue, restorePosts, type SavedQueue } from './downloadQueue';
import { DEFAULT_DOWNLOAD_FILENAME_TEMPLATES } from './state';
import { DEFAULT_UGOIRA_CONVERT_SETTINGS } from './ugoira';

function fixture() {
  const data = new Map<string, string>();
  const storage = {
    getItem: (key: string) => data.get(key) ?? null,
    setItem: vi.fn((key: string, value: string) => { data.set(key, value); }),
    removeItem: (key: string) => data.delete(key),
  };
  const queue: SavedQueue = {
    ids: ['1', '2', '3', '4'], active: null, total: 4, completed: 0, created: 123,
    templates: { ...DEFAULT_DOWNLOAD_FILENAME_TEMPLATES, danbooru: 'image-{postid}' },
    settings: { ...DEFAULT_UGOIRA_CONVERT_SETTINGS, format: 'gif' }, includeSaved: true,
  };
  const unavailable = vi.fn();
  const checkpoint = checkpointQueue(storage, queue, unavailable);
  return { data, storage, unavailable, checkpoint, read: () => readQueue(storage) };
}

describe('batch queue recovery', () => {
  it('advances a compact cursor and preserves order and original options across two reloads', () => {
    const { checkpoint, read, storage } = fixture();
    checkpoint.start('1', 0);
    checkpoint.start('2', 1);
    expect(storage.setItem.mock.calls[2][1]).not.toContain('templates');
    checkpoint.remove('3');
    const resumed = read()!;
    expect(resumed).toMatchObject({
      ids: ['2', '4'], active: '2', completed: 1, total: 4, created: 123,
      templates: { danbooru: 'image-{postid}' }, settings: { format: 'gif' }, includeSaved: true,
    });
    const next = checkpointQueue(storage, resumed, vi.fn());
    next.start('4', 1);
    expect(read()).toMatchObject({ ids: ['4'], active: '4', completed: 2, total: 4 });
    next.clear();
    next.start('4', 1);
    expect(read()).toBeUndefined();
  });

  it('drops an outdated checkpoint on quota failure and only warns once', () => {
    const { checkpoint, storage, unavailable, read } = fixture();
    storage.setItem.mockImplementationOnce(() => { throw new Error('quota'); });
    checkpoint.start('1', 0);
    checkpoint.start('2', 1);
    expect(read()).toBeUndefined();
    expect(unavailable).toHaveBeenCalledOnce();
  });

  it('rejects invalid IDs and a cursor outside the original queue', () => {
    const { checkpoint, read, data } = fixture();
    checkpoint.start('8', 0);
    expect(read()).toBeUndefined();
    const key = [...data.keys()][0];
    data.set(key, JSON.stringify({ ...JSON.parse(data.get(key)!), ids: ['8', 'https://invalid.test/'] }));
    expect(read()).toBeUndefined();
  });

  it('uses loaded posts first, fetches only missing IDs and skips missing or mismatched results', async () => {
    const post = (id: string) => ({ id, fileUrl: 'https://cdn.donmai.us/' + id }) as Post;
    const getPost = vi.fn(async (id: string) => {
      if (id === '3') throw new ApiError(404, '', '', 'post');
      return post(id === '4' ? '9' : id);
    });
    const posts = await restorePosts(['1', '2', '3', '4'], [post('2')], { getPost },
      new AbortController().signal, vi.fn());
    expect(posts.map(item => item.id)).toEqual(['1', '2']);
    expect(getPost.mock.calls.map(([id]) => id)).toEqual(['1', '3', '4']);
  });

  it('stops reading posts when the user cancels preparation', async () => {
    const controller = new AbortController();
    const getPost = vi.fn(async () => { controller.abort(); return null; });
    await expect(restorePosts(['1', '2'], [], { getPost }, controller.signal, vi.fn()))
      .rejects.toMatchObject({ name: 'AbortError' });
    expect(getPost).toHaveBeenCalledOnce();
  });
});
