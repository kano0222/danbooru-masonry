import { SharedHistoryStore, sharedHistoryHost } from './sharedHistory';
import { ArchiveLimitError, archiveName, DownloadArchive, DIRECTORY_ZIP_LIMIT } from './downloadArchive';
import {
  checkpointSingles, savedDuringTask, type QueueCheckpoint, type QueueStorage, type SavedQueue, type SingleQueueCheckpoint,
} from './downloadQueue';
import type { DownloadFilenameTemplates } from './state';
import type { Post } from '../adapters/types';
import { DownloadTracker, transferProgress, type DownloadProgress, type ReportProgress } from './downloadProgress';
import { isHttpUrl } from '../utils/url';
import { waitWithSignal } from '../utils/abort';
import { DEFAULT_UGOIRA_CONVERT_SETTINGS, withUgoiraOutputExtension, type UgoiraConvertSettings } from './ugoira';
import { convertUgoiraZip, type UgoiraConvertTask } from './ugoiraConvert';

// Tampermonkey 的 showDirectoryPicker 通常挂在 unsafeWindow 上，而不是沙箱 window。
declare const unsafeWindow: { showDirectoryPicker?: ShowDirectoryPicker } | undefined;

/**
 * 一条下载历史记录。只在文件成功落盘（GM_download onload 或 FSA 写入 close 成功）后写入。
 */
export interface DownloadRecord {
  archive?: string;
  id: string;
  filename: string;
  url: string;
  downloadedAt: number;
  source: string;
}

/**
 * 一条下载失败记录。同一帖子只保留最近一次失败，成功或已在历史中后移除。
 */
export interface DownloadFailure {
  id: string;
  post: Post;
  filename: string;
  message: string;
  failedAt: number;
  retrySaved?: boolean;
  retryCanceled?: boolean;
}

/** 批量下载进度。`running` 表示队列是否仍在执行。 */
export interface BatchProgress {
  running: boolean;
  total: number;
  completed: number;
  skipped: number;
  failed: number;
  ignored: number;
  canceled: number;
  stopping: boolean;
}

export interface DownloadBatchItem {
  post: Post;
  filename: string | (() => string);
}

/** 手动单张下载的刷新恢复信息；`previous` 用于续接刷新前尚未完成的记录。 */
export interface SingleRecoveryOptions {
  templates: DownloadFilenameTemplates;
  settings?: UgoiraConvertSettings;
  previous?: SavedQueue;
  unavailable?: () => void;
}

interface HistorySnapshot {
  records: DownloadRecord[];
  version: number;
}

/**
 * 历史持久化抽象。受支持的 HTTPS 域名使用脚本存储，本地实例使用 IndexedDB；测试注入内存实现，避免新增依赖。
 */
export interface DownloadHistoryStore {
  generation?(): string;
  hasChanges?(): boolean;
  load(): Promise<DownloadRecord[] | HistorySnapshot>;
  getVersion?(): Promise<number>;
  get?(id: string): Promise<DownloadRecord | null>;
  add(record: DownloadRecord): Promise<void | number>;
  subscribeHistory?(refresh: (id: string) => void): void;
  replaceAll?(records: DownloadRecord[]): Promise<void | number>;
  /** 导入只补缺失项。ZIP 成功后更新包内帖子，共享存储可能分批提交。 */
  merge?(records: DownloadRecord[], overwrite?: boolean): Promise<void | (HistorySnapshot & { added: number })>;
  clear(): Promise<void | number>;
  loadDirectoryHandle(): Promise<FsaDirectoryHandle | null>;
  saveDirectoryHandle(handle: FsaDirectoryHandle | null): Promise<void>;
}

/** File System Access API 的最小结构类型，避免改动 global.d.ts。 */
export interface FsaWritableStream {
  write(data: unknown): Promise<void>;
  close(): Promise<void>;
  abort(): Promise<void>;
}

export interface FsaFileHandle {
  readonly kind?: string;
  readonly name: string;
  getFile?(): Promise<{ size: number; lastModified?: number }>;
  createWritable(options?: { mode: 'exclusive' }): Promise<FsaWritableStream>;
}

export interface FsaDirectoryHandle {
  readonly kind?: string;
  readonly name: string;
  getFileHandle(name: string, options?: { create?: boolean }): Promise<FsaFileHandle>;
  queryPermission?(descriptor: { mode: 'read' | 'readwrite' }): Promise<string>;
  requestPermission?(descriptor: { mode: 'read' | 'readwrite' }): Promise<string>;
}

/** GM_xmlhttpRequest 的最小结构类型（需要在响应里拿到 blob）。 */
interface GmXmlHttpResponse {
  status: number;
  response?: unknown;
}

interface GmXmlHttpRequestDetails {
  method: 'GET';
  url: string;
  anonymous?: boolean;
  headers?: Record<string, string>;
  responseType?: string;
  onprogress?: (event: unknown) => void;
  onload?: (response: GmXmlHttpResponse) => void;
  onerror?: (error?: unknown) => void;
  ontimeout?: () => void;
  onabort?: () => void;
}

type GmXmlHttpRequestFn = (details: GmXmlHttpRequestDetails) => unknown;

interface GmDownloadDetails {
  url: string;
  name?: string;
  saveAs?: boolean;
  onprogress?: (event: unknown) => void;
  onload?: () => void;
  onerror?: (error?: unknown) => void;
  ontimeout?: () => void;
  onabort?: () => void;
}

type GmDownloadFn = (details: GmDownloadDetails) => unknown;

type ShowDirectoryPicker = (options?: {
  mode?: 'read' | 'readwrite';
  id?: string;
}) => Promise<FsaDirectoryHandle>;

interface BroadcastChannelLike {
  onmessage: ((event: unknown) => void) | null;
  postMessage(message: unknown): void;
  close(): void;
}

type BroadcastChannelFactory = (name: string) => BroadcastChannelLike;

export interface DownloadManagerOptions {
  store?: DownloadHistoryStore;
  gmDownload?: GmDownloadFn;
  gmXmlHttpRequest?: GmXmlHttpRequestFn;
  showDirectoryPicker?: ShowDirectoryPicker;
  /** 传 null 可在测试中禁用跨标签同步。 */
  broadcastChannel?: BroadcastChannelFactory | null;
  now?: () => number;
  /** 自定义会话存储；默认使用当前标签页的 sessionStorage，传 null 可禁用队列暂存。 */
  queueStorage?: QueueStorage | null;
  /** 自定义 ugoira 转换实现；默认使用内置转换器。 */
  convertUgoira?: (task: UgoiraConvertTask) => Promise<Blob>;
}

const DOWNLOAD_TIMEOUT_MS = 120000;
const HISTORY_TIMEOUT_MS = 10000;
const TIMEOUT_MESSAGE = '下载超时，请稍后重试。';
const RESTORE_TIMEOUT = '读取下载记录或保存位置超时，请重试。';
class DownloadTimeoutError extends Error {}
class HistoryReadError extends Error {}

// 即使脚本管理器丢失回调，也要让队列继续。先判定超时，再取消底层请求。
function withTimeout<T>(
  task: Promise<T>,
  ms = DOWNLOAD_TIMEOUT_MS,
  message = TIMEOUT_MESSAGE,
  abort?: () => void,
): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => {
      reject(new DownloadTimeoutError(message));
      try { abort?.(); } catch { /* 部分管理器不支持中止已结束的请求。 */ }
    }, ms);
    task.then(resolve, reject).finally(() => clearTimeout(timer));
  });
}

// 下载请求按“无进度时长”判定超时：每次进度回调都会重置计时器，持续有进展就不会被中断。
function runGmRequest<T>(
  start: (resolve: (value: T) => void, reject: (error: Error) => void, touch: () => boolean, stop: (error: Error) => void) => unknown,
  signal?: AbortSignal,
): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    let handle: unknown;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let settled = false;
    let pendingAbort = false;
    const abortRequest = () => {
      pendingAbort = true;
      try {
        (handle as { abort?: () => void } | undefined)?.abort?.();
      } catch {
        // 部分管理器不支持中止已结束的请求。
      }
    };
    const finish = (callback: () => void) => {
      if (settled) return;
      settled = true;
      if (timer !== undefined) clearTimeout(timer);
      signal?.removeEventListener('abort', onAbort);
      callback();
    };
    const onAbort = () => {
      finish(() => reject(abortError(signal)));
      abortRequest();
    };
    const touch = () => {
      if (settled) return false;
      if (timer !== undefined) clearTimeout(timer);
      timer = setTimeout(() => {
        timer = undefined;
        finish(() => reject(new DownloadTimeoutError(TIMEOUT_MESSAGE)));
        abortRequest();
      }, DOWNLOAD_TIMEOUT_MS);
      return true;
    };
    if (signal?.aborted) {
      reject(abortError(signal));
      return;
    }
    signal?.addEventListener('abort', onAbort, { once: true });
    touch();
    try {
      handle = start(
        (value) => finish(() => resolve(value)),
        (error) => finish(() => reject(error)),
        touch,
        error => finish(() => { reject(error); abortRequest(); }),
      );
      // Some GM implementations report progress before returning the handle.
      if (pendingAbort) abortRequest();
    } catch (error) {
      finish(() => reject(error instanceof Error ? error : new Error(String(error))));
    }
  });
}

function abortError(signal?: AbortSignal): Error {
  const reason: unknown = signal?.reason;
  return isCanceledError(reason) ? (reason as Error) : createCanceledError();
}

export const DIRECTORY_RESTORE_ERROR = '无法恢复下载文件夹。请重新选择文件夹或使用浏览器下载目录。';
export class DirectoryAccessError extends Error {}

type DownloadChange =
  | { directoryPermission: 'granted' | 'denied' | 'unknown' }
  | { postId: string; history?: boolean; record?: DownloadRecord; progressOnly?: boolean; queue?: true }
  | { history: true }
  | { queue: true; archiveButtons?: boolean }
  | undefined;
const HISTORY_CHANNEL = 'danbooru-masonry.downloads';
const DB_NAME = 'danbooru-masonry';
const DB_VERSION = 1;
const RECORDS_STORE = 'downloads';
const META_STORE = 'meta';
const DIRECTORY_KEY = 'directory';
const HISTORY_VERSION_KEY = 'historyVersion';
const IDB_UNAVAILABLE = '当前浏览器无法使用 IndexedDB，下载历史将无法保存。';

/** IndexedDB 实现：历史与目录句柄同库不同表，单条事务写入。 */
class IndexedDbDownloadStore implements DownloadHistoryStore {
  private dbPromise: Promise<IDBDatabase> | null = null;

