import { unzipSync } from 'fflate';
import { DownloadArchive } from './downloadArchive';
import { afterEach, describe, expect, it, vi } from 'vitest';

import type { Post } from '../adapters/types';
import {
  DownloadManager,
  type DownloadHistoryStore,
  type DownloadManagerOptions,
  type DownloadRecord,
  type FsaDirectoryHandle,
  type FsaFileHandle,
  type FsaWritableStream,
} from './downloads';
import { DEFAULT_UGOIRA_CONVERT_SETTINGS, type UgoiraConvertSettings } from './ugoira';
import type { UgoiraConvertTask } from './ugoiraConvert';
import { discardQueues, readSingleQueues, type SavedQueue } from './downloadQueue';
import { DEFAULT_DOWNLOAD_FILENAME_TEMPLATES } from './state';

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

function makePost(overrides: Partial<Post> = {}): Post {
  return {
    id: '1',
    raw: {},
    fileUrl: 'https://cdn.donmai.us/original/1.png',
    largeUrl: '',
    sampleUrl: '',
    previewUrl: '',
    thumbnailUrl: '',
    playbackUrl: '',
    listUrl: '',
    viewerUrl: 'https://danbooru.donmai.us/posts/1',
    width: 100,
    height: 100,
    aspectRatio: 1,
    tags: [],
    tagGroups: { artist: [], copyright: [], character: [], general: [], meta: [] },
    rating: 'g',
    score: 0,
    source: 'https://example.com/p/1',
    fileExt: 'png',
    isVideo: false,
    isUgoira: false,
    favorited: false,
    available: true,
    ...overrides,
  };
}

class MemoryStore implements DownloadHistoryStore {
  records: DownloadRecord[] = [];
  handle: FsaDirectoryHandle | null = null;
  failLoad = false;
  failAdd = false;
  failReplace = false;

  async load(): Promise<DownloadRecord[]> {
    if (this.failLoad) throw new Error('IndexedDB unavailable');
    return this.records.map((record) => ({ ...record }));
  }

  async add(record: DownloadRecord): Promise<void> {
    if (this.failAdd) throw new Error('QuotaExceededError');
    this.records = [record, ...this.records.filter((item) => item.id !== record.id)];
  }

  async replaceAll(records: DownloadRecord[]): Promise<void> {
    if (this.failReplace) throw new Error('IndexedDB unavailable');
    this.records = records.map((record) => ({ ...record }));
  }

  async clear(): Promise<void> {
    this.records = [];
  }

  async loadDirectoryHandle(): Promise<FsaDirectoryHandle | null> {
    return this.handle;
  }

  async saveDirectoryHandle(handle: FsaDirectoryHandle | null): Promise<void> {
    this.handle = handle;
  }
}

class FakeWritable implements FsaWritableStream {
  chunks: unknown[] = [];
  closed = false;
  aborted = false;
  failOnWrite = false;

  async write(data: unknown): Promise<void> {
    if (this.failOnWrite) throw new Error('磁盘已满');
    this.chunks.push(data);
  }

  async close(): Promise<void> {
    if (this.failOnWrite) throw new Error('磁盘已满');
    this.closed = true;
  }

  async abort(): Promise<void> {
    this.aborted = true;
  }
}

class FakeFileHandle implements FsaFileHandle {
  readonly kind = 'file';
  constructor(
    readonly name: string,
    private readonly writable: FakeWritable,
  ) {}

  async getFile() { return { size: 0 }; }

  async createWritable(): Promise<FsaWritableStream> {
    return this.writable;
  }
}

class FakeDirectoryHandle implements FsaDirectoryHandle {
  readonly kind = 'directory';
  readonly files = new Map<string, FakeFileHandle>();
  readonly writables = new Map<string, FakeWritable>();
  permission = 'granted';
  permissionRequests = 0;
  failNextWrite = false;

  constructor(readonly name: string) {}

  async getFileHandle(name: string, options?: { create?: boolean }): Promise<FsaFileHandle> {
    const existing = this.files.get(name);
    if (existing) return existing;
    if (!options?.create) {
      const error = new Error('NotFound');
      error.name = 'NotFoundError';
      throw error;
    }
    const writable = new FakeWritable();
    writable.failOnWrite = this.failNextWrite;
    this.failNextWrite = false;
    const file = new FakeFileHandle(name, writable);
    this.files.set(name, file);
    this.writables.set(name, writable);
    return file;
  }

  addExisting(name: string): FakeWritable {
    const writable = new FakeWritable();
    this.files.set(name, new FakeFileHandle(name, writable));
    this.writables.set(name, writable);
    return writable;
  }

  async queryPermission(): Promise<string> {
    return this.permission;
  }

  async requestPermission(): Promise<string> {
    this.permissionRequests += 1;
    return this.permission;
  }
}

interface GmDownloadDetailsLike {
  url: string;
  name?: string;
  saveAs?: boolean;
  onprogress?: (event?: unknown) => void;
  onload?: () => void;
  onerror?: (error?: unknown) => void;
  ontimeout?: () => void;
  onabort?: () => void;
}

function createGmDownload() {
  const calls: GmDownloadDetailsLike[] = [];
  const fn = (details: GmDownloadDetailsLike) => {
    calls.push(details);
    return { abort: () => details.onabort?.() };
  };
  return { calls, fn };
}

interface GmXhrDetailsLike {
  url: string;
  responseType?: string;
  timeout?: number;
  onprogress?: (event?: unknown) => void;
  onload?: (response: { status: number; response?: unknown }) => void;
  onerror?: () => void;
  ontimeout?: () => void;
  onabort?: () => void;
}

function createGmXhr(response: { status: number; response?: unknown }) {
  const calls: GmXhrDetailsLike[] = [];
  const fn = (details: GmXhrDetailsLike) => {
    calls.push(details);
    void Promise.resolve().then(() => details.onload?.(response));
    return {};
  };
  return { calls, fn };
}

function createManager(overrides: Partial<DownloadManagerOptions> = {}) {
  const store = new MemoryStore();
  const gm = createGmDownload();
  const xhr = createGmXhr({ status: 200, response: new Blob(['image-bytes']) });
  const manager = new DownloadManager({
    store,
    gmDownload: gm.fn,
    gmXmlHttpRequest: xhr.fn,
    broadcastChannel: null,
    now: () => 1000,
    ...overrides,
  });
  return { manager, store, gm, xhr };
}

const tick = () => new Promise((resolve) => setTimeout(resolve, 0));

