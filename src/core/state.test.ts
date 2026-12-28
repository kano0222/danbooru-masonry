import { afterEach, describe, expect, it, vi } from 'vitest';

import type { BooruAdapter } from '../adapters/types';
import {
  createState,
  getHistoryPageSize,
  saveHistoryPageSize,
  parseListLayout,
  saveListLayout,
  parseThemeMode,
  parseViewerPreloadCount,
  saveAutoEnterMasonry,
  saveCardActionSize,
  saveShowScrollbar,
  saveHidePopularSearches,
  saveThemeMode,
  saveViewerPreloadCount,
  saveViewerLayout,
  saveUgoiraConvertSettings,
} from './state';

afterEach(() => {
  vi.unstubAllGlobals();
});

it('keeps the button size independent of card width and falls back to auto', () => {
  const values = new Map<string, unknown>([['danbooru-masonry.cardActionSize', 'invalid']]);
  stubSettings(values);
  vi.stubGlobal('GM_setValue', (key: string, value: unknown) => values.set(key, value));
  expect(createState({} as BooruAdapter).cardActionSize).toBe('auto');
  saveCardActionSize('huge');
  values.set('danbooru-masonry.cardSize', 'small');
  expect(createState({} as BooruAdapter).cardActionSize).toBe('huge');
});

it('restores a supported download history page size and defaults invalid values to 50', () => {
  const values = new Map<string, unknown>();
  stubSettings(values);
  vi.stubGlobal('GM_setValue', (key: string, value: unknown) => values.set(key, value));
  expect(getHistoryPageSize()).toBe(50);
  for (const size of [20, 100, 50]) {
    saveHistoryPageSize(size);
    expect(getHistoryPageSize()).toBe(size);
  }
  values.set('danbooru-masonry.downloadHistoryPageSize', -1);
  expect(getHistoryPageSize()).toBe(50);
});

describe('theme settings', () => {
  it('defaults invalid, missing, or legacy system values to the light theme', () => {
    stubSettings(new Map());
    expect(createState({} as BooruAdapter).themeMode).toBe('light');
    expect(parseThemeMode('invalid')).toBe('light');
    expect(parseThemeMode('system')).toBe('light');
  });

  it('restores and persists an explicit theme', () => {
    stubSettings(new Map([['danbooru-masonry.themeMode', 'dark']]));
    expect(createState({} as BooruAdapter).themeMode).toBe('dark');

    const setValue = vi.fn();
    vi.stubGlobal('GM_setValue', setValue);
    saveThemeMode('light');
    expect(setValue).toHaveBeenCalledWith('danbooru-masonry.themeMode', 'light');
  });
});

describe('masonry settings', () => {
  it('shows popular searches by default and restores and saves the hide preference', () => {
    stubSettings(new Map());
    expect(createState({} as BooruAdapter).hidePopularSearches).toBe(false);
    stubSettings(new Map([['danbooru-masonry.hidePopularSearches', true]]));
    expect(createState({} as BooruAdapter).hidePopularSearches).toBe(true);
    const setValue = vi.fn();
    vi.stubGlobal('GM_setValue', setValue);
    saveHidePopularSearches(false);
    expect(setValue).toHaveBeenCalledWith('danbooru-masonry.hidePopularSearches', false);
  });
  it('defaults to masonry and restores and saves each supported layout', () => {
    stubSettings(new Map());
    expect(createState({} as BooruAdapter).listLayout).toBe('masonry');
    expect(parseListLayout('unknown')).toBe('masonry');
    const setValue = vi.fn();
    vi.stubGlobal('GM_setValue', setValue);
    for (const layout of ['masonry', 'grid', 'justified'] as const) {
      stubSettings(new Map([['danbooru-masonry.listLayout', layout]]));
      expect(createState({} as BooruAdapter).listLayout).toBe(layout);
      saveListLayout(layout);
      expect(setValue).toHaveBeenLastCalledWith('danbooru-masonry.listLayout', layout);
    }
  });
  it('defaults to big thumbnails without overriding a saved size', () => {
    stubSettings(new Map());
    expect(createState({} as BooruAdapter).cardWidth).toBe(280);

    stubSettings(new Map([['danbooru-masonry.cardSize', 'medium']]));
    expect(createState({} as BooruAdapter).cardWidth).toBe(220);
  });

  it('enables the scrollbar and automatic entry by default', () => {
    stubSettings(new Map());
    const state = createState({} as BooruAdapter);
    expect(state.showScrollbar).toBe(true);
    expect(state.autoEnterMasonry).toBe(true);
  });

  it('restores scrollbar and automatic entry independently', () => {
    stubSettings(
      new Map([
        ['danbooru-masonry.showScrollbar', false],
        ['danbooru-masonry.autoEnterMasonry', false],
      ]),
    );
    const state = createState({} as BooruAdapter);
    expect(state.showScrollbar).toBe(false);
    expect(state.autoEnterMasonry).toBe(false);
  });

  it('persists both controls under independent keys', () => {
    const setValue = vi.fn();
    vi.stubGlobal('GM_setValue', setValue);
    saveShowScrollbar(false);
    saveAutoEnterMasonry(true);
    expect(setValue.mock.calls).toEqual([
      ['danbooru-masonry.showScrollbar', false],
      ['danbooru-masonry.autoEnterMasonry', true],
    ]);
  });
});