  private open(): Promise<IDBDatabase> {
    if (this.dbPromise) return this.dbPromise;
    const promise = new Promise<IDBDatabase>((resolve, reject) => {
      const factory: IDBFactory | undefined =
        typeof indexedDB !== 'undefined' ? indexedDB : undefined;
      if (!factory) {
        reject(new Error(IDB_UNAVAILABLE));
        return;
      }
      let request: IDBOpenDBRequest;
      try {
        request = factory.open(DB_NAME, DB_VERSION);
      } catch (error) {
        reject(new Error(`${IDB_UNAVAILABLE}（${errorMessage(error)}）`));
        return;
      }
      request.onupgradeneeded = () => {
        const db = request.result;
        if (!db.objectStoreNames.contains(RECORDS_STORE)) {
          db.createObjectStore(RECORDS_STORE, { keyPath: 'id' });
        }
        if (!db.objectStoreNames.contains(META_STORE)) {
          db.createObjectStore(META_STORE);
        }
      };
      request.onsuccess = () => resolve(request.result);
      request.onerror = () =>
        reject(new Error(`${IDB_UNAVAILABLE}（${errorMessage(request.error)}）`));
      request.onblocked = () =>
        reject(new Error('下载历史数据库被其他标签页占用，请关闭其他页面后重试。'));
    });
    this.dbPromise = promise;
    promise.catch(() => {
      if (this.dbPromise === promise) this.dbPromise = null;
    });
    return promise;
  }

  async getVersion(): Promise<number> {
    const db = await this.open();
    return new Promise((resolve, reject) => {
      const request = db.transaction(META_STORE).objectStore(META_STORE).get(HISTORY_VERSION_KEY);
      request.onsuccess = () => resolve(request.result ?? 0);
      request.onerror = () => reject(request.error);
    });
  }

  async load(): Promise<HistorySnapshot> {
    const db = await this.open();
    return new Promise((resolve, reject) => {
      const tx = db.transaction([RECORDS_STORE, META_STORE]);
      const all = tx.objectStore(RECORDS_STORE).getAll();
      const version = tx.objectStore(META_STORE).get(HISTORY_VERSION_KEY);
      tx.oncomplete = () => resolve({ records: normalizeHistory(all.result), version: version.result ?? 0 });
      tx.onabort = () => reject(tx.error);
    });
  }

  async get(id: string): Promise<DownloadRecord | null> {
    const db = await this.open();
    return new Promise((resolve, reject) => {
      const request = db.transaction(RECORDS_STORE, 'readonly').objectStore(RECORDS_STORE).get(id);
      request.onsuccess = () => resolve(normalizeDownloadRecord(request.result));
      request.onerror = () => reject(new Error(errorMessage(request.error)));
    });
  }

  // 版本号与历史写入同生效、同回滚。沿用已有 meta 表，不需要升级数据库。
  private async write(change: (store: IDBObjectStore) => void): Promise<number> {
    const db = await this.open();
    return new Promise((resolve, reject) => {
      const tx = db.transaction([RECORDS_STORE, META_STORE], 'readwrite');
      const meta = tx.objectStore(META_STORE);
      const current = meta.get(HISTORY_VERSION_KEY);
      let version: number;
      current.onsuccess = () => {
        version = (current.result ?? 0) + 1;
        meta.put(version, HISTORY_VERSION_KEY);
      };
      tx.oncomplete = () => resolve(version);
      tx.onabort = () => reject(tx.error);
      try {
        change(tx.objectStore(RECORDS_STORE));
      } catch (error) {
        tx.abort();
        reject(error);
      }
    });
  }

  add(record: DownloadRecord): Promise<number> {
    return this.write(store => store.put(record));
  }

  replaceAll(records: DownloadRecord[]): Promise<number> {
    return this.write(store => {
      store.clear();
      for (const record of records) store.put(record);
    });
  }

  async merge(records: DownloadRecord[], overwrite = false): Promise<HistorySnapshot & { added: number }> {
    const merged: DownloadRecord[] = [];
    let added = 0;
    const version = await this.write(store => {
      const all = store.getAll();
      all.onsuccess = () => {
        const known = new Set<string>();
        const replaced = overwrite ? new Set(records.map(r => r.id)) : undefined;
        for (const record of normalizeHistory(all.result)) {
          if (replaced?.has(record.id)) continue;
          merged.push(record);
          known.add(record.id);
        }
        for (const record of records) {
          if (known.has(record.id)) continue;
          store.put(record);
          merged.push(record);
          known.add(record.id);
          added++;
        }
      };
    });
    return { records: merged, version, added };
  }

  clear(): Promise<number> {
    return this.replaceAll([]);
  }

  async loadDirectoryHandle(): Promise<FsaDirectoryHandle | null> {
    // 没有 IndexedDB API 的环境只支持会话内选择目录，历史模块单独提示不可持久化。
    if (typeof indexedDB === 'undefined') return null;
    const db = await this.open();
    return new Promise<FsaDirectoryHandle | null>((resolve, reject) => {
      const tx = db.transaction(META_STORE, 'readonly');
      const request = tx.objectStore(META_STORE).get(DIRECTORY_KEY);
      request.onsuccess = () => {
        const value: unknown = request.result;
        resolve(value ? (value as FsaDirectoryHandle) : null);
      };
      request.onerror = () => reject(new Error(errorMessage(request.error)));
    });
  }

  async saveDirectoryHandle(handle: FsaDirectoryHandle | null): Promise<void> {
    const db = await this.open();
    return new Promise<void>((resolve, reject) => {
      const tx = db.transaction(META_STORE, 'readwrite');
      const store = tx.objectStore(META_STORE);
      if (handle) store.put(handle, DIRECTORY_KEY);
      else store.delete(DIRECTORY_KEY);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(new Error(errorMessage(tx.error)));
      tx.onabort = () => reject(new Error(errorMessage(tx.error)));
    });
  }
}

/**
 * 下载管理器：串行批量队列、历史记录、目录句柄选择与 GM_download 回退。
 * UI 负责调用与展示，这里只提供数据与操作。
 */
export class DownloadManager {
  records: DownloadRecord[] = [];
  /** 当前内存中的下载失败表，按帖子 id 去重；仅供下载管理与失败重试使用。 */
  readonly failures = new Map<string, DownloadFailure>();
  readonly batch: BatchProgress = {
    running: false,
    total: 0,
    completed: 0,
    skipped: 0,
    failed: 0,
    ignored: 0,
    canceled: 0,
    stopping: false,
  };
  /** 已选择目录的显示名；为空表示使用 GM_download 浏览器下载。 */
  directoryName = '';
  /** 目录写入与下载历史分开提示，避免后续历史保存覆盖目录错误。 */
  directorySaveFailed = false;
  directoryRestoreFailed = false;
  private directoryChanged = false;
  /** 历史或目录句柄持久化失败时的可展示错误；非空表示当前没有持久化保障。 */
  persistenceError = '';
  /** 有尚未写入的记录或无法确认存储状态时为 false。 */
  persistenceAvailable = true;
  /** 动图（ugoira）转换设置；由界面在状态加载或设置变化时同步。 */
  ugoiraSettings: UgoiraConvertSettings = { ...DEFAULT_UGOIRA_CONVERT_SETTINGS };

  private readonly options: DownloadManagerOptions;
  private readonly listeners = new Set<(change: DownloadChange) => void>();
  private readonly progress = new Map<string, DownloadTracker>();
  private readonly inFlight = new Map<string, Promise<'downloaded' | 'skipped'>>();
  private readonly abortControllers = new Map<string, AbortController>();
  private readonly batchItemStates = new Map<
    string,
    'pending' | 'completed' | 'skipped' | 'failed' | 'ignored' | 'canceled' | 'removed'
  >();
  private batchItemId: string | null = null;
  private checkpoint?: QueueCheckpoint;
  private readonly singleQueues = new Map<string, { queue: SavedQueue; checkpoint: SingleQueueCheckpoint }>();
  private unloading = false;
  private unloadBound = false;
  private readonly queuedIds = new Set<string>();
  private readonly recordsById = new Map<string, DownloadRecord>();
  private historyLoaded = false;
  private readonly reservedNames = new Set<string>();
  private recordsRevision = 0;
  private directoryHandle: FsaDirectoryHandle | null = null;
  private store: DownloadHistoryStore | null = null;
  private readyPromise: Promise<void> | null = null;
  private channel: BroadcastChannelLike | null = null;
  private channelStarted = false;
  private syncQueue = Promise.resolve();
  private needsHistoryReload = false;
  private clearRevision = 0;
  private historyGeneration?: string;
  private readonly unsaved = new Map<string, DownloadRecord>();
  private historyVersion = 0;

  constructor(options: DownloadManagerOptions = {}) {
    this.options = options;
  }

  private getStore(): DownloadHistoryStore {
    if (this.options.store) return this.options.store;
    if (!this.store) {
      const local = new IndexedDbDownloadStore();
      const host = sharedHistoryHost();
      this.store = host ? new SharedHistoryStore(local, normalizeDownloadRecord) : local;
    }
    return this.store;
  }

  private now(): number {
    return this.options.now ? this.options.now() : Date.now();
  }

  private getQueueStorage(): QueueStorage | undefined {
    if (this.options.queueStorage !== undefined) return this.options.queueStorage ?? undefined;
    try {
      return typeof sessionStorage === 'undefined' ? undefined : sessionStorage;
    } catch {
      return undefined;
    }
  }

  private bindUnload(): void {
    if (this.unloadBound) return;
    if (typeof window === 'undefined' || typeof window.addEventListener !== 'function') return;
    this.unloadBound = true;
    const mark = () => { this.unloading = true; };
    const resume = () => { this.unloading = false; };
    // beforeunload 在用户取消刷新时也会触发；只有真正卸载或进入前进后退缓存时 pagehide 才可靠。
    window.addEventListener('pagehide', mark);
    // 从前进后退缓存返回或页面继续可用时恢复正常清理。
    window.addEventListener('pageshow', resume);
    window.addEventListener('focus', resume);
    if (typeof document !== 'undefined' && typeof document.addEventListener === 'function') {
      document.addEventListener('visibilitychange', () => {
        if (document.visibilityState === 'visible') resume();
      });
    }
  }

  downloadBaselines(ids: string[]): SavedQueue['known'] {
    if (!this.historyLoaded || this.needsHistoryReload) return undefined;
    return Object.fromEntries(ids.map(id => {
      const record = this.recordsById.get(id);
      return [id, record ? { downloadedAt: record.downloadedAt, filename: record.filename } : null];
    }));
  }

  private trackSingle(id: string, recovery: SingleRecoveryOptions, settings: UgoiraConvertSettings): void {
    if (!id) return;
    this.bindUnload();
    const storage = this.getQueueStorage();
    if (!storage) {
      recovery.unavailable?.();
      return;
    }
    // 续接刷新前的记录时沿用它的标识；新的手动下载单独成组，不覆盖待恢复记录。
    const previous = recovery.previous;
    let active = previous?.token ? this.singleQueues.get(previous.token) : undefined;
    if (active?.checkpoint.closed) {
      this.singleQueues.delete(active.queue.token!);
      active = undefined;
    }
    if (!active) {
      const queue: SavedQueue = previous
        ? {
          ...previous, mode: 'single', active: null, ids: [...previous.ids],
          templates: { ...previous.templates }, settings: { ...previous.settings },
        }
        : {
          mode: 'single', ids: [], active: null, created: this.now(), total: 0, completed: 0,
          includeSaved: true, templates: { ...recovery.templates }, settings: { ...settings },
          known: this.downloadBaselines([id]),
        };
      const checkpoint = checkpointSingles(storage, queue, recovery.unavailable ?? (() => {}));
      // 同一次恢复的并发条目共用刚生成的标识。
      if (previous) previous.token = queue.token;
      active = { queue, checkpoint };
      if (!previous && !this.historyLoaded) {
        // 先保留点击记录，历史就绪后再区分已有记录和本次保存。
        void this.ready().then(() => {
          if (queue.ids.includes(id) && !checkpoint.closed) {
            queue.known = this.downloadBaselines([id]);
            checkpoint.refresh();
          }
        }, () => {});
      }
    }
    active.checkpoint.add(id);
    this.singleQueues.set(active.queue.token!, active);
  }