describe('DownloadManager.download', () => {
  it('blocks invalid restored folders before conversion or batch submission until explicitly reset', async () => {
    const { manager, store, gm, xhr } = createManager();
    store.handle = { name: 'old' } as FsaDirectoryHandle;
    await manager.ready();
    expect(manager.directoryRestoreFailed).toBe(true);
    expect(manager.persistenceError).toBeFalsy();
    await expect(manager.prepareDirectory()).rejects.toThrow('无法恢复下载文件夹');
    await expect(manager.download(makePost({ isUgoira: true, fileUrl: 'https://example.org/a.zip' }), '1.gif')).rejects.toThrow('无法恢复下载文件夹');
    await expect(manager.downloadBatch([{ post: makePost(), filename: '1.png' }])).rejects.toThrow('无法恢复下载文件夹');
    expect(manager.batch.running).toBe(false);
    expect(gm.calls).toHaveLength(0);
    expect(xhr.calls).toHaveLength(0);
    await manager.useBrowserDirectory();
    expect(manager.directoryRestoreFailed).toBe(false);
    const retry = manager.download(makePost(), '1.png');
    await tick();
    gm.calls[0].onload?.();
    await expect(retry).resolves.toBe('downloaded');
  });

  it('recovers from a folder read failure by choosing another folder and reports permission changes', async () => {
    const folder = new FakeDirectoryHandle('new');
    const { manager, store, gm } = createManager({ showDirectoryPicker: async () => folder });
    vi.spyOn(store, 'loadDirectoryHandle').mockRejectedValueOnce(new Error('read failed'));
    await expect(manager.download(makePost(), '1.png')).rejects.toThrow('无法恢复下载文件夹');
    expect(gm.calls).toHaveLength(0);
    await manager.chooseDirectory();
    const states: string[] = [];
    manager.subscribe(change => {
      if (change && 'directoryPermission' in change) states.push(change.directoryPermission);
    });
    folder.permission = 'denied';
    await expect(manager.prepareDirectory()).rejects.toThrow('写入权限');
    folder.permission = 'granted';
    await manager.retryFailed('1');
    expect(states).toEqual(['denied', 'granted']);
    expect(folder.files.has('1.png')).toBe(true);
  });

  it('keeps the latest network data, coalesces progress and rejects stale events', async () => {
    vi.useFakeTimers();
    const { manager, gm } = createManager();
    const notify = vi.fn();
    manager.subscribe(change => { if (change && 'progressOnly' in change) notify(change); });
    const task = manager.download(makePost(), '1.png');
    await vi.advanceTimersByTimeAsync(0);
    const request = gm.calls[0];
    expect(manager.getDownloadProgress('1')?.phase).toBe('downloading');
    expect(manager.getDownloadProgress('1', true)).toBeUndefined();
    request.onprogress?.({ loaded: 25, total: 100, lengthComputable: false });
    expect(manager.getDownloadProgress('1')?.loaded).toBe(25);
    expect(manager.getDownloadProgress('1')?.percent).toBeUndefined();
    for (let loaded = 26; loaded <= 75; loaded++) request.onprogress?.({ loaded, total: 100 });
    expect(notify).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(200);
    expect(notify).toHaveBeenCalledTimes(1);
    expect(manager.getDownloadProgress('1')?.percent).toBe(75);
    expect(manager.getDownloadProgress('1', true)?.percent).toBe(75);
    request.onprogress?.({ loaded: 100, total: 100 });
    expect(manager.has('1')).toBe(false);
    request.onload?.();
    await task;
    request.onprogress?.({ loaded: 90, total: 100 });
    await vi.advanceTimersByTimeAsync(200);
    expect(notify).toHaveBeenCalledTimes(1);
    expect(manager.getDownloadProgress('1')).toBeUndefined();
    expect(manager.has('1')).toBe(true);
  });

  it('shows a saved file immediately and releases the task if history stalls', async () => {
    vi.useFakeTimers();
    const { manager, store, gm } = createManager();
    vi.spyOn(store, 'add').mockReturnValue(new Promise(() => {}));
    const task = manager.download(makePost(), '1.png');
    await vi.advanceTimersByTimeAsync(0);
    gm.calls[0].onload?.();
    await vi.advanceTimersByTimeAsync(0);
    expect(manager.has('1')).toBe(true);
    await vi.advanceTimersByTimeAsync(10000);
    await expect(task).resolves.toBe('downloaded');
    expect(manager.isDownloading('1')).toBe(false);
    expect(manager.persistenceError).toContain('写入超时');
    await expect(manager.download(makePost(), '1.png')).resolves.toBe('skipped');
    expect(gm.calls).toHaveLength(1);
  });

  it('allows a retry after a stalled directory restore without using the wrong destination', async () => {
    vi.useFakeTimers();
    const { manager, store, gm } = createManager();
    vi.spyOn(store, 'loadDirectoryHandle').mockReturnValueOnce(new Promise(() => {}));
    const failure = expect(manager.download(makePost(), '1.png')).rejects.toThrow('保存位置超时');
    await vi.advanceTimersByTimeAsync(10000);
    await failure;
    expect(manager.failures.get('1')?.filename).toBe('1.png');
    expect(manager.isDownloading('1')).toBe(false);
    expect(gm.calls).toHaveLength(0);
    store.handle = new FakeDirectoryHandle('pics');
    await expect(manager.retryFailed('1')).resolves.toBe('downloaded');
    expect(manager.failures.size).toBe(0);
    expect(gm.calls).toHaveLength(0);
  });

  it('aborts a silent GM_download and ignores its late success during a retry', async () => {
    vi.useFakeTimers();
    const abort = vi.fn();
    const calls: GmDownloadDetailsLike[] = [];
    const { manager } = createManager({ gmDownload: details => {
      calls.push(details);
      return { abort };
    } });
    const failure = expect(manager.download(makePost(), '1.png')).rejects.toThrow('下载超时');
    await vi.advanceTimersByTimeAsync(120000);
    await failure;
    expect(abort).toHaveBeenCalledOnce();
    expect(manager.isDownloading('1')).toBe(false);
    const retry = manager.download(makePost(), 'retry.png');
    await vi.advanceTimersByTimeAsync(0);
    calls[0].onload?.();
    expect(manager.has('1')).toBe(false);
    expect(manager.isDownloading('1')).toBe(true);
    calls[1].onload?.();
    await retry;
    expect(manager.records.map(record => record.filename)).toEqual(['retry.png']);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('records history only after GM_download onload', async () => {
    const { manager, store, gm } = createManager();
    const listen = vi.fn();
    manager.subscribe(listen);

    const promise = manager.download(makePost(), '1.png');
    expect(manager.has('1')).toBe(false);
    expect(manager.isDownloading('1')).toBe(true);
    await tick();
    expect(gm.calls).toHaveLength(1);
    expect(gm.calls[0].url).toBe('https://cdn.donmai.us/original/1.png');
    expect(gm.calls[0].name).toBe('1.png');
    expect(gm.calls[0].saveAs).toBe(false);

    gm.calls[0].onload?.();
    await expect(promise).resolves.toBe('downloaded');

    expect(manager.has('1')).toBe(true);
    expect(manager.isDownloading('1')).toBe(false);
    expect(manager.records[0]).toEqual({
      id: '1',
      filename: '1.png',
      url: 'https://cdn.donmai.us/original/1.png',
      downloadedAt: 1000,
      source: 'https://example.com/p/1',
    });
    expect(store.records).toHaveLength(1);
    expect(listen).toHaveBeenCalled();
  });

  it('returns skipped for an already recorded id without starting another download', async () => {
    const { manager, gm } = createManager();
    const post = makePost();
    const first = manager.download(post, '1.png');
    await tick();
    gm.calls[0].onload?.();
    await first;

    await expect(manager.download(post, '1.png')).resolves.toBe('skipped');
    expect(gm.calls).toHaveLength(1);
  });

  it('reuses the in-flight promise for the same id', async () => {
    const { manager, gm } = createManager();
    const post = makePost();
    const first = manager.download(post, '1.png');
    const second = manager.download(post, '1.png');

    expect(second).toBe(first);
    await tick();
    expect(gm.calls).toHaveLength(1);

    gm.calls[0].onload?.();
    await expect(Promise.all([first, second])).resolves.toEqual(['downloaded', 'downloaded']);
    expect(gm.calls).toHaveLength(1);
  });

  it('rejects and records nothing when GM_download fails', async () => {
    const { manager, gm } = createManager();
    const promise = manager.download(makePost(), '1.png');
    await tick();
    gm.calls[0].onerror?.({ error: 'server_error' });

    await expect(promise).rejects.toThrow('下载失败');
    expect(manager.has('1')).toBe(false);
    expect(manager.records).toHaveLength(0);
  });

  it('records a timeout as a failure but excludes an explicit cancellation', async () => {
    const { manager, gm } = createManager();
    const timeout = manager.download(makePost({ id: '2' }), '2.png');
    await tick();
    gm.calls[0].ontimeout?.();
    await expect(timeout).rejects.toThrow('下载超时');
    expect(manager.failures.has('2')).toBe(true);

    const canceled = manager.download(makePost({ id: '3' }), '3.png');
    await tick();
    gm.calls[1].onabort?.();
    await expect(canceled).rejects.toThrow('下载已取消');
    expect(manager.records).toHaveLength(0);
    expect(manager.failures.has('3')).toBe(false);
  });

  it('resets the download timeout whenever GM_download reports progress', async () => {
    vi.useFakeTimers();
    const abort = vi.fn();
    const calls: GmDownloadDetailsLike[] = [];
    const { manager } = createManager({
      gmDownload: (details) => {
        calls.push(details);
        return { abort };
      },
    });
    const promise = manager.download(makePost(), '1.png');
    const failure = expect(promise).rejects.toThrow('下载超时');
    await vi.advanceTimersByTimeAsync(0);
    await vi.advanceTimersByTimeAsync(60000);
    calls[0].onprogress?.(undefined);
    await vi.advanceTimersByTimeAsync(60000);
    expect(manager.isDownloading('1')).toBe(true);
    calls[0].onprogress?.(undefined);
    await vi.advanceTimersByTimeAsync(119999);
    expect(manager.isDownloading('1')).toBe(true);
    await vi.advanceTimersByTimeAsync(1);
    await failure;
    expect(abort).toHaveBeenCalledOnce();
    expect(manager.failures.has('1')).toBe(true);
  });

  it('resets the download timeout whenever GM_xmlhttpRequest reports progress', async () => {
    vi.useFakeTimers();
    const calls: GmXhrDetailsLike[] = [];
    const store = new MemoryStore();
    store.handle = new FakeDirectoryHandle('pics');
    const manager = new DownloadManager({
      store,
      gmXmlHttpRequest: (details) => {
        calls.push(details);
        return {};
      },
      broadcastChannel: null,
    });
    const promise = manager.download(makePost(), '1.png');
    await vi.advanceTimersByTimeAsync(0);
    await vi.advanceTimersByTimeAsync(110000);
    calls[0].onprogress?.({ loaded: 1, total: 2, lengthComputable: true });
    await vi.advanceTimersByTimeAsync(110000);
    expect(manager.isDownloading('1')).toBe(true);
    calls[0].onload?.({ status: 200, response: new Blob(['ok']) });
    await expect(promise).resolves.toBe('downloaded');
  });

  it.each([
    { error: 'not_succeeded', details: { error: { current: 'USER_CANCELED' } } },
    { error: 'not_succeeded', details: 'Download canceled by the user' },
    { error: 'not_succeeded', details: { message: 'User cancelled download' } },
    { error: 'not_succeeded', details: { reason: '用户已取消下载' } },
    { error: 'not_succeeded', details: { cancelled: true } },
  ])('excludes explicit manager cancellations from failures: %j', async (reason) => {
    const { manager, gm } = createManager();
    const batch = manager.downloadBatch([{ post: makePost(), filename: '1.png' }]);
    await tick();
    gm.calls[0].onerror?.(reason);
    await batch;
    expect(manager.batch).toMatchObject({ canceled: 1, failed: 0 });
    expect(manager.failures.size).toBe(0);
    expect(manager.records).toHaveLength(0);
  });

  it.each(['not_succeeded', 'unknown'])('handles an unexplained browser interruption after transfer (%s)', async error => {
    const { manager, gm } = createManager();
    const batch = manager.downloadBatch([{ post: makePost(), filename: '1.png' }]);
    await tick();
    gm.calls[0].onprogress?.({ loaded: 1024, total: 1024 });
    gm.calls[0].onerror?.({ id: 42, error, details: undefined });
    await batch;
    expect(manager.batch).toMatchObject({ canceled: 1, failed: 0, completed: 0 });
    expect(manager.failures.size).toBe(0);
    expect(manager.records).toHaveLength(0);
  });

  it.each([
    [99, 100, undefined],
    [0, 0, undefined],
    [100, 100, 'FILE_NO_SPACE'],
    [100, 100, { error: { current: 'NETWORK_FAILED' } }],
  ])('keeps incomplete transfers and explicit save errors retryable (%j/%j, %j)', async (loaded, total, details) => {
    const { manager, gm } = createManager();
    const task = manager.download(makePost(), '1.png');
    await tick();
    gm.calls[0].onprogress?.({ loaded, total });
    gm.calls[0].onerror?.({ error: 'not_succeeded', details });
    await expect(task).rejects.toThrow('下载失败');
    expect(manager.failures.has('1')).toBe(true);
    expect(manager.records).toHaveLength(0);
  });

  it('records not_succeeded as a real network failure instead of a cancellation', async () => {
    const { manager, gm } = createManager();
    const promise = manager.download(makePost({ id: '4' }), '4.png');
    await tick();
    gm.calls[0].onerror?.({ error: 'not_succeeded' });

    await expect(promise).rejects.toThrow('下载失败');
    expect(manager.records).toHaveLength(0);
    expect(manager.failures.get('4')).toMatchObject({
      id: '4',
      filename: '4.png',
      message: '下载失败，请稍后重试。',
      failedAt: 1000,
    });
  });

  it('keeps unsaved records visible across unrelated writes until they are persisted', async () => {
    const { manager, store } = createManager({ gmDownload: request => request.onload?.() });
    store.failAdd = true;
    await manager.download(makePost(), '1.png');
    store.failAdd = false;
    await manager.download(makePost({ id: '2' }), '2.png');
    expect(manager.persistenceAvailable).toBe(false);
    expect(manager.persistenceError).toContain('尚未保存');
    expect(JSON.parse(manager.exportHistory())).toHaveLength(2);
    expect(store.records).toHaveLength(1);
    await manager.redownload(makePost(), '1.png');
    expect(manager.persistenceAvailable).toBe(true);
    expect(manager.persistenceError).toBe('');
    expect(store.records).toHaveLength(2);
  });

  it('surfaces persistence failure instead of pretending the history was saved', async () => {
    const { manager, store, gm } = createManager();
    store.failAdd = true;

    const promise = manager.download(makePost(), '1.png');
    await tick();
    gm.calls[0].onload?.();
    await expect(promise).resolves.toBe('downloaded');

    expect(manager.persistenceAvailable).toBe(false);
    expect(manager.persistenceError).toContain('历史未能写入');
    expect(manager.records).toHaveLength(1);
  });
});

describe('DownloadManager.downloadBatch', () => {
  it('retries a failed restore before skipping saved posts and blocks incomplete history', async () => {
    const { manager, store, gm, xhr } = createManager();
    const items = [{ post: makePost(), filename: '1.png' }];
    store.records = [{ id: '1', filename: '1.png', url: 'https://x/1.png', downloadedAt: 1, source: '' }];
    store.failLoad = true;
    await manager.ready();
    await expect(manager.downloadBatch(items)).rejects.toThrow('完整下载记录');
    await expect(manager.downloadArchive(items, 'test')).rejects.toThrow('完整下载记录');
    expect(manager.batch.running).toBe(false);
    store.failLoad = false;
    await manager.downloadBatch(items);
    expect(manager.batch.skipped).toBe(1);
    expect(gm.calls).toHaveLength(0);
    expect(xhr.calls).toHaveLength(0);
  });
  it('skips 5000 history hits without computing their filenames or refreshing individual buttons', async () => {
    const { manager, store, gm } = createManager();
    store.records = Array.from({ length: 5000 }, (_, index) => ({
      id: String(index), filename: `${index}.png`, url: 'https://x/1.png', downloadedAt: index, source: '',
    }));
    await manager.ready();
    const filename = vi.fn(() => 'unused.png');
    const changed = vi.fn();
    manager.subscribe(change => { if (change) changed(change); });
    await manager.downloadBatch(store.records.map(({ id }) => ({ post: makePost({ id }), filename })));
    expect(manager.batch.skipped).toBe(5000);
    expect(changed).not.toHaveBeenCalled();
    expect(filename).not.toHaveBeenCalled();
    expect(gm.calls).toHaveLength(0);
  });

  it('runs serially and continues after individual failures', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const { manager, gm } = createManager();
    const posts = [makePost({ id: '1' }), makePost({ id: '2' }), makePost({ id: '3' })];
    const promise = manager.downloadBatch(
      posts.map((post) => ({ post, filename: `${post.id}.png` })),
    );

    expect(manager.batch).toMatchObject({ running: true, total: 3 });
    await tick();
    expect(gm.calls).toHaveLength(1);

    gm.calls[0].onerror?.({ error: 'boom' });
    await tick();
    expect(gm.calls).toHaveLength(2);

    gm.calls[1].onload?.();
    await tick();
    expect(gm.calls).toHaveLength(3);

    gm.calls[2].onerror?.({ error: 'boom' });
    await promise;

    expect(manager.batch).toMatchObject({
      running: false,
      total: 3,
      completed: 1,
      skipped: 0,
      failed: 2,
      stopping: false,
    });
  });

  it('queues a saved image once when requested and preserves retry after failure', async () => {
    const { manager, store, gm } = createManager();
    store.records = [{ id: '2', filename: '2.png', url: 'https://x/2.png', downloadedAt: 5, source: '' }];
    await manager.ready();
    const batch = manager.downloadBatch(['1', '2', '2'].map(id => ({ post: makePost({ id }), filename: id + '.png' })), true);
    await tick();
    expect(manager.isQueued('2')).toBe(true);
    gm.calls[0].onload?.();
    await tick();
    gm.calls[1].onerror?.({ error: 'network' });
    await batch;
    expect(manager.batch).toMatchObject({ completed: 1, failed: 1, skipped: 1 });
    expect(manager.has('2')).toBe(true);
    expect(manager.failures.get('2')?.retrySaved).toBe(true);
    const retry = manager.retryFailed('2');
    await tick();
    gm.calls[2].onload?.();
    await expect(retry).resolves.toBe('downloaded');
    expect(manager.failures.has('2')).toBe(false);
  });

  it('counts already-recorded items as skipped', async () => {
    const { manager, store, gm } = createManager();
    store.records = [
      { id: '2', filename: '2.png', url: 'https://x/2.png', downloadedAt: 5, source: '' },
    ];
    await manager.ready();

    const promise = manager.downloadBatch([
      { post: makePost({ id: '1' }), filename: '1.png' },
      { post: makePost({ id: '2' }), filename: '2.png' },
    ]);
    await tick();
    expect(gm.calls).toHaveLength(1);
    gm.calls[0].onload?.();
    await promise;

    expect(manager.batch).toMatchObject({ completed: 1, skipped: 1, failed: 0 });
  });

  it('cancels only the selected request and ignores stale callbacks and cancel buttons', async () => {
    const calls: GmDownloadDetailsLike[] = [];
    const abort = vi.fn();
    const { manager } = createManager({ gmDownload: details => { calls.push(details); return { abort }; } });
    const one = manager.download(makePost({ id: '1' }), 'one.png');
    const two = manager.download(makePost({ id: '2' }), 'two.png');
    await tick();
    const task = manager.getDownloadTasks().active[0];
    expect(task.filename).toBe('one.png');
    expect(task.cancel()).toBe(true);
    expect(task.cancel()).toBe(false);
    expect(manager.getDownloadTask('1')?.canceling).toBe(true);
    await expect(one).rejects.toMatchObject({ name: 'AbortError' });
    const retry = manager.download(makePost({ id: '1' }), 'retry.png');
    await tick();
    expect(task.cancel()).toBe(false);
    calls[0].onload?.();
    expect(manager.has('1')).toBe(false);
    calls[1].onload?.();
    calls[2].onload?.();
    await Promise.all([two, retry]);
    expect(abort).toHaveBeenCalledOnce();
    expect(manager.getDownloadTasks().active).toHaveLength(0);
    expect(manager.failures.size).toBe(0);
  });

  it.each([true, false])('waits for async abort confirmation after a generic GM error (accepted: %s)', async accepted => {
    let confirm!: (ok: boolean) => void;
    const { manager } = createManager({ gmDownload: details => ({
      abort() {
        details.onerror?.({ error: 'not_succeeded' });
        return new Promise<boolean>(resolve => { confirm = resolve; });
      },
    }) });
    const task = manager.download(makePost({ id: '1' }), 'one.png');
    await tick();
    expect(manager.cancelDownload('1')).toBe(true);
    await tick();
    expect(manager.getDownloadTask('1')?.canceling).toBe(true);
    expect(manager.failures.size).toBe(0);
    confirm(accepted);
    if (accepted) await expect(task).rejects.toMatchObject({ name: 'AbortError' });
    else await expect(task).rejects.toThrow('下载失败');
    expect(manager.failures.has('1')).toBe(!accepted);
  });

  it.each(['throw', 'reject', 'false'])('preserves the real browser result on abort failure (%s)', async mode => {
    let request!: GmDownloadDetailsLike;
    const { manager } = createManager({ gmDownload: details => {
      request = details;
      return { abort() {
        if (mode === 'throw') throw new Error('unsupported');
        if (mode === 'reject') return Promise.reject(new Error('unsupported'));
        return false;
      } };
    } });
    const result = manager.download(makePost({ id: '1' }), 'one.png');
    await tick();
    expect(manager.cancelDownload('1')).toBe(mode === 'reject');
    await tick();
    expect(manager.getDownloadTask('1')).toMatchObject({ browserCancelOnly: true, canceling: false });
    request.onload?.();
    await expect(result).resolves.toBe('downloaded');
    expect(manager.has('1')).toBe(true);
    expect(manager.failures.size).toBe(0);
  });

  it.each(['queryPermission', 'requestPermission'] as const)('cancels during %s without waiting for the dialog', async method => {
    const directory = new FakeDirectoryHandle('downloads');
    directory.permission = 'prompt';
    let reply!: (value: string) => void;
    const pending = vi.spyOn(directory, method).mockImplementationOnce(() => new Promise(resolve => { reply = resolve; }));
    const { manager, xhr } = createManager({ showDirectoryPicker: async () => directory });
    await manager.ready();
    await manager.chooseDirectory();
    const task = manager.download(makePost({ id: '1' }), 'one.png');
    await tick();
    expect(pending).toHaveBeenCalledOnce();
    expect(manager.cancelDownload('1')).toBe(true);
    await expect(task).rejects.toMatchObject({ name: 'AbortError' });
    reply('prompt');
    await tick();
    expect(directory.permissionRequests).toBe(0);
    expect(xhr.calls).toHaveLength(0);
    expect(manager.failures.size).toBe(0);
  });

  it.each(['manager', 'browser'])('does not restart a queued download canceled via %s', async source => {
    const { manager, gm } = createManager();
    const batch = manager.downloadBatch(['1','2','3'].map(id => ({ post: makePost({ id }), filename: id + '.png' })));
    const single = manager.download(makePost({ id: '2' }), 'two.png');
    await tick();
    expect(manager.getDownloadTasks()).toMatchObject({ queued: ['3'], waiting: 1 });
    expect(manager.cancelQueued('2')).toBe(false);
    if (source === 'manager') {
      expect(manager.cancelDownload('2')).toBe(true);
      expect(manager.getDownloadProgress('2', true)?.phase).toBe('canceling');
      expect(manager.getActiveDownloads().find(t => t.id === '2')?.progress.phase).toBe('canceling');
    } else gm.calls[1].onabort?.();
    await expect(single).rejects.toMatchObject({ name: 'AbortError' });
    gm.calls[0].onload?.();
    await tick();
    expect(manager.getDownloadTask('3')?.batch).toBe(true);
    gm.calls[2].onload?.();
    await batch;
    expect(manager.batch).toMatchObject({ completed: 2, canceled: 1, failed: 0 });
    expect(gm.calls).toHaveLength(3);
  });

  it('waits for browser confirmation when GM_download provides no abort handle', async () => {
    let request!: GmDownloadDetailsLike;
    const { manager } = createManager({ gmDownload: details => { request = details; } });
    const states: boolean[] = [];
    manager.subscribe(() => states.push(!!manager.getDownloadTask('1')?.browserCancelOnly));
    const result = manager.download(makePost({ id: '1' }), 'one.png');
    await tick();
    expect(states.at(-1)).toBe(true);
    expect(manager.getDownloadTask('1')?.browserCancelOnly).toBe(true);
    expect(manager.cancelDownload('1')).toBe(false);
    request.onload?.();
    await expect(result).resolves.toBe('downloaded');
    expect(manager.has('1')).toBe(true);
  });

  it('removes queued tasks and continues after canceling the current item', async () => {
    const { manager, gm } = createManager();
    const batch = manager.downloadBatch(['1', '2', '3', '4'].map(id => ({ post: makePost({ id }), filename: id + '.png' })));
    await tick();
    expect(manager.getDownloadTasks(2)).toMatchObject({ queued: ['2', '3'], waiting: 3 });
    expect(manager.cancelQueued('2')).toBe(true);
    expect(manager.cancelQueued('2')).toBe(false);
    expect(manager.cancelDownload('1')).toBe(true);
    await tick();
    expect(manager.getDownloadTasks()).toMatchObject({ active: [{ id: '3', batch: true }], queued: ['4'] });
    gm.calls[1].onload?.();
    await tick();
    gm.calls[2].onload?.();
    await batch;
    expect(manager.batch).toMatchObject({ completed: 2, canceled: 2, failed: 0 });
    expect(manager.batchProcessed).toBe(4);
    expect(manager.records.map(record => record.id).sort()).toEqual(['3', '4']);
  });

  it('aborts the current download when stopping the queue without recording a failure', async () => {
    const abort = vi.fn();
    const calls: GmDownloadDetailsLike[] = [];
    const { manager } = createManager({
      gmDownload: (details) => {
        calls.push(details);
        return { abort };
      },
    });
    const promise = manager.downloadBatch([
      { post: makePost({ id: '1' }), filename: '1.png' },
      { post: makePost({ id: '2' }), filename: '2.png' },
      { post: makePost({ id: '3' }), filename: '3.png' },
    ]);

    await tick();
    expect(calls).toHaveLength(1);
    manager.stopBatch();
    expect(manager.batch.stopping).toBe(true);
    expect(abort).toHaveBeenCalledOnce();
    await promise;

    expect(calls).toHaveLength(1);
    expect(manager.failures.size).toBe(0);
    expect(manager.batch).toMatchObject({
      running: false,
      total: 3,
      completed: 0,
      skipped: 0,
      failed: 0,
      ignored: 0,
      canceled: 1,
      stopping: false,
    });
  });

  it('aborts a directory download when stopping the queue', async () => {
    const abort = vi.fn();
    const calls: GmXhrDetailsLike[] = [];
    const store = new MemoryStore();
    store.handle = new FakeDirectoryHandle('pics');
    const manager = new DownloadManager({
      store,
      gmXmlHttpRequest: (details) => {
        calls.push(details);
        return { abort };
      },
      broadcastChannel: null,
    });
    const promise = manager.downloadBatch([
      { post: makePost({ id: '1' }), filename: '1.png' },
      { post: makePost({ id: '2' }), filename: '2.png' },
    ]);
    await tick();
    expect(calls).toHaveLength(1);
    manager.stopBatch();
    expect(abort).toHaveBeenCalledOnce();
    await promise;
    expect(manager.batch).toMatchObject({ failed: 0, canceled: 1, running: false });
    expect(manager.failures.size).toBe(0);
  });
});

describe('DownloadManager directory mode', () => {
  it('continues the batch when GM_xmlhttpRequest never calls back and discards the late blob', async () => {
    vi.useFakeTimers();
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const abort = vi.fn();
    const calls: GmXhrDetailsLike[] = [];
    const { manager, store } = createManager({ gmXmlHttpRequest: details => {
      calls.push(details);
      if (calls.length === 2) details.onload?.({ status: 200, response: new Blob(['ok']) });
      return { abort };
    } });
    const directory = new FakeDirectoryHandle('pics');
    store.handle = directory;
    const batch = manager.downloadBatch(['1', '2'].map(id => ({ post: makePost({ id }), filename: `${id}.png` })));
    await vi.advanceTimersByTimeAsync(120000);
    await batch;
    expect(manager.batch).toMatchObject({ completed: 1, failed: 1, running: false });
    expect(abort).toHaveBeenCalledOnce();
    expect(manager.isDownloading('1')).toBe(false);
    calls[0].onload?.({ status: 200, response: new Blob(['late']) });
    await vi.advanceTimersByTimeAsync(0);
    expect([...directory.files.keys()]).toEqual(['2.png']);
    expect(manager.has('1')).toBe(false);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('releases a stalled local write even if stream cleanup also hangs', async () => {
    vi.useFakeTimers();
    const { manager, store } = createManager();
    store.handle = new FakeDirectoryHandle('pics');
    vi.spyOn(FakeWritable.prototype, 'write').mockReturnValueOnce(new Promise(() => {}));
    const abort = vi.spyOn(FakeWritable.prototype, 'abort').mockReturnValueOnce(new Promise(() => {}));
    const failure = expect(manager.download(makePost(), '1.png')).rejects.toThrow('下载超时');
    await vi.advanceTimersByTimeAsync(120000);
    await failure;
    expect(abort).toHaveBeenCalledOnce();
    expect(manager.isDownloading('1')).toBe(false);
    expect(manager.has('1')).toBe(false);
    await expect(manager.download(makePost(), '1.png')).resolves.toBe('downloaded');
  });

  it.each(['png', 'zip'])('never saves a preview as an unavailable %s original', async ext => {
    const { manager, gm, xhr } = createManager();
    const post = makePost({ fileUrl: '', fileExt: ext, isUgoira: ext === 'zip', largeUrl: 'https://example.org/sample.jpg' });
    await expect(manager.download(post, 'a.' + ext)).rejects.toThrow('可下载的文件');
    await expect(manager.downloadArchive([{ post, filename: 'a.' + ext }], 'pack')).rejects.toThrow('没有可打包');
    expect(gm.calls).toHaveLength(0);
    expect(xhr.calls).toHaveLength(0);
    expect(manager.records).toEqual([]);
  });

  it('rejects non-ZIP originals before conversion', async () => {
    const { manager, xhr } = createManager();
    manager.ugoiraSettings.format = 'gif';
    await expect(manager.download(makePost({ isUgoira: true }), 'a.gif')).rejects.toThrow('可下载的文件');
    expect(xhr.calls).toHaveLength(0);
  });

  it('keeps a system AbortError during file creation retryable', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const { manager, store } = createManager();
    store.handle = new FakeDirectoryHandle('pics');
    vi.spyOn(FakeFileHandle.prototype, 'createWritable').mockRejectedValueOnce(new DOMException('disk', 'AbortError'));
    await manager.downloadBatch([{ post: makePost(), filename: 'a.png' }]);
    expect(manager.batch).toMatchObject({ failed: 1, canceled: 0 });
    expect(manager.failures.get('1')?.message).toContain('disk');
    await expect(manager.retryFailed('1')).resolves.toBe('downloaded');
  });

  it('aborts a single save when the destination changes just before commit', async () => {
    const { manager, store } = createManager();
    const dir = new FakeDirectoryHandle('test');
    store.handle = dir;
    vi.spyOn(FakeFileHandle.prototype, 'getFile')
      .mockResolvedValueOnce({ size: 0 }).mockResolvedValueOnce({ size: 0 }).mockResolvedValueOnce({ size: 20 });
    await expect(manager.download(makePost(), 'image.png')).rejects.toThrow('目标文件已被修改');
    expect(dir.writables.get('image.png')).toMatchObject({ aborted: true, closed: false });
    expect(store.records).toEqual([]);
  });

  it('saves the blob to the selected directory and avoids overwriting duplicates', async () => {
    const directory = new FakeDirectoryHandle('downloads');
    directory.addExisting('a.png');
    const store = new MemoryStore();
    const xhr = createGmXhr({ status: 200, response: new Blob(['image-bytes']) });
    const manager = new DownloadManager({
      store,
      showDirectoryPicker: async () => directory,
      gmXmlHttpRequest: xhr.fn,
      broadcastChannel: null,
      now: () => 2000,
    });

    await manager.chooseDirectory();
    expect(manager.directoryName).toBe('downloads');
    expect(store.handle).toBe(directory);

    await expect(manager.download(makePost(), 'a.png')).resolves.toBe('downloaded');

    expect(xhr.calls[0].responseType).toBe('blob');
    expect(xhr.calls[0].timeout).toBeUndefined();
    expect(xhr.calls[0].onprogress).toBeTypeOf('function');
    expect(manager.records[0].filename).toBe('a (1).png');
    const writable = directory.writables.get('a (1).png');
    expect(writable?.closed).toBe(true);
    expect(writable?.chunks).toHaveLength(1);
    expect(writable?.chunks[0]).toBeInstanceOf(Blob);
  });

  it('aborts the writable and rejects when writing fails', async () => {
    const directory = new FakeDirectoryHandle('downloads');
    directory.failNextWrite = true;
    const manager = new DownloadManager({
      store: new MemoryStore(),
      showDirectoryPicker: async () => directory,
      gmXmlHttpRequest: createGmXhr({ status: 200, response: new Blob(['x']) }).fn,
      broadcastChannel: null,
    });

    await manager.chooseDirectory();
    const promise = manager.download(makePost(), '1.png');
    await expect(promise).rejects.toThrow('写入文件失败');

    expect(directory.writables.get('1.png')?.aborted).toBe(true);
    expect(manager.has('1')).toBe(false);
  });

  it('rejects HTTP errors from GM_xmlhttpRequest', async () => {
    const directory = new FakeDirectoryHandle('downloads');
    const manager = new DownloadManager({
      store: new MemoryStore(),
      showDirectoryPicker: async () => directory,
      gmXmlHttpRequest: createGmXhr({ status: 404, response: new Blob([]) }).fn,
      broadcastChannel: null,
    });
    await manager.chooseDirectory();

    await expect(manager.download(makePost(), '1.png')).rejects.toThrow('HTTP 404');
    expect(manager.records).toHaveLength(0);
  });

  it.each(['granted', 'prompt', 'denied', 'unexpected'])('queries %s without prompting or touching files', async status => {
    const { manager, store } = createManager();
    const folder = new FakeDirectoryHandle('test');
    folder.permission = status;
    store.handle = folder;
    await manager.ready();
    expect(await manager.directoryPermission()).toBe(status === 'unexpected' ? 'unknown' : status);
    expect(folder.permissionRequests).toBe(0);
    expect(folder.files.size).toBe(0);
  });

  it('requests write access explicitly on browsers without queryPermission', async () => {
    const { manager, store } = createManager();
    const folder = new FakeDirectoryHandle('test');
    Object.assign(folder, { queryPermission: undefined });
    store.handle = folder;
    await manager.ready();
    expect(await manager.directoryPermission()).toBe('unknown');
    expect(folder.permissionRequests).toBe(0);
    await manager.prepareDirectory();
    expect(folder.permissionRequests).toBe(1);
  });

  it('handles a throwing picker accessor and a restricted folder without losing the old destination', async () => {
    vi.stubGlobal('unsafeWindow', { get showDirectoryPicker() { throw new Error('access'); } });
    vi.stubGlobal('showDirectoryPicker', undefined);
    const { manager, store } = createManager();
    store.handle = new FakeDirectoryHandle('previous');
    await manager.ready();
    expect(manager.canChooseDirectory).toBe(false);
    vi.stubGlobal('showDirectoryPicker', vi.fn().mockRejectedValue({ name: 'SecurityError' }));
    expect(manager.canChooseDirectory).toBe(true);
    await expect(manager.chooseDirectory()).rejects.toThrow('可写的子文件夹');
    expect(manager.directoryName).toBe('previous');
  });

  it('keeps the current session destination when persistence fails and clears the warning on retry', async () => {
    const { manager, store } = createManager({ showDirectoryPicker: async () => new FakeDirectoryHandle('new') });
    await manager.ready();
    vi.spyOn(store, 'saveDirectoryHandle').mockRejectedValueOnce(new Error('quota'));
    await manager.chooseDirectory();
    expect(manager.directoryName).toBe('new');
    expect(manager.directorySaveFailed).toBe(true);
    expect(manager.persistenceError).toBe('');
    await manager.useBrowserDirectory();
    expect(manager.directoryName).toBe('');
    expect(manager.directorySaveFailed).toBe(false);
  });

  it('ignores a late directory restore after an explicit selection', async () => {
    const { manager, store } = createManager({ showDirectoryPicker: async () => new FakeDirectoryHandle('new') });
    let finish!: (folder: FsaDirectoryHandle) => void;
    vi.spyOn(store, 'loadDirectoryHandle').mockImplementation(() => new Promise(resolve => { finish = resolve; }));
    const ready = manager.ready();
    await tick();
    await manager.chooseDirectory();
    finish(new FakeDirectoryHandle('old'));
    await ready;
    expect(manager.directoryName).toBe('new');
  });

  it('rejects prepareDirectory when no folder is selected', async () => {
    const { manager } = createManager();
    await expect(manager.prepareDirectory()).rejects.toThrow('尚未选择下载文件夹');
  });

  it('rejects prepareDirectory when permission is denied', async () => {
    const directory = new FakeDirectoryHandle('downloads');
    directory.permission = 'denied';
    const manager = new DownloadManager({
      store: new MemoryStore(),
      showDirectoryPicker: async () => directory,
      broadcastChannel: null,
    });
    await manager.chooseDirectory();

    await expect(manager.prepareDirectory()).rejects.toThrow('未获得文件夹写入权限');
    expect(directory.permissionRequests).toBe(1);
  });

  it('treats a canceled picker as a no-op and can restore browser downloads', async () => {
    const abort = new Error('cancel');
    abort.name = 'AbortError';
    const store = new MemoryStore();
    const manager = new DownloadManager({
      store,
      showDirectoryPicker: async () => {
        throw abort;
      },
      broadcastChannel: null,
    });
    await expect(manager.chooseDirectory()).resolves.toBeUndefined();
    expect(manager.directoryName).toBe('');

    const directory = new FakeDirectoryHandle('downloads');
    const picker = new DownloadManager({
      store,
      showDirectoryPicker: async () => directory,
      broadcastChannel: null,
    });
    await picker.chooseDirectory();
    expect(store.handle).toBe(directory);
    await picker.useBrowserDirectory();
    expect(picker.directoryName).toBe('');
    expect(store.handle).toBeNull();
  });

  it('falls back to globalThis.showDirectoryPicker when unsafeWindow lacks the API', async () => {
    const directory = new FakeDirectoryHandle('downloads');
    const picker = vi.fn(async () => directory);
    vi.stubGlobal('unsafeWindow', {});
    vi.stubGlobal('showDirectoryPicker', picker);
    const manager = new DownloadManager({ store: new MemoryStore(), broadcastChannel: null });

    await manager.chooseDirectory();

    expect(picker).toHaveBeenCalledOnce();
    expect(manager.directoryName).toBe('downloads');
  });

  it('prefers unsafeWindow.showDirectoryPicker when it is available', async () => {
    const unsafeDirectory = new FakeDirectoryHandle('unsafe');
    const globalDirectory = new FakeDirectoryHandle('global');
    const unsafePicker = vi.fn(async () => unsafeDirectory);
    const globalPicker = vi.fn(async () => globalDirectory);
    vi.stubGlobal('unsafeWindow', { showDirectoryPicker: unsafePicker });
    vi.stubGlobal('showDirectoryPicker', globalPicker);
    const manager = new DownloadManager({ store: new MemoryStore(), broadcastChannel: null });

    await manager.chooseDirectory();

    expect(unsafePicker).toHaveBeenCalledOnce();
    expect(globalPicker).not.toHaveBeenCalled();
    expect(manager.directoryName).toBe('unsafe');
  });
});

describe('DownloadManager history persistence', () => {
  it('restores history and directory handle in ready()', async () => {
    const store = new MemoryStore();
    store.records = [
      { id: 'old', filename: 'old.png', url: 'https://x/old.png', downloadedAt: 1, source: '' },
      { id: 'new', filename: 'new.png', url: 'https://x/new.png', downloadedAt: 2, source: '' },
    ];
    store.handle = new FakeDirectoryHandle('pics');
    const manager = new DownloadManager({ store, broadcastChannel: null });

    await manager.ready();

    expect(manager.records.map((record) => record.id)).toEqual(['new', 'old']);
    expect(manager.directoryName).toBe('pics');
    expect(manager.persistenceError).toBe('');
  });

  it('exports, imports and clears history', async () => {
    const { manager, gm } = createManager();
    const promise = manager.download(makePost({ id: '5' }), '5.png');
    await tick();
    gm.calls[0].onload?.();
    await promise;

    const text = manager.exportHistory();
    expect(JSON.parse(text)).toHaveLength(1);

    const targetStore = new MemoryStore();
    const target = new DownloadManager({ store: targetStore, broadcastChannel: null });
    await expect(target.importHistory(text)).resolves.toBe(1);
    expect(target.records[0].id).toBe('5');
    expect(targetStore.records).toHaveLength(1);

    await expect(target.importHistory(text)).resolves.toBe(0);

    await target.clearHistory();
    expect(target.records).toEqual([]);
    expect(targetStore.records).toEqual([]);
  });

  it('rejects malformed import payloads', async () => {
    const { manager } = createManager();
    await expect(manager.importHistory('not json')).rejects.toThrow('有效的 JSON');
    await expect(manager.importHistory(JSON.stringify({ foo: 1 }))).rejects.toThrow(
      '文件格式无效',
    );
    await expect(manager.importHistory(JSON.stringify([{ id: 1 }]))).rejects.toThrow(
      '缺少必要字段',
    );
  });

  it('rejects import when persistence fails instead of pretending success', async () => {
    const store = new MemoryStore();
    store.failReplace = true;
    const manager = new DownloadManager({ store, broadcastChannel: null });

    await expect(
      manager.importHistory(
        JSON.stringify([
          { id: '1', filename: '1.png', url: 'https://x/1.png', downloadedAt: 1, source: '' },
        ]),
      ),
    ).rejects.toThrow('未能写入');
    expect(manager.records).toHaveLength(0);
  });

  it('reports an explicit error when IndexedDB is unavailable', async () => {
    vi.stubGlobal('indexedDB', undefined);
    const manager = new DownloadManager({ broadcastChannel: null });

    await manager.ready();

    expect(manager.persistenceAvailable).toBe(false);
    expect(manager.persistenceError).toContain('IndexedDB');
    expect(manager.directoryRestoreFailed).toBe(false);
  });
});

describe('DownloadManager.failures', () => {
  it('records a single failure with the post and requested filename', async () => {
    const { manager, gm } = createManager();
    const post = makePost({ id: '7' });
    const promise = manager.download(post, '7.png');
    await tick();
    gm.calls[0].onerror?.({ error: 'server_error' });
    await expect(promise).rejects.toThrow('下载失败');

    const failure = manager.failures.get('7');
    expect(failure).toMatchObject({ id: '7', filename: '7.png', failedAt: 1000 });
    expect(failure?.post).toBe(post);
    expect(failure?.message).toContain('下载失败');
    expect(manager.has('7')).toBe(false);
  });

  it('records batch failures, leaves successes out, and dedupes by id', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const { manager, gm } = createManager();
    const batch = manager.downloadBatch([
      { post: makePost({ id: '1' }), filename: '1.png' },
      { post: makePost({ id: '2' }), filename: '2.png' },
    ]);
    await tick();
    gm.calls[0].onerror?.({ error: 'boom' });
    await tick();
    gm.calls[1].onload?.();
    await batch;

    expect([...manager.failures.keys()]).toEqual(['1']);

    const retry = manager.retryFailed('1');
    await tick();
    expect(gm.calls).toHaveLength(3);
    gm.calls[2].onerror?.({ error: 'boom' });
    await expect(retry).rejects.toThrow('下载失败');
    expect(manager.failures.size).toBe(1);
    expect(manager.failures.get('1')?.filename).toBe('1.png');
  });

  it('keeps a failure through failed retries and clears it only after success', async () => {
    const { manager, gm } = createManager();
    const fail = manager.download(makePost({ id: '9' }), '9.png');
    await tick();
    gm.calls[0].onerror?.({ error: 'server_error' });
    await expect(fail).rejects.toThrow('下载失败');
    expect(manager.failures.has('9')).toBe(true);

    const retry = manager.retryFailed('9');
    await tick();
    expect(gm.calls).toHaveLength(2);
    // 重试过程中旧失败仍保留，直到真正保存成功。
    expect(manager.failures.has('9')).toBe(true);
    gm.calls[1].onload?.();
    await expect(retry).resolves.toBe('downloaded');
    expect(manager.failures.has('9')).toBe(false);
    expect(manager.has('9')).toBe(true);
  });

  it('retries a failed download instead of treating it as skipped', async () => {
    const { manager, gm } = createManager();
    const post = makePost({ id: '10' });
    const fail = manager.download(post, '10.png');
    await tick();
    gm.calls[0].onerror?.({ error: 'boom' });
    await expect(fail).rejects.toThrow('下载失败');

    const again = manager.download(post, '10.png');
    await tick();
    expect(gm.calls).toHaveLength(2);
    gm.calls[1].onload?.();
    await expect(again).resolves.toBe('downloaded');
    expect(manager.failures.has('10')).toBe(false);
  });

  it('rejects retryFailed when there is no matching failure', async () => {
    const { manager } = createManager();
    await expect(manager.retryFailed('missing')).rejects.toThrow('没有可重试');
  });

  it('records directory-mode network errors with the server message', async () => {
    const directory = new FakeDirectoryHandle('downloads');
    const manager = new DownloadManager({
      store: new MemoryStore(),
      showDirectoryPicker: async () => directory,
      gmXmlHttpRequest: createGmXhr({ status: 404, response: new Blob([]) }).fn,
      broadcastChannel: null,
      now: () => 1234,
    });
    await manager.chooseDirectory();

    await expect(manager.download(makePost({ id: '8' }), '8.png')).rejects.toThrow('HTTP 404');
    expect(manager.failures.get('8')).toMatchObject({
      id: '8',
      filename: '8.png',
      failedAt: 1234,
    });
    expect(manager.failures.get('8')?.message).toContain('HTTP 404');
  });

  it('drops failures for ids that become downloaded through history import', async () => {
    const { manager, gm } = createManager();
    const promise = manager.download(makePost({ id: '5' }), '5.png');
    await tick();
    gm.calls[0].onerror?.({ error: 'boom' });
    await expect(promise).rejects.toThrow('下载失败');
    expect(manager.failures.has('5')).toBe(true);

    await manager.importHistory(
      JSON.stringify([
        { id: '5', filename: '5.png', url: 'https://x/5.png', downloadedAt: 1, source: '' },
      ]),
    );
    expect(manager.failures.has('5')).toBe(false);
  });

  it('drops failures when another tab records the same download', async () => {
    const channel = {
      onmessage: null as ((event: unknown) => void) | null,
      postMessage: () => {},
      close: () => {},
    };
    const { manager, store, gm } = createManager({ broadcastChannel: () => channel });
    const promise = manager.download(makePost({ id: '6' }), '6.png');
    await tick();
    gm.calls[0].onerror?.({ error: 'boom' });
    await expect(promise).rejects.toThrow('下载失败');
    expect(manager.failures.has('6')).toBe(true);

    store.records = [
      { id: '6', filename: '6.png', url: 'https://x/6.png', downloadedAt: 2, source: '' },
    ];
    channel.onmessage?.({});
    await tick();
    await tick();
    expect(manager.failures.has('6')).toBe(false);
    expect(manager.has('6')).toBe(true);
  });
});

describe('cross-tab download history', () => {
  const row = (id: string, downloadedAt: number) => ({
    id, downloadedAt, filename: id + '.png', url: 'https://x/' + id, source: '',
  });
  function setup() {
    const channel = {
      onmessage: null as ((event: unknown) => void) | null,
      postMessage: vi.fn(),
      close: vi.fn(),
    };
    const store = Object.assign(new MemoryStore(), {
      get: vi.fn(async (id: string): Promise<DownloadRecord | null> => store.records.find(r => r.id === id) ?? null),
    });
    const load = vi.spyOn(store, 'load');
    const receive = (id?: string, version?: number) => channel.onmessage?.({ data: { type: 'history-changed', id, version } });
    return { ...createManager({ store, broadcastChannel: () => channel }), store, load, receive, channel };
  }

  it('does not replace an unsaved redownload with stale keyed or full updates', async () => {
    const { manager, store, gm, receive } = setup();
    store.records = [row('1', 1)];
    store.failAdd = true;
    const work = manager.redownload(makePost(), 'new.png');
    await tick();
    gm.calls[0].onload?.();
    await work;
    receive('1');
    await tick();
    expect(manager.records[0].filename).toBe('new.png');
    receive();
    await tick();
    expect(manager.records[0].filename).toBe('new.png');
    expect(manager.persistenceAvailable).toBe(false);
    await manager.clearHistory();
    receive();
    await tick();
    expect(manager.records).toEqual([]);
    expect(manager.persistenceAvailable).toBe(true);
  });

  it('notifies after a timed-out write eventually commits', async () => {
    vi.useFakeTimers();
    const { manager, store, gm, channel } = setup();
    const add = store.add.bind(store);
    vi.spyOn(store, 'add').mockImplementation(async record => {
      await new Promise(resolve => setTimeout(resolve, 11000));
      await add(record);
    });
    const task = manager.download(makePost(), '1.png');
    await vi.advanceTimersByTimeAsync(0);
    gm.calls[0].onload?.();
    await vi.advanceTimersByTimeAsync(10000);
    expect(await task).toBe('downloaded');
    expect(channel.postMessage).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1000);
    expect(channel.postMessage).toHaveBeenCalledWith({ type: 'history-changed', id: '1' });
    expect(manager.persistenceError).toBe('');
    expect(manager.has('1')).toBe(true);
  });

  it('recovers missed adds and clears while keeping consecutive updates incremental', async () => {
    const { manager, store, load, receive } = setup();
    let version = 0;
    Object.assign(store, {
      getVersion: async () => version,
      load: async () => ({ records: await load.call(store), version }),
    });
    await manager.ready();
    store.records = [row('1', 1), row('2', 2)];
    receive('2', version = 2);
    await tick();
    expect(manager.has('1')).toBe(true);
    store.records.push(row('3', 3));
    receive('3', version = 3);
    await tick();
    expect(store.get).toHaveBeenCalledTimes(1);
    expect(load).toHaveBeenCalledTimes(2);
    store.records = [row('4', 4)];
    receive('4', version = 5);
    await tick();
    expect(manager.records.map(r => r.id)).toEqual(['4']);
    receive('3', 3);
    await tick();
    expect(load).toHaveBeenCalledTimes(3);
  });

  it('checks the version on return without reloading an unchanged database', async () => {
    const { manager, store, load } = setup();
    const page = new EventTarget();
    vi.stubGlobal('window', page);
    vi.stubGlobal('document', page);
    let version = 0;
    Object.assign(store, {
      getVersion: async () => version,
      load: async () => ({ records: await load.call(store), version }),
    });
    await manager.ready();
    page.dispatchEvent(new Event('visibilitychange'));
    await tick();
    expect(load).toHaveBeenCalledOnce();
    store.records = [row('1', 1)];
    version++;
    page.dispatchEvent(new Event('pageshow'));
    await tick();
    expect(manager.has('1')).toBe(true);
    expect(load).toHaveBeenCalledTimes(2);
  });

  it('uses the committed snapshot and actual insert count after a same-ID import conflict', async () => {
    const { manager, store } = setup();
    await manager.ready();
    Object.assign(store, { merge: async () => {
      store.records = [row('1', 200), row('2', 20)];
      return { records: [...store.records], added: 1, version: 2 };
    } });
    expect(await manager.importHistory(JSON.stringify([row('1', 1), row('2', 20)]))).toBe(1);
    expect(manager.records).toEqual(store.records);
  });

  it('broadcasts only the ID after a successful write and never after a failed write', async () => {
    const { manager, gm, store, channel } = setup();
    for (const id of ['1', '2']) {
      store.failAdd = id === '2';
      const task = manager.download(makePost({ id }), id + '.png');
      await tick();
      gm.calls.at(-1)?.onload?.();
      await task;
    }
    expect(channel.postMessage.mock.calls).toEqual([[{ type: 'history-changed', id: '1' }]]);
  });

  it('applies consecutive keyed updates in order and replaces redownloads without a full read', async () => {
    const { manager, store, load, receive } = setup();
    store.records = [row('1', 2)];
    await manager.ready();
    store.records.push(row('2', 3), row('3', 1));
    receive('2');
    receive('3');
    await tick();
    expect(manager.records.map(r => r.id)).toEqual(['2', '1', '3']);
    store.records[2] = row('3', 4);
    receive('3');
    await tick();
    expect(manager.records.map(r => r.id)).toEqual(['3', '2', '1']);
    expect(manager.has('3')).toBe(true);
    expect(store.get).toHaveBeenCalledTimes(3);
    expect(load).toHaveBeenCalledTimes(1);
  });

  it('reconciles bulk changes, missing rows and failed reads from the database', async () => {
    const { manager, store, receive, load } = setup();
    await manager.ready();
    store.records = [row('1', 1), row('2', 2)];
    receive();
    await tick();
    expect(manager.records.map(r => r.id)).toEqual(['2', '1']);
    store.records = [];
    receive('1');
    await tick();
    expect(manager.has('1')).toBe(false);
    store.failLoad = true;
    store.get.mockRejectedValueOnce(new Error('read failed'));
    receive('3');
    await tick();
    store.failLoad = false;
    store.records = [row('3', 3), row('4', 4)];
    receive('4');
    await tick();
    expect(manager.records.map(r => r.id)).toEqual(['4', '3']);
    expect(load).toHaveBeenCalledTimes(5);
  });

  it('does not restore an outdated single-record read after a local clear', async () => {
    const { manager, store, receive } = setup();
    await manager.ready();
    let finish!: (record: DownloadRecord) => void;
    store.get.mockReturnValueOnce(new Promise(resolve => { finish = resolve; }));
    receive('1');
    await tick();
    await manager.clearHistory();
    finish(row('1', 1));
    await tick();
    expect(manager.records).toEqual([]);
    expect(manager.has('1')).toBe(false);
  });

  it('keeps a remote addition received during an import', async () => {
    const { manager, store, receive } = setup();
    await manager.ready();
    let finish!: () => void;
    const pending = new Promise<void>(resolve => { finish = resolve; });
    Object.assign(store, { merge: async (rows: DownloadRecord[]) => {
      await pending;
      store.records.push(...rows);
    } });
    const task = manager.importHistory(JSON.stringify([row('1', 1)]));
    store.records.push(row('2', 2));
    receive('2');
    await tick();
    expect(manager.has('2')).toBe(true);
    finish();
    await task;
    expect(manager.records.map(r => r.id)).toEqual(['2', '1']);
  });
});

