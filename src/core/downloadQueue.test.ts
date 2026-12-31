import { describe, expect, it, vi } from 'vitest';
import type { Post } from '../adapters/types';
import { ApiError } from '../utils/fetch';
import {
  checkpointQueue, checkpointSingles, clearQueue, readQueue, readSingleQueue, restorePosts, type SavedQueue,
} from './downloadQueue';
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

describe('single download recovery', () => {
  function singleFixture() {
    const data = new Map<string, string>();
    const storage = {
      getItem: (key: string) => data.get(key) ?? null,
      setItem: vi.fn((key: string, value: string) => { data.set(key, value); }),
      removeItem: (key: string) => data.delete(key),
    };
    const queue: SavedQueue = {
      mode: 'single', ids: [], active: null, total: 0, completed: 0, created: 123, includeSaved: true,
      templates: { ...DEFAULT_DOWNLOAD_FILENAME_TEMPLATES, danbooru: 'single-{postid}' },
      settings: { ...DEFAULT_UGOIRA_CONVERT_SETTINGS, format: 'gif' },
    };
    const unavailable = vi.fn();
    const checkpoint = checkpointSingles(storage, queue, unavailable);
    return { storage, queue, unavailable, checkpoint };
  }

  it('keeps concurrent single IDs in click order and removes each settled attempt', () => {
    const { storage, checkpoint, unavailable } = singleFixture();
    checkpoint.add('1');
    checkpoint.add('2');
    checkpoint.add('1');
    expect(readSingleQueue(storage)).toMatchObject({
      mode: 'single', ids: ['1', '2'], active: null, total: 2, completed: 0, created: 123,
      includeSaved: true, templates: { danbooru: 'single-{postid}' }, settings: { format: 'gif' },
    });
    expect(readQueue(storage)).toBeUndefined();
    checkpoint.finish('2');
    expect(readSingleQueue(storage)).toMatchObject({ ids: ['1'], total: 2, completed: 1 });
    checkpoint.add('3');
    expect(readSingleQueue(storage)).toMatchObject({ ids: ['1', '3'], total: 3, completed: 1 });
    checkpoint.finish('1');
    checkpoint.finish('3');
    expect(readSingleQueue(storage)).toBeUndefined();
    expect(unavailable).not.toHaveBeenCalled();
  });

  it('resumes remaining IDs with the original metadata and clears on discard', () => {
    const { storage, checkpoint } = singleFixture();
    checkpoint.add('4');
    checkpoint.add('5');
    const resumed = readSingleQueue(storage)!;
    const next = checkpointSingles(storage, resumed, vi.fn());
    expect(readSingleQueue(storage)).toMatchObject({ ids: ['4', '5'], total: 2, completed: 0, created: 123 });
    next.finish('5');
    expect(readSingleQueue(storage)).toMatchObject({ ids: ['4'], total: 2, completed: 1 });
    clearQueue(storage);
    expect(readSingleQueue(storage)).toBeUndefined();
    next.finish('4');
    expect(readSingleQueue(storage)).toBeUndefined();
  });

  it('drops the single checkpoint on storage failure without touching a batch checkpoint', () => {
    const { storage, checkpoint, unavailable } = singleFixture();
    checkpoint.add('1');
    const batch: SavedQueue = {
      ids: ['7'], active: null, total: 1, completed: 0, created: 99, includeSaved: false,
      templates: { ...DEFAULT_DOWNLOAD_FILENAME_TEMPLATES }, settings: { ...DEFAULT_UGOIRA_CONVERT_SETTINGS },
    };
    checkpointQueue(storage, batch, vi.fn());
    storage.setItem.mockImplementationOnce(() => { throw new Error('quota'); });
    checkpoint.add('2');
    expect(unavailable).toHaveBeenCalledOnce();
    expect(checkpoint.closed).toBe(true);
    expect(readSingleQueue(storage)).toBeUndefined();
    expect(readQueue(storage)).toMatchObject({ ids: ['7'], total: 1 });
    checkpoint.finish('1');
    checkpoint.finish('2');
    expect(unavailable).toHaveBeenCalledOnce();
  });
});
