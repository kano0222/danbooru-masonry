import { afterEach, describe, expect, it, vi } from 'vitest';
import { downloads } from './downloads';
import { normalizePost } from './normalizePost';
import { DEFAULT_DOWNLOAD_FILENAME_TEMPLATES } from './state';
import { downloadPost } from './viewer';
import { readSingleQueues } from './downloadQueue';

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

type GmRequest = { onload(): void; onerror(error: unknown): void };

function makePost(id: number) {
  return normalizePost(
    { id, file_url: `https://cdn.donmai.us/original/${id}.png`, file_ext: 'png' },
    'https://danbooru.donmai.us',
  );
}

describe('downloadPost manual redownload', () => {
  it('downloads a completed post again without asking for confirmation', async () => {
    vi.stubGlobal('document', { getElementById: () => null });
    const gm = vi.fn();
    vi.stubGlobal('GM_download', gm);
    const post = normalizePost(
      { id: 123, file_url: 'https://cdn.donmai.us/original/123.png', file_ext: 'png' },
      'https://danbooru.donmai.us',
    );

    await downloads.ready();
    downloadPost(post);
    await vi.waitFor(() => expect(gm).toHaveBeenCalledTimes(1));
    gm.mock.calls[0][0].onload();
    await vi.waitFor(() => expect(downloads.has(post.id)).toBe(true));

    const confirm = vi.fn(() => false);
    vi.stubGlobal('window', { confirm });
    downloadPost(post, DEFAULT_DOWNLOAD_FILENAME_TEMPLATES);
    expect(confirm).not.toHaveBeenCalled();
    await vi.waitFor(() => expect(gm).toHaveBeenCalledTimes(2));
    gm.mock.calls[1][0].onload();
    await vi.waitFor(() => expect(downloads.isDownloading(post.id)).toBe(false));
    expect(downloads.records).toHaveLength(1);
  });

  it('cancels an in-flight download on a second click without adding history', async () => {
    vi.stubGlobal('document', { getElementById: () => null });
    let request: GmRequest | undefined;
    const abort = vi.fn(() => request?.onerror({ error: 'USER_CANCELED' }));
    const gm = vi.fn((details: GmRequest) => {
      request = details;
      return { abort };
    });
    vi.stubGlobal('GM_download', gm);
    const post = makePost(201);
    await downloads.ready();

    downloadPost(post);
    await vi.waitFor(() => expect(gm).toHaveBeenCalledTimes(1));
    expect(downloads.isDownloading(post.id)).toBe(true);
    downloadPost(post);
    await vi.waitFor(() => expect(downloads.isDownloading(post.id)).toBe(false));

    expect(abort).toHaveBeenCalledTimes(1);
    expect(downloads.has(post.id)).toBe(false);
    expect(downloads.records.some(record => record.id === post.id)).toBe(false);
    expect(downloads.failures.has(post.id)).toBe(false);
  });

  it('removes a queued batch item when its download button is clicked again', async () => {
    vi.stubGlobal('document', { getElementById: () => null });
    const gm = vi.fn();
    vi.stubGlobal('GM_download', gm);
    const first = makePost(202);
    const second = makePost(203);
    await downloads.ready();

    const batch = downloads.downloadBatch([
      { post: first, filename: '202.png' },
      { post: second, filename: '203.png' },
    ], true);
    await vi.waitFor(() => expect(gm).toHaveBeenCalledTimes(1));
    expect(downloads.isDownloading(first.id)).toBe(true);
    expect(downloads.isQueued(second.id)).toBe(true);
    downloadPost(second);
    expect(downloads.isQueued(second.id)).toBe(false);
    gm.mock.calls[0][0].onload();
    await batch;

    expect(downloads.batch.canceled).toBe(1);
    expect(downloads.batch.completed).toBe(1);
    expect(downloads.has(first.id)).toBe(true);
    expect(downloads.has(second.id)).toBe(false);
    expect(downloads.records.some(record => record.id === second.id)).toBe(false);
  });

  it('cancels only the active batch item when its download button is clicked again', async () => {
    vi.stubGlobal('document', { getElementById: () => null });
    let request: GmRequest | undefined;
    const abort = vi.fn(() => request?.onerror({ error: 'USER_CANCELED' }));
    const gm = vi.fn((details: GmRequest) => {
      request = details;
      return { abort };
    });
    vi.stubGlobal('GM_download', gm);
    const first = makePost(204);
    const second = makePost(205);
    await downloads.ready();

    const batch = downloads.downloadBatch([
      { post: first, filename: '204.png' },
      { post: second, filename: '205.png' },
    ], true);
    await vi.waitFor(() => expect(gm).toHaveBeenCalledTimes(1));
    downloadPost(first);
    await vi.waitFor(() => expect(gm).toHaveBeenCalledTimes(2));
    expect(abort).toHaveBeenCalledTimes(1);
    expect(downloads.isDownloading(first.id)).toBe(false);
    gm.mock.calls[1][0].onload();
    await batch;

    expect(downloads.batch.canceled).toBe(1);
    expect(downloads.batch.completed).toBe(1);
    expect(downloads.has(first.id)).toBe(false);
    expect(downloads.has(second.id)).toBe(true);
  });

  it('keeps the earlier completed record when canceling a redownload', async () => {
    vi.stubGlobal('document', { getElementById: () => null });
    let request: GmRequest | undefined;
    const abort = vi.fn(() => request?.onerror({ error: 'USER_CANCELED' }));
    const gm = vi.fn((details: GmRequest) => {
      request = details;
      return { abort };
    });
    vi.stubGlobal('GM_download', gm);
    const post = makePost(206);
    await downloads.ready();

    downloadPost(post);
    await vi.waitFor(() => expect(gm).toHaveBeenCalledTimes(1));
    gm.mock.calls[0][0].onload();
    await vi.waitFor(() => expect(downloads.has(post.id) && !downloads.isDownloading(post.id)).toBe(true));
    downloadPost(post);
    await vi.waitFor(() => expect(gm).toHaveBeenCalledTimes(2));
    expect(downloads.isDownloading(post.id)).toBe(true);
    downloadPost(post);
    await vi.waitFor(() => expect(downloads.isDownloading(post.id)).toBe(false));

    expect(abort).toHaveBeenCalledTimes(1);
    expect(downloads.has(post.id)).toBe(true);
    expect(downloads.records.filter(record => record.id === post.id)).toHaveLength(1);
  });

  it('records manual card or viewer downloads for refresh recovery and clears them when done', async () => {
    const data = new Map<string, string>();
    const storage = {
      getItem: (key: string) => data.get(key) ?? null,
      setItem: vi.fn((key: string, value: string) => { data.set(key, value); }),
      removeItem: vi.fn((key: string) => { data.delete(key); }),
    };
    vi.stubGlobal('sessionStorage', storage);
    vi.stubGlobal('document', { getElementById: () => null });
    let request: GmRequest | undefined;
    const gm = vi.fn((details: GmRequest) => {
      request = details;
      return { abort: vi.fn() };
    });
    vi.stubGlobal('GM_download', gm);
    const post = makePost(207);
    await downloads.ready();

    downloadPost(post);
    await vi.waitFor(() => expect(gm).toHaveBeenCalledTimes(1));
    expect(readSingleQueues(storage)).toMatchObject([{
      mode: 'single', ids: [post.id], total: 1, completed: 0, includeSaved: true,
      templates: DEFAULT_DOWNLOAD_FILENAME_TEMPLATES,
    }]);
    request!.onload();
    await vi.waitFor(() => expect(readSingleQueues(storage)).toEqual([]));
    expect(downloads.has(post.id)).toBe(true);
  });
});
