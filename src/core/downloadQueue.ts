import type { BooruAdapter, Post } from '../adapters/types';
import { DOWNLOAD_FILENAME_TEMPLATE_OPTIONS, type DownloadFilenameTemplates } from './state';
import { parseUgoiraConvertSettings, type UgoiraConvertSettings } from './ugoira';
import { ApiError } from '../utils/fetch';

type QueueStorage = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;

const KEY = 'danbooru-masonry.queue.v1';
const CURSOR = KEY + '.cursor';

export interface SavedQueue {
  ids: string[];
  active: string | null;
  created: number;
  total: number;
  completed: number;
  includeSaved: boolean;
  templates: DownloadFilenameTemplates;
  settings: UgoiraConvertSettings;
}

interface Cursor {
  active: string;
  completed: number;
}

export interface QueueCheckpoint {
  start(id: string, completed: number): void;
  remove(id: string): void;
  clear(): void;
}

// 只从当前站点恢复帖子 ID。页面也能修改 sessionStorage，不能从中读取下载地址。
export function readQueue(storage: QueueStorage): SavedQueue | undefined {
  const raw = storage.getItem(KEY);
  if (!raw) return;
  const data: SavedQueue = JSON.parse(raw);
  if (!data || !Array.isArray(data.ids) || !data.ids.length ||
      !data.ids.every(id => typeof id === 'string' && /^[1-9]\d*$/.test(id)) ||
      new Set(data.ids).size !== data.ids.length ||
      !Number.isSafeInteger(data.created) || data.created <= 0 ||
      !Number.isSafeInteger(data.total) || data.total < data.ids.length ||
      typeof data.includeSaved !== 'boolean' ||
      !DOWNLOAD_FILENAME_TEMPLATE_OPTIONS.every(({ key }) => typeof data.templates?.[key] === 'string')) return;
  const cursor: Cursor | null = JSON.parse(storage.getItem(CURSOR) ?? 'null');
  if (cursor !== null && (typeof cursor?.active !== 'string' || !Number.isSafeInteger(cursor.completed))) return;
  const active = cursor?.active ?? null;
  const index = active === null ? 0 : data.ids.indexOf(active);
  const completed = cursor?.completed ?? data.completed;
  if (index < 0 || !Number.isSafeInteger(completed) || completed < 0 ||
      completed + data.ids.length - index > data.total) return;
  return {
    ids: data.ids.slice(index), active, completed, total: data.total, created: data.created,
    includeSaved: data.includeSaved, templates: data.templates, settings: parseUgoiraConvertSettings(data.settings),
  };
}

export function clearQueue(storage: QueueStorage) {
  storage.removeItem(KEY);
  storage.removeItem(CURSOR);
}

// 正常推进只写一个小游标。批量入队和手动移除等待项时才重写列表。
export function checkpointQueue(storage: QueueStorage, queue: SavedQueue, unavailable: () => void): QueueCheckpoint {
  let closed = false;
  const write = (action: () => void) => {
    if (closed) return;
    try { action(); } catch {
      closed = true;
      try { clearQueue(storage); } catch { /* 浏览器可能禁用了会话存储。 */ }
      unavailable();
    }
  };
  const save = () => storage.setItem(KEY, JSON.stringify(queue));
  write(() => {
    storage.removeItem(CURSOR);
    save();
  });
  return {
    start(id, completed) {
      write(() => storage.setItem(CURSOR, JSON.stringify({ active: id, completed: queue.completed + completed })));
    },
    remove(id) {
      write(() => {
        queue.ids = queue.ids.filter(item => item !== id);
        save();
      });
    },
    clear() {
      write(() => clearQueue(storage));
      closed = true;
    },
  };
}

export function pendingQueue(): SavedQueue | undefined {
  try {
    // 新窗口可复制 opener 的会话存储。只接管此标签页刷新留下的队列。
    const navigation = performance.getEntriesByType('navigation')[0] as PerformanceNavigationTiming | undefined;
    if (navigation && navigation.type !== 'reload') {
      clearQueue(sessionStorage);
      return;
    }
    return readQueue(sessionStorage);
  } catch { return; }
}

// 已加载的帖子可直接复用。其余逐个按原顺序取回，临时网络错误交给用户重试。
export async function restorePosts(
  ids: string[], posts: Post[], adapter: Pick<BooruAdapter, 'getPost'>, signal: AbortSignal,
  progress: (current: number) => void,
): Promise<Post[]> {
  const loaded = new Map(posts.map(post => [post.id, post]));
  const result: Post[] = [];
  for (const [index, id] of ids.entries()) {
    signal.throwIfAborted();
    let post = loaded.get(id);
    if (!post?.fileUrl) {
      if (!adapter.getPost) throw new Error('无法恢复队列，请重试。');
      progress(index + 1);
      try {
        post = await adapter.getPost(id, signal) ?? undefined;
      } catch (error) {
        if (!(error instanceof ApiError && error.status === 404)) throw error;
      }
    }
    if (post?.id === id && (post.fileUrl || (post.isUgoira && post.playbackUrl))) result.push(post);
  }
  signal.throwIfAborted();
  return result;
}