describe('DownloadManager.redownload', () => {
  it('downloads a recorded post again instead of returning skipped', async () => {
    const { manager, store, gm } = createManager();
    const post = makePost();
    const first = manager.download(post, '1.png');
    await tick();
    gm.calls[0].onload?.();
    await first;
    expect(manager.records).toHaveLength(1);

    await expect(manager.download(post, '1.png')).resolves.toBe('skipped');
    expect(gm.calls).toHaveLength(1);

    const again = manager.redownload(post, '1.png');
    expect(manager.isDownloading('1')).toBe(true);
    await tick();
    expect(gm.calls).toHaveLength(2);
    gm.calls[1].onload?.();
    await expect(again).resolves.toBe('downloaded');
    expect(manager.records).toHaveLength(1);
    expect(store.records).toHaveLength(1);
    expect(manager.has('1')).toBe(true);
  });
});

describe('DownloadManager failure queue state', () => {
  it('moves a failed batch item to completed after a successful retry', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const { manager, gm } = createManager();
    const batch = manager.downloadBatch([
      { post: makePost({ id: '1' }), filename: '1.png' },
      { post: makePost({ id: '2' }), filename: '2.png' },
    ]);
    await tick();
    gm.calls[0].onerror?.({ error: 'boom' });
    await tick();
    gm.calls[1].onload?.();
    await batch;
    expect(manager.batch).toMatchObject({
      total: 2,
      completed: 1,
      failed: 1,
      ignored: 0,
    });

    const retry = manager.retryFailed('1');
    await tick();
    gm.calls[2].onload?.();
    await expect(retry).resolves.toBe('downloaded');

    expect(manager.failures.has('1')).toBe(false);
    expect(manager.batch).toMatchObject({
      total: 2,
      completed: 2,
      failed: 0,
      ignored: 0,
    });
  });

  it('dismisses a failed batch item without losing processed progress', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const { manager, gm } = createManager();
    const batch = manager.downloadBatch([{ post: makePost({ id: '7' }), filename: '7.png' }]);
    await tick();
    gm.calls[0].onerror?.({ error: 'boom' });
    await batch;
    expect(manager.batch).toMatchObject({ failed: 1, ignored: 0 });

    expect(manager.dismissFailure('7')).toBe(true);
    expect(manager.failures.has('7')).toBe(false);
    expect(manager.batch).toMatchObject({
      total: 1,
      completed: 0,
      failed: 0,
      ignored: 1,
    });
    expect(manager.dismissFailure('7')).toBe(false);
  });

  it('does not dismiss a failure while its retry is in flight', async () => {
    const { manager, gm } = createManager();
    const first = manager.download(makePost({ id: '8' }), '8.png');
    await tick();
    gm.calls[0].onerror?.({ error: 'boom' });
    await expect(first).rejects.toThrow('下载失败');

    const retry = manager.retryFailed('8');
    await tick();
    expect(manager.isDownloading('8')).toBe(true);
    expect(manager.dismissFailure('8')).toBe(false);
    gm.calls[1].onload?.();
    await expect(retry).resolves.toBe('downloaded');
    expect(manager.failures.has('8')).toBe(false);
  });

  it('counts a dismissed item as failed again when a later attempt fails', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const { manager, gm } = createManager();
    const post = makePost({ id: '6' });
    const batch = manager.downloadBatch([{ post, filename: '6.png' }]);
    await tick();
    gm.calls[0].onerror?.({ error: 'boom' });
    await batch;
    expect(manager.dismissFailure('6')).toBe(true);
    expect(manager.batch).toMatchObject({ failed: 0, ignored: 1 });

    const again = manager.download(post, '6.png');
    await tick();
    expect(manager.dismissFailure('6')).toBe(false);
    gm.calls[1].onerror?.({ error: 'boom' });
    await expect(again).rejects.toThrow('下载失败');
    expect(manager.batch).toMatchObject({ failed: 1, ignored: 0 });
    expect(manager.failures.has('6')).toBe(true);
  });
});

