import { expect, it, vi } from 'vitest';
import type { Post } from '../adapters/types';
import { ApiError } from '../utils/fetch';
import { HistorySequence } from './historySequence';
import type { AppState } from './state';

const post = (id: string) => ({ id, available: true } as Post);

function setup() {
  const getPost = vi.fn(async (id: string, signal?: AbortSignal): Promise<Post | null> =>
    signal?.aborted ? null : post(id));
  const state = { posts: [], adapter: { getPost } } as unknown as AppState;
  const records = Array.from({ length: 8 }, (_, i) => ({ id: String(i + 1) }));
  return { state, getPost, sequence: new HistorySequence(records, 0, post('1')) };
}

it('respects boundaries and keeps only five recently visited posts', async () => {
  const { state, getPost, sequence } = setup();
  expect(await sequence.move(state, -1)).toBeNull();
  for (let i = 0; i < 7; i++) await sequence.move(state, 1);
  expect(sequence.canMove(1)).toBe(false);
  for (let i = 0; i < 4; i++) await sequence.move(state, -1);
  expect(getPost).toHaveBeenCalledTimes(7);
  expect((await sequence.move(state, -1))).toEqual(post('3'));
  expect(getPost).toHaveBeenCalledTimes(8);
});

it('coalesces navigation and ignores late replies even when the adapter ignores abort', async () => {
  const { state, getPost, sequence } = setup();
  let finish!: (post: Post) => void;
  getPost.mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }));
  const slow = sequence.move(state, 1);
  expect(await sequence.move(state, 1)).toEqual(post('3'));
  expect(getPost.mock.calls[0][1]?.aborted).toBe(true);
  finish(post('2'));
  expect(await slow).toBeNull();
  expect(sequence.post.id).toBe('3');
});

it('cancels on reversal and stops on history clear or viewer close', async () => {
  const { state, sequence } = setup();
  const pending = sequence.move(state, 1);
  await sequence.move(state, -1);
  expect(await pending).toBeNull();
  expect(sequence.index).toBe(0);
  const next = sequence.move(state, 1);
  sequence.stop();
  expect(await next).toBeNull();
  expect(sequence.canMove(1)).toBe(false);
  expect(sequence.post.id).toBe('1');
});

it('keeps the last displayed post on failure and skips inaccessible items only on another action', async () => {
  const { state, sequence, getPost } = setup();
  getPost.mockResolvedValueOnce(null).mockRejectedValueOnce(new ApiError(404, '', '', 'post'));
  expect(await sequence.move(state, 1)).toBe('missing');
  expect(getPost).toHaveBeenCalledOnce();
  await expect(sequence.move(state, 1)).rejects.toThrow();
  expect(sequence.post.id).toBe('1');
  state.posts.push(post('4'));
  expect(await sequence.move(state, 1)).toEqual(post('4'));
  expect(getPost).toHaveBeenCalledTimes(2);
});

it('rejects positions that do not identify the displayed post', () => {
  expect(() => new HistorySequence([post('1')], -1, post('1'))).toThrow(RangeError);
  expect(() => new HistorySequence([post('1')], 0, post('2'))).toThrow(RangeError);
});

it.each([1, -1] as const)('stops at an unavailable boundary in direction %i', async direction => {
  const { state, getPost } = setup();
  const sequence = new HistorySequence([post('1'), post('2'), post('3')], direction === 1 ? 0 : 2,
    post(direction === 1 ? '1' : '3'));
  getPost.mockResolvedValueOnce(null).mockRejectedValueOnce(new ApiError(410, '', '', 'post'));
  expect(await sequence.move(state, direction)).toBe('missing');
  await expect(sequence.move(state, direction)).rejects.toThrow();
  expect(sequence.canMove(direction)).toBe(false);
  expect(await sequence.move(state, direction)).toBeNull();
  expect(getPost).toHaveBeenCalledTimes(2);
});

it('skips a known unavailable post in either direction without repeating the request', async () => {
  const { state, sequence, getPost } = setup();
  getPost.mockRejectedValueOnce(new ApiError(403, '', '', 'post'));
  await expect(sequence.move(state, 1)).rejects.toThrow();
  expect(await sequence.move(state, 1)).toEqual(post('3'));
  expect(await sequence.move(state, -1)).toEqual(post('1'));
  expect(getPost).toHaveBeenCalledTimes(2);
});

it.each([new TypeError('offline'), new ApiError(429, '', 'limited', 'post')])('retries a transient error instead of skipping the post', async error => {
  const { state, sequence, getPost } = setup();
  getPost.mockRejectedValueOnce(error);
  await expect(sequence.move(state, 1)).rejects.toBe(error);
  expect(await sequence.move(state, 1)).toEqual(post('2'));
});