  private finishSingle(id: string, completed: boolean): void {
    // 刷新时脚本管理器可能中止请求并回调错误；保留记录交给新页面恢复，已成功落盘的照常移除。
    if (this.unloading && !completed) return;
    for (const [token, active] of this.singleQueues) {
      if (!active.queue.ids.includes(id)) continue;
      active.checkpoint.finish(id);
      if (!active.queue.ids.length) this.singleQueues.delete(token);
      return;
    }
  }

  has(id: string): boolean {
    const key = normalizeId(id);
    return !!key && this.recordsById.has(key);
  }

  private setRecords(records: DownloadRecord[]): void {
    this.recordsRevision += 1;
    this.records = records;
    this.recordsById.clear();
    for (const record of records) this.recordsById.set(record.id, record);
    // 历史恢复/导入/跨标签同步得到的新记录说明这些图片已在磁盘上，移除对应失败。
    this.pruneFailures();
  }

  private upsertRecord(record: DownloadRecord): void {
    const { id, downloadedAt } = record;
    if (this.recordsById.has(id)) {
      const old = this.records.findIndex(item => item.id === id);
      if (old >= 0) this.records.splice(old, 1);
    }
    // 其他标签页的通知可能延迟到达，按时间插入，避免重排整份历史。
    let index = 0;
    while (index < this.records.length && this.records[index].downloadedAt > downloadedAt) index++;
    this.records.splice(index, 0, record);
    this.recordsById.set(id, record);
    this.recordsRevision++;
    this.removeFailure(id, 'completed');
    this.notify({ postId: id, history: true, record });
  }

  /** 移除所有已在历史中的失败记录（调用方负责后续的 history 通知）。 */
  private pruneFailures(): void {
    if (this.failures.size === 0) return;
    for (const id of [...this.failures.keys()]) {
      if (this.recordsById.has(id) && !this.failures.get(id)?.retrySaved) this.removeFailure(id, 'completed');
    }
  }

  private recordFailure(post: Post, id: string, filename: string, message: string): void {
    this.failures.set(id, { id, post, filename, message, failedAt: this.now() });
    // 被忽略的失败任务如果之后再次失败，应重新计入队列失败数。
    if (this.batchItemStates.get(id) === 'ignored') {
      this.batchItemStates.set(id, 'failed');
      this.batch.ignored = Math.max(0, this.batch.ignored - 1);
      this.batch.failed += 1;
    }
  }

  private settleBatchFailure(id: string, outcome: 'completed' | 'ignored'): void {
    if (this.batchItemStates.get(id) !== 'failed') return;
    this.batchItemStates.set(id, outcome);
    this.batch.failed = Math.max(0, this.batch.failed - 1);
    if (outcome === 'completed') this.batch.completed += 1;
    else this.batch.ignored += 1;
  }

  private removeFailure(id: string, outcome: 'completed' | 'ignored'): boolean {
    const removed = this.failures.delete(id);
    if (removed) this.settleBatchFailure(id, outcome);
    return removed;
  }

  /** 忽略一条失败记录，不重试也不删除已保存的文件。 */
  dismissFailure(id: string): boolean {
    const key = normalizeId(id);
    if (!key || this.isDownloading(key)) return false;
    const removed = this.removeFailure(key, 'ignored');
    if (removed) this.notify({ postId: key });
    return removed;
  }

  getDownloadProgress(id: string, visibleOnly = false): DownloadProgress | undefined {
    const tracker = this.progress.get(normalizeId(id));
    return visibleOnly && !tracker?.visible ? undefined : tracker?.current;
  }

  getActiveDownloads() {
    const tasks: { id: string; progress: DownloadProgress }[] = [];
    for (const [id, tracker] of this.progress) {
      // 队列当前项优先展示，其余任务沿用卡片的显示延迟。
      if (id === this.batchItemId) tasks.unshift({ id, progress: tracker.current });
      else if (tracker.visible) tasks.push({ id, progress: tracker.current });
    }
    return tasks;
  }

  archiveUnsaved = 0;

  get batchProcessed(): number {
    const { completed, skipped, failed, ignored, canceled } = this.batch;
    const processed = completed + skipped + failed + ignored + canceled + this.archiveUnsaved;
    return this.archive ? Math.min(this.batch.total - 1, processed + this.archive.packed) : processed;
  }

  getDownloadTask(id: string) {
    const controller = this.abortControllers.get(id);
    const tracker = this.progress.get(id);
    if (!tracker || !controller) return;
    return {
      id, batch: id === this.batchItemId, filename: tracker.filename, progress: tracker.current,
      canceling: tracker.current.phase === 'canceling',
      browserCancelOnly: tracker.browserCancelOnly && tracker.current.phase !== 'saving',
      cancel: () => this.cancelDownload(id, controller),
    };
  }

  getDownloadTasks(queueLimit = 20) {
    const active = [];
    for (const id of this.progress.keys()) {
      const task = this.getDownloadTask(id);
      if (!task) continue;
      if (task.batch) active.unshift(task);
      else active.push(task);
    }
    const queued: string[] = [];
    let waiting = this.queuedIds.size;
    for (const task of active) if (this.queuedIds.has(task.id)) waiting--;
    for (const id of this.queuedIds) {
      if (queued.length >= queueLimit) break;
      if (!this.inFlight.has(id)) queued.push(id);
    }
    return { active, queued, waiting };
  }

  cancelDownload(id: string, expected?: AbortController): boolean {
    const controller = this.abortControllers.get(id);
    const tracker = this.progress.get(id);
    if (!controller || (expected && controller !== expected) || controller.signal.aborted ||
        !tracker || tracker.browserCancelOnly || tracker.current.phase === 'saving' ||
        tracker.current.phase === 'canceling') return false;
    // 先尝试中止真正落盘的浏览器请求。失败时保留回调和历史写入能力。
    const fallback = () => {
      tracker.setBrowserCancelOnly();
      tracker.pendingBrowserFailure?.();
      return false;
    };
    tracker.setCanceling(true);
    try {
      const pending = tracker.abortBrowser?.();
      if (pending === false) return fallback();
      if (pending && typeof pending !== 'boolean') {
        void Promise.resolve(pending).then(result => {
          if (this.abortControllers.get(id) !== controller || tracker.current.phase === 'saving') return;
          if (result === false) fallback();
          else controller.abort(createCanceledError());
        }, fallback);
        return true;
      }
    } catch {
      return fallback();
    }
    controller.abort(createCanceledError());
    return true;
  }

  private markRetryCanceled(id: string): void {
    // 保留下载管理中的旧失败供重试，卡片和查看器只显示最近一次操作的结果。
    const failure = this.failures.get(id);
    if (failure) failure.retryCanceled = true;
  }

  cancelQueued(id: string): boolean {
    const key = normalizeId(id);
    if (!key || this.inFlight.has(key) || !this.queuedIds.delete(key)) return false;
    this.checkpoint?.remove(key);
    this.markRetryCanceled(key);
    this.batchItemStates.set(key, 'removed');
    this.batch.canceled++;
    this.notify({ postId: key, queue: true });
    return true;
  }

  isQueued(id: string): boolean {
    const key = normalizeId(id);
    return this.archiveIds.has(key) || !!key && this.queuedIds.has(key) && !this.inFlight.has(key);
  }

  isDownloading(id: string): boolean {
    return this.inFlight.has(normalizeId(id));
  }

  subscribe(listener: (change: DownloadChange) => void): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  private notify(change?: DownloadChange): void {
    for (const listener of [...this.listeners]) {
      try {
        listener(change);
      } catch (error) {
        console.warn('[Danbooru Masonry] download listener failed:', error);
      }
    }
  }

  /** 恢复目录句柄与历史记录；IndexedDB 不可用时记录 persistenceError，不抛异常。 */
  ready(): Promise<void> {
    if (!this.readyPromise) {
      this.readyPromise = this.initialize().catch(error => {
        this.readyPromise = null;
        throw error;
      });
    }
    return this.readyPromise;
  }

  private async initialize(): Promise<void> {
    this.startChannel();
    await this.reloadHistory();
    this.historyLoaded = true;
    await this.restoreDirectory();
  }

  /** 跳过已下载、备份和导入必须有完整的历史。普通下载仍可在存储不可用时保存文件。 */
  async requireHistory() {
    await this.ready();
    const store = this.getStore();
    // 油猴可能缺少监听 API，或在后台错过通知。导出和跳过判断前核对共享快照。
    if (this.historyGeneration !== store.generation?.() || store.hasChanges?.()) this.needsHistoryReload = true;
    if (this.needsHistoryReload) await this.queueSync('');
    if (this.needsHistoryReload) throw new HistoryReadError('无法读取完整下载记录，请重试。');
  }

  private updatePersistence() {
    if (this.needsHistoryReload) return;
    this.persistenceAvailable = !this.unsaved.size;
    this.persistenceError = this.unsaved.size ? '部分下载记录尚未保存，请在刷新前导出备份。' : '';
  }

  private reconcileRecord(current: DownloadRecord) {
    const pending = this.unsaved.get(current.id);
    if (!pending) return current;
    if (current.downloadedAt < pending.downloadedAt ||
        (current.downloadedAt === pending.downloadedAt && (current.filename !== pending.filename ||
         current.archive !== pending.archive || current.url !== pending.url))) return pending;
    this.unsaved.delete(current.id);
    return current;
  }

  private applyHistory(snapshot: HistorySnapshot | DownloadRecord[]): void {
    let records = Array.isArray(snapshot) ? snapshot : snapshot.records;
    const generation = this.getStore().generation?.();
    if (generation !== this.historyGeneration) this.unsaved.clear();
    this.historyGeneration = generation;
    // 超时后可能迟交。仅保留尚未确认写入的会话记录，不自动写回已清空的历史。
    if (this.unsaved.size) {
      const merged = new Map(records.map(record => [record.id, this.reconcileRecord(record)]));
      for (const [id, pending] of this.unsaved) merged.set(id, pending);
      records = [...merged.values()];
    }
    if (!Array.isArray(snapshot)) this.historyVersion = snapshot.version;
    this.setRecords(records.sort((a, b) => b.downloadedAt - a.downloadedAt));
    this.needsHistoryReload = false;
    this.updatePersistence();
  }