describe('DownloadManager ugoira conversion', () => {
  const ugoira = () => makePost({
    id: '20', isUgoira: true, fileExt: 'zip',
    fileUrl: 'https://cdn.donmai.us/original/20.zip',
  });

  const playbackUrl = 'https://cdn.donmai.us/sample/20.webm?test=1';

  it('distinguishes ZIP transfer from GIF encoding and clears failed transfer progress', async () => {
    let seen;
    const { manager } = createManager({
      gmXmlHttpRequest: (request) => {
        request.onprogress?.({ loaded: 1, total: 4 });
        seen = manager.getDownloadProgress('20');
        request.onerror?.();
      },
    });
    manager.ugoiraSettings = { ...DEFAULT_UGOIRA_CONVERT_SETTINGS, format: 'gif' };
    await expect(manager.download(ugoira(), '20.zip')).rejects.toThrow('下载失败：网络错误');
    expect(seen).toMatchObject({ phase: 'downloading', format: 'zip', percent: 25 });
    expect(manager.getDownloadProgress('20')).toBeUndefined();
  });

  it('shows GIF progress and clears it when conversion is canceled', async () => {
    let started!: () => void;
    const ready = new Promise<void>((resolve) => { started = resolve; });
    const { manager, gm } = createManager({
      convertUgoira: ({ onProgress, signal }) => new Promise<Blob>((_, reject) => {
        onProgress?.(42.7);
        signal!.addEventListener('abort', () => reject(signal!.reason), { once: true });
        started();
      }),
    });
    manager.ugoiraSettings = { ...DEFAULT_UGOIRA_CONVERT_SETTINGS, format: 'gif' };
    const batch = manager.downloadBatch([{ post: ugoira(), filename: '20.zip' }]);
    await ready;
    expect(manager.getDownloadProgress('20')).toMatchObject({ phase: 'converting', format: 'gif', percent: 42 });
    manager.stopBatch();
    await batch;
    expect(manager.getDownloadProgress('20')).toBeUndefined();
    expect(manager.batch).toMatchObject({ canceled: 1, failed: 0 });
    expect(gm.calls).toHaveLength(0);
  });

  it('downloads the official WebM directly and records the actual URL', async () => {
    const convertUgoira = vi.fn();
    const { manager, gm, xhr } = createManager({ convertUgoira });
    manager.ugoiraSettings = { ...DEFAULT_UGOIRA_CONVERT_SETTINGS, format: 'webm' };
    const promise = manager.download({ ...ugoira(), playbackUrl }, '20.zip');
    await tick();
    expect(xhr.calls).toHaveLength(0);
    expect(convertUgoira).not.toHaveBeenCalled();
    expect(gm.calls[0]).toMatchObject({ url: playbackUrl, name: '20.webm' });
    gm.calls[0].onprogress?.({ loaded: 30, total: 60 });
    expect(manager.getDownloadProgress('20')).toMatchObject({ phase: 'downloading', format: 'webm', percent: 50 });
    gm.calls[0].onload?.();
    await promise;
    expect(manager.records[0]).toMatchObject({ filename: '20.webm', url: playbackUrl });
  });

  it('keeps MP4 transfer, conversion, finalization and local saving separate', async () => {
    const { manager, gm } = createManager({
      convertUgoira: async ({ onProgress }) => {
        expect(manager.getDownloadProgress('20')?.phase).toBe('extracting');
        onProgress?.(50, 2, 4);
        expect(manager.getDownloadProgress('20')).toMatchObject({
          phase: 'converting', format: 'mp4', percent: 50, currentFrame: 2, totalFrames: 4,
        });
        onProgress?.(100, 4, 4);
        expect(manager.getDownloadProgress('20')?.phase).toBe('finalizing');
        return new Blob(['video'], { type: 'video/mp4' });
      },
    });
    manager.ugoiraSettings = { ...DEFAULT_UGOIRA_CONVERT_SETTINGS, format: 'mp4' };
    const task = manager.download(ugoira(), '20.zip');
    await tick();
    gm.calls[0].onprogress?.({ loaded: 1, total: 2 });
    expect(manager.getDownloadProgress('20')).toEqual({ phase: 'saving' });
    expect(manager.cancelDownload('20')).toBe(false);
    gm.calls[0].onload?.();
    await task;
    expect(manager.getDownloadProgress('20')).toBeUndefined();
  });

  it('writes the direct WebM to a selected directory', async () => {
    const directory = new FakeDirectoryHandle('downloads');
    const { manager, xhr } = createManager({ showDirectoryPicker: async () => directory });
    await manager.chooseDirectory();
    manager.ugoiraSettings = { ...DEFAULT_UGOIRA_CONVERT_SETTINGS, format: 'webm' };
    await manager.download({ ...ugoira(), playbackUrl }, '20.zip');
    expect(xhr.calls[0].url).toBe(playbackUrl);
    expect(directory.writables.get('20.webm')?.closed).toBe(true);
  });

  it.each(['', 'https://cdn.donmai.us/a.mp4'])('never saves a non-WebM as WebM: %s', async (url) => {
    const { manager, gm } = createManager();
    manager.ugoiraSettings = { ...DEFAULT_UGOIRA_CONVERT_SETTINGS, format: 'webm' };
    await expect(manager.download({ ...ugoira(), playbackUrl: url }, '20.zip')).rejects.toThrow('WebM');
    expect(gm.calls).toHaveLength(0);
    expect(manager.has('20')).toBe(false);
    manager.ugoiraSettings = DEFAULT_UGOIRA_CONVERT_SETTINGS;
    const retry = manager.retryFailed('20');
    await tick();
    expect(gm.calls[0]).toMatchObject({ url: ugoira().fileUrl, name: '20.zip' });
    gm.calls[0].onload?.();
    await retry;
  });

  it('leaves the ZIP untouched when the format is zip (the default)', async () => {
    const convertUgoira = vi.fn();
    const { manager, gm } = createManager({ convertUgoira });
    const promise = manager.download(ugoira(), '20.zip');
    await tick();
    expect(convertUgoira).not.toHaveBeenCalled();
    expect(gm.calls[0].url).toBe('https://cdn.donmai.us/original/20.zip');
    expect(gm.calls[0].name).toBe('20.zip');
    gm.calls[0].onload?.();
    await promise;
  });

  it('converts an ugoira ZIP and saves it with the output extension', async () => {
    const convertUgoira = vi.fn(async (task: UgoiraConvertTask) => new Blob([task.postId], { type: 'image/gif' }));
    const { manager, gm } = createManager({ convertUgoira });
    manager.ugoiraSettings = { ...DEFAULT_UGOIRA_CONVERT_SETTINGS, format: 'gif' };
    const post = ugoira();
    const promise = manager.download(post, '20.zip');
    for (let index = 0; index < 5; index += 1) await tick();

    expect(convertUgoira).toHaveBeenCalledOnce();
    const task = convertUgoira.mock.calls[0].at(0)!;
    expect(task.postId).toBe('20');
    expect(task.settings.format).toBe('gif');
    expect(await task.zipBlob.text()).toBe('image-bytes');
    expect(gm.calls[0].name).toBe('20.gif');
    expect(gm.calls[0].url.startsWith('blob:')).toBe(true);
    gm.calls[0].onload?.();
    await expect(promise).resolves.toBe('downloaded');
    expect(manager.records[0]?.filename).toBe('20.gif');
  });

  it('does not convert ordinary posts when a conversion format is selected', async () => {
    const convertUgoira = vi.fn();
    const { manager, gm } = createManager({ convertUgoira });
    manager.ugoiraSettings = { ...DEFAULT_UGOIRA_CONVERT_SETTINGS, format: 'gif' };
    const promise = manager.download(makePost(), '1.png');
    await tick();
    expect(convertUgoira).not.toHaveBeenCalled();
    expect(gm.calls[0].name).toBe('1.png');
    gm.calls[0].onload?.();
    await promise;
  });

  it('recognizes cancellation when saving converted files', async () => {
    const { manager, gm } = createManager({ convertUgoira: async () => new Blob(['GIF']) });
    manager.ugoiraSettings = { ...DEFAULT_UGOIRA_CONVERT_SETTINGS, format: 'gif' };
    const task = manager.download(ugoira(), '20.zip');
    await vi.waitFor(() => expect(gm.calls).toHaveLength(1));
    gm.calls[0].onerror?.({ error: 'not_succeeded', details: { message: 'Download cancelled' } });
    await expect(task).rejects.toMatchObject({ name: 'AbortError' });
    expect(manager.failures.size).toBe(0);
  });

  it('records a conversion failure for retry', async () => {
    const convertUgoira = vi.fn(async () => { throw new Error('boom'); });
    const { manager } = createManager({ convertUgoira });
    manager.ugoiraSettings = { ...DEFAULT_UGOIRA_CONVERT_SETTINGS, format: 'mp4' };
    await expect(manager.download(ugoira(), '20.zip')).rejects.toThrow('动图转换失败：boom');
    expect(manager.failures.get('20')?.message).toBe('动图转换失败：boom');
    expect(manager.failures.get('20')?.filename).toBe('20.mp4');
    expect(manager.has('20')).toBe(false);
  });

  it('writes a converted blob into the selected directory', async () => {
    const directory = new FakeDirectoryHandle('downloads');
    const convertUgoira = vi.fn(async () => new Blob(['converted'], { type: 'image/gif' }));
    const manager = new DownloadManager({
      store: new MemoryStore(),
      showDirectoryPicker: async () => directory,
      gmXmlHttpRequest: createGmXhr({ status: 200, response: new Blob(['zip-bytes']) }).fn,
      broadcastChannel: null,
      convertUgoira,
    });
    manager.ugoiraSettings = { ...DEFAULT_UGOIRA_CONVERT_SETTINGS, format: 'gif' };
    await manager.chooseDirectory();
    await expect(manager.download(ugoira(), '20.zip')).resolves.toBe('downloaded');
    expect(directory.writables.get('20.gif')?.closed).toBe(true);
    expect(directory.writables.get('20.gif')?.chunks).toHaveLength(1);
    expect(manager.records[0]?.filename).toBe('20.gif');
  });

  it('keeps the conversion settings captured when the task started', async () => {
    const holder: { manager?: DownloadManager } = {};
    let seenSettings: UgoiraConvertSettings | undefined;
    const convertUgoira = vi.fn(async (task: UgoiraConvertTask) => {
      if (holder.manager) holder.manager.ugoiraSettings = { ...DEFAULT_UGOIRA_CONVERT_SETTINGS, format: 'mp4' };
      seenSettings = task.settings;
      return new Blob(['gif'], { type: 'image/gif' });
    });
    const created = createManager({ convertUgoira });
    holder.manager = created.manager;
    const manager = created.manager;
    manager.ugoiraSettings = { ...DEFAULT_UGOIRA_CONVERT_SETTINGS, format: 'gif' };
    const promise = manager.download(ugoira(), '20.zip');
    for (let index = 0; index < 5; index += 1) await tick();

    expect(seenSettings?.format).toBe('gif');
    expect(created.gm.calls[0].name).toBe('20.gif');
    created.gm.calls[0].onload?.();
    await expect(promise).resolves.toBe('downloaded');
    expect(manager.records[0]?.filename).toBe('20.gif');
  });

  it('recomputes the output extension from the format used on retry', async () => {
    const convertUgoira = vi.fn(async () => new Blob(['gif'], { type: 'image/gif' }));
    const { manager, gm } = createManager({ convertUgoira });
    manager.ugoiraSettings = { ...DEFAULT_UGOIRA_CONVERT_SETTINGS, format: 'gif' };
    const first = manager.download(ugoira(), '20.zip');
    for (let index = 0; index < 5; index += 1) await tick();
    expect(gm.calls[0].name).toBe('20.gif');
    gm.calls[0].onerror?.({ error: 'boom' });
    await expect(first).rejects.toThrow('下载失败');
    expect(manager.failures.get('20')?.filename).toBe('20.gif');

    manager.ugoiraSettings = { ...DEFAULT_UGOIRA_CONVERT_SETTINGS, format: 'zip' };
    const retry = manager.retryFailed('20');
    await tick();
    expect(convertUgoira).toHaveBeenCalledOnce();
    expect(gm.calls[1].name).toBe('20.zip');
    gm.calls[1].onload?.();
    await expect(retry).resolves.toBe('downloaded');
    expect(manager.records[0]?.filename).toBe('20.zip');
    expect(manager.failures.has('20')).toBe(false);
  });
});