describe('viewer settings', () => {
  it('restores and persists the toolbar layout independently of other viewer settings', () => {
    const layout = 'bottom';
    stubSettings(new Map([['danbooru-masonry.viewerLayout', layout]]));
    const state = createState({} as BooruAdapter);
    expect(state.viewerLayout).toEqual(layout);
    expect(state.viewerUseOriginal).toBe(false);
    const setValue = vi.fn();
    vi.stubGlobal('GM_setValue', setValue);
    saveViewerLayout(state.viewerLayout);
    expect(setValue).toHaveBeenCalledWith('danbooru-masonry.viewerLayout', layout);
  });

  it('disables original files by default', () => {
    stubSettings(new Map());
    expect(createState({} as BooruAdapter).viewerUseOriginal).toBe(false);
  });

  it('preserves a saved original-file preference', () => {
    stubSettings(new Map([['danbooru-masonry.viewerUseOriginal', true]]));
    expect(createState({} as BooruAdapter).viewerUseOriginal).toBe(true);
  });

  it('preloads two images by default', () => {
    stubSettings(new Map());
    const state = createState({} as BooruAdapter);
    expect(state.viewerPreloadCount).toBe(2);
  });

  it('restores and bounds preload settings', () => {
    stubSettings(new Map([['danbooru-masonry.viewerPreloadCount', 3]]));
    const state = createState({} as BooruAdapter);
    expect(state.viewerPreloadCount).toBe(3);
    expect(parseViewerPreloadCount(0)).toBe(0);
    expect(parseViewerPreloadCount(6)).toBe(2);
    expect(parseViewerPreloadCount(2.5)).toBe(2);
  });

  it('restores and persists zero as disabled preloading', () => {
    stubSettings(new Map([['danbooru-masonry.viewerPreloadCount', 0]]));
    expect(createState({} as BooruAdapter).viewerPreloadCount).toBe(0);
    const setValue = vi.fn();
    vi.stubGlobal('GM_setValue', setValue);
    saveViewerPreloadCount(0);
    expect(setValue).toHaveBeenCalledWith('danbooru-masonry.viewerPreloadCount', 0);
  });
});

describe('ugoira conversion settings', () => {
  it('defaults to zip and restores saved conversion settings', () => {
    stubSettings(new Map());
    expect(createState({} as BooruAdapter).ugoiraConvert.format).toBe('zip');

    stubSettings(new Map([['danbooru-masonry.ugoiraConvert', { format: 'mp4', mp4Bitrate: 40 }]]));
    const state = createState({} as BooruAdapter);
    expect(state.ugoiraConvert.format).toBe('mp4');
    expect(state.ugoiraConvert.mp4Bitrate).toBe(40);
    expect(state.ugoiraConvert.gifQuality).toBe(10);
  });

  it('persists conversion settings as a whole object', () => {
    stubSettings(new Map());
    const setValue = vi.fn();
    vi.stubGlobal('GM_setValue', setValue);
    const settings = createState({} as BooruAdapter).ugoiraConvert;
    saveUgoiraConvertSettings(settings);
    expect(setValue).toHaveBeenCalledWith('danbooru-masonry.ugoiraConvert', settings);
  });
});

function stubSettings(values: Map<string, unknown>): void {
  vi.stubGlobal('location', { search: '' });
  vi.stubGlobal('GM_getValue', (key: string, fallback: unknown) =>
    values.has(key) ? values.get(key) : fallback,
  );
}