  private async reloadHistory(): Promise<void> {
    const revision = this.recordsRevision;
    try {
      const store = this.getStore();
      const generation = store.generation?.();
      this.historyGeneration ??= generation;
      const records = await withTimeout(store.load(), HISTORY_TIMEOUT_MS, RESTORE_TIMEOUT);
      if (generation !== store.generation?.()) return this.reloadHistory();
      if (revision !== this.recordsRevision) {
        // 期间有本地下载/导入写入，保留更新的内存记录，避免被旧快照覆盖。
        this.notify();
        return;
      }
      this.applyHistory(records);
    } catch (error) {
      if (error instanceof DownloadTimeoutError) throw error;
      this.needsHistoryReload = true;
      this.persistenceAvailable = false;
      this.persistenceError = errorMessage(error);
    }
    this.notify({ history: true });
  }

  private async restoreDirectory(): Promise<void> {
    if (this.directoryChanged) return;
    try {
      const handle = await withTimeout(this.getStore().loadDirectoryHandle(), HISTORY_TIMEOUT_MS, RESTORE_TIMEOUT);
      if (this.directoryChanged) return;
      if (handle && (typeof handle.getFileHandle !== 'function' || !handle.name)) {
        throw new DirectoryAccessError(DIRECTORY_RESTORE_ERROR);
      }
      if (!handle && !this.directoryRestoreFailed) return;
      this.directoryRestoreFailed = false;
      this.directoryHandle = handle;
      this.directoryName = handle?.name ?? '';
      this.notify();
    } catch (error) {
      if (this.directoryChanged) return;
      this.directoryRestoreFailed = true;
      this.notify();
      if (error instanceof DownloadTimeoutError) throw error;
    }
  }

  /**
   * 下载单个帖子。同 id 进行中复用同一个 Promise；已记录返回 skipped。
   * 只有成功落盘后才写入历史，失败时 reject。
   * `force` 用于用户主动重新下载：跳过“已在历史中”的检查。
   */
  download(
    post: Post,
    filename: DownloadBatchItem['filename'],
    options: { force?: boolean; settings?: UgoiraConvertSettings; previous?: SavedQueue; recovery?: SingleRecoveryOptions } = {},
  ): Promise<'downloaded' | 'skipped'> {
    const id = normalizeId(post?.id);
    if (!id) return Promise.reject(new Error('帖子缺少 ID，无法下载。'));
    if (this.archiveIds.has(id)) return Promise.resolve('skipped');
    const existing = this.inFlight.get(id);
    if (existing) return existing;
    if (this.has(id) && !options.force) {
      // 已在历史中：清除可能残留的失败标记，按跳过处理。
      if (this.removeFailure(id, 'completed')) this.notify({ postId: id });
      return Promise.resolve('skipped');
    }
    const controller = new AbortController();
    const tracker = new DownloadTracker(() => this.notify({ postId: id, progressOnly: true }));
    this.progress.set(id, tracker);
    const recovery = options.recovery;
    if (recovery) this.trackSingle(id, recovery, options.settings ?? this.ugoiraSettings);
    let completed = false;
    const task = this.runDownload(post, id, filename, tracker, options.force === true, controller.signal, options.settings,
      recovery?.previous ?? options.previous)
      .then(result => {
        completed = result === 'downloaded';
        return result;
      }).catch(error => {
        // 独立下载与尚未轮到的队列项共用同一帖子，浏览器主动取消也要同步。
        if (isCanceledError(error)) {
          this.markRetryCanceled(id);
          if (this.queuedIds.delete(id)) {
            this.checkpoint?.remove(id);
            this.batchItemStates.set(id, 'removed');
            this.batch.canceled++;
          }
        }
        throw error;
      }).finally(() => {
        tracker.stop();
        this.progress.delete(id);
        this.inFlight.delete(id);
        if (this.abortControllers.get(id) === controller) this.abortControllers.delete(id);
        if (recovery) this.finishSingle(id, completed);
        // 移除进行中标记后刷新按钮，取消重新下载时恢复已有的成功状态。
        this.notify({ postId: id });
      });
    this.inFlight.set(id, task);
    this.abortControllers.set(id, controller);
    this.notify({ postId: id });
    return task;
  }

  /** 重新下载已下载过的帖子：跳过已下载判断，成功后用新记录替换旧记录。 */
  redownload(
    post: Post, filename: DownloadBatchItem['filename'], recovery?: SingleRecoveryOptions,
  ): Promise<'downloaded' | 'skipped'> {
    return this.download(post, filename, { force: true, settings: recovery?.settings, recovery });
  }

  /** 刷新后并发续传尚未完成的单张下载，每项仍独立成功、失败或取消。 */
  async resumeSingles(queue: SavedQueue, items: DownloadBatchItem[], unavailable?: () => void): Promise<void> {
    const ids = items.map(item => normalizeId(item.post?.id)).filter(Boolean);
    const snapshot: SavedQueue = {
      ...queue, mode: 'single', active: null, ids,
      completed: Math.max(0, queue.total - ids.length),
      templates: { ...queue.templates }, settings: { ...queue.settings },
    };
    await Promise.all(items.map(item => this.redownload(item.post, item.filename, {
      templates: snapshot.templates, settings: snapshot.settings, previous: snapshot, unavailable,
    }).catch(error => {
      if (!isCanceledError(error)) console.warn('[Danbooru Masonry] resumed single download failed:', error);
    })));
  }

  /**
   * 重试一条失败记录：复用 download 流程。失败记录会保留到真正成功为止；
   * 若没有对应的失败记录则 reject。
   */
  retryFailed(id: string, recovery?: SingleRecoveryOptions): Promise<'downloaded' | 'skipped'> {
    const key = normalizeId(id);
    const failure = key ? this.failures.get(key) : undefined;
    if (!failure) return Promise.reject(new Error('没有可重试的下载失败。'));
    return this.download(failure.post, failure.filename, { force: failure.retrySaved, recovery });
  }

  /** 串行执行批量下载。单项失败继续执行，不中断整个队列。 */
  async downloadBatch(
    items: DownloadBatchItem[], includeSaved = false,
    options: { checkpoint?: QueueCheckpoint; settings?: UgoiraConvertSettings; previous?: SavedQueue } = {},
  ): Promise<void> {
    if (this.directoryRestoreFailed) await this.ready();
    if (this.directoryRestoreFailed) throw new DirectoryAccessError(DIRECTORY_RESTORE_ERROR);
    if (this.batch.running) throw new Error('已有一个批量下载任务正在进行。');
    this.archiveUnsaved = 0;
    this.batchItemStates.clear();
    for (const item of items) {
      const id = normalizeId(item.post?.id);
      if (id) {
        this.batchItemStates.set(id, 'pending');
        if (includeSaved || !this.has(id)) this.queuedIds.add(id);
      }
    }
    if (options.checkpoint) this.bindUnload();
    this.checkpoint = options.checkpoint;
    this.batch.running = true;
    this.batch.total = items.length;
    this.batch.completed = 0;
    this.batch.skipped = 0;
    this.batch.failed = 0;
    this.batch.ignored = 0;
    this.batch.canceled = 0;
    this.batch.stopping = false;
    this.notify(this.queuedIds.size ? { queue: true } : undefined);
    try {
      if (!includeSaved && (this.needsHistoryReload || this.getStore().hasChanges?.())) await this.requireHistory();
      for (const item of items) {
        if (this.batch.stopping) break;
        const id = normalizeId(item.post?.id);
        // 等待项移除时已计数。同一帖子在队列中再次出现时也不重新发起下载。
        const previous = this.batchItemStates.get(id);
        if (previous !== 'pending' && previous !== undefined) {
          if (previous === 'removed') this.batchItemStates.set(id, 'canceled');
          else this.batch.skipped++;
          continue;
        }
        const wasQueued = this.queuedIds.delete(id);
        this.batchItemId = id || null;
        this.checkpoint?.start(id, this.batch.completed);
        try {
          const result = await this.download(item.post, item.filename, {
            force: includeSaved, settings: options.settings, previous: options.previous,
          });
          if (result === 'downloaded') {
            if (id) this.batchItemStates.set(id, 'completed');
            this.batch.completed += 1;
          } else {
            if (id) this.batchItemStates.set(id, 'skipped');
            this.batch.skipped += 1;
          }
        } catch (error) {
          // 页面卸载引起的中断不能推进游标，也不能清空最后一项。
          if (this.unloading && this.checkpoint && !this.batch.stopping) return;
          if (error instanceof HistoryReadError) throw error;
          if (isCanceledError(error)) {
            if (id) this.batchItemStates.set(id, 'canceled');
            this.batch.canceled += 1;
          } else {
            if (id) this.batchItemStates.set(id, 'failed');
            this.batch.failed += 1;
            console.warn('[Danbooru Masonry] batch download failed:', error);
          }
        } finally {
          this.batchItemId = null;
        }
        this.notify(wasQueued ? { postId: id, queue: true } : undefined);
      }
      this.checkpoint?.clear();
    } finally {
      this.checkpoint = undefined;
      const hadQueued = this.queuedIds.size > 0;
      this.batch.running = false;
      this.queuedIds.clear();
      this.batch.stopping = false;
      this.batchItemId = null;
      this.notify(hadQueued ? { queue: true } : undefined);
    }
  }

  /** 停止批量：中止当前下载，未开始的任务不再启动。 */
  stopBatch(): void {
    if (!this.batch.running) return;
    if (this.archive && this.progress.get('zip')?.current.phase === 'saving') return;
    this.checkpoint?.clear();
    this.batch.stopping = true;
    if (this.batchItemId) {
      this.cancelDownload(this.batchItemId);
    }
    this.notify();
  }

  get canChooseDirectory(): boolean {
    return !!this.getShowDirectoryPicker();
  }

  get hasActiveDownloads(): boolean {
    return !!this.archive || this.inFlight.size > 0;
  }

  /** 只查询写入权限。打开设置时不请求授权，也不创建测试文件。 */
  async directoryPermission(): Promise<'granted' | 'prompt' | 'denied' | 'unknown'> {
    const handle = this.directoryHandle;
    if (!handle?.queryPermission) return 'unknown';
    try {
      const status = await withTimeout(handle.queryPermission({ mode: 'readwrite' }), HISTORY_TIMEOUT_MS);
      if (status === 'prompt' && !handle.requestPermission) return 'unknown';
      if (status === 'granted' || status === 'prompt' || status === 'denied') return status;
    } catch {
      // 部分浏览器支持目录选择，但不能查询持久化句柄的权限。
    }
    return 'unknown';
  }

  get canRequestDirectoryPermission(): boolean {
    return typeof this.directoryHandle?.requestPermission === 'function';
  }

