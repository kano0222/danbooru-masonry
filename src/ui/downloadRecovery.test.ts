import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Post } from '../adapters/types';
import {
  checkpointQueue, checkpointSingles, readQueue, readSingleQueues, type QueueStorage, type SavedQueue,
} from '../core/downloadQueue';
import { DEFAULT_DOWNLOAD_FILENAME_TEMPLATES, type AppState } from '../core/state';
import { DEFAULT_UGOIRA_CONVERT_SETTINGS } from '../core/ugoira';
import { buildDownloadFilename, showSnackbar } from '../core/viewer';
import { notifyBatch } from './downloadNotice';
import { bindDownloadRecovery } from './downloadRecovery';

const fake = vi.hoisted(() => {
  class DirectoryAccessError extends Error {}
  type MockPost = { id: string; fileUrl?: string };
  type MockQueue = { ids: string[]; [key: string]: unknown };
  type MockItem = { post: MockPost; filename: string | (() => string) };
  return {
    DirectoryAccessError,
    downloads: {
      directoryName: '', directoryRestoreFailed: false, ugoiraSettings: {},
      records: [] as Array<{ id: string; downloadedAt: number; filename?: string }>,
      downloadBaselines: vi.fn(),
      ready: vi.fn(async () => {}),
      prepareDirectory: vi.fn(async () => {}),
      requireHistory: vi.fn(async () => {}),
      has: vi.fn<(id: string) => boolean>(() => false),
      isDownloading: vi.fn<(id: string) => boolean>(() => false),
      resumeSingles: vi.fn<(queue: MockQueue, items: MockItem[], unavailable?: () => void) => Promise<void>>(async () => {}),
      downloadBatch: vi.fn<(items: MockItem[], includeSaved?: boolean, options?: unknown) => Promise<void>>(async () => {}),
    },
  };
});

vi.mock('../core/downloads', () => ({
  downloads: fake.downloads,
  DirectoryAccessError: fake.DirectoryAccessError,
}));
vi.mock('../core/viewer', () => ({
  buildDownloadFilename: vi.fn((post: { id: string }) => `${post.id}.jpg`),
  showSnackbar: vi.fn(),
}));
vi.mock('./downloadNotice', () => ({ notifyBatch: vi.fn() }));

function makeStorage(): QueueStorage & { data: Map<string, string> } {
  const data = new Map<string, string>();
  return {
    data,
    getItem: key => data.get(key) ?? null,
    setItem: (key, value) => { data.set(key, value); },
    removeItem: key => { data.delete(key); },
  };
}

function makeElement() {
  return Object.assign(new EventTarget(), {
    hidden: false, disabled: false, textContent: '', dataset: {} as Record<string, string>,
    focus: vi.fn(), closest: vi.fn(() => null),
  });
}

function singleQueue(ids: string[]): SavedQueue {
  return {
    mode: 'single', ids, active: null, total: ids.length, completed: 0, created: 100, includeSaved: true,
    templates: { ...DEFAULT_DOWNLOAD_FILENAME_TEMPLATES, danbooru: 'saved-{postid}' },
    settings: { ...DEFAULT_UGOIRA_CONVERT_SETTINGS, format: 'gif' },
  };
}

function batchQueue(ids: string[]): SavedQueue {
  return {
    mode: 'batch', ids, active: null, total: ids.length, completed: 0, created: 100, includeSaved: true,
    templates: { ...DEFAULT_DOWNLOAD_FILENAME_TEMPLATES },
    settings: { ...DEFAULT_UGOIRA_CONVERT_SETTINGS },
  };
}

function setup(posts: string[]) {
  const storage = makeStorage();
  vi.stubGlobal('sessionStorage', storage);
  const elements = new Map(['dmh-recovery', 'dmh-recovery-start', 'dmh-recovery-dismiss', 'dmh-recovery-status',
    'dmh-download-tab-manager', 'dmh-download-pane-manager'].map(id => [id, makeElement()]));
  vi.stubGlobal('document', { getElementById: (id: string) => elements.get(id) ?? null });
  const state = {
    posts: posts.map(id => ({ id, fileUrl: `https://cdn.donmai.us/${id}.jpg` }) as Post),
    adapter: { getPost: vi.fn(async () => null) },
    downloadFilenameTemplates: { ...DEFAULT_DOWNLOAD_FILENAME_TEMPLATES },
  } as unknown as AppState;
  return { storage, elements, state };
}