describe('DownloadManager.isQueued', () => {
  it('tracks waiting batch items, excludes the active item, and clears on cancel or stop', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const { manager, gm } = createManager();
    expect(manager.isQueued('1')).toBe(false);

    const batch = manager.downloadBatch([
      { post: makePost({ id: '1' }), filename: '1.png' },
      { post: makePost({ id: '2' }), filename: '2.png' },
      { post: makePost({ id: '3' }), filename: '3.png' },
    ]);
    await tick();

    expect(manager.isDownloading('1')).toBe(true);
    expect(manager.isQueued('1')).toBe(false);
    expect(manager.isQueued('2')).toBe(true);
    expect(manager.isQueued(' 3 ')).toBe(true);

    expect(manager.cancelQueued('2')).toBe(true);
    expect(manager.isQueued('2')).toBe(false);
    expect(manager.isQueued('3')).toBe(true);

    manager.stopBatch();
    await batch;
    expect(manager.isQueued('1')).toBe(false);
    expect(manager.isQueued('2')).toBe(false);
    expect(manager.isQueued('3')).toBe(false);
    expect(gm.calls).toHaveLength(1);
  });
});

describe('ZIP downloads', () => {
  const items = ['1', '2', '3'].map(id => ({ post: makePost({ id }), filename: '图.png' }));

  it('preserves the original retry when one of its files is downloading separately', async () => {
    const { manager, gm } = createManager();
    const original = manager.downloadArchive(items, 'pack', true);
    await vi.waitFor(() => expect(gm.calls).toHaveLength(1));
    gm.calls[0].onerror?.({});
    await expect(original).rejects.toThrow();
    const single = manager.download(items[0].post, 'one.png');
    await expect(manager.retryArchive()).rejects.toThrow('正在下载');
    expect(manager.archiveFailure?.items).toHaveLength(3);
    gm.calls[1].onload?.();
    await single;
    const retry = manager.retryArchive();
    await vi.waitFor(() => expect(gm.calls).toHaveLength(3));
    gm.calls[2].onload?.();
    await retry;
    expect(manager.batch.completed).toBe(3);
    expect(manager.archiveFailure).toBeUndefined();
  });

  it('streams distinct safe names in order, skips duplicates and restores archive metadata', async () => {
    const { manager, store, xhr } = createManager();
    const dir = new FakeDirectoryHandle('zip');
    store.handle = dir;
    dir.addExisting('test.zip');
    await manager.downloadArchive([...items, items[0]], 'test.zip.zip');
    const output = dir.writables.get('test (1).zip')!;
    expect(output.closed).toBe(true);
    const files = unzipSync(new Uint8Array(await new Blob(output.chunks as BlobPart[]).arrayBuffer()));
    expect(Object.keys(files)).toEqual(['图.png', '图 (1).png', '图 (2).png']);
    expect(new TextDecoder().decode(files['图.png'])).toBe('image-bytes');
    expect(xhr.calls).toHaveLength(3);
    const copy = createManager().manager;
    await copy.importHistory(manager.exportHistory());
    expect(copy.records.map(r => r.archive)).toEqual(Array(3).fill('test (1).zip'));
    await manager.downloadArchive(items, 'again', true);
    expect(store.records.map(r => r.archive)).toEqual(Array(3).fill('again.zip'));
  });

  it('waits for GM_download success and saves only available items', async () => {
    const { manager, gm } = createManager();
    const work = manager.downloadArchive([items[0], { post: makePost({ id: '4', fileUrl: '', viewerUrl: '' }), filename: 'bad' }], 'abc');
    await vi.waitFor(() => expect(gm.calls).toHaveLength(1));
    expect(manager.records).toEqual([]);
    expect(manager.batchProcessed).toBeLessThan(2);
    expect(gm.calls[0].name).toBe('abc.zip');
    gm.calls[0].onload?.();
    await work;
    expect(manager.records.map(r => r.id)).toEqual(['1']);
    expect(manager.failures.has('4')).toBe(true);
    expect(manager.batch.failed).toBe(1);
  });

  it('aborts directory writes and never records a broken ZIP', async () => {
    const { manager, store } = createManager();
    const dir = new FakeDirectoryHandle('zip');
    store.handle = dir;
    dir.failNextWrite = true;
    await expect(manager.downloadArchive(items, 'broken')).rejects.toThrow('磁盘已满');
    expect(dir.writables.get('broken.zip')?.aborted).toBe(true);
    expect(store.records).toEqual([]);
    expect(manager.batch.running).toBe(false);
  });

  it.each([true, false])('only counts explicit browser cancellations, canceled=%s', async canceled => {
    const { manager, gm } = createManager();
    const work = manager.downloadArchive(items, 'browser');
    await vi.waitFor(() => expect(gm.calls).toHaveLength(1));
    gm.calls[0].onerror?.(canceled ? { details: { current: 'USER_CANCELED' } } : new DOMException('write interrupted', 'AbortError'));
    if (canceled) await work;
    else await expect(work).rejects.toThrow();
    expect(manager.batch.canceled).toBe(canceled ? 3 : 0);
    expect(manager.archiveUnsaved).toBe(canceled ? 0 : 3);
    expect(manager.records).toHaveLength(0);
    expect(!!manager.archiveFailure).toBe(!canceled);
  });

  it('does not record browser save failures', async () => {
    const { manager, gm } = createManager();
    const work = manager.downloadArchive(items, 'abc');
    await vi.waitFor(() => expect(gm.calls.length).toBe(1));
    gm.calls[0].onerror?.({ error: 'disk' });
    await expect(work).rejects.toThrow();
    expect(manager.records).toEqual([]);
    expect(manager.isQueued('1')).toBe(false);
  });

  it('cancels the transfer without duplicate downloads, records, or failures', async () => {
    const abort = vi.fn();
    const manager = createManager({ gmXmlHttpRequest: () => ({ abort }) }).manager;
    const work = manager.downloadArchive(items, 'cancel');
    await tick();
    expect(manager.isQueued('1')).toBe(true);
    await expect(manager.redownload(items[0].post, 'dup')).resolves.toBe('skipped');
    manager.stopBatch();
    await work;
    expect(abort).toHaveBeenCalledOnce();
    expect(manager.batch.canceled).toBe(3);
    expect(manager.failures.size).toBe(0);
    expect(manager.getDownloadTasks().active).toEqual([]);
    expect(manager.records).toEqual([]);
  });

  it('freezes conversion settings for the entire archive and broadcasts one history update', async () => {
    const channel = { onmessage: null, postMessage: vi.fn(), close: vi.fn() };
    const convert = vi.fn(async (task: UgoiraConvertTask) => new Blob([task.settings.format]));
    const { manager, store, xhr } = createManager({ convertUgoira: convert, broadcastChannel: () => channel });
    store.handle = new FakeDirectoryHandle('zip');
    const animations = ['11', '12'].map(id => ({
      post: makePost({ id, isUgoira: true, fileUrl: 'https://example.org/a.zip', playbackUrl: 'https://example.org/a.webm' }),
      filename: 'animation.zip',
    }));
    manager.ugoiraSettings.format = 'mp4';
    const work = manager.downloadArchive(animations, 'converted');
    manager.ugoiraSettings.format = 'webm';
    await work;
    expect(convert).toHaveBeenCalledTimes(2);
    expect(store.records.map(r => r.filename)).toEqual(['animation.mp4', 'animation (1).mp4']);
    expect(channel.postMessage).toHaveBeenCalledExactlyOnceWith({ type: 'history-changed' });
    await manager.downloadArchive(animations, 'direct', true);
    expect(convert).toHaveBeenCalledTimes(2);
    expect(xhr.calls.at(-1)?.url).toBe('https://example.org/a.webm');
    expect(store.records[0].filename).toBe('animation.webm');
  });

  it('keeps an old saved post retryable if its new archive transfer fails', async () => {
    const { manager, store } = createManager();
    store.handle = new FakeDirectoryHandle('zip');
    await manager.downloadArchive([items[0]], 'original');
    const invalid = { post: makePost({ isUgoira: true, fileUrl: 'https://example.org/a.zip' }), filename: 'x.zip' };
    manager.ugoiraSettings.format = 'webm';
    await manager.downloadArchive([invalid, items[1]], 'retry', true);
    expect(manager.failures.has('1')).toBe(true);
    expect(manager.batch.failed).toBe(1);
    manager.ugoiraSettings.format = 'zip';
    await expect(manager.retryFailed('1')).resolves.toBe('downloaded');
    expect(manager.failures.size).toBe(0);
  });

  it('checks the actual folder after downloading and avoids a late collision', async () => {
    const dir = new FakeDirectoryHandle('zip');
    const { manager, store } = createManager({ gmXmlHttpRequest: options => {
      dir.addExisting('test.zip');
      options.onload?.({ status: 200, response: new Blob(['ok']) });
    } });
    store.handle = dir;
    await manager.downloadArchive([items[0]], 'test');
    expect(dir.writables.get('test.zip')?.chunks).toHaveLength(0);
    expect(store.records[0].archive).toBe('test (1).zip');
  });

  it('refuses a changed target before committing the stream', async () => {
    const { manager, store } = createManager();
    const dir = new FakeDirectoryHandle('zip');
    store.handle = dir;
    vi.spyOn(FakeFileHandle.prototype, 'getFile').mockResolvedValueOnce({ size: 0 })
      .mockResolvedValueOnce({ size: 0 }).mockResolvedValue({ size: 4 });
    await expect(manager.downloadArchive(items, 'test')).rejects.toThrow('已被修改');
    expect(dir.writables.get('test.zip')).toMatchObject({ aborted: true, closed: false });
    expect(store.records).toHaveLength(0);
  });

  it.each([
    { loaded: 1, total: 256 * 1024 * 1024, lengthComputable: true },
    { loaded: 270 * 1024 * 1024, total: 0, lengthComputable: false },
  ])('aborts oversized transfers on progress before buffering the response %j', async progress => {
    const abort = vi.fn();
    const { manager, gm } = createManager({ gmXmlHttpRequest: options => {
      options.onprogress?.(progress);
      return { abort };
    } });
    await expect(manager.downloadArchive(items, 'full')).rejects.toThrow('256 MiB');
    expect(abort).toHaveBeenCalledOnce();
    expect(manager.archiveUnsaved).toBe(3);
    expect(manager.batch.failed).toBe(0);
    expect(manager.failures.size).toBe(0);
    expect(gm.calls).toHaveLength(0);
  });

  it('checks converted output separately from source transfer size', async () => {
    const { manager, gm } = createManager({
      gmXmlHttpRequest: options => {
        options.onprogress?.({ loaded: 1, total: 300 * 1024 * 1024 });
        options.onload?.({ status: 200, response: new Blob(['source']) });
      },
      convertUgoira: async () => new Blob(['converted']),
    });
    manager.ugoiraSettings.format = 'mp4';
    const work = manager.downloadArchive([{ post: makePost({ isUgoira: true, fileUrl: 'https://example.org/a.zip' }), filename: 'movie.zip' }], 'test');
    await vi.waitFor(() => expect(gm.calls).toHaveLength(1));
    gm.calls[0].onload?.();
    await work;
    expect(manager.records[0].filename).toBe('movie.mp4');
  });

  it.each([false, true])('keeps ZIP totals independent of another tab, disk failure=%s', async fail => {
    const channel = { onmessage: null as ((event: unknown) => void) | null, postMessage: vi.fn(), close: vi.fn() };
    let count = 0;
    let resume!: () => void;
    const { manager, store } = createManager({
      broadcastChannel: () => channel,
      gmXmlHttpRequest: request => {
        if (!count++) request.onload?.({ status: 500 });
        else resume = () => request.onload?.({ status: 200, response: new Blob(['ok']) });
      },
    });
    const dir = new FakeDirectoryHandle('zip');
    store.handle = dir;
    dir.failNextWrite = fail;
    const task = manager.downloadArchive(items.slice(0, 2), 'sync');
    await vi.waitFor(() => expect(count).toBe(2));
    store.records = [{ id: '1', filename: 'other.png', url: 'https://example.org/a', source: '', downloadedAt: 1 }];
    channel.onmessage?.({});
    await vi.waitFor(() => expect(manager.has('1')).toBe(true));
    resume();
    if (fail) await expect(task).rejects.toThrow('磁盘已满');
    else await task;
    expect(manager.batchProcessed).toBe(2);
    expect(manager.batch).toMatchObject({ completed: fail ? 0 : 1, failed: 1, canceled: 0 });
    expect(manager.archiveUnsaved).toBe(fail ? 1 : 0);
  });

  it('distinguishes a storage AbortError from cancellation and retries with settings frozen', async () => {
    const { manager, store } = createManager();
    store.handle = new FakeDirectoryHandle('zip');
    const close = vi.spyOn(FakeWritable.prototype, 'close').mockRejectedValueOnce(new DOMException('storage blocked', 'AbortError'));
    manager.ugoiraSettings.format = 'webm';
    const video = makePost({ isUgoira: true, playbackUrl: 'https://example.org/a.webm' });
    await expect(manager.downloadArchive([{ post: video, filename: 'movie.zip' }], 'video')).rejects.toThrow('storage blocked');
    expect(manager.archiveFailure?.message).toBe('storage blocked');
    expect(manager.batch).toMatchObject({ failed: 0, canceled: 0 });
    expect(manager.records).toHaveLength(0);
    manager.ugoiraSettings.format = 'zip';
    await manager.retryArchive();
    expect(close).toHaveBeenCalledTimes(2);
    expect(manager.records[0].filename).toBe('movie.webm');
    expect(manager.archiveFailure).toBeUndefined();
  });

  it('keeps the central directory writes bounded for many long names', async () => {
    let max = 0;
    const zip = new DownloadArchive(new AbortController().signal, async c => { max = Math.max(max, c.length); });
    const blob = new Blob(['x']);
    for (let i = 0; i < 2500; i++) await zip.add('a'.repeat(180) + i + '.jpg', blob, () => {});
    await zip.finish();
    expect(max).toBe(524288);
  });

  it('bounds writes and checks the central directory against the byte limit', async () => {
    const controller = new AbortController();
    const zip = new DownloadArchive(controller.signal, async () => {}, 100);
    await expect(zip.add('file', new Blob(['x']), () => {})).rejects.toThrow('容量');
    const large = new DownloadArchive(controller.signal, async chunk => {
      expect(chunk.length).toBeLessThanOrEqual(524288);
      if (chunk.length === 524288) controller.abort();
    });
    await expect(large.add('file', new Blob([new Uint8Array(1500000)]), () => {})).rejects.toMatchObject({ name: 'AbortError' });
  });
});

