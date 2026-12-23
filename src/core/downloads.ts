import type { Post } from '../adapters/types';
import { isHttpUrl } from '../utils/url';
import { DEFAULT_UGOIRA_CONVERT_SETTINGS, withUgoiraOutputExtension, type UgoiraConvertSettings } from './ugoira';
import { convertUgoiraZip, type UgoiraConvertTask } from './ugoiraConvert';

// Tampermonkey 的 showDirectoryPicker 通常挂在 unsafeWindow 上，而不是沙箱 window。
declare const unsafeWindow: { showDirectoryPicker?: ShowDirectoryPicker } | undefined;

/**
 * 一条下载历史记录。只在文件成功落盘（GM_download onload 或 FSA 写入 close 成功）后写入。
 */
export interface DownloadRecord {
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
}

/** 批量下载进度。`running` 表示队列是否仍在执行。 */
export interface BatchProgress {
  running: boolean;
  total: number;
  completed: number;
  skipped: number;
  failed: number;
  ignored: number;
  stopping: boolean;
}

export type DownloadPhase = 'downloading' | 'converting' | 'saving';

/** 当前进行中任务的进度；字节进度取决于脚本管理器是否派发 progress 事件。 */
export interface DownloadProgress {
  postId: string;
  filename: string;
  phase: DownloadPhase;
  loaded: number;
  total: number;
  lengthComputable: boolean;
  /** 转换器报告的 0-100；不支持回报进度的格式为 null。 */
  conversionProgress: number | null;
}

export interface DownloadBatchItem {
  post: Post;
  filename: string | (() => string);
}

/**
 * 历史持久化抽象。默认由 IndexedDB 实现；测试注入内存实现，避免新增依赖。
 */
export interface DownloadHistoryStore {
  load(): Promise<DownloadRecord[]>;
  add(record: DownloadRecord): Promise<void>;
  replaceAll(records: DownloadRecord[]): Promise<void>;
  /** 可选：只 put 新增记录、不 clear，避免导入时抹掉其他标签页的新记录。 */
  merge?(records: DownloadRecord[]): Promise<void>;
  clear(): Promise<void>;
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
  createWritable(): Promise<FsaWritableStream>;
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

interface GmProgressEvent {
  loaded?: unknown;
  total?: unknown;
  lengthComputable?: unknown;
}

interface GmXmlHttpRequestDetails {
  method: 'GET';
  url: string;
  timeout: number;
  anonymous?: boolean;
  headers?: Record<string, string>;
  responseType?: string;
  onprogress?: (event: GmProgressEvent) => void;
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
  onprogress?: (event: GmProgressEvent) => void;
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
  /** 自定义 ugoira 转换实现；默认使用内置转换器。 */
  convertUgoira?: (task: UgoiraConvertTask) => Promise<Blob>;
}

const DOWNLOAD_TIMEOUT_MS = 120000;
const HISTORY_TIMEOUT_MS = 10000;
const TIMEOUT_MESSAGE = '下载超时，请稍后重试。';
const RESTORE_TIMEOUT = '读取下载记录或保存位置超时，请重试。';
class DownloadTimeoutError extends Error {}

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

function runGmRequest<T>(start: (resolve: (value: T) => void, reject: (error: Error) => void) => unknown): Promise<T> {
  let handle: unknown;
  const task = new Promise<T>((resolve, reject) => {
    handle = start(resolve, reject);
  });
  return withTimeout(task, DOWNLOAD_TIMEOUT_MS, TIMEOUT_MESSAGE, () => {
    (handle as { abort?: () => void } | undefined)?.abort?.();
  });
}

type DownloadChange =
  | { postId: string; history?: boolean; progress?: boolean }
  | { history: true }
  | undefined;
const HISTORY_CHANNEL = 'danbooru-masonry.downloads';
const DB_NAME = 'danbooru-masonry';
const DB_VERSION = 1;
const RECORDS_STORE = 'downloads';
const META_STORE = 'meta';
const DIRECTORY_KEY = 'directory';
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

