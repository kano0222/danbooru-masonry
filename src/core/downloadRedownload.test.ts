import { afterEach, describe, expect, it, vi } from 'vitest';
import { downloads } from './downloads';
import { normalizePost } from './normalizePost';
import { DEFAULT_DOWNLOAD_FILENAME_TEMPLATES } from './state';
import { downloadPost } from './viewer';

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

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
});
