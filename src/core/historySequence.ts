import type { Post } from '../adapters/types';
import type { AppState } from './state';
import { ApiError } from '../utils/fetch';

// 顺序由记录面板的只读快照决定。已显示的位置与连续按键请求的位置分开维护。
export class HistorySequence {
  private cache = new Map<string, Post>();
  private pending?: AbortController;
  private requested: number;
  private readonly unavailable = new Set<number>();

  constructor(
    private records: readonly { id: string }[],
    public index: number,
    public post: Post,
  ) {
    if (records[index]?.id !== post.id) throw new RangeError('Invalid history preview index');
    this.requested = index;
    this.cache.set(post.id, post);
  }

  get length() { return this.records.length; }
  get loading() { return !!this.pending; }

  nearby(state: AppState, index: number) {
    const id = this.records[index]?.id;
    return id ? this.cache.get(id) ?? state.posts.find(item => item.id === id) : undefined;
  }

  private nextIndex(direction: 1 | -1) {
    let index = this.requested + direction;
    while (this.unavailable.has(index)) index += direction;
    return index;
  }

  adjacent(state: AppState, direction: 1 | -1) {
    return this.nearby(state, this.nextIndex(direction));
  }

  canMove(direction: 1 | -1) {
    return !!this.records[this.nextIndex(direction)];
  }

  stop() {
    this.pending?.abort();
    this.pending = undefined;
    this.cache.clear();
    this.unavailable.clear();
    this.records = [];
  }

  async move(state: AppState, direction: 1 | -1): Promise<Post | 'missing' | null> {
    const target = this.nextIndex(direction);
    if (!this.records[target]) return null;
    this.pending?.abort();
    this.pending = undefined;
    this.requested = target;
    if (target === this.index) return null;
    const id = this.records[target].id;
    let post: Post | null | undefined = this.nearby(state, target);
    if (!post) {
      const request = new AbortController();
      this.pending = request;
      try {
        post = await state.adapter.getPost?.(id, request.signal);
      } catch (error) {
        if (request.signal.aborted) return null;
        this.requested = this.index;
        if (error instanceof ApiError && [403, 404, 410].includes(error.status)) this.unavailable.add(target);
        throw error;
      } finally {
        if (this.pending === request) this.pending = undefined;
      }
      if (request.signal.aborted) return null;
    }
    if (!post?.available || post.id !== id) {
      this.requested = this.index;
      this.unavailable.add(target);
      return 'missing';
    }
    this.index = target;
    this.post = post;
    this.cache.delete(id);
    this.cache.set(id, post);
    if (this.cache.size > 5) this.cache.delete(this.cache.keys().next().value!);
    return post;
  }
}