  async load(): Promise<DownloadRecord[]> {
    const db = await this.open();
    return new Promise<DownloadRecord[]>((resolve, reject) => {
      const tx = db.transaction(RECORDS_STORE, 'readonly');
      const request = tx.objectStore(RECORDS_STORE).getAll();
      request.onsuccess = () => {
        const raw: unknown = request.result;
        const list = Array.isArray(raw) ? raw : [];
        const records: DownloadRecord[] = [];
        for (const item of list) {
          const record = normalizeDownloadRecord(item);
          if (record) records.push(record);
        }
        resolve(records);
      };
      request.onerror = () => reject(new Error(errorMessage(request.error)));
    });
  }

  async add(record: DownloadRecord): Promise<void> {
    const db = await this.open();
    return new Promise<void>((resolve, reject) => {
      const tx = db.transaction(RECORDS_STORE, 'readwrite');
      tx.objectStore(RECORDS_STORE).put(record);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(new Error(errorMessage(tx.error)));
      tx.onabort = () => reject(new Error(errorMessage(tx.error)));
    });
  }

  async replaceAll(records: DownloadRecord[]): Promise<void> {
    const db = await this.open();
    return new Promise<void>((resolve, reject) => {
      const tx = db.transaction(RECORDS_STORE, 'readwrite');
      const store = tx.objectStore(RECORDS_STORE);
      store.clear();
      for (const record of records) store.put(record);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(new Error(errorMessage(tx.error)));
      tx.onabort = () => reject(new Error(errorMessage(tx.error)));
    });
  }

  async merge(records: DownloadRecord[]): Promise<void> {
    if (records.length === 0) return;
    const db = await this.open();
    return new Promise<void>((resolve, reject) => {
      const tx = db.transaction(RECORDS_STORE, 'readwrite');
      const store = tx.objectStore(RECORDS_STORE);
      for (const record of records) store.put(record);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(new Error(errorMessage(tx.error)));
      tx.onabort = () => reject(new Error(errorMessage(tx.error)));
    });
  }

  async clear(): Promise<void> {
    return this.replaceAll([]);
  }

  async loadDirectoryHandle(): Promise<FsaDirectoryHandle | null> {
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
    stopping: false,
  };
  /** 已选择目录的显示名；为空表示使用 GM_download 浏览器下载。 */
  directoryName = '';
  /** 历史或目录句柄持久化失败时的可展示错误；非空表示当前没有持久化保障。 */
  persistenceError = '';
  /** 最近一次持久化操作是否成功；IndexedDB 不可用时为 false。 */
  persistenceAvailable = true;
  /** 动图（ugoira）转换设置；由界面在状态加载或设置变化时同步。 */
  ugoiraSettings: UgoiraConvertSettings = { ...DEFAULT_UGOIRA_CONVERT_SETTINGS };

  private readonly options: DownloadManagerOptions;
  private readonly listeners = new Set<(change: DownloadChange) => void>();
  private readonly inFlight = new Map<string, Promise<'downloaded' | 'skipped'>>();
  private readonly progressById = new Map<string, DownloadProgress>();
  private readonly batchItemStates = new Map<
    string,
    'pending' | 'completed' | 'skipped' | 'failed' | 'ignored'
  >();
  private readonly recordIds = new Set<string>();
  private readonly reservedNames = new Set<string>();
  private recordsRevision = 0;
  private directoryHandle: FsaDirectoryHandle | null = null;
  private store: DownloadHistoryStore | null = null;
  private readyPromise: Promise<void> | null = null;
  private channel: BroadcastChannelLike | null = null;
  private channelStarted = false;

  constructor(options: DownloadManagerOptions = {}) {
    this.options = options;
  }

  private getStore(): DownloadHistoryStore {
    if (this.options.store) return this.options.store;
    this.store ??= new IndexedDbDownloadStore();
    return this.store;
  }

  private now(): number {
    return this.options.now ? this.options.now() : Date.now();
  }

  has(id: string): boolean {
    const key = normalizeId(id);
    return !!key && this.recordIds.has(key);
  }

  private setRecords(records: DownloadRecord[]): void {
    this.recordsRevision += 1;
    this.records = records;
    this.recordIds.clear();
    for (const record of records) this.recordIds.add(record.id);
    // 历史恢复/导入/跨标签同步得到的新记录说明这些图片已在磁盘上，移除对应失败。
    this.pruneFailures();
  }