beforeEach(() => {
  fake.downloads.directoryName = '';
  fake.downloads.directoryRestoreFailed = false;
  fake.downloads.ugoiraSettings = { ...DEFAULT_UGOIRA_CONVERT_SETTINGS };
  fake.downloads.records = [];
  fake.downloads.ready.mockReset().mockResolvedValue(undefined);
  fake.downloads.prepareDirectory.mockReset().mockResolvedValue(undefined);
  fake.downloads.requireHistory.mockReset().mockResolvedValue(undefined);
  fake.downloads.has.mockReset().mockImplementation(id => fake.downloads.records.some(record => record.id === id));
  fake.downloads.isDownloading.mockReset().mockReturnValue(false);
  fake.downloads.resumeSingles.mockReset().mockResolvedValue(undefined);
  fake.downloads.downloadBatch.mockReset().mockResolvedValue(undefined);
  vi.mocked(showSnackbar).mockReset();
  vi.mocked(notifyBatch).mockReset();
  vi.mocked(buildDownloadFilename).mockReset().mockImplementation(post => `${post.id}.jpg`);
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('download recovery with multiple queues', () => {
  it('freezes settings and compares batch baselines even with skewed timestamps', async () => {
    const { storage, elements, state } = setup(['1', '2']);
    const old = { downloadedAt: 9999999999999, filename: 'old.jpg' };
    fake.downloads.downloadBaselines.mockReturnValueOnce({ '1': old, '2': null });
    const recovery = bindDownloadRecovery(state, vi.fn());
    await recovery.submit(state.posts.map(post => ({ post, filename: post.id })), true);
    const queue = readQueue(storage)!;
    expect(queue.known).toEqual({ '1': old, '2': null });
    const options = fake.downloads.downloadBatch.mock.calls[0][2] as { settings: unknown };
    expect(options.settings).not.toBe(fake.downloads.ugoiraSettings);
    expect(options.settings).toEqual(queue.settings);
    fake.downloads.records = [{ id: '1', ...old }, { id: '2', downloadedAt: queue.created }];
    const next = setup(['1', '2']);
    checkpointQueue(next.storage, queue, vi.fn());
    bindDownloadRecovery(next.state, vi.fn());
    next.elements.get('dmh-recovery-start')!.dispatchEvent(new Event('click'));
    await vi.waitFor(() => expect(fake.downloads.downloadBatch).toHaveBeenCalledTimes(2));
    expect(fake.downloads.downloadBatch.mock.calls[1][0].map(item => item.post.id)).toEqual(['1']);
    expect(elements.get('dmh-recovery')!.hidden).toBe(true);
  });

  it('clears saved groups without prompting for folder permission', async () => {
    const { storage, elements, state } = setup(['1']);
    checkpointSingles(storage, singleQueue(['1']), vi.fn());
    fake.downloads.records = [{ id: '1', downloadedAt: 200 }];
    fake.downloads.directoryName = 'blocked';
    fake.downloads.prepareDirectory.mockRejectedValue(new Error('denied'));
    const recovery = bindDownloadRecovery(state, vi.fn());
    elements.get('dmh-recovery-start')!.dispatchEvent(new Event('click'));
    await vi.waitFor(() => expect(recovery.pending).toBe(false));
    expect(fake.downloads.prepareDirectory).not.toHaveBeenCalled();
  });

  it('clears an all-saved single record and continues with the pending batch queue', async () => {
    const { storage, elements, state } = setup(['1', '2']);
    checkpointSingles(storage, singleQueue(['1']), vi.fn());
    checkpointQueue(storage, batchQueue(['1', '2']), vi.fn());
    fake.downloads.records = [{ id: '1', downloadedAt: 200 }];
    let finishBatch!: () => void;
    fake.downloads.downloadBatch.mockImplementation(() => new Promise<void>(resolve => { finishBatch = resolve; }));
    const recovery = bindDownloadRecovery(state, vi.fn());
    expect(elements.get('dmh-recovery')!.hidden).toBe(false);

    elements.get('dmh-recovery-start')!.dispatchEvent(new Event('click'));
    await vi.waitFor(() => expect(fake.downloads.downloadBatch).toHaveBeenCalledTimes(1));
    expect(readSingleQueues(storage)).toEqual([]);
    expect(readQueue(storage)).toMatchObject({ mode: 'batch', ids: ['2'], total: 2, completed: 0, created: 100 });
    const [items, includeSaved] = fake.downloads.downloadBatch.mock.calls[0];
    expect(items.map(item => item.post.id)).toEqual(['2']);
    expect(typeof items[0].filename === 'function' ? items[0].filename() : items[0].filename).toBe('2.jpg');
    expect(includeSaved).toBe(true);
    expect(fake.downloads.resumeSingles).not.toHaveBeenCalled();
    expect(showSnackbar).toHaveBeenCalledWith('待恢复的图片已全部保存或正在下载，无需继续。');

    finishBatch();
    await vi.waitFor(() => expect(notifyBatch).toHaveBeenCalledWith(undefined, 1));
    expect(elements.get('dmh-recovery')!.hidden).toBe(true);
    expect(recovery.pending).toBe(false);
  });

  it('clears a batch queue whose images all already have new records', async () => {
    const { storage, elements, state } = setup(['1', '2']);
    checkpointSingles(storage, singleQueue(['1']), vi.fn());
    checkpointQueue(storage, batchQueue(['1', '2']), vi.fn());
    fake.downloads.records = [{ id: '1', downloadedAt: 200 }, { id: '2', downloadedAt: 201 }];
    const recovery = bindDownloadRecovery(state, vi.fn());

    elements.get('dmh-recovery-start')!.dispatchEvent(new Event('click'));
    await vi.waitFor(() => expect(recovery.pending).toBe(false));
    expect(elements.get('dmh-recovery')!.hidden).toBe(true);
    expect(readSingleQueues(storage)).toEqual([]);
    expect(readQueue(storage)).toBeUndefined();
    expect(fake.downloads.resumeSingles).not.toHaveBeenCalled();
    expect(fake.downloads.downloadBatch).not.toHaveBeenCalled();
  });

  it('keeps both queues for retry when preparation fails, then continues after retry succeeds', async () => {
    const { storage, elements, state } = setup(['1', '2']);
    checkpointSingles(storage, singleQueue(['1']), vi.fn());
    checkpointQueue(storage, batchQueue(['1', '2']), vi.fn());
    fake.downloads.requireHistory.mockRejectedValueOnce(new Error('offline'));
    const downloading = new Set<string>();
    fake.downloads.isDownloading.mockImplementation(id => downloading.has(id));
    fake.downloads.resumeSingles.mockImplementation(async (_snapshot, items) => {
      for (const item of items) downloading.add(item.post.id);
    });
    const recovery = bindDownloadRecovery(state, vi.fn());

    elements.get('dmh-recovery-start')!.dispatchEvent(new Event('click'));
    await vi.waitFor(() => expect(elements.get('dmh-recovery-status')!.textContent).toBe('无法恢复队列，请重试。'));
    expect(recovery.pending).toBe(true);
    expect(elements.get('dmh-recovery')!.hidden).toBe(false);
    expect(readSingleQueues(storage)).toMatchObject([{ ids: ['1'], created: 100 }]);
    expect(readQueue(storage)).toMatchObject({ ids: ['1', '2'], total: 2, created: 100 });
    expect(fake.downloads.resumeSingles).not.toHaveBeenCalled();
    expect(fake.downloads.downloadBatch).not.toHaveBeenCalled();

    elements.get('dmh-recovery-start')!.dispatchEvent(new Event('click'));
    await vi.waitFor(() => expect(fake.downloads.downloadBatch).toHaveBeenCalledTimes(1));
    expect(fake.downloads.resumeSingles).toHaveBeenCalledTimes(1);
    const [snapshot, resumed] = fake.downloads.resumeSingles.mock.calls[0];
    expect(snapshot).toMatchObject({ mode: 'single', ids: ['1'], created: 100 });
    expect(resumed.map(item => item.post.id)).toEqual(['1']);
    const [items] = fake.downloads.downloadBatch.mock.calls[0];
    expect(items.map(item => item.post.id)).toEqual(['2']);
    await vi.waitFor(() => expect(recovery.pending).toBe(false));
    expect(elements.get('dmh-recovery')!.hidden).toBe(true);
    // 记录已转交给实际下载任务保存，完成后由下载管理器分别清除。
    expect(readSingleQueues(storage)).toMatchObject([{ ids: ['1'], created: 100 }]);
    expect(readQueue(storage)).toMatchObject({ ids: ['2'], total: 2, created: 100 });
  });

  it('keeps an unavailable post record for retry instead of treating it as saved', async () => {
    const { storage, elements, state } = setup([]);
    checkpointSingles(storage, singleQueue(['9']), vi.fn());
    const recovery = bindDownloadRecovery(state, vi.fn());

    elements.get('dmh-recovery-start')!.dispatchEvent(new Event('click'));
    await vi.waitFor(() => expect(elements.get('dmh-recovery-status')!.textContent)
      .toBe('没有可继续的图片，请检查下载记录或帖子是否可用。'));
    expect(recovery.pending).toBe(true);
    expect(readSingleQueues(storage)).toMatchObject([{ ids: ['9'], created: 100 }]);
  });

  it('resumes each single task with its own start time, templates and animation settings', async () => {
    const { storage, elements, state } = setup(['1', '2']);
    const older: SavedQueue = {
      ...singleQueue(['1']), created: 1000,
      templates: { ...DEFAULT_DOWNLOAD_FILENAME_TEMPLATES, danbooru: 'first-{postid}' },
      settings: { ...DEFAULT_UGOIRA_CONVERT_SETTINGS, format: 'gif' },
    };
    const retried: SavedQueue = {
      ...singleQueue(['2']), created: 2000,
      templates: { ...DEFAULT_DOWNLOAD_FILENAME_TEMPLATES, danbooru: 'second-{postid}' },
      settings: { ...DEFAULT_UGOIRA_CONVERT_SETTINGS, format: 'webm' },
    };
    checkpointSingles(storage, older, vi.fn());
    checkpointSingles(storage, retried, vi.fn());
    // B 上一次成功记录与本次手动重下的开始时间相同，也不能当作这次已完成。
    fake.downloads.records = [{ id: '2', downloadedAt: 2000 }];
    vi.mocked(buildDownloadFilename).mockImplementation((post, templates) =>
      (templates.danbooru ?? '{postid}.jpg').replace('{postid}', post.id));
    const recovery = bindDownloadRecovery(state, vi.fn());

    elements.get('dmh-recovery-start')!.dispatchEvent(new Event('click'));
    await vi.waitFor(() => expect(fake.downloads.resumeSingles).toHaveBeenCalledTimes(2));
    const [firstSnapshot, firstItems] = fake.downloads.resumeSingles.mock.calls[0];
    expect(firstSnapshot).toMatchObject({
      created: 1000, ids: ['1'], templates: { danbooru: 'first-{postid}' }, settings: { format: 'gif' },
    });
    expect(firstItems.map(item => item.post.id)).toEqual(['1']);
    const [secondSnapshot, secondItems] = fake.downloads.resumeSingles.mock.calls[1];
    expect(secondSnapshot).toMatchObject({
      created: 2000, ids: ['2'], templates: { danbooru: 'second-{postid}' }, settings: { format: 'webm' },
    });
    expect(secondItems.map(item => item.post.id)).toEqual(['2']);
    const firstName = firstItems[0].filename;
    const secondName = secondItems[0].filename;
    expect(typeof firstName === 'function' ? firstName() : firstName).toBe('first-1');
    expect(typeof secondName === 'function' ? secondName() : secondName).toBe('second-2');
    expect(recovery.pending).toBe(false);
    expect(showSnackbar).not.toHaveBeenCalled();
  });

  it('skips a saved single task without requesting its post and continues with the batch queue', async () => {
    const { storage, elements, state } = setup(['2']);
    checkpointSingles(storage, {
      ...singleQueue(['9']), created: 1000, known: { '9': null },
    }, vi.fn());
    checkpointQueue(storage, batchQueue(['2']), vi.fn());
    fake.downloads.records = [{ id: '9', downloadedAt: 1100, filename: 'new-9.jpg' }];
    state.adapter.getPost = vi.fn(async () => { throw new Error('offline'); });
    const recovery = bindDownloadRecovery(state, vi.fn());

    elements.get('dmh-recovery-start')!.dispatchEvent(new Event('click'));
    await vi.waitFor(() => expect(fake.downloads.downloadBatch).toHaveBeenCalledTimes(1));
    expect(state.adapter.getPost).not.toHaveBeenCalled();
    expect(fake.downloads.resumeSingles).not.toHaveBeenCalled();
    const [items] = fake.downloads.downloadBatch.mock.calls[0];
    expect(items.map(item => item.post.id)).toEqual(['2']);
    expect(readSingleQueues(storage)).toEqual([]);
    expect(readQueue(storage)).toMatchObject({ ids: ['2'], created: 100 });
    await vi.waitFor(() => expect(recovery.pending).toBe(false));
  });

  it('rechecks download records after restoring posts before submitting resumed downloads', async () => {
    const { storage, elements, state } = setup([]);
    checkpointSingles(storage, {
      ...singleQueue(['9']), created: 1000, known: { '9': null },
    }, vi.fn());
    state.adapter.getPost = vi.fn(async (id: string) => {
      fake.downloads.records.push({ id, downloadedAt: 1200, filename: `new-${id}.jpg` });
      return { id, fileUrl: `https://cdn.donmai.us/${id}.jpg` } as Post;
    });
    const recovery = bindDownloadRecovery(state, vi.fn());

    elements.get('dmh-recovery-start')!.dispatchEvent(new Event('click'));
    await vi.waitFor(() => expect(recovery.pending).toBe(false));
    expect(state.adapter.getPost).toHaveBeenCalledOnce();
    expect(fake.downloads.resumeSingles).not.toHaveBeenCalled();
    expect(readSingleQueues(storage)).toEqual([]);
    expect(showSnackbar).toHaveBeenCalledWith('待恢复的图片已全部保存或正在下载，无需继续。');
  });

  it('does not treat a record that existed at task start as a new success even when its timestamp is later', async () => {
    const { storage, elements, state } = setup(['2']);
    const baseline = { downloadedAt: 5000, filename: 'old-2.jpg' };
    checkpointSingles(storage, {
      ...singleQueue(['2']), created: 1000, known: { '2': baseline },
    }, vi.fn());
    fake.downloads.records = [{ id: '2', ...baseline }];
    const recovery = bindDownloadRecovery(state, vi.fn());

    elements.get('dmh-recovery-start')!.dispatchEvent(new Event('click'));
    await vi.waitFor(() => expect(fake.downloads.resumeSingles).toHaveBeenCalledTimes(1));
    const [snapshot, items] = fake.downloads.resumeSingles.mock.calls[0];
    expect(snapshot).toMatchObject({ ids: ['2'], created: 1000, known: { '2': baseline } });
    expect(items.map(item => item.post.id)).toEqual(['2']);
    expect(recovery.pending).toBe(false);
    expect(showSnackbar).not.toHaveBeenCalled();
  });

  it('treats a changed record as a new success even when its timestamp is not later than task start', async () => {
    const { storage, elements, state } = setup(['2']);
    checkpointSingles(storage, {
      ...singleQueue(['2']), created: 1000, known: { '2': { downloadedAt: 5000, filename: 'old-2.jpg' } },
    }, vi.fn());
    // 时钟回拨：本次成功记录时间早于任务开始时间，但内容已与开始时不同。
    fake.downloads.records = [{ id: '2', downloadedAt: 900, filename: 'new-2.jpg' }];
    const recovery = bindDownloadRecovery(state, vi.fn());

    elements.get('dmh-recovery-start')!.dispatchEvent(new Event('click'));
    await vi.waitFor(() => expect(recovery.pending).toBe(false));
    expect(readSingleQueues(storage)).toEqual([]);
    expect(fake.downloads.resumeSingles).not.toHaveBeenCalled();
    expect(showSnackbar).toHaveBeenCalledWith('待恢复的图片已全部保存或正在下载，无需继续。');
  });
});
