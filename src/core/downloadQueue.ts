import type { BooruAdapter, Post } from '../adapters/types';
import { DOWNLOAD_FILENAME_TEMPLATE_OPTIONS, type DownloadFilenameTemplates } from './state';
import { parseUgoiraConvertSettings, type UgoiraConvertSettings } from './ugoira';
import { ApiError } from '../utils/fetch';

export type QueueStorage = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;

const KEY = 'danbooru-masonry.queue.v1';
const SINGLE_KEY = KEY + '.single';
const CURSOR = KEY + '.cursor';

export type SavedQueueMode = 'batch' | 'single';

export interface SavedDownloadBaseline {
  downloadedAt: number;
  filename: string;
}

// 优先与任务开始时的记录快照比较，避免旧成功记录因时间戳偏斜被当成这次的新成功。
export function savedDuringTask(queue: SavedQueue, record: SavedDownloadBaseline & { id: string }): boolean {
  if (queue.known && Object.hasOwn(queue.known, record.id)) {
    const baseline = queue.known[record.id];
    if (!baseline) return true;
    return record.downloadedAt !== baseline.downloadedAt || record.filename !== baseline.filename;
  }
  return record.downloadedAt > queue.created;
}

export interface SavedQueue {
  mode?: SavedQueueMode;
  /** 单张恢复记录的唯一标识；每次手动下载各占一条记录。 */
  token?: string;
  /** 任务开始时该 ID 已有的下载记录快照；null 表示开始时没有记录。 */
  known?: Record<string, SavedDownloadBaseline | null>;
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

export interface SingleQueueCheckpoint {
  readonly closed: boolean;
  refresh(): void;
  add(id: string): void;
  finish(id: string): void;
  clear(): void;
}

function validKnownRecords(known: unknown): boolean {
  if (known === undefined) return true;
  if (!known || typeof known !== 'object' || Array.isArray(known)) return false;
  return Object.entries(known).every(([id, baseline]) => /^[1-9]\d*$/.test(id) && (baseline === null || (
    !!baseline && typeof baseline === 'object' &&
    Number.isSafeInteger((baseline as SavedDownloadBaseline).downloadedAt) &&
    (baseline as SavedDownloadBaseline).downloadedAt >= 0 &&
    typeof (baseline as SavedDownloadBaseline).filename === 'string')));
}

function validSavedQueue(data: SavedQueue): boolean {
  return !!data && (data.mode === undefined || data.mode === 'batch' || data.mode === 'single') &&
    (data.token === undefined || (typeof data.token === 'string' && /^[\w.-]{1,64}$/.test(data.token))) &&
    validKnownRecords(data.known) &&
    Array.isArray(data.ids) && data.ids.length > 0 &&
    data.ids.every(id => typeof id === 'string' && /^[1-9]\d*$/.test(id)) &&
    new Set(data.ids).size === data.ids.length &&
    Number.isSafeInteger(data.created) && data.created > 0 &&
    Number.isSafeInteger(data.total) && data.total >= data.ids.length &&
    typeof data.includeSaved === 'boolean' &&
    DOWNLOAD_FILENAME_TEMPLATE_OPTIONS.every(({ key }) => typeof data.templates?.[key] === 'string');
}

// 只从当前站点恢复帖子 ID。页面也能修改 sessionStorage，不能从中读取下载地址。
export function readQueue(storage: QueueStorage): SavedQueue | undefined {
  const raw = storage.getItem(KEY);
  if (!raw) return;
  const data: SavedQueue = JSON.parse(raw);
  if (!validSavedQueue(data) || data.mode === 'single') return;
  const cursor: Cursor | null = JSON.parse(storage.getItem(CURSOR) ?? 'null');
  if (cursor !== null && (typeof cursor?.active !== 'string' || !Number.isSafeInteger(cursor.completed))) return;
  const active = cursor?.active ?? null;
  const index = active === null ? 0 : data.ids.indexOf(active);
  const completed = cursor?.completed ?? data.completed;
  if (index < 0 || !Number.isSafeInteger(completed) || completed < 0 ||
      completed + data.ids.length - index > data.total) return;
  return {
    ...data, mode: 'batch', ids: data.ids.slice(index), active, completed, total: data.total, created: data.created,
    includeSaved: data.includeSaved, templates: data.templates, settings: parseUgoiraConvertSettings(data.settings),
  };
}

function validSingleQueue(data: SavedQueue): boolean {
  return validSavedQueue(data) && data.mode === 'single' && data.active === null &&
    Number.isSafeInteger(data.completed) && data.completed >= 0 &&
    data.completed + data.ids.length === data.total;
}

function normalizeSingleQueue(data: SavedQueue): SavedQueue {
  return {
    ...data, mode: 'single', token: data.token ?? `legacy-${data.created}-${data.ids[0]}`,
    ids: [...data.ids], active: null, total: data.total, created: data.created,
    completed: data.completed, includeSaved: data.includeSaved, templates: { ...data.templates },
    settings: parseUgoiraConvertSettings(data.settings),
  };
}

// 每条记录对应一次手动下载（或刷新前的一个批量恢复项），各自保留开始时间、模板和动图设置。
// 读取时兼容 054be55 写入的单对象旧格式。
export function readSingleQueues(storage: QueueStorage): SavedQueue[] {
  const raw = storage.getItem(SINGLE_KEY);
  if (!raw) return [];
  let parsed: unknown;
  try { parsed = JSON.parse(raw); } catch { return []; }
  const items = Array.isArray(parsed) ? parsed : [parsed];
  const tokens = new Set<string>();
  const queues: SavedQueue[] = [];
  for (const item of items) {
    const data = item as SavedQueue;
    if (!validSingleQueue(data)) continue;
    const queue = normalizeSingleQueue(data);
    if (tokens.has(queue.token!)) continue;
    tokens.add(queue.token!);
    queues.push(queue);
  }
  return queues;
}

function writeSingleQueues(storage: QueueStorage, queues: SavedQueue[]) {
  if (queues.length) storage.setItem(SINGLE_KEY, JSON.stringify(queues));
  else storage.removeItem(SINGLE_KEY);
}

function clearBatchQueue(storage: QueueStorage) {
  storage.removeItem(KEY);
  storage.removeItem(CURSOR);
}

export function clearQueue(storage: QueueStorage) {
  clearBatchQueue(storage);
  storage.removeItem(SINGLE_KEY);
}

// 只丢弃指定的待恢复项；当前页面新开始、尚未结束的下载记录继续保留。
export function discardQueues(storage: QueueStorage, queues: SavedQueue[]) {
  if (queues.some(queue => queue.mode !== 'single')) clearBatchQueue(storage);
  const tokens = new Set(queues.flatMap(queue => queue.mode === 'single' && queue.token ? [queue.token] : []));
  if (!tokens.size) return;
  writeSingleQueues(storage, readSingleQueues(storage).filter(queue => !tokens.has(queue.token!)));
}

// 正常推进只写一个小游标。批量入队和手动移除等待项时才重写列表。
export function checkpointQueue(storage: QueueStorage, queue: SavedQueue, unavailable: () => void): QueueCheckpoint {
  let closed = false;
  const write = (action: () => void) => {
    if (closed) return;
    try { action(); } catch {
      closed = true;
      try { clearBatchQueue(storage); } catch { /* 浏览器可能禁用了会话存储。 */ }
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
      write(() => clearBatchQueue(storage));
      closed = true;
    },
  };
}

let singleTokenSeq = 0;
function nextSingleToken(created: number): string {
  singleTokenSeq += 1;
  return `s-${created.toString(36)}-${singleTokenSeq.toString(36)}`;
}

// 单张下载可并发，按点击顺序记录尚未结束的 ID；每条任务独立保存，完成或取消时只移除自己。
export function checkpointSingles(
  storage: QueueStorage, queue: SavedQueue, unavailable: () => void,
): SingleQueueCheckpoint {
  let closed = false;
  let fresh = !queue.token;
  let token = queue.token ?? nextSingleToken(queue.created);
  queue.token = token;
  const removeSelf = () => writeSingleQueues(storage, readSingleQueues(storage).filter(item => item.token !== token));
  const persist = () => {
    const queues = readSingleQueues(storage);
    if (fresh) {
      while (queues.some(item => item.token === token)) token = nextSingleToken(queue.created);
      queue.token = token;
      fresh = false;
    }
    const index = queues.findIndex(item => item.token === token);
    if (queue.ids.length) {
      if (index >= 0) queues[index] = queue;
      else queues.push(queue);
    } else if (index >= 0) queues.splice(index, 1);
    writeSingleQueues(storage, queues);
  };
  const write = (action: () => void) => {
    if (closed) return;
    try { action(); } catch {
      closed = true;
      try { if (!fresh) removeSelf(); } catch { /* 浏览器可能禁用了会话存储。 */ }
      unavailable();
    }
  };
  if (queue.ids.length) write(persist);
  return {
    get closed() { return closed; },
    refresh() { write(persist); },
    add(id) {
      if (closed || !id || queue.ids.includes(id)) return;
      queue.mode = 'single';
      queue.active = null;
      queue.ids.push(id);
      queue.total += 1;
      queue.completed = queue.total - queue.ids.length;
      write(persist);
    },
    finish(id) {
      const index = queue.ids.indexOf(id);
      if (index < 0) return;
      queue.ids.splice(index, 1);
      queue.completed = queue.total - queue.ids.length;
      if (closed) return;
      write(persist);
      if (!queue.ids.length) closed = true;
    },
    clear() {
      if (closed) return;
      write(removeSelf);
      closed = true;
    },
  };
}

export function pendingQueues(): SavedQueue[] {
  try {
    // 新窗口可复制 opener 的会话存储。只接管此标签页刷新留下的队列。
    const navigation = performance.getEntriesByType('navigation')[0] as PerformanceNavigationTiming | undefined;
    if (navigation && navigation.type !== 'reload') {
      clearQueue(sessionStorage);
      return [];
    }
  } catch { return []; }
  // 单张和批量记录分别解析，一份 JSON 损坏时另一份仍可提示恢复。
  const queues: SavedQueue[] = [];
  try { queues.push(...readSingleQueues(sessionStorage)); } catch { /* 会话存储不可用或单张记录读取失败。 */ }
  try {
    const batch = readQueue(sessionStorage);
    if (batch) queues.push(batch);
  } catch { /* 批量记录损坏或读取失败。 */ }
  return queues;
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