  /** 移除所有已在历史中的失败记录（调用方负责后续的 history 通知）。 */
  private pruneFailures(): void {
    if (this.failures.size === 0) return;
    for (const id of [...this.failures.keys()]) {
      if (this.recordIds.has(id)) this.removeFailure(id, 'completed');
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

  isDownloading(id: string): boolean {
    return this.inFlight.has(normalizeId(id));
  }

  progressFor(id: string): DownloadProgress | undefined {
    const progress = this.progressById.get(normalizeId(id));
    return progress ? { ...progress } : undefined;
  }

  activeProgress(): DownloadProgress[] {
    return [...this.progressById.values()].map((progress) => ({ ...progress }));
  }

  private setProgressFilename(id: string, filename: string): void {
    const progress = this.progressById.get(id);
    if (!progress || !filename || progress.filename === filename) return;
    progress.filename = filename;
    this.notify({ postId: id, progress: true });
  }

  private setProgressPhase(id: string, phase: DownloadPhase): void {
    const progress = this.progressById.get(id);
    if (!progress || progress.phase === phase) return;
    progress.phase = phase;
    progress.conversionProgress = null;
    if (phase === 'downloading' || phase === 'converting') {
      progress.loaded = 0;
      progress.total = 0;
      progress.lengthComputable = false;
    }
    this.notify({ postId: id, progress: true });
  }

  private reportDownloadProgress(id: string, event: GmProgressEvent | null | undefined): void {
    const progress = this.progressById.get(id);
    if (!progress || !event) return;
    const loaded =
      typeof event.loaded === 'number' && Number.isFinite(event.loaded) && event.loaded >= 0
        ? event.loaded
        : progress.loaded;
    const total =
      typeof event.total === 'number' && Number.isFinite(event.total) && event.total > 0
        ? event.total
        : progress.total;
    const lengthComputable = event.lengthComputable === true || total > 0;
    if (
      loaded === progress.loaded
      && total === progress.total
      && lengthComputable === progress.lengthComputable
    ) return;
    progress.loaded = loaded;
    progress.total = total;
    progress.lengthComputable = lengthComputable;
    this.notify({ postId: id, progress: true });
  }

  private reportConversionProgress(id: string, value: number): void {
    const progress = this.progressById.get(id);
    if (!progress || !Number.isFinite(value)) return;
    const percent = Math.max(0, Math.min(100, Math.round(value)));
    if (progress.conversionProgress === percent) return;
    progress.conversionProgress = percent;
    this.notify({ postId: id, progress: true });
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
    await this.restoreDirectory();
  }

  private async reloadHistory(): Promise<void> {
    const revision = this.recordsRevision;
    try {
      const records = await withTimeout(this.getStore().load(), HISTORY_TIMEOUT_MS, RESTORE_TIMEOUT);
      if (revision !== this.recordsRevision) {
        // 期间有本地下载/导入写入，保留更新的内存记录，避免被旧快照覆盖。
        this.notify();
        return;
      }
      this.setRecords(records.sort((a, b) => b.downloadedAt - a.downloadedAt));
      this.persistenceAvailable = true;
      this.persistenceError = '';
    } catch (error) {
      if (error instanceof DownloadTimeoutError) throw error;
      this.persistenceAvailable = false;
      this.persistenceError = describePersistenceError(error);
    }
    this.notify({ history: true });
  }

  private async restoreDirectory(): Promise<void> {
    try {
      const handle = await withTimeout(this.getStore().loadDirectoryHandle(), HISTORY_TIMEOUT_MS, RESTORE_TIMEOUT);
      if (handle) {
        this.directoryHandle = handle;
        this.directoryName = handle.name || '';
        this.notify();
      }
    } catch (error) {
      if (error instanceof DownloadTimeoutError) throw error;
      if (!this.persistenceError) {
        this.persistenceAvailable = false;
        this.persistenceError = describePersistenceError(error);
        this.notify();
      }
    }
  }

  /**
   * 下载单个帖子。同 id 进行中复用同一个 Promise；已记录返回 skipped。
   * 只有成功落盘后才写入历史，失败时 reject。
   * `force` 用于用户确认后的重新下载：跳过“已在历史中”的检查。
   */
  download(
    post: Post,
    filename: DownloadBatchItem['filename'],
    options: { force?: boolean } = {},
  ): Promise<'downloaded' | 'skipped'> {
    const id = normalizeId(post?.id);
    if (!id) return Promise.reject(new Error('帖子缺少 ID，无法下载。'));
    const existing = this.inFlight.get(id);
    if (existing) return existing;
    if (this.has(id) && !options.force) {
      // 已在历史中：清除可能残留的失败标记，按跳过处理。
      if (this.removeFailure(id, 'completed')) this.notify({ postId: id });
      return Promise.resolve('skipped');
    }
    this.progressById.set(id, {
      postId: id,
      filename: typeof filename === 'string' ? filename : '',
      phase: 'downloading',
      loaded: 0,
      total: 0,
      lengthComputable: false,
      conversionProgress: null,
    });
    const task = this.runDownload(post, id, filename, options.force === true).finally(() => {
      this.inFlight.delete(id);
      this.progressById.delete(id);
      this.notify({ postId: id });
    });
    this.inFlight.set(id, task);
    this.notify({ postId: id });
    return task;
  }

  /** 重新下载已下载过的帖子：跳过已下载判断，成功后用新记录替换旧记录。 */
  redownload(post: Post, filename: DownloadBatchItem['filename']): Promise<'downloaded' | 'skipped'> {
    return this.download(post, filename, { force: true });
  }

  /**
   * 重试一条失败记录：复用 download 流程。失败记录会保留到真正成功为止；
   * 若没有对应的失败记录则 reject。
   */
  retryFailed(id: string): Promise<'downloaded' | 'skipped'> {
    const key = normalizeId(id);
    const failure = key ? this.failures.get(key) : undefined;
    if (!failure) return Promise.reject(new Error('没有可重试的下载失败。'));
    return this.download(failure.post, failure.filename);
  }

  /** 串行执行批量下载。单项失败继续执行，不中断整个队列。 */
  async downloadBatch(items: DownloadBatchItem[]): Promise<void> {
    if (this.batch.running) throw new Error('已有一个批量下载任务正在进行。');
    this.batchItemStates.clear();
    for (const item of items) {
      const id = normalizeId(item.post?.id);
      if (id) this.batchItemStates.set(id, 'pending');
    }
    this.batch.running = true;
    this.batch.total = items.length;
    this.batch.completed = 0;
    this.batch.skipped = 0;
    this.batch.failed = 0;
    this.batch.ignored = 0;
    this.batch.stopping = false;
    this.notify();
    try {
      for (const item of items) {
        if (this.batch.stopping) break;
        const id = normalizeId(item.post?.id);
        try {
          const result = await this.download(item.post, item.filename);
          if (result === 'downloaded') {
            if (id) this.batchItemStates.set(id, 'completed');
            this.batch.completed += 1;
          } else {
            if (id) this.batchItemStates.set(id, 'skipped');
            this.batch.skipped += 1;
          }
        } catch (error) {
          if (id) this.batchItemStates.set(id, 'failed');
          this.batch.failed += 1;
          console.warn('[Danbooru Masonry] batch download failed:', error);
        }
        this.notify();
      }
    } finally {
      this.batch.running = false;
      this.batch.stopping = false;
      this.notify();
    }
  }

  /** 停止批量：未开始的任务不再启动，当前下载继续完成。 */
  stopBatch(): void {
    if (!this.batch.running) return;
    this.batch.stopping = true;
    this.notify();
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
      throw new Error(`选择下载文件夹失败：${errorMessage(error)}`);
    }
    if (!handle || typeof handle.getFileHandle !== 'function') {
      throw new Error('选择下载文件夹失败：目录句柄无效。');
    }
    this.directoryHandle = handle;
    this.directoryName = handle.name || '';
    this.notify();
    try {
      await this.getStore().saveDirectoryHandle(handle);
      this.persistenceAvailable = true;
      this.persistenceError = '';
    } catch (error) {
      this.handlePersistenceError(error);
    }
  }

  /** 恢复为浏览器下载（GM_download），并清除已保存的目录句柄。 */
  async useBrowserDirectory(): Promise<void> {
    this.directoryHandle = null;
    this.directoryName = '';
    this.notify();
    try {
      await this.getStore().saveDirectoryHandle(null);
    } catch (error) {
      this.handlePersistenceError(error);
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
  async importHistory(text: string): Promise<number> {
    const imported = parseHistoryFile(text);
    const known = new Set(this.records.map((record) => record.id));
    const additions: DownloadRecord[] = [];
    for (const record of imported) {
      if (known.has(record.id)) continue;
      known.add(record.id);
      additions.push(record);
    }
    if (additions.length === 0) return 0;
    const merged = [...additions, ...this.records].sort(
      (a, b) => b.downloadedAt - a.downloadedAt,
    );
    try {
      const store = this.getStore();
      if (store.merge) await store.merge(additions);
      else await store.replaceAll(merged);
      this.persistenceAvailable = true;
      this.persistenceError = '';
    } catch (error) {
      this.persistenceAvailable = false;
      this.persistenceError = `导入的下载历史未能写入：${describePersistenceError(error)}`;
      this.notify();
      throw new Error(this.persistenceError);
    }
    this.setRecords(merged);
    this.notify({ history: true });
    this.afterHistoryChanged();
    return additions.length;
  }

  /** 清空历史记录（只删记录，不删除已下载文件）。 */
  async clearHistory(): Promise<void> {
    try {
      await this.getStore().clear();
    } catch (error) {
      this.persistenceAvailable = false;
      this.persistenceError = `清空下载历史失败：${describePersistenceError(error)}`;
      this.notify();
      throw new Error(this.persistenceError);
    }
    this.setRecords([]);
    this.persistenceAvailable = true;
    this.persistenceError = '';
    this.notify({ history: true });
    this.afterHistoryChanged();
  }

  private async runDownload(
    post: Post,
    id: string,
    filename: DownloadBatchItem['filename'],
    force = false,
  ): Promise<'downloaded' | 'skipped'> {
    // 刷新后首次单图下载前先恢复历史与目录，避免重复下载或落错目录。
    let requestedName = typeof filename === 'string' ? filename : '';
    try {
      await this.ready();
      if (this.has(id) && !force) {
        // 已在历史中：清除旧的失败标记，按跳过处理。
        if (this.removeFailure(id, 'completed')) this.notify({ postId: id });
        return 'skipped';
      }
      const url = getDownloadUrl(post);
      requestedName = sanitizeDownloadFilename(
        typeof filename === 'function' ? filename() : filename,
        url,
      );
      this.setProgressFilename(id, requestedName);
      if (!url) throw new Error('该帖子没有可下载的文件地址。');
      const convertFormat = post.isUgoira && this.ugoiraSettings.format !== 'zip'
        ? this.ugoiraSettings.format
        : null;
      if (convertFormat) requestedName = withUgoiraOutputExtension(requestedName, convertFormat);
      let savedName: string;
      if (convertFormat) {
        const blob = await this.convertUgoira(post, url, id);
        if (this.directoryHandle) {
          savedName = await this.saveBlobWithDirectory(blob, requestedName, id);
        } else {
          await this.saveBlobWithGmDownload(blob, requestedName, id);
          savedName = requestedName;
        }
      } else if (this.directoryHandle) {
        savedName = await this.saveWithDirectory(url, requestedName, id);
      } else {
        await this.saveWithGmDownload(url, requestedName, id);
        savedName = requestedName;
      }
      // 保存成功：清除此前同 id 的失败记录。
      this.removeFailure(id, 'completed');
      this.progressById.delete(id);
      const record: DownloadRecord = {
        id,
        filename: savedName,
        url,
        downloadedAt: this.now(),
        source: typeof post.source === 'string' ? post.source : '',
      };
      // 文件已保存，立即更新勾选状态。只有跨标签页并发保存同一张图时才需去重。
      this.recordsRevision += 1;
      if (this.recordIds.has(id)) this.records = this.records.filter((item) => item.id !== id);
      this.records.unshift(record);
      this.recordIds.add(id);
      this.notify({ postId: id, history: true });
      try {
        await withTimeout(this.getStore().add(record), HISTORY_TIMEOUT_MS, 'IndexedDB 写入超时');
        this.persistenceAvailable = true;
        this.persistenceError = '';
        this.afterHistoryChanged();
      } catch (error) {
        this.persistenceAvailable = false;
        this.persistenceError = `文件已保存，但下载历史未能写入：${describePersistenceError(error)}`;
      }
      return 'downloaded';
    } catch (error) {
      // 明确取消（用户中止）不计入失败；其余错误按帖子 id 去重记录，保留最近一次。
      if (!isCanceledError(error) && !this.has(id)) {
        this.recordFailure(
          post,
          id,
          requestedName || sanitizeDownloadFilename('', getDownloadUrl(post)),
          errorMessage(error),
        );
      }
      throw error;
    }
  }

  private async convertUgoira(post: Post, url: string, id: string): Promise<Blob> {
    const zipBlob = await this.fetchBlob(url, id);
    this.setProgressPhase(id, 'converting');
    const convert = this.options.convertUgoira ?? convertUgoiraZip;
    try {
      return await convert({
        postId: post.id,
        zipBlob,
        settings: this.ugoiraSettings,
        origin: typeof location !== 'undefined' ? location.origin : '',
        onProgress: (progress) => this.reportConversionProgress(id, progress),
      });
    } catch (error) {
      if (isCanceledError(error)) throw error;
      throw new Error(`动图转换失败：${errorMessage(error)}`);
    }
  }

  private async saveWithDirectory(url: string, filename: string, id: string): Promise<string> {
    const directory = await this.requireDirectoryHandle();
    await this.ensurePermission(directory);
    const blob = await this.fetchBlob(url, id);
    this.setProgressPhase(id, 'saving');
    return this.saveBlobToDirectory(directory, blob, filename);
  }

  private async saveBlobWithDirectory(blob: Blob, filename: string, id: string): Promise<string> {
    this.setProgressPhase(id, 'saving');
    const directory = await this.requireDirectoryHandle();
    await this.ensurePermission(directory);
    return this.saveBlobToDirectory(directory, blob, filename);
  }

  private async saveBlobToDirectory(
    directory: FsaDirectoryHandle,
    blob: Blob,
    filename: string,
  ): Promise<string> {
    const savedName = await this.getAvailableFilename(directory, filename);
    const reservationKey = reservationKeyFor(directory, savedName);
    try {
      const fileHandle = await withTimeout(directory.getFileHandle(savedName, { create: true }));
      const writable = await withTimeout(fileHandle.createWritable());
      try {
        await withTimeout(writable.write(blob));
        await withTimeout(writable.close());
      } catch (error) {
        // 中止写入也可能挂起，不能让清理操作阻塞队列。
        void writable.abort().catch(() => {});
        throw new Error(`写入文件失败：${errorMessage(error)}`);
      }
      return savedName;
    } finally {
      this.reservedNames.delete(reservationKey);
    }
  }

  private async fetchBlob(url: string, id: string): Promise<Blob> {
    const response = await runGmRequest<GmXmlHttpResponse>((resolve, reject) => {
      const request = this.getGmXmlHttpRequest();
      if (!request) {
        reject(new Error('当前脚本管理器不支持获取文件内容（缺少 GM_xmlhttpRequest）。'));
        return;
      }
      try {
        return request({
          method: 'GET',
          url,
          timeout: DOWNLOAD_TIMEOUT_MS,
          anonymous: false,
          headers: {},
          responseType: 'blob',
          onprogress: (event) => this.reportDownloadProgress(id, event),
          onload: resolve,
          onerror: () => reject(new Error('下载失败：网络错误。')),
          ontimeout: () => reject(new Error(TIMEOUT_MESSAGE)),
          onabort: () => reject(createCanceledError()),
        });
      } catch (error) {
        reject(new Error(`下载失败：${errorMessage(error)}`));
      }
    });
    const status = response?.status ?? 0;
    if (status < 200 || status >= 300) throw new Error(`下载失败：服务器返回 HTTP ${status}。`);
    const body = response.response;
    if (body == null) throw new Error('下载失败：服务器没有返回文件内容。');
    const blob = isBlob(body) ? body : new Blob([body as BlobPart]);
    const mediaError = validateMediaBlob(blob);
    if (mediaError) throw new Error(mediaError);
    return blob;
  }

  private saveWithGmDownload(url: string, filename: string, id: string): Promise<void> {
    return runGmRequest<void>((resolve, reject) => {
      const download = this.getGmDownload();
      if (!download) {
        reject(new Error('当前脚本管理器不支持 GM_download。'));
        return;
      }
      try {
        return download({
          url,
          name: filename,
          saveAs: false,
          onprogress: (event) => this.reportDownloadProgress(id, event),
          onload: () => resolve(),
          onerror: (error) =>
            reject(
              isCanceledDownloadError(error)
                ? createCanceledError()
                : new Error('下载失败，请稍后重试。'),
            ),
          ontimeout: () => reject(new Error(TIMEOUT_MESSAGE)),
          onabort: () => reject(createCanceledError()),
        });
      } catch (error) {
        reject(
          isCanceledDownloadError(error)
            ? createCanceledError()
            : new Error(`下载失败：${errorMessage(error)}`),
        );
      }
    });
  }

  private async saveBlobWithGmDownload(blob: Blob, filename: string, id: string): Promise<void> {
    this.setProgressPhase(id, 'saving');
    const objectUrl = URL.createObjectURL(blob);
    try {
      await runGmRequest<void>((resolve, reject) => {
        const download = this.getGmDownload();
        if (!download) {
          reject(new Error('当前脚本管理器不支持 GM_download。'));
          return;
        }
        try {
          return download({
            url: objectUrl,
            name: filename,
            saveAs: false,
            onload: () => resolve(),
            onerror: (error) =>
              reject(
                isCanceledDownloadError(error)
                  ? createCanceledError()
                  : new Error('下载失败，请稍后重试。'),
              ),
            ontimeout: () => reject(new Error(TIMEOUT_MESSAGE)),
            onabort: () => reject(createCanceledError()),
          });
        } catch (error) {
          reject(
            isCanceledDownloadError(error)
              ? createCanceledError()
              : new Error(`下载失败：${errorMessage(error)}`),
          );
        }
      });
    } finally {
      try {
        URL.revokeObjectURL(objectUrl);
      } catch {
        // 某些环境没有对象 URL 的撤销能力。
      }
    }
  }

  private async requireDirectoryHandle(): Promise<FsaDirectoryHandle> {
    if (!this.directoryHandle) {
      try {
        const handle = await this.getStore().loadDirectoryHandle();
        if (handle) {
          this.directoryHandle = handle;
          this.directoryName = handle.name || '';
        }
      } catch (error) {
        this.handlePersistenceError(error);
      }
    }
    if (!this.directoryHandle) {
      throw new Error('尚未选择下载文件夹，请先选择本地文件夹。');
    }
    return this.directoryHandle;
  }

  private async ensurePermission(handle: FsaDirectoryHandle): Promise<void> {
    const descriptor = { mode: 'readwrite' as const };
    let state = 'granted';
    if (handle.queryPermission) {
      try {
        state = await withTimeout(handle.queryPermission(descriptor));
      } catch (error) {
        if (error instanceof DownloadTimeoutError) throw error;
        state = 'prompt';
      }
    }
    if (state === 'granted') return;
    if (handle.requestPermission) {
      try {
        state = await withTimeout(handle.requestPermission(descriptor));
      } catch (error) {
        throw new Error(`未能获得文件夹写入权限：${errorMessage(error)}`);
      }
    } else {
      state = 'denied';
    }
    if (state !== 'granted') {
      throw new Error('未获得文件夹写入权限，请重新选择下载文件夹。');
    }
  }

  private async getAvailableFilename(
    directory: FsaDirectoryHandle,
    filename: string,
  ): Promise<string> {
    const { base, ext } = splitFilename(filename);
    for (let index = 0; index < 10000; index += 1) {
      const candidate = index === 0 ? `${base}${ext}` : `${base} (${index})${ext}`;
      const key = reservationKeyFor(directory, candidate);
      if (await withTimeout(fileExists(directory, candidate))) continue;
      if (this.reservedNames.has(key)) continue;
      this.reservedNames.add(key);
      return candidate;
    }
    throw new Error('无法为文件生成不重复的名称。');
  }

  private handlePersistenceError(error: unknown): void {
    this.persistenceAvailable = false;
    this.persistenceError = describePersistenceError(error);
    this.notify();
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
    const owner =
      typeof unsafeWindow !== 'undefined' && unsafeWindow
        ? (unsafeWindow as { showDirectoryPicker?: unknown })
        : (globalThis as { showDirectoryPicker?: unknown });
    const candidate = owner.showDirectoryPicker;
    if (typeof candidate !== 'function') return undefined;
    // 必须绑定到句柄所属对象，否则部分浏览器会抛 Illegal invocation。
    return (candidate as ShowDirectoryPicker).bind(owner);
  }

  private startChannel(): void {
    if (this.channelStarted) return;
    this.channelStarted = true;
    if (this.options.broadcastChannel === null) return;
    try {
      const factory = this.options.broadcastChannel ?? getDefaultBroadcastChannelFactory();
      if (!factory) return;
      const channel = factory(HISTORY_CHANNEL);
      channel.onmessage = () => {
        void this.syncFromExternalChange();
      };
      this.channel = channel;
    } catch {
      // BroadcastChannel 不可用时仅影响跨标签同步，不影响本页下载。
    }
  }

  private async syncFromExternalChange(): Promise<void> {
    const revision = this.recordsRevision;
    try {
      const records = await this.getStore().load();
      if (revision !== this.recordsRevision) return;
      this.setRecords(records.sort((a, b) => b.downloadedAt - a.downloadedAt));
      this.persistenceAvailable = true;
      this.persistenceError = '';
      this.notify({ history: true });
    } catch {
      // 另一个标签页的写入失败会由它自己报告；这里保持现有内存缓存。
    }
  }

  private afterHistoryChanged(): void {
    try {
      this.channel?.postMessage({ type: 'history-changed' });
    } catch {
      // 关闭中的标签页可能无法广播，忽略即可。
    }
  }
}

function getDownloadUrl(post: Post): string {
  for (const candidate of [post.fileUrl, post.largeUrl, post.sampleUrl, post.viewerUrl]) {
    if (typeof candidate === 'string' && isHttpUrl(candidate)) return candidate;
  }
  return '';
}

function normalizeId(value: unknown): string {
  if (typeof value === 'string') return value.trim();
  if (typeof value === 'number' && Number.isFinite(value)) return String(value);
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

function isCanceledDownloadError(error: unknown): boolean {
  if (isCanceledError(error)) return true;
  if (error && typeof error === 'object' && 'details' in error && /user_cancel/i.test(String(error.details))) return true;
  const value =
    error && typeof error === 'object' && 'error' in error
      ? String((error as { error?: unknown }).error ?? '')
      : String(error ?? '');
  // 只把明确的取消/中止视为用户取消。`not_succeeded` 是通用失败，
  // 可能是真实网络错误，必须记录下来供用户重试。
  return /cancel|abort/i.test(value);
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

function describePersistenceError(error: unknown): string {
  const message = errorMessage(error);
  if (/indexeddb|indexed db|数据库|indexeddb/i.test(message)) return message;
  return `下载历史无法保存到浏览器 IndexedDB：${message}`;
}

function normalizeDownloadRecord(value: unknown): DownloadRecord | null {
  if (!value || typeof value !== 'object') return null;
  const source = value as Record<string, unknown>;
  const id = normalizeId(source.id);
  const filename = typeof source.filename === 'string' ? source.filename.trim() : '';
  const url = typeof source.url === 'string' ? source.url.trim() : '';
  const downloadedAt =
    typeof source.downloadedAt === 'number' && Number.isFinite(source.downloadedAt)
      ? source.downloadedAt
      : NaN;
  if (!id || !filename || !url || !Number.isFinite(downloadedAt)) return null;
  return {
    id,
    filename,
    url,
    downloadedAt,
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