  /** 请求用户选择本地文件夹，并把目录句柄持久化到 IndexedDB。 */
  async chooseDirectory(): Promise<void> {
    const picker = this.getShowDirectoryPicker();
    if (!picker) {
      throw new Error('当前浏览器不支持选择本地文件夹（需要 File System Access API）。');
    }
    let handle: FsaDirectoryHandle;
    try {
      handle = await picker({ mode: 'readwrite', id: 'danbooru-masonry-downloads' });
    } catch (error) {
      if (isAbortError(error)) return;
      const name = (error as { name?: string } | null)?.name;
      if (name === 'SecurityError' || name === 'NotAllowedError') {
        throw new Error('浏览器拒绝了文件夹访问。请重新选择可写的子文件夹，或使用浏览器下载目录。');
      }
      throw new Error(`选择下载文件夹失败：${errorMessage(error)}`);
    }
    if (!handle?.name || typeof handle.getFileHandle !== 'function') {
      throw new Error('选择下载文件夹失败：目录句柄无效。');
    }
    await this.setDirectory(handle);
  }

  /** 恢复为浏览器下载（GM_download），并清除已保存的目录句柄。 */
  async useBrowserDirectory(): Promise<void> {
    await this.setDirectory(null);
  }

  private async setDirectory(handle: FsaDirectoryHandle | null): Promise<void> {
    this.directoryChanged = true;
    this.directoryRestoreFailed = false;
    this.directoryHandle = handle;
    this.directoryName = handle?.name ?? '';
    this.directorySaveFailed = false;
    this.notify();
    try {
      await withTimeout(this.getStore().saveDirectoryHandle(handle), HISTORY_TIMEOUT_MS, '保存下载位置超时，请重试。');
    } catch {
      this.directorySaveFailed = true;
      this.notify();
    }
  }

  /**
   * 批量下载前由 UI 在用户点击时调用：确保已有目录并请求写入权限。
   * 未选择目录或未获得权限时 reject，绝不静默退回浏览器下载。
   */
  async prepareDirectory(): Promise<void> {
    const handle = await this.requireDirectoryHandle();
    await this.ensurePermission(handle);
  }

  /** 导出下载历史为 JSON 文本。 */
  exportHistory(): string {
    return JSON.stringify(this.records, null, 2);
  }

  /** 导入历史；按 id 去重合并，返回新增记录数。格式或写入失败时 reject。 */
  async importHistory(input: string | Blob): Promise<number> {
    const store = this.getStore();
    const revisionAtStart = this.clearRevision;
    const generation = store.generation?.();
    const text = typeof input === 'string' ? input : await input.text();
    const imported = parseHistoryFile(text);
    await this.requireHistory();
    if (revisionAtStart !== this.clearRevision || generation !== store.generation?.()) {
      throw new Error('下载记录已清空，请重试。');
    }
    const known = new Set(this.records.filter(r => !this.unsaved.has(r.id)).map(record => record.id));
    const additions: DownloadRecord[] = [];
    for (const record of imported) {
      if (known.has(record.id)) continue;
      known.add(record.id);
      additions.push(record);
    }
    if (additions.length === 0) return 0;
    const revision = this.recordsRevision;
    let result: (HistorySnapshot & { added: number }) | void = undefined;
    try {
      if (store.merge) result = await store.merge(additions);
      else await store.replaceAll!([...additions, ...this.records]);
      if (generation !== store.generation?.()) throw new Error('下载记录已清空，请重试。');
    } catch (error) {
      if (store.generation) await this.queueSync('');
      const found = additions.filter(r => this.has(r.id) && !this.unsaved.has(r.id)).length;
      this.persistenceAvailable = false;
      this.persistenceError = found && !this.needsHistoryReload
        ? `导入中断，已确认 ${found} / ${additions.length} 条记录，请重试。`
        : `导入的下载历史未能写入：${errorMessage(error)}`;
      this.notify();
      throw new Error(this.persistenceError);
    }
    if (result) {
      if (revision === this.recordsRevision) this.applyHistory(result);
      else await this.queueSync('');
    } else {
      this.applyHistory([...additions.filter(record => !this.recordsById.has(record.id)), ...this.records]);
    }
    this.notify({ history: true });
    this.afterHistoryChanged(undefined, result?.version);
    return result?.added ?? additions.length;
  }

  /** 清空历史记录（只删记录，不删除已下载文件）。 */
  async clearHistory(): Promise<void> {
    this.clearRevision++;
    let version: number | void;
    const store = this.getStore();
    const generation = store.generation?.();
    try {
      version = await store.clear();
    } catch (error) {
      const switched = generation !== store.generation?.();
      if (switched) {
        this.unsaved.clear();
        this.setRecords([]);
        this.notify({ history: true });
        await this.queueSync('');
      }
      this.persistenceAvailable = false;
      this.persistenceError = switched ? '记录已清空，旧数据清理未完成，请再次清空。' : `清空下载历史失败：${errorMessage(error)}`;
      this.notify();
      throw new Error(this.persistenceError);
    }
    this.unsaved.clear();
    this.historyGeneration = store.generation?.();
    this.needsHistoryReload = false;
    this.setRecords([]);
    if (typeof version === 'number') this.historyVersion = version;
    this.persistenceAvailable = true;
    this.persistenceError = '';
    this.notify({ history: true });
    this.afterHistoryChanged(undefined, version);
  }

  /** Hold the origin lock only while choosing and opening a new entry, never across a download. */
  private async openOutput(directory: FsaDirectoryHandle, requested: string, signal: AbortSignal) {
    const open = async () => {
      const name = await this.getAvailableFilename(directory, requested, signal);
      const key = reservationKeyFor(directory, name);
      let stream: FsaWritableStream | undefined;
      try {
        signal.throwIfAborted();
        if (await withTimeout(fileExists(directory, name))) throw new Error('目标文件已经存在，请重试。');
        signal.throwIfAborted();
        const file = await withTimeout(directory.getFileHandle(name, { create: true }));
        signal.throwIfAborted();
        if (!file.getFile) throw new Error('无法核对目标文件，请改用浏览器下载。');
        const initial = await withTimeout(file.getFile());
        const verify = async () => {
          const current = await withTimeout(file.getFile!());
          if (current.size || current.lastModified !== initial.lastModified) {
            throw new Error('目标文件已被修改，已停止写入。');
          }
          signal.throwIfAborted();
        };
        if (initial.size) throw new Error('目标文件已经存在，请重试。');
        signal.throwIfAborted();
        const opening = file.createWritable({ mode: 'exclusive' });
        try {
          stream = await withTimeout(waitWithSignal(opening, signal));
        } catch (error) {
          void opening.then(w => w.abort()).catch(() => {});
          throw error;
        }
        await verify();
        return { stream, name, key, verify };
      } catch (error) {
        this.reservedNames.delete(key);
        if (stream) void stream.abort().catch(() => {});
        throw error;
      }
    };
    const locks = globalThis.navigator?.locks;
    return locks ? locks.request('danbooru-masonry:archive-create', { signal }, open) : open();
  }

  private archiveIds = new Set<string>();
  private packedIds = new Set<string>();
  archive?: { name: string; current: string; bytes: number; packed: number };
  archiveFailure?: {
    name: string; message: string; items: DownloadBatchItem[]; settings: UgoiraConvertSettings; includeSaved: boolean;
  };

  archiveProgress(id: string): DownloadProgress | undefined {
    if (!this.archiveIds.has(id)) return;
    if (this.packedIds.has(id)) return { phase: 'packed' };
    if (this.archive?.current !== id) return { phase: 'waitingZip' };
    const current = this.progress.get('zip')?.current;
    return current?.phase === 'preparing' ? { phase: 'packing' } : current;
  }

  retryArchive() {
    const failed = this.archiveFailure;
    if (!failed) return Promise.resolve();
    if (failed.items.some(item => this.isDownloading(item.post.id))) {
      return Promise.reject(new Error('压缩包中有文件正在下载，请等待完成后重新打包。'));
    }
    return this.downloadArchive(failed.items, failed.name, failed.includeSaved, failed.settings);
  }

  /** 单独的队列任务。包内条目只有在整个 ZIP 保存成功后才算下载完成。 */
  async downloadArchive(items: DownloadBatchItem[], name: string, includeSaved = false, format = this.ugoiraSettings) {
    if (this.batch.running) throw new Error('已有一个批量下载任务正在进行。');
    const unique = new Map<string, DownloadBatchItem>();
    for (const item of items) {
      const id = normalizeId(item.post.id);
      if (id && !this.isDownloading(id) && !unique.has(id)) unique.set(id, item);
    }
    if (!unique.size) throw new Error('没有可打包的文件。');
    if (unique.size >= 65535) throw new Error('ZIP 文件数量过多，请分批下载。');
    const settings = { ...format };
    const controller = new AbortController();
    const { signal } = controller;
    const state = { name: archiveName(name), current: '', bytes: 0, packed: 0 };
    const tracker = new DownloadTracker(() => this.notify({ postId: 'zip', progressOnly: true }));
    tracker.filename = state.name;
    this.archiveFailure = undefined;
    this.archiveUnsaved = 0;
    this.archive = state;
    this.archiveIds = new Set(unique.keys());
    this.batchItemStates.clear();
    this.batchItemId = 'zip';
    this.progress.set('zip', tracker);
    this.abortControllers.set('zip', controller);
    Object.assign(this.batch, { running: true, stopping: false, total: unique.size,
      completed: 0, skipped: 0, failed: 0, ignored: 0, canceled: 0 });
    this.notify({ queue: true, archiveButtons: true });

    let directory: FsaDirectoryHandle | null = null;
    let targetFile: Awaited<ReturnType<DownloadManager['openOutput']>> | undefined;
    let browserSaving = false;
    let saved = false;
    const records: DownloadRecord[] = [];
    try {
      if (includeSaved) await this.ready();
      else await this.requireHistory();
      signal.throwIfAborted();
      if (this.directoryRestoreFailed) throw new DirectoryAccessError(DIRECTORY_RESTORE_ERROR);
      directory = this.directoryHandle;
      if (directory) {
        tracker.report({ phase: 'authorizing' });
        await this.ensurePermission(directory, signal);
      }
      const parts: Blob[] = [];
      const zip = new DownloadArchive(signal, async chunk => {
        if (!directory) {
          parts.push(new Blob([chunk]));
          return;
        }
        if (!targetFile) {
          targetFile = await this.openOutput(directory, state.name, signal);
          state.name = tracker.filename = targetFile.name;
        }
        signal.throwIfAborted();
        await withTimeout(waitWithSignal(targetFile.stream.write(chunk), signal));
      }, directory ? DIRECTORY_ZIP_LIMIT : undefined);
      for (const [id, { post, filename }] of unique) {
        signal.throwIfAborted();
        if (!includeSaved && this.has(id)) {
          this.archiveIds.delete(id);
          this.notify({ postId: id });
          this.batch.skipped++;
          continue;
        }
        state.current = id;
        tracker.report({ phase: 'preparing' });
        this.notify({ postId: id, progressOnly: true });
        let url = '';
        let requested = '';
        let blob: Blob;
        try {
          const target = downloadTarget(post, filename, settings);
          url = target.url;
          requested = target.requestedName;
          const checkSize = zip.transferGuard(requested);
          // Conversion input is not written to the archive. Bound it independently.
          blob = target.convertFormat
            ? await this.convertUgoira(post, url, settings, tracker.report, signal, size => {
              if (size > 512 * 1024 * 1024) throw new Error('动图源文件超过 512 MiB，请单独下载。');
            })
            : await this.fetchBlob(url, signal, transferProgress(tracker.report, post.isUgoira ? settings.format : undefined), checkSize);
          if (!blob.size) throw new Error('下载失败：服务器返回了空文件。');
        } catch (error) {
          if (signal.aborted || error instanceof ArchiveLimitError) throw error;
          // Archive counts are independent of dismissals, retries and other tabs.
          this.batch.failed++;
          this.archiveIds.delete(id);
          state.current = '';
          this.recordFailure(post, id, requested || sanitizeDownloadFilename('', getDownloadUrl(post)), errorMessage(error));
          if (this.has(id)) this.failures.get(id)!.retrySaved = true;
          this.notify({ postId: id });
          continue;
        }
        const actual = await zip.add(requested, blob, bytes => {
          state.bytes = bytes;
          tracker.report({ phase: 'packing', loaded: bytes });
        });
        records.push({ id, filename: actual, url, downloadedAt: 0, source: post.source || '', archive: state.name });
        this.packedIds.add(id);
        state.current = '';
        state.packed++;
        this.notify({ postId: id });
      }
      signal.throwIfAborted();
      if (!records.length) throw new Error('没有可打包的文件。');
      state.current = '';
      await zip.finish();
      state.bytes = zip.bytes;
      // 进入不可撤销的保存阶段后只等待最终结果。
      tracker.report({ phase: 'saving' });
      this.notify();
      if (targetFile) {
        await targetFile.verify();
        await withTimeout(targetFile.stream.close());
      } else if (!directory) {
        browserSaving = true;
        await this.saveBlobWithGmDownload(new Blob(parts, { type: 'application/zip' }), state.name, undefined, true);
      } else throw new Error('ZIP 写入未完成。');
      saved = true;
      this.batch.completed = records.length;
      state.packed = 0;
      const now = this.now();
      for (const record of records) record.downloadedAt = now;
      for (const record of records) this.failures.delete(record.id);
      await this.persistArchive(records);
    } catch (error) {
      if (saved) throw error;
      const remaining = unique.size - this.batch.failed - this.batch.skipped;
      if (targetFile) void targetFile.stream.abort().catch(() => {});
      if (signal.aborted || (browserSaving && isCanceledError(error))) {
        this.batch.canceled = remaining;
        return;
      }
      this.archiveUnsaved = remaining;
      const message = errorMessage(error);
      if (remaining) {
        this.archiveFailure = { name: archiveName(name), message, items: [...unique.values()], settings, includeSaved };
      }
      // A storage AbortError is a save failure, not a user-initiated cancel.
      throw new Error(message);
    } finally {
      if (targetFile) this.reservedNames.delete(targetFile.key);
      this.packedIds.clear();
      tracker.stop();
      this.progress.delete('zip');
      this.abortControllers.delete('zip');
      this.archiveIds.clear();
      this.archive = undefined;
      this.batchItemId = null;
      this.batch.running = this.batch.stopping = false;
      this.notify({ queue: true, archiveButtons: true });
    }
  }

