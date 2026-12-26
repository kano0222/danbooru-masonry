import { expect, it, vi } from 'vitest';
import type { Post } from '../adapters/types';
import { DownloadScope } from './downloadScope';

const post = (id: string, fileUrl = 'https://example.test/post.jpg') => ({ id, fileUrl } as Post);

function setup() {
  const saved = new Set(['2', '3']);
  const active = new Set(['3', '4']);
  const manager = { isDownloading: vi.fn((id: string) => active.has(id)), has: vi.fn((id: string) => saved.has(id)) };
  const scope = new DownloadScope(manager);
  const posts = ['1', '2', '3', '4', '5', '1'].map(id => post(id));
  scope.reset([...posts, post('6', ''), post('7', 'blob:invalid'), post('')]);
  return { scope, posts, active, saved, manager };
}

it('counts each ID once, gives active redownloads priority and skips unavailable posts', () => {
  const { scope, posts } = setup();
  expect(scope).toMatchObject({ size: 5, downloaded: 1, running: 2, pending: 2 });
  posts.push(post('8'));
  expect(scope.candidates(posts).map(p => p.id)).toEqual(['1', '5']);
});

it('updates only the changed ID and allows a canceled or failed transfer to be selected again', () => {
  const { scope, active, manager } = setup();
  manager.isDownloading.mockClear();
  active.delete('4');
  expect(scope.refresh('4')).toBe(true);
  expect(scope.refresh('99')).toBe(false);
  expect(manager.isDownloading).toHaveBeenCalledTimes(1);
  expect(scope).toMatchObject({ running: 1, pending: 3 });
  active.delete('3');
  scope.refresh('3');
  expect(scope).toMatchObject({ downloaded: 2, running: 0, pending: 3 });
});

it('resynchronizes after a history replacement and keeps counts consistent on deselection', () => {
  const { scope, saved, active } = setup();
  active.clear();
  saved.clear();
  saved.add('1');
  scope.refresh();
  expect(scope).toMatchObject({ downloaded: 1, running: 0, pending: 4 });
  expect(scope.delete('1')).toBe(true);
  expect(scope.delete('1')).toBe(false);
  expect(scope).toMatchObject({ downloaded: 0, pending: 4 });
  scope.clear();
  expect(scope).toMatchObject({ size: 0, pending: 0 });
});

it('freezes the all-new selection before the next page arrives', () => {
  const { scope } = setup();
  const posts = [post('10'), post('11')];
  scope.reset(posts);
  const snapshot = scope.candidates(posts);
  posts.push(post('12'));
  expect(snapshot.map(p => p.id)).toEqual(['10', '11']);
  expect(scope.candidates(posts)).toEqual(snapshot);
});

it('tracks queued items separately, excludes them from pending, and gives active precedence', () => {
  const saved = new Set(['2', '3', '4']);
  const active = new Set(['3']);
  const queued = new Set(['2', '3', '5']);
  const manager = {
    isDownloading: vi.fn((id: string) => active.has(id)),
    isQueued: vi.fn((id: string) => queued.has(id)),
    has: vi.fn((id: string) => saved.has(id)),
  };
  const scope = new DownloadScope(manager);
  const posts = ['1', '2', '3', '4', '5'].map(id => post(id));
  scope.reset(posts);

  // 1: pending, 2: queued (over saved), 3: active (over queued+saved), 4: saved, 5: queued
  expect(scope).toMatchObject({ size: 5, running: 1, queued: 2, downloaded: 1, pending: 1 });
  expect(scope.candidates(posts).map(p => p.id)).toEqual(['1']);

  // Dequeue '2' -> active
  queued.delete('2');
  active.add('2');
  expect(scope.refresh('2')).toBe(true);
  expect(scope).toMatchObject({ running: 2, queued: 1, downloaded: 1, pending: 1 });

  // Remove '5' from queue -> pending
  queued.delete('5');
  expect(scope.refresh('5')).toBe(true);
  expect(scope).toMatchObject({ running: 2, queued: 0, downloaded: 1, pending: 2 });

  // Stop/finish: clear active and queued
  active.clear();
  queued.clear();
  queued.add('1');
  expect(scope.refresh()).toBe(true);
  expect(scope).toMatchObject({ running: 0, queued: 1, downloaded: 3, pending: 1 });

  expect(scope.delete('1')).toBe(true);
  expect(scope.queued).toBe(0);
  queued.delete('1');
  scope.invert(posts);
  expect(scope).toMatchObject({ size: 1, pending: 1, queued: 0 });
  scope.clear();
  expect(scope).toMatchObject({ size: 0, queued: 0, pending: 0 });
});

it('defaults queued to 0 when stub manager omits isQueued', () => {
  const { scope } = setup();
  expect(scope.queued).toBe(0);
});
