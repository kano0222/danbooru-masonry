import { describe, expect, it, vi } from 'vitest';
import { TAG_TRANSLATION_URL, TagTranslationStore } from '../src/data/tagTranslation';
import { createPreviewFetch, createPreviewXmlHttpRequest } from './requests';

describe('preview API isolation', () => {
  it('loads the local dictionary with the GM download mock installed', async () => {
    const download = vi.fn();
    const request = createPreviewXmlHttpRequest({ sky: '天空' }, download);
    vi.stubGlobal('GM_xmlhttpRequest', request);
    try {
      const store = new TagTranslationStore();
      expect(await store.load()).toBe(true);
      expect(store.translate('sky')).toBe('天空');
      expect(download).not.toHaveBeenCalled();
      const file = { url: '/image/01.jpg', responseType: 'blob' as const, onload: vi.fn(), onerror: vi.fn() };
      request(file);
      expect(download).toHaveBeenCalledExactlyOnceWith(file);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('serves translations and popular searches and saves blacklist changes locally', async () => {
    const saveBlacklist = vi.fn();
    const request = createPreviewFetch({
      origin: 'https://preview.example', translations: { sky: '天空' },
      popular: [['sky', 123]], readBlacklist: () => 'spoilers', saveBlacklist,
    });
    expect(await (await request(TAG_TRANSLATION_URL)).json()).toEqual({ sky: '天空' });
    expect(await (await request('https://preview.example/explore/posts/searches.json')).json()).toEqual([['sky', 123]]);
    expect(await (await request('https://preview.example/users/1.json')).json()).toEqual({
      id: 1, blacklisted_tags: 'spoilers',
    });
    await request(new Request('https://preview.example/users/1.json', {
      method: 'PATCH', body: new URLSearchParams({ 'user[blacklisted_tags]': 'flower\nnight' }),
    }));
    expect(saveBlacklist).toHaveBeenCalledExactlyOnceWith('flower\nnight');
  });

  it('rejects real account requests and unknown routes without forwarding them', async () => {
    const saveBlacklist = vi.fn();
    const request = createPreviewFetch({ origin: 'https://preview.example', translations: {}, popular: [], readBlacklist: () => '', saveBlacklist });
    for (const url of ['https://danbooru.donmai.us/users/1.json', 'https://preview.example/users/2.json', 'https://preview.example/unexpected']) {
      await expect(request(url, { method: 'PATCH' })).rejects.toThrow('Unsupported preview request');
    }
    expect(saveBlacklist).not.toHaveBeenCalled();
  });
});