  private async persistArchive(records: DownloadRecord[]) {
    const revision = this.recordsRevision;
    let generation: string | undefined;
    const ids = new Set(records.map(record => record.id));
    const combined = () => [...records, ...this.records.filter(record => !ids.has(record.id))];
    try {
      const store = this.getStore();
      generation = store.generation?.();
      const write = store.merge ? store.merge(records, true) : store.replaceAll!(combined());
      let late = false;
      const commit = write.then(result => {
        this.afterHistoryChanged(undefined, typeof result === 'object' ? result.version : result);
        if (late) void this.queueSync('');
        return result;
      });
      const result = await withTimeout(commit, HISTORY_TIMEOUT_MS, '历史写入超时', () => { late = true; });
      if (revision !== this.recordsRevision || generation !== store.generation?.()) await this.queueSync('');
      else this.applyHistory(typeof result === 'object' ? result : combined());
    } catch (error) {
      // 本页已处理清空时不再补回旧代记录。未收到通知时由下方完整同步核对代号。
      if (generation !== undefined && generation !== this.historyGeneration) {
        await this.queueSync('');
        return;
      }
      for (const record of records) this.unsaved.set(record.id, record);
      this.setRecords(combined());
      if (this.getStore().generation) await this.queueSync('');
      this.persistenceAvailable = false;
      this.persistenceError = `文件已保存，但下载历史未能写入：${errorMessage(error)}`;
    }
    this.notify({ history: true });
  }

  private async runDownload(
    post: Post,
    id: string,
    filename: DownloadBatchItem['filename'],
    tracker: DownloadTracker,
    force = false,
    signal?: AbortSignal,
    settings = this.ugoiraSettings,
    previous?: SavedQueue,
  ): Promise<'downloaded' | 'skipped'> {
    // 一次下载任务开始时固定转换设置；下载期间修改设置不影响本次任务。
    const ugoiraSettings = { ...settings };
    const report = tracker.report;
    // 刷新后首次单图下载前先恢复历史与目录，避免重复下载或落错目录。
    let requestedName = typeof filename === 'string' ? filename : '';
    try {
      await this.ready();
      if (!force && this.batchItemId === id && this.needsHistoryReload) await this.requireHistory();
      if (previous) {
        // 恢复串行队列时，前一项下载期间其他标签可能已保存当前项。只读取本条记录。
        const store = this.getStore();
        const shared = store.get
          ? await withTimeout(store.get(id), HISTORY_TIMEOUT_MS, RESTORE_TIMEOUT).catch(() => null)
          : null;
        const current = this.recordsById.get(id);
        if ((current && (!force || savedDuringTask(previous, current))) ||
            (shared && (!force || savedDuringTask(previous, shared)))) return 'skipped';
      }
      signal?.throwIfAborted();
      if (this.has(id) && !force) {
        // 已在历史中：清除旧的失败标记，按跳过处理。
        if (this.removeFailure(id, 'completed')) this.notify({ postId: id });
        return 'skipped';
      }
      if (this.directoryRestoreFailed) throw new DirectoryAccessError(DIRECTORY_RESTORE_ERROR);
      const target = downloadTarget(post, filename, ugoiraSettings);
      const { url, convertFormat } = target;
      requestedName = target.requestedName;
      tracker.filename = requestedName;
      let savedName: string;
      if (convertFormat) {
        const blob = await this.convertUgoira(post, url, ugoiraSettings, report, signal);
        signal?.throwIfAborted();
        if (this.directoryHandle) {
          savedName = await this.saveBlobWithDirectory(blob, requestedName, report, signal);
        } else {
          report({ phase: 'saving' });
          await this.saveBlobWithGmDownload(blob, requestedName, signal);
          savedName = requestedName;
        }
      } else {
        const format = post.isUgoira ? ugoiraSettings.format : undefined;
        if (this.directoryHandle) {
          report({ phase: 'authorizing' });
          const directory = await this.requireDirectoryHandle();
          await this.ensurePermission(directory, signal);
          signal?.throwIfAborted();
          const blob = await this.fetchBlob(url, signal, transferProgress(report, format));
          signal?.throwIfAborted();
          report({ phase: 'saving' });
          savedName = await this.saveBlobToDirectory(directory, blob, requestedName);
        } else {
          await this.saveWithGmDownload(url, requestedName, signal, transferProgress(report, format), tracker);
          savedName = requestedName;
        }
      }
      report({ phase: 'saving' });
      const record: DownloadRecord = {
        id,
        filename: savedName,
        url,
        downloadedAt: this.now(),
        source: typeof post.source === 'string' ? post.source : '',
      };
      // 文件已保存，立即更新勾选状态。只有跨标签页并发保存同一张图时才需去重。
      this.upsertRecord(record);
      const savedRevision = this.recordsRevision;
      let timedOut = false;
      try {
        // 超时只结束界面等待。数据库稍后成功提交时仍需通知其它标签页。
        const write = this.getStore().add(record).then(version => {
          if (timedOut) void this.queueSync('');
          if (typeof version === 'number') {
            if (!timedOut && version > this.historyVersion) {
              const replaced = savedRevision !== this.recordsRevision && this.records.find(r => r.id === id) !== record;
              if (version === this.historyVersion + 1 && !this.needsHistoryReload && !replaced) this.historyVersion = version;
              else void this.queueSync('');
            }
          }
          this.afterHistoryChanged(id, version);
        });
        await withTimeout(write, HISTORY_TIMEOUT_MS, '历史写入超时');
        this.unsaved.delete(id);
        this.updatePersistence();
      } catch (error) {
        timedOut = error instanceof DownloadTimeoutError;
        this.unsaved.set(id, record);
        this.persistenceAvailable = false;
        this.persistenceError = `文件已保存，但下载历史未能写入：${errorMessage(error)}`;
      }
      return 'downloaded';
    } catch (error) {
      // 明确取消（用户中止）不计入失败；其余错误按帖子 id 去重记录，保留最近一次。
      if (signal?.aborted) throw abortError(signal);
      if (!(error instanceof HistoryReadError) && !isCanceledError(error) && (force || !this.has(id))) {
        this.recordFailure(
          post,
          id,
          requestedName || sanitizeDownloadFilename('', getDownloadUrl(post)),
          errorMessage(error),
        );
        if (force && this.has(id)) this.failures.get(id)!.retrySaved = true;
      }
      throw error;
    }
  }

  private async convertUgoira(
    post: Post,
    url: string,
    settings: UgoiraConvertSettings,
    report: ReportProgress,
    signal?: AbortSignal,
    checkInput?: (size: number) => void,
  ): Promise<Blob> {
    const convert = this.options.convertUgoira ?? convertUgoiraZip;
    const id = normalizeId(post.id);
    const isGif = settings.format === 'gif';
    const start = performance.now();
    let downloadedAt: number | undefined;
    try {
      const zipBlob = await this.fetchBlob(url, signal, transferProgress(report, 'zip'), checkInput);
      signal?.throwIfAborted();
      downloadedAt = performance.now();
      report({ phase: 'extracting' });
      return await convert({
        postId: post.id,
        zipBlob,
        onProgress: (percent, currentFrame, totalFrames) => report({
          phase: percent >= 100 ? 'finalizing' : 'converting',
          format: settings.format, currentFrame, totalFrames,
          percent: percent >= 100 ? undefined : Math.floor(percent),
        }),
        settings,
        origin: typeof location !== 'undefined' ? location.origin : '',
        signal,
      });
    } catch (error) {
      if (downloadedAt === undefined || isCanceledError(error)) throw error;
      throw new Error(`动图转换失败：${errorMessage(error)}`);
    } finally {
      if (isGif && downloadedAt !== undefined) {
        console.debug('[Danbooru Masonry] GIF', id, {
          zipMs: Math.round(downloadedAt - start),
          conversionMs: Math.round(performance.now() - downloadedAt),
        });
      }
    }
  }