describe('DownloadManager single download recovery', () => {
  function createQueueStorage() {
    const data = new Map<string, string>();
    const storage = {
      getItem: (key: string) => data.get(key) ?? null,
      setItem: vi.fn((key: string, value: string) => { data.set(key, value); }),
      removeItem: vi.fn((key: string) => { data.delete(key); }),
    };
    return { storage, data };
  }
  const templates = { ...DEFAULT_DOWNLOAD_FILENAME_TEMPLATES, danbooru: 'saved-{postid}' };

  it('records each manual download separately and removes it when it settles', async () => {
    const { storage } = createQueueStorage();
    const { manager, gm } = createManager({ queueStorage: storage });
    await manager.ready();
    const first = manager.redownload(makePost({ id: '1' }), 'one.png', { templates });
    const second = manager.redownload(makePost({ id: '2' }), 'two.png', { templates });
    await vi.waitFor(() => expect(gm.calls).toHaveLength(2));
    expect(readSingleQueues(storage)).toMatchObject([
      { mode: 'single', ids: ['1'], total: 1, completed: 0, created: 1000, includeSaved: true,
        templates: { danbooru: 'saved-{postid}' } },
      { mode: 'single', ids: ['2'], total: 1, completed: 0, created: 1000, includeSaved: true,
        templates: { danbooru: 'saved-{postid}' } },
    ]);
    expect(new Set(readSingleQueues(storage).map(queue => queue.token)).size).toBe(2);
    gm.calls[1].onload?.();
    await expect(second).resolves.toBe('downloaded');
    await vi.waitFor(() => expect(readSingleQueues(storage)).toMatchObject([
      { ids: ['1'], total: 1, completed: 0, created: 1000 },
    ]));
    gm.calls[0].onload?.();
    await expect(first).resolves.toBe('downloaded');
    await vi.waitFor(() => expect(readSingleQueues(storage)).toEqual([]));
    expect(manager.has('1')).toBe(true);
    expect(manager.has('2')).toBe(true);
  });

  it('removes a canceled attempt while keeping other active single downloads', async () => {
    const { storage } = createQueueStorage();
    const { manager, gm } = createManager({ queueStorage: storage });
    await manager.ready();
    const first = manager.redownload(makePost({ id: '1' }), 'one.png', { templates });
    const second = manager.redownload(makePost({ id: '2' }), 'two.png', { templates });
    await vi.waitFor(() => expect(gm.calls).toHaveLength(2));
    expect(manager.cancelDownload('2')).toBe(true);
    await expect(second).rejects.toMatchObject({ name: 'AbortError' });
    await vi.waitFor(() => expect(readSingleQueues(storage)).toMatchObject([
      { ids: ['1'], total: 1, completed: 0, created: 1000 },
    ]));
    gm.calls[0].onload?.();
    await expect(first).resolves.toBe('downloaded');
    await vi.waitFor(() => expect(readSingleQueues(storage)).toEqual([]));
  });

  it('resumes unfinished singles concurrently with saved order, total and settings', async () => {
    const { storage } = createQueueStorage();
    const { manager, gm } = createManager({ queueStorage: storage });
    await manager.ready();
    const previous: SavedQueue = {
      mode: 'single', ids: ['4', '5'], active: null, total: 3, completed: 1, created: 500, includeSaved: true,
      templates: { ...DEFAULT_DOWNLOAD_FILENAME_TEMPLATES, danbooru: 'saved-{postid}' },
      settings: { ...DEFAULT_UGOIRA_CONVERT_SETTINGS, format: 'gif' },
    };
    const work = manager.resumeSingles(previous, [
      { post: makePost({ id: '4' }), filename: 'saved-4.png' },
      { post: makePost({ id: '5' }), filename: 'saved-5.png' },
    ]);
    await vi.waitFor(() => expect(gm.calls).toHaveLength(2));
    expect(readSingleQueues(storage)).toMatchObject([{
      mode: 'single', ids: ['4', '5'], total: 3, completed: 1, created: 500, includeSaved: true,
      templates: { danbooru: 'saved-{postid}' }, settings: { format: 'gif' },
    }]);
    expect(gm.calls.map(call => call.name)).toEqual(['saved-4.png', 'saved-5.png']);
    gm.calls[0].onload?.();
    gm.calls[1].onload?.();
    await work;
    expect(manager.has('4')).toBe(true);
    expect(manager.has('5')).toBe(true);
    expect(readSingleQueues(storage)).toEqual([]);
  });

  it('leaves the batch cursor on the interrupted item on pagehide', async () => {
    const events = new EventTarget();
    vi.stubGlobal('window', events);
    const { manager, gm } = createManager();
    const checkpoint = { start: vi.fn(), clear: vi.fn(), remove: vi.fn() };
    const work = manager.downloadBatch(['1', '2'].map(id => ({ post: makePost({ id }), filename: id })), true, { checkpoint });
    await vi.waitFor(() => expect(gm.calls).toHaveLength(1));
    events.dispatchEvent(new Event('pagehide'));
    gm.calls[0].onerror?.({ error: 'USER_CANCELED' });
    await work;
    expect(checkpoint.start.mock.calls).toEqual([['1', 0]]);
    expect(checkpoint.clear).not.toHaveBeenCalled();
    expect(manager.batch.canceled).toBe(0);
  });

  it('captures old history after startup and tracks a retry from the failure list', async () => {
    const { storage } = createQueueStorage();
    const { manager, gm, store } = createManager({ queueStorage: storage });
    store.records.push({ id: '2', filename: 'old.jpg', downloadedAt: 10, url: 'https://cdn.donmai.us/2.jpg', source: '' });
    const first = manager.redownload(makePost({ id: '2' }), 'new.jpg', { templates });
    expect(readSingleQueues(storage)[0].known).toBeUndefined();
    await vi.waitFor(() => expect(gm.calls).toHaveLength(1));
    expect(readSingleQueues(storage)[0].known).toEqual({ '2': { downloadedAt: 10, filename: 'old.jpg' } });
    gm.calls[0].onerror?.({ error: 'network' });
    await expect(first).rejects.toThrow();
    const retry = manager.retryFailed('2', { templates });
    await vi.waitFor(() => expect(gm.calls).toHaveLength(2));
    expect(readSingleQueues(storage)).toMatchObject([{ ids: ['2'], templates }]);
    gm.calls[1].onload?.();
    await retry;
    expect(readSingleQueues(storage)).toEqual([]);
  });

  it('skips a later resumed item saved by another tab while the first runs', async () => {
    const { manager, gm, store } = createManager();
    await manager.ready();
    const previous: SavedQueue = {
      ids: ['1', '2'], active: null, total: 2, completed: 0, created: 1000, includeSaved: true,
      known: manager.downloadBaselines(['1', '2']), settings: DEFAULT_UGOIRA_CONVERT_SETTINGS, templates,
    };
    const work = manager.downloadBatch(previous.ids.map(id => ({ post: makePost({ id }), filename: id })), true, { previous });
    await vi.waitFor(() => expect(gm.calls).toHaveLength(1));
    store.records.push({ id: '2', filename: 'saved.jpg', downloadedAt: 1000, url: 'https://cdn.donmai.us/2.jpg', source: '' });
    Object.assign(store, { get: async (id: string) => store.records.find(record => record.id === id) ?? null });
    gm.calls[0].onload?.();
    await work;
    expect(gm.calls).toHaveLength(1);
    expect(manager.batch.skipped).toBe(1);
  });

  it('keeps recovery entries when page unload interrupts active single requests', async () => {
    const events = new EventTarget();
    vi.stubGlobal('window', events);
    const { storage } = createQueueStorage();
    const { manager, gm } = createManager({ queueStorage: storage });
    await manager.ready();
    const task = manager.redownload(makePost({ id: '6' }), 'six.png', { templates });
    await vi.waitFor(() => expect(gm.calls).toHaveLength(1));
    events.dispatchEvent(new Event('pagehide'));
    gm.calls[0].onerror?.({ error: 'USER_CANCELED' });
    await expect(task).rejects.toMatchObject({ name: 'AbortError' });
    expect(readSingleQueues(storage)).toMatchObject([{
      mode: 'single', ids: ['6'], total: 1, completed: 0, created: 1000, includeSaved: true,
    }]);
  });

  it('keeps a pending single task after a new download completes without resuming or dismissing recovery', async () => {
    const events = new EventTarget();
    vi.stubGlobal('window', events);
    const { storage } = createQueueStorage();
    const first = createManager({ queueStorage: storage });
    await first.manager.ready();
    const pendingTask = first.manager.redownload(makePost({ id: '1' }), 'a.png', { templates });
    await vi.waitFor(() => expect(first.gm.calls).toHaveLength(1));
    events.dispatchEvent(new Event('pagehide'));
    first.gm.calls[0].onerror?.({ error: 'USER_CANCELED' });
    await expect(pendingTask).rejects.toMatchObject({ name: 'AbortError' });

    const second = createManager({ queueStorage: storage, now: () => 2000 });
    await second.manager.ready();
    const fresh = second.manager.redownload(makePost({ id: '2' }), 'b.png', {
      templates: { ...DEFAULT_DOWNLOAD_FILENAME_TEMPLATES, danbooru: 'new-{postid}' },
    });
    await vi.waitFor(() => expect(second.gm.calls).toHaveLength(1));
    expect(readSingleQueues(storage)).toMatchObject([
      { ids: ['1'], created: 1000, templates: { danbooru: 'saved-{postid}' } },
      { ids: ['2'], created: 2000, templates: { danbooru: 'new-{postid}' } },
    ]);
    second.gm.calls[0].onload?.();
    await expect(fresh).resolves.toBe('downloaded');
    await vi.waitFor(() => expect(readSingleQueues(storage)).toMatchObject([
      { ids: ['1'], created: 1000, templates: { danbooru: 'saved-{postid}' } },
    ]));
  });

  it('keeps a downloading task recoverable when the old pending task is ignored', async () => {
    const events = new EventTarget();
    vi.stubGlobal('window', events);
    const { storage } = createQueueStorage();
    const first = createManager({ queueStorage: storage });
    await first.manager.ready();
    const oldTask = first.manager.redownload(makePost({ id: '1' }), 'a.png', { templates });
    await vi.waitFor(() => expect(first.gm.calls).toHaveLength(1));
    events.dispatchEvent(new Event('pagehide'));
    first.gm.calls[0].onerror?.({ error: 'USER_CANCELED' });
    await expect(oldTask).rejects.toMatchObject({ name: 'AbortError' });
    const pending = readSingleQueues(storage);

    const second = createManager({ queueStorage: storage, now: () => 2000 });
    await second.manager.ready();
    const active = second.manager.redownload(makePost({ id: '2' }), 'b.png', { templates });
    await vi.waitFor(() => expect(second.gm.calls).toHaveLength(1));
    discardQueues(storage, pending);
    expect(readSingleQueues(storage)).toMatchObject([{ ids: ['2'], created: 2000 }]);
    second.gm.calls[0].onload?.();
    await expect(active).resolves.toBe('downloaded');
    await vi.waitFor(() => expect(readSingleQueues(storage)).toEqual([]));
  });

  it('keeps each task own start time, filename templates and animation settings', async () => {
    const { storage } = createQueueStorage();
    let now = 1000;
    const { manager, gm, store } = createManager({ queueStorage: storage, now: () => now });
    store.records.push({
      id: '2', filename: 'old-2.png', url: 'https://cdn.donmai.us/2.png', downloadedAt: 1500, source: '',
    });
    await manager.ready();
    manager.ugoiraSettings = { ...DEFAULT_UGOIRA_CONVERT_SETTINGS, format: 'gif' };
    const first = manager.redownload(makePost({ id: '1' }), 'one.png', {
      templates: { ...DEFAULT_DOWNLOAD_FILENAME_TEMPLATES, danbooru: 'first-{postid}' },
    });
    await vi.waitFor(() => expect(gm.calls).toHaveLength(1));
    now = 2000;
    manager.ugoiraSettings = { ...DEFAULT_UGOIRA_CONVERT_SETTINGS, format: 'webm' };
    const second = manager.redownload(makePost({ id: '2' }), 'two.png', {
      templates: { ...DEFAULT_DOWNLOAD_FILENAME_TEMPLATES, danbooru: 'second-{postid}' },
    });
    await vi.waitFor(() => expect(gm.calls).toHaveLength(2));
    expect(readSingleQueues(storage)).toMatchObject([
      { ids: ['1'], created: 1000, templates: { danbooru: 'first-{postid}' }, settings: { format: 'gif' },
        known: { '1': null } },
      { ids: ['2'], created: 2000, templates: { danbooru: 'second-{postid}' }, settings: { format: 'webm' },
        known: { '2': { downloadedAt: 1500, filename: 'old-2.png' } } },
    ]);
    gm.calls[0].onload?.();
    gm.calls[1].onload?.();
    await expect(Promise.all([first, second])).resolves.toEqual(['downloaded', 'downloaded']);
    await vi.waitFor(() => expect(readSingleQueues(storage)).toEqual([]));
  });

  it('cleans up canceled requests after returning from the back-forward cache', async () => {
    const events = new EventTarget();
    vi.stubGlobal('window', events);
    const { storage } = createQueueStorage();
    const { manager, gm } = createManager({ queueStorage: storage });
    await manager.ready();
    const task = manager.redownload(makePost({ id: '6' }), 'six.png', { templates });
    await vi.waitFor(() => expect(gm.calls).toHaveLength(1));
    events.dispatchEvent(new Event('pagehide'));
    events.dispatchEvent(new Event('pageshow'));
    expect(manager.cancelDownload('6')).toBe(true);
    await expect(task).rejects.toMatchObject({ name: 'AbortError' });
    await vi.waitFor(() => expect(readSingleQueues(storage)).toEqual([]));
  });

  it('cleans up canceled requests after a canceled refresh only fires beforeunload', async () => {
    const events = new EventTarget();
    vi.stubGlobal('window', events);
    const { storage } = createQueueStorage();
    const { manager, gm } = createManager({ queueStorage: storage });
    await manager.ready();
    const task = manager.redownload(makePost({ id: '7' }), 'seven.png', { templates });
    await vi.waitFor(() => expect(gm.calls).toHaveLength(1));
    events.dispatchEvent(new Event('beforeunload'));
    expect(manager.cancelDownload('7')).toBe(true);
    await expect(task).rejects.toMatchObject({ name: 'AbortError' });
    await vi.waitFor(() => expect(readSingleQueues(storage)).toEqual([]));
  });

  it('cleans up failed requests after a canceled refresh only fires beforeunload', async () => {
    const events = new EventTarget();
    vi.stubGlobal('window', events);
    const { storage } = createQueueStorage();
    const { manager, gm } = createManager({ queueStorage: storage });
    await manager.ready();
    const task = manager.redownload(makePost({ id: '8' }), 'eight.png', { templates });
    await vi.waitFor(() => expect(gm.calls).toHaveLength(1));
    events.dispatchEvent(new Event('beforeunload'));
    gm.calls[0].onerror?.({ error: 'boom' });
    await expect(task).rejects.toThrow();
    await vi.waitFor(() => expect(readSingleQueues(storage)).toEqual([]));
  });

  it('keeps recording new single downloads after an earlier checkpoint write failed', async () => {
    const { storage } = createQueueStorage();
    storage.setItem.mockImplementationOnce(() => { throw new Error('quota'); });
    const { manager, gm } = createManager({ queueStorage: storage });
    await manager.ready();
    const first = manager.redownload(makePost({ id: '1' }), 'one.png', { templates });
    await vi.waitFor(() => expect(gm.calls).toHaveLength(1));
    expect(readSingleQueues(storage)).toEqual([]);
    const second = manager.redownload(makePost({ id: '2' }), 'two.png', { templates });
    await vi.waitFor(() => expect(gm.calls).toHaveLength(2));
    expect(readSingleQueues(storage)).toMatchObject([{ ids: ['2'], total: 1, completed: 0, created: 1000 }]);
    gm.calls[1].onload?.();
    await expect(second).resolves.toBe('downloaded');
    await vi.waitFor(() => expect(readSingleQueues(storage)).toEqual([]));
    gm.calls[0].onload?.();
    await expect(first).resolves.toBe('downloaded');
  });
});
