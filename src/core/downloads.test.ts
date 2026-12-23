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
    return {};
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