  private async saveBlobWithDirectory(
    blob: Blob,
    filename: string,
    report: ReportProgress,
    signal?: AbortSignal,
  ): Promise<string> {
    report({ phase: 'authorizing' });
    const directory = await this.requireDirectoryHandle();
    await this.ensurePermission(directory, signal);
    signal?.throwIfAborted();
    report({ phase: 'saving' });
    return this.saveBlobToDirectory(directory, blob, filename);
  }

  private async saveBlobToDirectory(
    directory: FsaDirectoryHandle,
    blob: Blob,
    filename: string,
  ): Promise<string> {
    // 与整包共用创建锁、独占流与提交前校验。进入保存阶段后不再接受用户取消。
    let target: Awaited<ReturnType<DownloadManager['openOutput']>> | undefined;
    try {
      target = await this.openOutput(directory, filename, new AbortController().signal);
      await withTimeout(target.stream.write(blob));
      await target.verify();
      await withTimeout(target.stream.close());
      return target.name;
    } catch (error) {
      if (target) void target.stream.abort().catch(() => {});
      throw new Error(`写入文件失败：${errorMessage(error)}`);
    } finally {
      if (target) this.reservedNames.delete(target.key);
    }
  }

  private async fetchBlob(url: string, signal: AbortSignal | undefined, onProgress: (event: unknown) => void,
    checkSize?: (size: number) => void,
  ): Promise<Blob> {
    const response = await runGmRequest<GmXmlHttpResponse>((resolve, reject, touch, stop) => {
      const request = this.getGmXmlHttpRequest();
      if (!request) {
        reject(new Error('当前脚本管理器不支持获取文件内容（缺少 GM_xmlhttpRequest）。'));
        return;
      }
      try {
        return request({
          method: 'GET',
          url,
          anonymous: false,
          headers: {},
          responseType: 'blob',
          onprogress: event => {
            if (!touch()) return;
            if (checkSize && event && typeof event === 'object') {
              const { loaded, total, lengthComputable } = event as ProgressEvent;
              try {
                if (Number.isFinite(loaded)) checkSize(loaded);
                if (lengthComputable !== false && Number.isFinite(total) && total > 0) checkSize(total);
              } catch (error) {
                stop(error as Error);
                return;
              }
            }
            onProgress(event);
          },
          onload: resolve,
          onerror: (error) => reject(isCanceledDownloadError(error)
            ? createCanceledError()
            : new Error('下载失败：网络错误。')),
          ontimeout: () => reject(new Error(TIMEOUT_MESSAGE)),
          onabort: () => reject(createCanceledError()),
        });
      } catch (error) {
        reject(new Error(`下载失败：${errorMessage(error)}`));
      }
    }, signal);
    const status = response?.status ?? 0;
    if (status < 200 || status >= 300) throw new Error(`下载失败：服务器返回 HTTP ${status}。`);
    const body = response.response;
    if (body == null) throw new Error('下载失败：服务器没有返回文件内容。');
    const blob = isBlob(body) ? body : new Blob([body as BlobPart]);
    checkSize?.(blob.size);
    const mediaError = validateMediaBlob(blob);
    if (mediaError) throw new Error(mediaError);
    return blob;
  }

  private saveWithGmDownload(
    url: string, filename: string, signal?: AbortSignal,
    onProgress?: (event: unknown) => void, tracker?: DownloadTracker, archive = false,
  ): Promise<void> {
    const canceled = (error: unknown) => isCanceledDownloadError(error, 0, archive);
    return runGmRequest<void>((resolve, reject, touch) => {
      const download = this.getGmDownload();
      if (!download) {
        reject(new Error('当前脚本管理器不支持 GM_download。'));
        return;
      }
      let transferred = false;
      try {
        const handle = download({
          url,
          name: filename,
          saveAs: false,
          onprogress: event => {
            if (!touch()) return;
            const { loaded, total, lengthComputable } = (event ?? {}) as ProgressEvent;
            transferred = lengthComputable !== false && Number.isFinite(total) && total > 0 && loaded === total;
            onProgress?.(event);
          },
          onload: () => resolve(),
          onerror: (error) => {
            if (canceled(error)) return reject(createCanceledError());
            const fail = () => reject(new Error('下载失败，请稍后重试。'));
            // 有些管理器在 abort() 确认前先回调通用错误。中止被拒绝时才按失败处理。
            if (tracker?.current.phase === 'canceling') tracker.pendingBrowserFailure = fail;
            else if (!archive && transferred && isUnspecifiedSaveInterruption(error)) reject(createCanceledError());
            else fail();
          },
          ontimeout: () => reject(new Error(TIMEOUT_MESSAGE)),
          onabort: () => reject(createCanceledError()),
        });
        // 没有中止句柄时仍须等待浏览器结果，否则文件可能成功落盘却没有历史。
        if (tracker) {
          const request = handle as { abort?: DownloadTracker['abortBrowser'] } | null;
          if (typeof request?.abort !== 'function') tracker.setBrowserCancelOnly();
          else {
            const abort = request.abort.bind(request);
            tracker.abortBrowser = abort;
            // 手动中止已先调用过句柄，超时仍须由 runGmRequest 中止。
            return { abort: () => {
              if (!signal?.aborted && !tracker.browserCancelOnly && tracker.current.phase !== 'canceling') {
                void Promise.resolve(abort()).catch(() => {});
              }
            } };
          }
        }
        return handle;
      } catch (error) {
        reject(
          canceled(error)
            ? createCanceledError()
            : new Error(`下载失败：${errorMessage(error)}`),
        );
      }
    }, signal);
  }

  private async saveBlobWithGmDownload(blob: Blob, filename: string, signal?: AbortSignal, archive = false): Promise<void> {
    const objectUrl = URL.createObjectURL(blob);
    try {
      await this.saveWithGmDownload(objectUrl, filename, signal, undefined, undefined, archive);
    } finally {
      try {
        URL.revokeObjectURL(objectUrl);
      } catch {
        // 某些环境没有对象 URL 的撤销能力。
      }
    }
  }

  private async requireDirectoryHandle(): Promise<FsaDirectoryHandle> {
    if (!this.directoryHandle && !this.directoryChanged) await this.ready();
    if (this.directoryRestoreFailed) throw new DirectoryAccessError(DIRECTORY_RESTORE_ERROR);
    if (!this.directoryHandle) {
      throw new Error('尚未选择下载文件夹，请先选择本地文件夹。');
    }
    return this.directoryHandle;
  }

  private async ensurePermission(handle: FsaDirectoryHandle, signal?: AbortSignal): Promise<void> {
    signal?.throwIfAborted();
    const descriptor = { mode: 'readwrite' as const };
    let state = handle.requestPermission ? 'prompt' : 'granted';
    if (handle.queryPermission) {
      try {
        state = await withTimeout(waitWithSignal(handle.queryPermission(descriptor), signal));
      } catch (error) {
        signal?.throwIfAborted();
        if (error instanceof DownloadTimeoutError) throw error;
        state = 'prompt';
      }
    }
    signal?.throwIfAborted();
    const report = (directoryPermission: 'granted' | 'denied' | 'unknown') => {
      if (handle === this.directoryHandle) this.notify({ directoryPermission });
    };
    if (state === 'granted') {
      if (handle.queryPermission) report('granted');
      return;
    }
    if (handle.requestPermission) {
      try {
        state = await withTimeout(waitWithSignal(handle.requestPermission(descriptor), signal));
      } catch (error) {
        signal?.throwIfAborted();
        if (isAbortError(error)) throw error;
        report('unknown');
        throw new DirectoryAccessError(`未能获得文件夹写入权限：${errorMessage(error)}`);
      }
    } else {
      state = 'denied';
    }
    signal?.throwIfAborted();
    if (state !== 'granted') {
      report('denied');
      throw new DirectoryAccessError('未获得文件夹写入权限，请重新选择下载文件夹。');
    }
    report('granted');
  }

  private async getAvailableFilename(
    directory: FsaDirectoryHandle,
    filename: string,
    signal?: AbortSignal,
  ): Promise<string> {
    const { base, ext } = splitFilename(filename);
    for (let index = 0; index < 10000; index += 1) {
      signal?.throwIfAborted();
      const candidate = index === 0 ? `${base}${ext}` : `${base} (${index})${ext}`;
      const key = reservationKeyFor(directory, candidate);
      if (await withTimeout(fileExists(directory, candidate))) continue;
      if (this.reservedNames.has(key)) continue;
      this.reservedNames.add(key);
      return candidate;
    }
    throw new Error('无法为文件生成不重复的名称。');
  }

  private getGmDownload(): GmDownloadFn | undefined {
    if (this.options.gmDownload) return this.options.gmDownload;
    try {
      if (typeof GM_download === 'function') return GM_download as unknown as GmDownloadFn;
    } catch {
      // 某些管理器会在访问未授权 API 时抛错。
    }
    return undefined;
  }

  private getGmXmlHttpRequest(): GmXmlHttpRequestFn | undefined {
    if (this.options.gmXmlHttpRequest) return this.options.gmXmlHttpRequest;
    try {
      if (typeof GM_xmlhttpRequest === 'function') {
        return GM_xmlhttpRequest as unknown as GmXmlHttpRequestFn;
      }
    } catch {
      // 某些管理器会在访问未授权 API 时抛错。
    }
    return undefined;
  }

  private getShowDirectoryPicker(): ShowDirectoryPicker | undefined {
    if (this.options.showDirectoryPicker) return this.options.showDirectoryPicker;
    const owners: Array<{ showDirectoryPicker?: unknown }> = [];
    try {
      if (typeof unsafeWindow !== 'undefined' && unsafeWindow) {
        owners.push(unsafeWindow as { showDirectoryPicker?: unknown });
      }
    } catch {
      // 某些脚本管理器访问 unsafeWindow 时会抛错，继续尝试 globalThis。
    }
    owners.push(globalThis as { showDirectoryPicker?: unknown });
    for (const owner of owners) {
      let candidate: unknown;
      try {
        candidate = owner.showDirectoryPicker;
      } catch {
        continue;
      }
      if (typeof candidate === 'function') {
        // 必须绑定到句柄所属对象，否则部分浏览器会抛 Illegal invocation。
        return (candidate as ShowDirectoryPicker).bind(owner);
      }
    }
    return undefined;
  }

  private startChannel(): void {
    if (this.channelStarted) return;
    this.channelStarted = true;
    const store = this.getStore();
    if (store.subscribeHistory) {
      if (this.options.broadcastChannel !== null) store.subscribeHistory(id => { void this.queueSync(id); });
      return;
    }
    if (typeof document !== 'undefined' && typeof window !== 'undefined' && this.getStore().getVersion) {
      const check = () => {
        if (!document.hidden) void this.queueSync('', undefined, true);
      };
      document.addEventListener?.('visibilitychange', check);
      window.addEventListener?.('pageshow', check);
    }
    if (this.options.broadcastChannel === null) return;
    try {
      const factory = this.options.broadcastChannel ?? getDefaultBroadcastChannelFactory();
      if (!factory) return;
      const channel = factory(HISTORY_CHANNEL);
      channel.onmessage = event => {
        const data = (event as { data?: { type?: unknown; id?: unknown; version?: unknown } } | null)?.data;
        const id = data?.type === 'history-changed' ? normalizeId(data.id) : '';
        void this.queueSync(id, typeof data?.version === 'number' ? data.version : undefined);
      };
      this.channel = channel;
    } catch {
      // BroadcastChannel 不可用时仅影响跨标签同步，不影响本页下载。
    }
  }

