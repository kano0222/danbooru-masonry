import type { Post } from '../adapters/types';
import type { DownloadManager } from './downloads';
import { isHttpUrl } from '../utils/url';

export function canSelectDownload(post: Post) {
  return !!post.id && isHttpUrl(post.fileUrl || post.viewerUrl);
}

type Status = 'active' | 'queued' | 'saved' | 'pending';

/** 只索引当前范围内的 ID。下载进度不改变分类，历史全量替换时才重算。 */
export class DownloadScope {
  private entries = new Map<string, Status>();
  private active = 0;
  private waiting = 0;
  private saved = 0;
  private completeSource?: Post[];

  constructor(private readonly manager: Pick<DownloadManager, 'isDownloading' | 'has'> & Partial<Pick<DownloadManager, 'isQueued'>>) {}

  get size() { return this.entries.size; }
  get running() { return this.active; }
  get queued() { return this.waiting; }
  get downloaded() { return this.saved; }
  get pending() { return this.size - this.active - this.waiting - this.saved; }
  has(id: string) { return this.entries.has(id); }

  private status(id: string): Status {
    return this.manager.isDownloading(id)
      ? 'active'
      : this.manager.isQueued?.(id)
      ? 'queued'
      : this.manager.has(id)
      ? 'saved'
      : 'pending';
  }

  add(id: string) {
    const status = this.status(id);
    const previous = this.entries.get(id);
    if (previous === status) return false;
    if (previous === 'active') this.active--;
    if (previous === 'queued') this.waiting--;
    if (previous === 'saved') this.saved--;
    this.entries.set(id, status);
    if (status === 'active') this.active++;
    if (status === 'queued') this.waiting++;
    if (status === 'saved') this.saved++;
    return true;
  }

  delete(id: string) {
    const status = this.entries.get(id);
    if (status) this.completeSource = undefined;
    if (status === 'active') this.active--;
    if (status === 'queued') this.waiting--;
    if (status === 'saved') this.saved--;
    return this.entries.delete(id);
  }

  clear() {
    this.completeSource = undefined;
    this.entries.clear();
    this.active = this.waiting = this.saved = 0;
  }

  refresh(id?: string) {
    if (id !== undefined) return this.has(id) && this.add(id);
    let changed = false;
    for (const key of this.entries.keys()) if (this.add(key)) changed = true;
    return changed;
  }

  reset(posts: Post[]) {
    this.clear();
    for (const post of posts) if (canSelectDownload(post)) this.add(post.id);
    // 全选时若每项均有效且 ID 唯一，提交同一列表无需再次逐项去重。
    if (this.size === posts.length) this.completeSource = posts;
  }

  invert(posts: Post[]) {
    // 按原 ID 集合取补集，避免为长列表再保留一份筛选后的帖子数组。
    const previous = this.entries;
    this.entries = new Map();
    this.completeSource = undefined;
    this.active = this.waiting = this.saved = 0;
    for (const post of posts) {
      if (!previous.has(post.id) && canSelectDownload(post)) this.add(post.id);
    }
  }

  setRange(posts: Post[], from: number, to: number, selected: boolean) {
    const end = Math.max(from, to);
    for (let index = Math.min(from, to); index <= end; index++) {
      const post = posts[index];
      if (!canSelectDownload(post)) continue;
      if (selected) {
        if (!this.entries.has(post.id)) this.add(post.id);
      } else this.delete(post.id);
    }
  }

  // 保持瀑布流顺序，重复 ID 只入队一次。只对本次确认范围内的帖子进行筛选。
  candidates(posts: Post[], includeSaved = false) {
    if (this.completeSource === posts && this.pending === posts.length) return posts.slice();
    const seen = new Set<string>();
    return posts.filter(post => {
      const status = this.entries.get(post.id);
      if ((status !== 'pending' && !(includeSaved && status === 'saved')) || seen.has(post.id) || !canSelectDownload(post)) return false;
      seen.add(post.id);
      return true;
    });
  }
}