  private queueSync(id: string, version?: number, checkVersion = false): Promise<void> {
    this.syncQueue = this.syncQueue.then(async () => {
      await this.ready();
      if (checkVersion && !this.needsHistoryReload) {
        const current = await withTimeout(this.getStore().getVersion!(), HISTORY_TIMEOUT_MS, RESTORE_TIMEOUT);
        if (current === this.historyVersion) return;
      }
      await this.syncFromExternalChange(id, version);
    }).catch(() => {
      this.needsHistoryReload = true;
    });
    return this.syncQueue;
  }

  private async syncFromExternalChange(id: string, version?: number): Promise<void> {
    const store = this.getStore();
    for (;;) {
      const revision = this.recordsRevision;
      const generation = store.generation?.();
      if (!this.needsHistoryReload && version !== undefined && version <= this.historyVersion) return;
      const contiguous = store.getVersion ? version === this.historyVersion + 1 : true;
      if (id && contiguous && store.get && !this.needsHistoryReload && this.historyGeneration === generation) {
        const record = await withTimeout(store.get(id), HISTORY_TIMEOUT_MS, RESTORE_TIMEOUT).catch(() => null);
        if (revision !== this.recordsRevision || generation !== store.generation?.()) continue;
        if (record?.id === id) {
          const current = this.reconcileRecord(record);
          this.updatePersistence();
          if (version !== undefined) this.historyVersion = version;
          this.upsertRecord(current);
          return;
        }
      }
      // 导入、清空、旧版通知或记录已被清除时，以数据库快照为准。
      const records = await withTimeout(store.load(), HISTORY_TIMEOUT_MS, RESTORE_TIMEOUT);
      if (revision !== this.recordsRevision || generation !== store.generation?.()) continue;
      this.applyHistory(records);
      this.notify({ history: true });
      return;
    }
  }

  private afterHistoryChanged(id?: string, version?: number | void): void {
    try {
      const message = id ? { type: 'history-changed', id } : { type: 'history-changed' };
      this.channel?.postMessage(version === undefined ? message : { ...message, version });
    } catch {
      // 关闭中的标签页可能无法广播，忽略即可。
    }
  }
}

function downloadTarget(post: Post, filename: DownloadBatchItem['filename'], ugoiraSettings: UgoiraConvertSettings) {
  const webm = post.isUgoira && ugoiraSettings.format === 'webm';
  const url = webm ? post.playbackUrl : getDownloadUrl(post);
  if (webm && (!url || !isHttpUrl(url) || !/\.webm$/i.test(new URL(url).pathname))) {
    throw new Error('该动图没有可用的 WebM 视频，请选择其他格式。');
  }
  let requestedName = sanitizeDownloadFilename(
    typeof filename === 'function' ? filename() : filename,
    url,
  );
  if (!url) throw new Error('该帖子没有可下载的文件地址。');
  const convertFormat = post.isUgoira && !webm && ugoiraSettings.format !== 'zip'
    ? ugoiraSettings.format
    : null;
  // 动图（包括选择原始 ZIP）的扩展名都以本次任务固定的格式为准，重试时会重新确定。
  if (post.isUgoira) requestedName = withUgoiraOutputExtension(requestedName, ugoiraSettings.format);
  return { url, requestedName, convertFormat };
}

function getDownloadUrl(post: Post): string {
  // 样图和播放资源不能代替原件。
  if (!post.fileUrl || !isHttpUrl(post.fileUrl)) return '';
  try {
    const url = new URL(post.fileUrl);
    if (post.isUgoira && !/\.zip$/i.test(url.pathname)) return '';
  } catch {
    return '';
  }
  return post.fileUrl;
}

// 读取或导入历史时，每条记录都需要校验，避免逐条查找沙箱全局对象。
const isFiniteNumber = Number.isFinite;

function normalizeId(value: unknown): string {
  if (typeof value === 'string') return value.trim();
  if (typeof value === 'number' && isFiniteNumber(value)) return `${value}`;
  return '';
}

function sanitizeDownloadFilename(filename: string, url: string): string {
  const raw = typeof filename === 'string' ? filename.trim() : '';
  const cleaned = stripControlChars(
    raw.replace(/^.*[\\/]/, '').replace(/[\\/:*?"<>|]/g, '_'),
  ).trim();
  if (cleaned) return cleaned;
  const fallback = lastPathSegment(url);
  return fallback || 'download';
}

function stripControlChars(value: string): string {
  let result = '';
  for (const char of value) {
    const code = char.codePointAt(0) ?? 0;
    result += code < 0x20 || code === 0x7f ? '_' : char;
  }
  return result;
}

function lastPathSegment(url: string): string {
  try {
    const pathname = new URL(url).pathname;
    const segment = pathname.split('/').filter(Boolean).pop() || '';
    return decodeURIComponent(segment);
  } catch {
    return '';
  }
}

function splitFilename(filename: string): { base: string; ext: string } {
  const match = /^(.*?)(\.[^./\\]+)?$/.exec(filename);
  const base = match?.[1] || filename;
  const ext = match?.[2] || '';
  return { base, ext };
}

function reservationKeyFor(directory: FsaDirectoryHandle, name: string): string {
  return `${directory.name}\u0000${name}`;
}

function validateMediaBlob(blob: Blob): string {
  if (blob.size === 0) return '下载失败：服务器返回了空文件。';
  const type = (blob.type || '').toLowerCase();
  if (
    type.startsWith('text/') ||
    type.includes('application/json') ||
    type.includes('application/xml')
  ) {
    return '下载失败：服务器返回的不是媒体文件。';
  }
  return '';
}

async function fileExists(directory: FsaDirectoryHandle, name: string): Promise<boolean> {
  try {
    await directory.getFileHandle(name);
    return true;
  } catch (error) {
    if (isNotFoundError(error)) return false;
    throw error;
  }
}

function isNotFoundError(error: unknown): boolean {
  return !!error && typeof error === 'object' && (error as { name?: unknown }).name === 'NotFoundError';
}

function isAbortError(error: unknown): boolean {
  return !!error && typeof error === 'object' && (error as { name?: unknown }).name === 'AbortError';
}

function isBlob(value: unknown): value is Blob {
  return typeof Blob !== 'undefined' && value instanceof Blob;
}

// Tampermonkey 5.5.1 的下载状态变更事件可能只转发 interrupted，丢失 USER_CANCELED。
// 仅在单文件传输完整且回调没有具体错误时按保存窗口取消处理。
function isUnspecifiedSaveInterruption(error: unknown): boolean {
  if (!error || typeof error !== 'object') return false;
  const info = error as Record<string, unknown>;
  return (info.error === 'not_succeeded' || info.error === 'unknown') &&
    info.details == null && Object.keys(info).every(key => key === 'id' || key === 'error' || key === 'details');
}

// 浏览器和脚本管理器可能把取消原因放在 details.error.current 或 message 中。
// 单独的 not_succeeded 也可能是真实失败，不能直接当成取消。
function isCanceledDownloadError(error: unknown, depth = 0, explicit = false): boolean {
  if (depth > 5) return false;
  if (typeof error === 'string') {
    if (explicit) return /(?:^|[^a-z])(?:user[_ -]?)?cancel(?:l?ed|lation)?(?:$|[^a-z])|取消/i.test(error);
    return /(?:^|[^a-z])(?:user[_ -]?)?(?:cancel(?:l?ed|lation)?|abort(?:ed|error)?)(?:$|[^a-z])|取消|中止/i.test(error);
  }
  if (!error || typeof error !== 'object') return false;
  const info = error as Record<string, unknown>;
  if (info.cancelled === true || info.canceled === true || (!explicit && (isCanceledError(info) || info.aborted === true))) return true;
  return ['error', 'details', 'message', 'reason', 'current', 'code', 'name', 'cause', 'statusText']
    .some((key) => isCanceledDownloadError(info[key], depth + 1, explicit));
}

function isCanceledError(error: unknown): boolean {
  return (
    !!error &&
    typeof error === 'object' &&
    ((error as { name?: unknown }).name === 'AbortError' ||
      (error as { canceled?: unknown }).canceled === true)
  );
}

function createCanceledError(): Error {
  const error = new Error('下载已取消。');
  error.name = 'AbortError';
  (error as Error & { canceled?: boolean }).canceled = true;
  return error;
}

function errorMessage(error: unknown): string {
  if (error instanceof Error) return error.message || error.name;
  if (typeof error === 'string') return error;
  return '未知错误';
}

function normalizeHistory(list: unknown[]): DownloadRecord[] {
  const records: DownloadRecord[] = [];
  for (const item of list) {
    const record = normalizeDownloadRecord(item);
    if (record) records.push(record);
  }
  return records;
}

function normalizeDownloadRecord(value: unknown): DownloadRecord | null {
  if (!value || typeof value !== 'object') return null;
  const source = value as Record<string, unknown>;
  const id = normalizeId(source.id);
  const filename = typeof source.filename === 'string' ? source.filename.trim() : '';
  const url = typeof source.url === 'string' ? source.url.trim() : '';
  const downloadedAt = source.downloadedAt;
  if (!id || !filename || !url || typeof downloadedAt !== 'number' || !isFiniteNumber(downloadedAt)) return null;
  return {
    id,
    filename,
    url,
    downloadedAt,
    ...(typeof source.archive === 'string' && source.archive ? { archive: source.archive } : {}),
    source: typeof source.source === 'string' ? source.source : '',
  };
}

function parseHistoryFile(text: string): DownloadRecord[] {
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    throw new Error('导入失败：文件不是有效的 JSON。');
  }
  let list: unknown[];
  if (Array.isArray(data)) {
    list = data;
  } else if (data && typeof data === 'object' && Array.isArray((data as { records?: unknown }).records)) {
    list = (data as { records: unknown[] }).records;
  } else {
    throw new Error('导入失败：文件格式无效，应为下载记录数组。');
  }
  return list.map((entry, index) => {
    const record = normalizeDownloadRecord(entry);
    if (!record) throw new Error(`导入失败：第 ${index + 1} 条记录缺少必要字段。`);
    return record;
  });
}

function getDefaultBroadcastChannelFactory(): BroadcastChannelFactory | null {
  const ctor = (globalThis as { BroadcastChannel?: unknown }).BroadcastChannel;
  if (typeof ctor !== 'function') return null;
  return (name: string) => new (ctor as new (channelName: string) => BroadcastChannelLike)(name);
}

/** 默认单例，供 UI 直接导入使用。 */
export const downloads = new DownloadManager();
