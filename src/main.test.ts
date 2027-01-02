import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { AppState } from './core/state';
import type { GetPostsResult } from './adapters/types';
import { DanbooruAdapter } from './adapters/danbooru';
import * as userSettings from './api/userSettings';
import { ApiError } from './utils/fetch';
import { boot } from './main';
import { layoutMasonry, scheduleVirtualMasonry } from './core/masonry';
import { installLaunchButton, renderShell } from './ui/shell';
import { closeViewer, showViewer } from './core/viewer';
import { TagTranslationStore } from './data/tagTranslation';
import { normalizePost } from './core/normalizePost';
import { closeAutocomplete, renderAutocomplete } from './ui/autocomplete';
import { showSearchPanel } from './ui/searchPanel';
import { createBlacklistConfigFromText } from './core/blacklist';

vi.mock('./ui/shell', () => ({
  installLaunchButton: vi.fn(),
  renderBlacklistRuleRows: vi.fn((text: string) => text),
  renderShell: vi.fn(),
}));
vi.mock('./ui/styles', () => ({ installStyles: vi.fn() }));
vi.mock('./api/popularSearches', () => ({ fetchPopularSearches: vi.fn(async () => []) }));
vi.mock('./ui/cards', () => ({ renderPosts: vi.fn() }));
vi.mock('./core/shortcuts', () => ({ installShortcuts: vi.fn() }));
vi.mock('./core/scrollControls', () => ({
  bindScrollControls: vi.fn(),
  scheduleScrollControlsUpdate: vi.fn(),
}));
vi.mock('./core/masonry', async (original) => ({
  ...(await original<object>()),
  layoutMasonry: vi.fn(),
  scheduleVirtualMasonry: vi.fn(),
}));
vi.mock('./core/viewer', async (original) => ({
  ...(await original<object>()),
  closeViewer: vi.fn(),
  showViewer: vi.fn((state: AppState, index: number) => {
    state.viewerIndex = index;
    const post = state.posts[index];
    if (post) state.onViewerShown?.(post.id);
  }),
}));
vi.mock('./ui/autocomplete', async (original) => ({
  ...(await original<object>()),
  closeAutocomplete: vi.fn(),
  openAutocomplete: vi.fn(),
}));
vi.mock('./core/blacklist', async (original) => ({
  ...(await original<object>()),
  captureBlacklist: () => ({ available: true, config: { enabled: false, rules: [] }, text: '' }),
}));

type Handler = (event: unknown) => void;
function node() {
  const handlers = new Map<string, Handler[]>();
  return {
    handlers,
    addEventListener: (name: string, handler: Handler) =>
      handlers.set(name, [...(handlers.get(name) || []), handler]),
    classList: { contains: () => false, add: vi.fn(), remove: vi.fn(), toggle: vi.fn() },
    setAttribute: vi.fn(),
    getAttribute: () => null,
    querySelectorAll: () => [],
    setCustomValidity: vi.fn(),
    reportValidity: vi.fn(),
    dataset: {} as Record<string, string>,
    remove: vi.fn(),
    style: {},
    value: '',
    innerHTML: '',
    appendChild: vi.fn(),
    replaceChildren: vi.fn(),
    append: vi.fn(),
    hasChildNodes: () => false,
    href: '',
    target: '',
    rel: '',
    textContent: '',
    disabled: false,
    readOnly: false,
    hidden: true,
    open: false,
    showModal: vi.fn(),
    close: vi.fn(),
    focus: vi.fn(),
    getBoundingClientRect: () => ({ left: 10, right: 100, top: 10, bottom: 100 }),
    blur: vi.fn(),
    contains: vi.fn(() => false),
  };
}
let nodes: Map<string, ReturnType<typeof node>>;
let adapter: DanbooruAdapter;
function selectRankOrder() {
  const target = { closest: () => ({ dataset: { order: 'order:rank' } }) };
  nodes.get('dmh-sort-panel')!.handlers.get('click')!.forEach(handler => handler({ target }));
}

function renderedState(): AppState {
  return vi.mocked(renderShell).mock.calls[0][0];
}
function clickTag(tag: string, options: Partial<MouseEvent> = {}, type = 'click') {
  const event = {
    button: 0,
    type,
    ...options,
    target: { id: '', closest: () => ({ dataset: { viewerTag: tag } }) },
    preventDefault: vi.fn(),
  };
  for (const handler of nodes.get('dmh-viewer')!.handlers.get(type)!) handler(event);
  return event;
}
beforeEach(() => {
  vi.clearAllMocks();
  nodes = new Map();
  vi.stubGlobal('requestAnimationFrame', (callback: FrameRequestCallback) => {
    queueMicrotask(() => callback(performance.now()));
    return 1;
  });
  vi.stubGlobal('location', {
    href: 'https://danbooru.donmai.us/posts?tags=old&dmh=1',
    pathname: '/posts',
    search: '?tags=old&dmh=1',
    replace: vi.fn(),
    assign: vi.fn(),
    reload: vi.fn(),
  });
  vi.stubGlobal('history', {
    state: { preserved: true },
    replaceState: vi.fn(),
    pushState: vi.fn(),
    back: vi.fn(),
  });
  vi.stubGlobal('document', {
    getElementById: (id: string) => {
      if (!nodes.has(id)) {
        const el = node();
        if (id.startsWith('dmh-download-template-')) el.dataset.downloadTemplate = id.slice('dmh-download-template-'.length);
        nodes.set(id, el);
      }
      return nodes.get(id);
    },
    createElement: () => node(),
    querySelector: vi.fn(() => null),
    querySelectorAll: () => [],
    hasFocus: vi.fn(() => true),
    addEventListener: vi.fn(),
    body: { dataset: {} },
    documentElement: { classList: { add: vi.fn(), remove: vi.fn() }, dataset: {} },
  });
  vi.stubGlobal('window', {
    addEventListener: vi.fn(),
    clearTimeout: vi.fn(),
    scrollY: 0,
    scrollTo: vi.fn(),
    setTimeout: vi.fn(() => 1),
  });
  vi.stubGlobal('GM_getValue', (_key: string, fallback: unknown) => fallback);
  vi.spyOn(TagTranslationStore.prototype, 'load').mockResolvedValue(true);
  vi.spyOn(userSettings, 'fetchBlacklistedTags').mockResolvedValue('');
  adapter = new DanbooruAdapter();
  vi.spyOn(adapter, 'getPosts').mockResolvedValue({ posts: [], hasSourcePosts: false });
  vi.spyOn(adapter, 'getTagDetails').mockResolvedValue(null);
  vi.spyOn(adapter, 'getPostCount').mockResolvedValue(41);
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('masonry launch and tag search', () => {
  it('uses the initial native details and ignores a stale lookup after a new search', async () => {
    const details = {
      kind: 'wiki' as const, url: `${adapter.origin}/wiki_pages/old`, name: '',
      summary: '', aliases: [], related: [], links: [], accounts: [],
    };
    vi.spyOn(adapter, 'readTagDetails').mockReturnValue(details);
    let resolveStale!: (value: typeof details) => void;
    vi.mocked(adapter.getTagDetails).mockReturnValueOnce(new Promise((resolve) => { resolveStale = resolve; }));

    boot(adapter);
    await vi.waitFor(() => expect(adapter.getPosts).toHaveBeenCalledOnce());
    const button = nodes.get('dmh-tag-details-toggle')!;
    expect(button.disabled).toBe(false);
    const toggle = button.handlers.get('click')![0];
    const panel = nodes.get('dmh-tag-details-panel')!;
    await toggle({});
    expect(panel.append).toHaveBeenCalledOnce();
    expect(adapter.getTagDetails).not.toHaveBeenCalled();

    const submit = nodes.get('dmh-search')!.handlers.get('submit')![0];
    const input = nodes.get('dmh-tags')!;
    input.value = 'first';
    submit({ preventDefault() {} });
    expect(panel.hidden).toBe(true);
    expect(adapter.getTagDetails).not.toHaveBeenCalled();
    const loading = toggle({});
    const signal = vi.mocked(adapter.getTagDetails).mock.calls[0][1];
    input.value = 'sky clouds';
    submit({ preventDefault() {} });
    expect(signal.aborted).toBe(true);
    resolveStale(details);
    await loading;
    expect(button.disabled).toBe(true);
    expect(panel.append).toHaveBeenCalledOnce();
  });

  it('switches from history to details and disables details while editing or clearing', async () => {
    boot(adapter);
    await vi.waitFor(() => expect(renderShell).toHaveBeenCalledOnce());
    const input = nodes.get('dmh-tags')!;
    const button = nodes.get('dmh-tag-details-toggle')!;
    const historyPanel = nodes.get('dmh-search-panel')!;
    const fire = (name: string) => input.handlers.get(name)!.forEach((fn) => fn({ target: input }));
    fire('focus');
    expect(historyPanel.hidden).toBe(false);
    await button.handlers.get('click')![0]({});
    expect(historyPanel.hidden).toBe(true);
    expect(nodes.get('dmh-tag-details-panel')!.hidden).toBe(false);
    input.value = '';
    fire('input');
    expect(button.disabled).toBe(true);
    expect(nodes.get('dmh-tag-details-panel')!.hidden).toBe(true);
    expect(historyPanel.hidden).toBe(false);
    input.value = 'old';
    nodes.get('dmh-search')!.handlers.get('submit')![0]({ preventDefault() {} });
    expect(button.disabled).toBe(false);
    input.value = 'old second';
    fire('input');
    expect(button.disabled).toBe(true);
  });

  it('retries failed details on reopen and reuses an empty result until the search changes', async () => {
    vi.mocked(adapter.getTagDetails).mockRejectedValueOnce(new Error('offline'));
    boot(adapter);
    await vi.waitFor(() => expect(adapter.getPosts).toHaveBeenCalledOnce());
    const button = nodes.get('dmh-tag-details-toggle')!;
    const panel = nodes.get('dmh-tag-details-panel')!;
    const toggle = button.handlers.get('click')![0];
    await toggle({});
    expect(panel.hidden).toBe(false);
    panel.handlers.get('keydown')![0]({ key: 'Escape', preventDefault() {}, stopPropagation() {} });
    expect(panel.hidden).toBe(true);
    expect(button.focus).toHaveBeenCalledOnce();
    await toggle({});
    await toggle({});
    await toggle({});
    expect(adapter.getTagDetails).toHaveBeenCalledTimes(2);
  });

  it.each(['dmh-search-lists', 'dmh-viewer-info', 'dmh-viewer-tags-list', 'dmh-ac', 'dmh-tags'])(
    'preserves keyboard focus in %s when delayed translations arrive', async (id) => {
      vi.stubGlobal('GM_getValue', (key: string, fallback: unknown) => {
        if (key === 'danbooru-masonry.language') return 'en';
        if (key === 'danbooru-masonry.searchLibrary') return { pinned: ['cat'], recent: [] };
        return fallback;
      });
      const started = vi.fn();
      boot(adapter, { onStarted: started });
      await vi.waitFor(() => expect(started).toHaveBeenCalledOnce());
      const state = renderedState();
      state.posts = [normalizePost({ id: 42, tag_string_general: 'cat', tag_string_artist: 'artist' }, adapter.origin)];
      state.viewerIndex = 0;
      const translate = vi.spyOn(state.translations, 'translate').mockReturnValue('');
      if (id === 'dmh-ac') {
        renderAutocomplete(state, [{ value: 'cat', category: 'general', count: '' }]);
        vi.mocked(document.querySelector).mockImplementation((selector) =>
          selector === '#dmh-ac .dmh-ac-item' ? {} as Element : null,
        );
      }

      let complete!: (loaded: boolean) => void;
      vi.mocked(state.translations.load).mockReturnValueOnce(new Promise((resolve) => { complete = resolve; }));
      nodes.get('dmh-language-toggle')!.handlers.get('click')![0]({});

      // Model the browser dropping focus when innerHTML removes the focused control.
      const original = id === 'dmh-tags' ? nodes.get(id)! : node();
      const replacement = node();
      let focused: unknown = original;
      let replaced = false;
      const app = nodes.get('dmh-app')!;
      app.contains.mockImplementation(() => !replaced);
      Object.defineProperty(document, 'activeElement', { configurable: true, get: () => focused });
      Object.defineProperty(app, 'querySelectorAll', {
        value: (selector: string) => selector.startsWith('a[href]') ? [replaced ? replacement : original] : [],
      });
      replacement.focus.mockImplementation(() => { focused = replacement; });
      const container = nodes.get(id)!;
      let html = container.innerHTML;
      if (id !== 'dmh-tags') {
        Object.defineProperty(container, 'innerHTML', {
          get: () => html,
          set: (value: string) => { html = value; replaced = true; focused = document.body; },
        });
      }
      translate.mockReturnValue('猫');
      complete(true);
      await vi.waitFor(() => expect(app).toHaveProperty('lang', 'zh-CN'));
      if (id === 'dmh-tags') {
        expect(focused).toBe(original);
        expect(original.focus).not.toHaveBeenCalled();
        expect(replacement.focus).not.toHaveBeenCalled();
      } else {
        expect(html).toContain('猫');
        expect(focused).toBe(replacement);
        expect(replacement.focus).toHaveBeenCalledWith({ preventScroll: true });
      }
    },
  );

  it('switches language in place without resetting the query, page, viewer, or media', async () => {
    const save = vi.fn();
    vi.stubGlobal('GM_setValue', save);
    boot(adapter);
    await vi.waitFor(() => expect(adapter.getPosts).toHaveBeenCalledOnce());
    const state = renderedState();
    const posts = [normalizePost({ id: 42, tag_string_general: 'cat' }, adapter.origin)];
    Object.assign(state, { tags: 'cat score:>10', page: 8, posts, viewerIndex: 0, zoomScale: 2 });
    const media = nodes.get('dmh-viewer-img')!;
    media.value = 'current-image';
    const toggle = nodes.get('dmh-language-toggle')!;
    toggle.handlers.get('click')![0]({});
    expect(save).toHaveBeenCalledWith('danbooru-masonry.language', 'en');
    expect(state.tags).toBe('cat score:>10');
    expect(state.page).toBe(8);
    expect(state.posts).toBe(posts);
    expect(state.viewerIndex).toBe(0);
    expect(state.zoomScale).toBe(2);
    expect(nodes.get('dmh-viewer-img')).toBe(media);
    expect(media.value).toBe('current-image');
    expect(renderShell).toHaveBeenCalledOnce();
    expect(adapter.getPosts).toHaveBeenCalledOnce();
    expect(closeViewer).not.toHaveBeenCalled();
  });
  it.each(['?tags=old', '?tags=old&dmh=1', '?tags=old&dmh=0'])(
    'leaves Cloudflare verification untouched for %s', async (search) => {
      vi.stubGlobal('location', new URL(`https://danbooru.donmai.us/posts${search}`));
      Object.assign(window, { _cf_chl_opt: {} });
      boot(adapter);
      await Promise.resolve();
      expect(installLaunchButton).not.toHaveBeenCalled();
      expect(renderShell).not.toHaveBeenCalled();
      expect(TagTranslationStore.prototype.load).not.toHaveBeenCalled();
      expect(adapter.getPosts).not.toHaveBeenCalled();
      expect(history.replaceState).not.toHaveBeenCalled();
      expect(window.addEventListener).not.toHaveBeenCalled();
    },
  );

  it('leaves challenge markup untouched when the Cloudflare global is unavailable', async () => {
    vi.mocked(document.querySelector).mockReturnValue({} as Element);
    boot(adapter);
    await Promise.resolve();
    expect(installLaunchButton).not.toHaveBeenCalled();
    expect(renderShell).not.toHaveBeenCalled();
    expect(TagTranslationStore.prototype.load).not.toHaveBeenCalled();
    expect(adapter.getPosts).not.toHaveBeenCalled();
    expect(history.replaceState).not.toHaveBeenCalled();
  });

  it('automatically starts on the normal document after verification', async () => {
    const query = vi.mocked(document.querySelector);
    query.mockReturnValue({} as Element);
    boot(adapter);
    expect(renderShell).not.toHaveBeenCalled();
    expect(history.replaceState).not.toHaveBeenCalled();
    query.mockReturnValue(null);
    boot(adapter);
    await vi.waitFor(() => expect(adapter.getPosts).toHaveBeenCalledOnce());
    expect(renderShell).toHaveBeenCalledOnce();
  });

  it('keeps unrelated page paths inactive by default', async () => {
    vi.stubGlobal('location', new URL('https://danbooru.donmai.us/demo/index.html'));
    boot(adapter);
    await Promise.resolve();
    expect(renderShell).not.toHaveBeenCalled();
    expect(installLaunchButton).not.toHaveBeenCalled();
    expect(adapter.getPosts).not.toHaveBeenCalled();
  });

  it('can explicitly start the shared UI on a hosted preview path', async () => {
    vi.stubGlobal('location', new URL('https://danbooru.donmai.us/demo/index.html'));
    boot(adapter, { autoStart: true });
    await vi.waitFor(() => expect(adapter.getPosts).toHaveBeenCalledOnce());
    expect(renderShell).toHaveBeenCalledOnce();
  });

  it('starts standalone pages without creating an original-page history entry', async () => {
    vi.stubGlobal('location', new URL('https://danbooru.donmai.us/demo/?dmh=0'));
    boot(adapter, { autoStart: true, standalone: true });
    await vi.waitFor(() => expect(adapter.getPosts).toHaveBeenCalledOnce());
    expect(history.pushState).not.toHaveBeenCalled();
    expect(history.replaceState).toHaveBeenCalledWith(
      expect.objectContaining({ dmh: expect.objectContaining({ startPage: 1 }) }),
      '', adapter.getPostsPageUrl('', 1),
    );
    expect(vi.mocked(history.replaceState).mock.calls.every(([entry]) => !entry.dmhBase)).toBe(true);
  });

  it('opens a post outside the initial viewport with the legacy virtual setting mapped to masonry', async () => {
    vi.stubGlobal('GM_getValue', (key: string, fallback: unknown) =>
      key === 'danbooru-masonry.listLayout' ? 'virtual' : fallback);
    const posts = Array.from({ length: 201 }, (_, index) => normalizePost({ id: index + 1 }, adapter.origin));
    vi.mocked(adapter.getPosts).mockResolvedValue({ posts, hasSourcePosts: true });
    const onStarted = vi.fn((state: AppState) => {
      const index = state.posts.findIndex((post) => post.id === '201');
      showViewer(state, index);
    });
    boot(adapter, { autoStart: true, standalone: true, onStarted });
    await vi.waitFor(() => expect(onStarted).toHaveBeenCalledOnce());
    expect(renderedState().listLayout).toBe('masonry');
    expect(showViewer).toHaveBeenCalledWith(renderedState(), 200);
    expect(renderedState().viewerIndex).toBe(200);
  });

  it('persists the popular-search visibility setting and applies it to the history panel', async () => {
    const setValue = vi.fn();
    vi.stubGlobal('GM_setValue', setValue);
    boot(adapter);
    await vi.waitFor(() => expect(renderShell).toHaveBeenCalledOnce());
    const checkbox = nodes.get('dmh-hide-popular-searches')!;
    checkbox.handlers.get('change')!.forEach((fn) => fn({ currentTarget: { checked: true } }));
    expect(renderedState().hidePopularSearches).toBe(true);
    expect(setValue).toHaveBeenCalledWith('danbooru-masonry.hidePopularSearches', true);
    expect(nodes.get('dmh-search-popular')!.hidden).toBe(true);
    checkbox.handlers.get('change')!.forEach((fn) => fn({ currentTarget: { checked: false } }));
    expect(renderedState().hidePopularSearches).toBe(false);
    expect(setValue).toHaveBeenLastCalledWith('danbooru-masonry.hidePopularSearches', false);
  });
  it('records explicit submissions but not initial loading, shortcuts or page changes', async () => {
    const save = vi.fn();
    vi.stubGlobal('GM_setValue', save);
    boot(adapter);
    await vi.waitFor(() => expect(adapter.getPosts).toHaveBeenCalledOnce());
    expect(save).not.toHaveBeenCalled();
    selectRankOrder();
    await vi.waitFor(() => expect(adapter.getPosts).toHaveBeenCalledTimes(2));
    expect(save).not.toHaveBeenCalled();
    nodes.get('dmh-tags')!.value = ' a b ';
    nodes.get('dmh-search')!.handlers.get('submit')!.forEach((handler) => handler({ preventDefault: vi.fn() }));
    expect(save).toHaveBeenCalledExactlyOnceWith('danbooru-masonry.searchLibrary', { pinned: [], recent: ['a b'] });
    await vi.waitFor(() => expect(adapter.getPosts).toHaveBeenCalledTimes(3));
    nodes.get('dmh-page')!.value = '2';
    nodes.get('dmh-page')!.handlers.get('keydown')!.forEach((handler) => handler({ key: 'Enter', preventDefault: vi.fn() }));
    expect(save).toHaveBeenCalledOnce();
  });

  it('starts a saved query at page one and updates recent searches', async () => {
    const save = vi.fn();
    vi.stubGlobal('GM_setValue', save);
    boot(adapter);
    await vi.waitFor(() => expect(adapter.getPosts).toHaveBeenCalledOnce());
    const button = { dataset: { searchAction: 'search', query: 'blue_hair order:score' }, disabled: false };
    nodes.get('dmh-search-library')!.handlers.get('click')!.forEach((handler) => handler({ target: { closest: () => button } }));
    expect(renderedState().tags).toBe('blue_hair order:score');
    expect(renderedState().searchStartPage).toBe(1);
    expect(save).toHaveBeenCalledWith('danbooru-masonry.searchLibrary', { pinned: [], recent: ['blue_hair order:score'] });
  });

  it.each([
    ['masonry-current-tab', {}, 'click', true],
    ['masonry-new-tab', {}, 'click', false],
    ['masonry-current-tab', { ctrlKey: true }, 'click', false],
    ['masonry-current-tab', { metaKey: true }, 'click', false],
    ['masonry-current-tab', { shiftKey: true }, 'click', false],
    ['masonry-current-tab', { button: 1 }, 'auxclick', false],
    ['masonry-new-tab', { button: 1 }, 'auxclick', false],
  ] as const)('records viewer tag searches for %s with %j via %s', async (behavior, modifiers, type, intercepted) => {
    const query = 'a&b_(日本語)+#';
    let stored = { pinned: ['fixed'], recent: ['older', query] };
    vi.stubGlobal('GM_getValue', (key: string, fallback: unknown) => key === 'danbooru-masonry.searchLibrary' ? stored : fallback);
    const save = vi.fn((_key: string, value: typeof stored) => { stored = structuredClone(value); });
    vi.stubGlobal('GM_setValue', save);
    boot(adapter);
    await vi.waitFor(() => expect(adapter.getPosts).toHaveBeenCalledOnce());
    const state = renderedState();
    state.tagClickBehavior = behavior;
    const event = clickTag(query, modifiers, type);
    expect(save).toHaveBeenCalledExactlyOnceWith('danbooru-masonry.searchLibrary', { pinned: ['fixed'], recent: [query, 'older'] });
    expect(event.preventDefault).toHaveBeenCalledTimes(intercepted ? 1 : 0);
    if (intercepted) {
      expect(state.tags).toBe(query);
      expect(adapter.getPosts).toHaveBeenLastCalledWith(expect.objectContaining({ tags: query, page: 1 }));
    } else {
      expect(state.tags).toBe('old');
      expect(adapter.getPosts).toHaveBeenCalledOnce();
      expect(closeViewer).not.toHaveBeenCalled();
    }
    clickTag(query, modifiers, type);
    expect(stored).toEqual({ pinned: ['fixed'], recent: [query, 'older'] });
    save.mockClear();
    clickTag('fixed', modifiers, type);
    expect(save).not.toHaveBeenCalled();
    expect(stored.pinned).toEqual(['fixed']);
  });

  it('does not record right clicks, cancelled clicks or non-tag viewer controls', async () => {
    const save = vi.fn();
    vi.stubGlobal('GM_setValue', save);
    boot(adapter);
    await vi.waitFor(() => expect(adapter.getPosts).toHaveBeenCalledOnce());
    renderedState().tagClickBehavior = 'masonry-current-tab';
    clickTag('ignored', { button: 2 }, 'auxclick');
    clickTag('ignored', { defaultPrevented: true });
    expect(clickTag('ignored', { altKey: true }).preventDefault).toHaveBeenCalledOnce();
    const event = { type: 'click', button: 0, target: { id: '', closest: () => null }, preventDefault: vi.fn() };
    nodes.get('dmh-viewer')!.handlers.get('click')!.forEach(handler => handler(event));
    expect(save).not.toHaveBeenCalled();
    expect(adapter.getPosts).toHaveBeenCalledOnce();
  });

  it('switches layout and saves it without restarting the current search', async () => {
    const save = vi.fn();
    vi.stubGlobal('GM_setValue', save);
    boot(adapter);
    await vi.waitFor(() => expect(adapter.getPosts).toHaveBeenCalledOnce());
    const state = renderedState();
    const posts = state.posts;
    for (const layout of ['grid', 'justified', 'masonry']) {
      nodes.get('dmh-list-layout')!.handlers.get('change')!.forEach((handler) => {
        handler({ currentTarget: { value: layout } });
      });
      expect(state.listLayout).toBe(layout);
      expect(save).toHaveBeenLastCalledWith('danbooru-masonry.listLayout', layout);
      expect(layoutMasonry).toHaveBeenLastCalledWith(state);
      expect(state.posts).toBe(posts);
      expect(adapter.getPosts).toHaveBeenCalledOnce();
    }
  });
  it('shows the total pages from the current query count', async () => {
    vi.mocked(adapter.getPostCount).mockResolvedValue(20_001);
    boot(adapter);
    await vi.waitFor(() => expect(nodes.get('dmh-total-pages')?.textContent).toBe('1001'));
    expect(adapter.getPostCount).toHaveBeenCalledWith('old');
  });

  it('closes suggestions and blurs the input immediately on search submission', async () => {
    boot(adapter);
    await vi.waitFor(() => expect(adapter.getPosts).toHaveBeenCalledOnce());
    const input = nodes.get('dmh-tags')!;
    input.value = ' new_tag ';
    vi.mocked(adapter.getPosts).mockReturnValue(new Promise(() => {}));
    for (const handler of nodes.get('dmh-search')!.handlers.get('submit')!) {
      handler({ preventDefault: vi.fn() });
    }
    expect(closeAutocomplete).toHaveBeenCalled();
    expect(input.blur).toHaveBeenCalledOnce();
    expect(renderedState().tags).toBe('new_tag');
  });
  it('sorts the unsubmitted input and replaces previous orders', async () => {
    boot(adapter);
    await vi.waitFor(() => expect(adapter.getPosts).toHaveBeenCalledOnce());
    vi.mocked(adapter.getPosts).mockClear();
    nodes.get('dmh-tags')!.value = 'sky order:score -cloud order:random';
    selectRankOrder();
    await vi.waitFor(() => expect(adapter.getPosts).toHaveBeenCalledOnce());
    expect(renderedState().tags).toBe('sky -cloud order:rank');
    expect(nodes.get('dmh-tags')!.value).toBe('sky -cloud order:rank');
    expect(history.pushState).toHaveBeenLastCalledWith(
      expect.objectContaining({ dmh: expect.objectContaining({ tags: 'sky -cloud order:rank' }) }),
      '',
      adapter.getPostsPageUrl('sky -cloud order:rank', 1),
    );
  });
  it('searches the current user favorites and ignores missing identity', async () => {
    boot(adapter);
    await vi.waitFor(() => expect(adapter.getPosts).toHaveBeenCalledOnce());
    const click = () => nodes.get('dmh-favorites-search')!.handlers.get('click')!.forEach((handler) => handler({}));
    vi.mocked(adapter.getPosts).mockClear();
    click();
    expect(adapter.getPosts).not.toHaveBeenCalled();
    document.body.dataset.currentUserId = '42';
    document.body.dataset.currentUserName = 'My Name';
    click();
    await vi.waitFor(() => expect(adapter.getPosts).toHaveBeenCalledOnce());
    expect(renderedState().tags).toBe('ordfav:My_Name');
    expect(nodes.get('dmh-tags')!.value).toBe('ordfav:My_Name');
    expect(history.pushState).toHaveBeenLastCalledWith(
      expect.objectContaining({ dmh: expect.objectContaining({ tags: 'ordfav:My_Name' }) }),
      '',
      adapter.getPostsPageUrl('ordfav:My_Name', 1),
    );
  });
  it('preserves the dismissed search panel across window focus restoration but opens on explicit entry', async () => {
    boot(adapter);
    await vi.waitFor(() => expect(renderShell).toHaveBeenCalledOnce());
    const input = nodes.get('dmh-tags')!;
    const fire = (name: string) => input.handlers.get(name)!.forEach((fn) => fn({ target: input }));
    fire('focus');
    expect(nodes.get('dmh-search-library')!.hidden).toBe(false);
    input.handlers.get('keydown')!.forEach((fn) => fn({ key: 'Escape', preventDefault: vi.fn(), stopPropagation: vi.fn() }));
    expect(nodes.get('dmh-search-library')!.hidden).toBe(true);
    vi.mocked(closeAutocomplete).mockClear();
    vi.mocked(document.hasFocus).mockReturnValue(false);
    fire('blur');
    nodes.get('dmh-search')!.handlers.get('focusout')!.forEach((fn) => fn({}));
    await Promise.resolve();
    expect(closeAutocomplete).not.toHaveBeenCalled();
    vi.mocked(document.hasFocus).mockReturnValue(true);
    fire('focus');
    expect(nodes.get('dmh-search-library')!.hidden).toBe(true);
    fire('click');
    expect(nodes.get('dmh-search-library')!.hidden).toBe(false);
    expect(closeAutocomplete).toHaveBeenCalled();
    fire('blur');
    fire('focus');
    expect(closeAutocomplete).toHaveBeenCalledOnce();
  });

  it('keeps suggestions on repeated clicks and focus returning from within the panel', async () => {
    boot(adapter);
    await vi.waitFor(() => expect(renderShell).toHaveBeenCalledOnce());
    const input = nodes.get('dmh-tags')!;
    const fire = (name: string) => input.handlers.get(name)!.forEach((fn) => fn({ target: input }));
    fire('focus');
    input.value = 'blue';
    fire('input');
    showSearchPanel('suggestions');
    nodes.get('dmh-ac')!.innerHTML = 'blue_archive';
    vi.mocked(closeAutocomplete).mockClear();

    fire('click');
    fire('click');
    fire('blur');
    fire('focus');
    fire('click');

    expect(nodes.get('dmh-search-panel')!.hidden).toBe(false);
    expect(nodes.get('dmh-search-library')!.hidden).toBe(true);
    expect(nodes.get('dmh-ac')!.hidden).toBe(false);
    expect(nodes.get('dmh-ac')!.innerHTML).toBe('blue_archive');
    expect(closeAutocomplete).not.toHaveBeenCalled();
  });

  it('switches from history to tag suggestions only while typing', async () => {
    boot(adapter);
    await vi.waitFor(() => expect(renderShell).toHaveBeenCalledOnce());
    const input = nodes.get('dmh-tags')!;
    input.handlers.get('focus')!.forEach((fn) => fn({ target: input }));
    expect(nodes.get('dmh-search-library')!.hidden).toBe(false);
    input.value = 'blue';
    input.handlers.get('input')!.forEach((fn) => fn({ target: input }));
    expect(nodes.get('dmh-search-library')!.hidden).toBe(true);
    input.value = '';
    input.handlers.get('input')!.forEach((fn) => fn({ target: input }));
    expect(nodes.get('dmh-search-library')!.hidden).toBe(false);
    expect(nodes.get('dmh-search-lists')!.innerHTML).toContain('搜索历史');
  });
  it('closes suggestions only when focus leaves the search component', async () => {
    boot(adapter);
    await vi.waitFor(() => expect(renderShell).toHaveBeenCalledOnce());
    const form = nodes.get('dmh-search')!;
    form.contains.mockReturnValue(true);
    form.handlers.get('focusout')!.forEach((fn) => fn({}));
    await Promise.resolve();
    expect(closeAutocomplete).not.toHaveBeenCalled();
    form.contains.mockReturnValue(false);
    form.handlers.get('focusout')!.forEach((fn) => fn({}));
    await Promise.resolve();
    expect(closeAutocomplete).toHaveBeenCalledOnce();
  });
  it('ignores scrollbar pointer events but dismisses suggestions on outside clicks', async () => {
    boot(adapter);
    await vi.waitFor(() => expect(renderShell).toHaveBeenCalledOnce());
    const handlers = vi.mocked(document.addEventListener).mock.calls
      .filter(([name]) => name === 'pointerdown').map(([, handler]) => handler as Handler);
    const handler: Handler = (event) => handlers.forEach((listener) => listener(event));
    handler({ target: { closest: (selector: string) => selector.includes('#dmh-scrollbar') ? {} : null } });
    expect(closeAutocomplete).not.toHaveBeenCalled();
    handler({ target: { closest: () => null } });
    expect(closeAutocomplete).toHaveBeenCalledOnce();
  });
  it('consumes the launch flag and guards against duplicate startup', async () => {
    boot(adapter);
    const start = vi.mocked(installLaunchButton).mock.calls[0][0];
    start();
    start();
    await vi.waitFor(() => expect(adapter.getPosts).toHaveBeenCalledOnce());
    expect(renderShell).toHaveBeenCalledOnce();
    expect(history.replaceState).toHaveBeenCalledWith(
      { preserved: true },
      '',
      'https://danbooru.donmai.us/posts?tags=old',
    );
    expect(renderedState().started).toBe(true);
  });
  it('respects a saved choice to enter manually', async () => {
    location.href = 'https://danbooru.donmai.us/posts?tags=old';
    vi.stubGlobal('GM_getValue', (key: string, fallback: unknown) =>
      key === 'danbooru-masonry.autoEnterMasonry' ? false : fallback,
    );
    boot(adapter);
    await Promise.resolve();
    expect(installLaunchButton).toHaveBeenCalledOnce();
    expect(renderShell).not.toHaveBeenCalled();
    expect(history.replaceState).not.toHaveBeenCalled();
  });
  it('automatically enters on list pages by default', async () => {
    location.href = 'https://danbooru.donmai.us/posts?tags=old';
    boot(adapter);
    await vi.waitFor(() => expect(renderShell).toHaveBeenCalledOnce());
    expect(history.replaceState).toHaveBeenCalledWith(
      expect.objectContaining({ dmhBase: true }),
      '',
      'https://danbooru.donmai.us/posts?tags=old&dmh=0',
    );
  });
  it('skips automatic entry once after an explicit exit', async () => {
    location.href = 'https://danbooru.donmai.us/posts?tags=old&dmh=0';
    vi.stubGlobal('GM_getValue', (key: string, fallback: unknown) =>
      key === 'danbooru-masonry.autoEnterMasonry' ? true : fallback,
    );
    boot(adapter);
    await Promise.resolve();
    expect(renderShell).not.toHaveBeenCalled();
    expect(history.replaceState).toHaveBeenCalledWith(
      { preserved: true }, '', 'https://danbooru.donmai.us/posts?tags=old',
    );
  });
  it('exits masonry when the title is clicked', async () => {
    boot(adapter);
    await vi.waitFor(() => expect(renderShell).toHaveBeenCalledOnce());
    for (const handler of nodes.get('dmh-title-exit')!.handlers.get('click')!) handler({});
    expect(location.assign).toHaveBeenCalledWith(
      'https://danbooru.donmai.us/posts?tags=old&dmh=0',
    );
  });
  it('retries partial initialization by reloading instead of binding a second shell', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    vi.mocked(renderShell).mockImplementationOnce(() => {
      throw new Error('shell failed');
    });
    boot(adapter);
    await vi.waitFor(() => expect(installLaunchButton).toHaveBeenCalledTimes(2));
    expect(renderedState().started).toBe(false);
    vi.mocked(installLaunchButton).mock.calls[1][0]();
    expect(location.replace).toHaveBeenCalledWith(
      'https://danbooru.donmai.us/posts?tags=old&dmh=1',
    );
    expect(renderShell).toHaveBeenCalledOnce();
  });
  it('closes details, replaces the query and ignores an old in-flight response', async () => {
    let resolveOld!: (value: GetPostsResult) => void;
    vi.mocked(adapter.getPosts).mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          resolveOld = resolve;
        }),
    );
    boot(adapter);
    await vi.waitFor(() => expect(adapter.getPosts).toHaveBeenCalledOnce());
    const state = renderedState();
    state.tagClickBehavior = 'masonry-current-tab';
    state.page = 8;
    const post = normalizePost({ id: 9 }, adapter.origin);
    vi.mocked(adapter.getPosts).mockResolvedValueOnce({ posts: [post], hasSourcePosts: true });
    const click = clickTag('new_tag');
    await vi.waitFor(() => expect(state.posts).toEqual([post]));
    expect(click.preventDefault).toHaveBeenCalledOnce();
    expect(closeViewer).toHaveBeenCalledWith(state);
    expect(window.scrollTo).toHaveBeenCalledWith({ top: 0, behavior: 'instant' });
    expect(adapter.getPosts).toHaveBeenLastCalledWith(
      expect.objectContaining({ tags: 'new_tag', page: 1 }),
    );
    resolveOld({ posts: [normalizePost({ id: 1 }, adapter.origin)], hasSourcePosts: true });
    await Promise.resolve();
    expect(state.posts).toEqual([post]);
    expect(state.tags).toBe('new_tag');
  });
});

describe('browser history and viewer media events', () => {
  it('restores a cached search and scroll position on popstate', async () => {
    const oldPost = normalizePost({ id: 1, tag_string: 'old_tag' }, adapter.origin);
    const rankedPost = normalizePost({ id: 2, tag_string: 'ranked_tag' }, adapter.origin);
    vi.mocked(adapter.getPosts).mockResolvedValueOnce({ posts: [oldPost], hasSourcePosts: true });
    boot(adapter);
    await vi.waitFor(() => expect(renderedState().posts).toEqual([oldPost]));
    const initialHistoryState = vi.mocked(history.pushState).mock.calls[0][0];

    (window as unknown as { scrollY: number }).scrollY = 240;
    vi.mocked(adapter.getPosts).mockResolvedValueOnce({ posts: [rankedPost], hasSourcePosts: true });
    selectRankOrder();
    await vi.waitFor(() => expect(renderedState().posts).toEqual([rankedPost]));

    const popstate = vi.mocked(window.addEventListener).mock.calls.find(
      ([name]) => name === 'popstate',
    )![1] as Handler;
    popstate({ state: initialHistoryState });

    expect(renderedState().tags).toBe('old');
    expect(renderedState().posts).toEqual([oldPost]);
    expect(nodes.get('dmh-tags')!.value).toBe('old');
    expect(window.scrollTo).toHaveBeenLastCalledWith({ top: 240, behavior: 'instant' });
    expect(scheduleVirtualMasonry).toHaveBeenLastCalledWith(renderedState());
    expect(vi.mocked(scheduleVirtualMasonry).mock.invocationCallOrder.at(-1)).toBeGreaterThan(
      vi.mocked(window.scrollTo).mock.invocationCallOrder.at(-1)!,
    );
  });

  it('reloads the original page when navigating back past the masonry entry', async () => {
    boot(adapter);
    await vi.waitFor(() => expect(renderShell).toHaveBeenCalledOnce());
    const popstate = vi.mocked(window.addEventListener).mock.calls.find(
      ([name]) => name === 'popstate',
    )![1] as Handler;
    popstate({ state: { dmhBase: true } });
    expect(location.reload).toHaveBeenCalledOnce();
  });

  it('records viewer navigation without adding one entry per image', async () => {
    const posts = [
      normalizePost({ id: 1, tag_string: 'first' }, adapter.origin),
      normalizePost({ id: 2, tag_string: 'second' }, adapter.origin),
    ];
    vi.mocked(adapter.getPosts).mockResolvedValueOnce({ posts, hasSourcePosts: true });
    boot(adapter);
    await vi.waitFor(() => expect(renderedState().posts).toEqual(posts));

    const state = renderedState();
    state.onViewerShown?.('1');
    const viewerState = vi.mocked(history.pushState).mock.calls.at(-1)?.[0];
    expect(viewerState).toEqual(
      expect.objectContaining({ dmh: expect.objectContaining({ viewerPostId: '1', viewerPage: 1 }) }),
    );

    (history as unknown as { state: unknown }).state = viewerState;
    state.onViewerShown?.('2');
    expect(history.replaceState).toHaveBeenLastCalledWith(
      expect.objectContaining({ dmh: expect.objectContaining({ viewerPostId: '2' }) }),
      '',
      location.href,
    );

    nodes.get('dmh-close')!.handlers.get('click')!.forEach((handler) => handler({}));
    expect(history.back).toHaveBeenCalledOnce();
  });

  it('closes on back and reopens the same post on forward', async () => {
    const post = normalizePost({ id: 1, tag_string: 'first' }, adapter.origin);
    vi.mocked(adapter.getPosts).mockResolvedValueOnce({ posts: [post], hasSourcePosts: true });
    boot(adapter);
    await vi.waitFor(() => expect(renderedState().posts).toEqual([post]));
    const masonryState = vi.mocked(history.pushState).mock.calls[0][0];
    renderedState().onViewerShown?.('1');
    const viewerState = vi.mocked(history.pushState).mock.calls.at(-1)?.[0];
    const popstate = vi.mocked(window.addEventListener).mock.calls.find(
      ([name]) => name === 'popstate',
    )![1] as Handler;

    (history as unknown as { state: unknown }).state = masonryState;
    popstate({ state: masonryState });
    expect(closeViewer).toHaveBeenCalled();

    vi.mocked(showViewer).mockClear();
    (history as unknown as { state: unknown }).state = viewerState;
    popstate({ state: viewerState });
    expect(showViewer).toHaveBeenCalledWith(renderedState(), 0);
  });


  it('reloads the viewer source page and reopens the same post', async () => {
    const post = normalizePost({ id: 1, tag_string: 'first' }, adapter.origin);
    (history as unknown as { state: unknown }).state = {
      dmh: {
        key: 'viewer-reload',
        tags: 'old',
        startPage: 1,
        loadedPage: 5,
        viewerPostId: '1',
        viewerPage: 2,
      },
    };
    vi.mocked(adapter.getPosts).mockResolvedValueOnce({ posts: [post], hasSourcePosts: true });

    boot(adapter);

    await vi.waitFor(() => expect(showViewer).toHaveBeenCalledWith(renderedState(), 0));
    expect(adapter.getPosts).toHaveBeenCalledWith(
      expect.objectContaining({ page: 2 }),
    );
    expect(history.pushState).not.toHaveBeenCalled();
  });

  it('does not bind image chrome toggling to video clicks', async () => {
    boot(adapter);
    await vi.waitFor(() => expect(renderShell).toHaveBeenCalledOnce());
    expect(nodes.get('dmh-viewer-img')!.handlers.get('click')).toHaveLength(1);
    expect(nodes.has('dmh-viewer-video')).toBe(false);
  });
});

describe('quick blacklist actions', () => {
  it('does not save a duplicate uploader rule', async () => {
    document.body.dataset.currentUserId = '42';
    const save = vi.spyOn(userSettings, 'updateBlacklistedTags').mockResolvedValue();
    const uploaded = normalizePost({ id: 1, uploader_id: 123 }, adapter.origin);
    vi.mocked(adapter.getPosts).mockResolvedValueOnce({ posts: [uploaded], hasSourcePosts: true });
    boot(adapter);
    await vi.waitFor(() => expect(renderedState().posts).toEqual([uploaded]));
    renderedState().viewerIndex = 0;
    renderedState().blacklistText = 'uploaderid:123';
    nodes.get('dmh-viewer-blacklist')!.handlers.get('click')!.forEach(fn => fn({}));
    const choice = node();
    choice.dataset.blacklistChoice = 'uploaderid:123';
    nodes.get('dmh-viewer-blacklist-choices')!.handlers.get('click')!
      .forEach(fn => fn({ target: { closest: () => choice } }));
    nodes.get('dmh-viewer-blacklist-confirm')!.handlers.get('click')!.forEach(fn => fn({}));
    expect(save).not.toHaveBeenCalled();
    expect(nodes.get('dmh-viewer-blacklist-status')!.textContent).toBe('所选规则已在黑名单中');
  });
  it.each(['cat', 'uploaderid:123'])('saves selected viewer rule %s only after confirmation', async (rule) => {
    document.body.dataset.currentUserId = '42';
    const save = vi.spyOn(userSettings, 'updateBlacklistedTags').mockResolvedValue();
    const taggedPost = normalizePost({ id: 1, uploader_id: 123, tag_string: 'cat solo' }, adapter.origin);
    vi.mocked(adapter.getPosts).mockResolvedValueOnce({ posts: [taggedPost], hasSourcePosts: true });
    boot(adapter);
    await vi.waitFor(() => expect(renderedState().posts).toEqual([taggedPost]));
    renderedState().viewerIndex = 0;

    nodes.get('dmh-viewer-blacklist')!.handlers.get('click')!.forEach((handler) => handler({}));
    expect(nodes.get('dmh-viewer-blacklist-dialog')!.showModal).toHaveBeenCalledOnce();
    expect(nodes.get('dmh-viewer-blacklist-confirm')!.textContent).toBe('确认加入');
    expect(nodes.get('dmh-viewer-blacklist-choices')!.innerHTML).toContain('data-blacklist-choice="cat"');
    expect(save).not.toHaveBeenCalled();

    const choice = node();
    choice.dataset.blacklistChoice = rule;
    const choiceEvent = { target: { closest: () => choice } };
    nodes.get('dmh-viewer-blacklist-choices')!.handlers.get('click')!
      .forEach((handler) => handler(choiceEvent));
    expect(nodes.get('dmh-viewer-blacklist-confirm')!.disabled).toBe(false);
    expect(nodes.get('dmh-viewer-blacklist-confirm')!.textContent).toBe('确认加入（1）');

    nodes.get('dmh-viewer-blacklist-confirm')!.handlers.get('click')!
      .forEach((handler) => handler({}));
    await vi.waitFor(() => expect(save).toHaveBeenCalledWith(adapter.origin, '42', rule));

    expect(renderedState().blacklistText).toBe(rule);
    expect(renderedState().posts).toEqual([]);
    await vi.waitFor(() => expect(nodes.get('dmh-viewer-blacklist-dialog')!.close).toHaveBeenCalledOnce());
    const snackbarLabel = nodes.get('dmh-snackbar')!.appendChild.mock.calls.at(-1)![0] as ReturnType<typeof node>;
    expect(snackbarLabel.textContent).toBe('已将 1 条规则加入黑名单');
  });
});


describe('filtered page loading', () => {
  it('pauses after each fully blacklisted page and resumes at the next page on wheel input', async () => {
    vi.stubGlobal('location', new URL('https://danbooru.donmai.us/posts?tags=user:AngryZapdos&dmh=1'));
    vi.mocked(renderShell).mockImplementationOnce((state) => {
      state.blacklist = createBlacklistConfigFromText('uploaderid:527891');
    });
    const blocked = normalizePost({ id: 1, uploader_id: 527891 }, adapter.origin);
    const visible = normalizePost({ id: 2, uploader_id: 42 }, adapter.origin);
    vi.mocked(adapter.getPosts)
      .mockResolvedValueOnce({ posts: [blocked], hasSourcePosts: true })
      .mockResolvedValueOnce({ posts: [blocked], hasSourcePosts: true })
      .mockResolvedValueOnce({ posts: [visible], hasSourcePosts: true });
    boot(adapter);
    await vi.waitFor(() => expect(renderedState().loading).toBe(false));
    const state = renderedState();
    expect(adapter.getPosts).toHaveBeenCalledOnce();
    expect(state.posts).toEqual([]);
    expect(state.sourcePosts).toEqual([blocked]);
    expect(state.done).toBe(false);
    expect(state.page).toBe(2);
    expect(state.loadedPage).toBe(1);
    expect(nodes.get('dmh-page')!.value).toBe('1');
    expect(nodes.get('dmh-message')!.textContent).toContain('本页内容已被过滤或无法显示');
    expect(nodes.get('dmh-loading-progress')!.hidden).toBe(true);
    expect(history.replaceState).toHaveBeenLastCalledWith(
      expect.objectContaining({ dmh: expect.objectContaining({ loadedPage: 1 }) }),
      '', adapter.getPostsPageUrl('user:AngryZapdos', 1),
    );

    Object.assign(document.documentElement, { scrollHeight: 600 });
    Object.assign(window, { innerHeight: 800 });
    const wheel = vi.mocked(window.addEventListener).mock.calls.find(([name]) => name === 'wheel')![1] as Handler;
    wheel({ deltaY: -1 });
    expect(adapter.getPosts).toHaveBeenCalledOnce();
    wheel({ deltaY: 1 });
    await vi.waitFor(() => expect(state.loading).toBe(false));
    expect(adapter.getPosts).toHaveBeenCalledTimes(2);
    expect(adapter.getPosts).toHaveBeenLastCalledWith(expect.objectContaining({ page: 2 }));
    expect(state.page).toBe(3);
    expect(state.done).toBe(false);

    wheel({ deltaY: 1 });
    await vi.waitFor(() => expect(state.loading).toBe(false));
    expect(adapter.getPosts).toHaveBeenCalledTimes(3);
    expect(state.posts).toEqual([visible]);
    expect(state.postPages.get(visible.id)).toBe(3);
    expect(nodes.get('dmh-message')!.textContent).toBe('');
    await state.loadMore!();
    expect(state.done).toBe(true);
    await state.loadMore!();
    expect(adapter.getPosts).toHaveBeenCalledTimes(4);
  });

  it('pauses when source posts exist but none can be displayed', async () => {
    vi.mocked(adapter.getPosts).mockResolvedValueOnce({ posts: [], hasSourcePosts: true });
    boot(adapter);
    await vi.waitFor(() => expect(renderedState().loading).toBe(false));
    expect(adapter.getPosts).toHaveBeenCalledOnce();
    expect(renderedState().done).toBe(false);
    expect(renderedState().page).toBe(2);
    expect(nodes.get('dmh-message')!.textContent).toContain('本页内容已被过滤或无法显示');
  });
});

describe('settings editors and content filtering', () => {
  it('focuses settings on open, wraps Tab, and returns focus on Escape', async () => {
    boot(adapter);
    await vi.waitFor(() => expect(adapter.getPosts).toHaveBeenCalledOnce());
    document.documentElement.classList.toggle = vi.fn();
    const panel = nodes.get('dmh-settings-panel')!;
    const close = nodes.get('dmh-settings-close')!;
    const toggle = nodes.get('dmh-settings-toggle')!;
    const last = node();
    Object.assign(panel, { querySelectorAll: () => [close, last] });
    toggle.handlers.get('click')!.forEach(fn => fn({}));
    expect(panel).toHaveProperty('inert', false);
    expect(close.focus).toHaveBeenCalledOnce();
    expect(toggle.setAttribute).toHaveBeenCalledWith('aria-expanded', 'true');
    const keydown = (key: string, shiftKey = false) => {
      const event = { key, shiftKey, preventDefault: vi.fn(), stopPropagation: vi.fn() };
      panel.handlers.get('keydown')!.forEach(fn => fn(event));
      return event;
    };
    Object.assign(document, { activeElement: last });
    expect(keydown('Tab').preventDefault).toHaveBeenCalledOnce();
    expect(close.focus).toHaveBeenCalledTimes(2);
    Object.assign(document, { activeElement: close });
    expect(keydown('Tab', true).preventDefault).toHaveBeenCalledOnce();
    expect(last.focus).toHaveBeenCalledOnce();
    expect(keydown('ArrowDown').preventDefault).not.toHaveBeenCalled();
    const escape = keydown('Escape');
    expect(escape.stopPropagation).toHaveBeenCalledOnce();
    expect(panel).toHaveProperty('inert', true);
    expect(toggle.focus).toHaveBeenCalledOnce();
    expect(toggle.setAttribute).toHaveBeenCalledWith('aria-expanded', 'false');
  });
  it('applies and persists theme changes', async () => {
    const save = vi.fn();
    vi.stubGlobal('GM_setValue', save);
    boot(adapter);
    await vi.waitFor(() => expect(adapter.getPosts).toHaveBeenCalledOnce());

    const button = nodes.get('dmh-theme-toggle')!;
    button.handlers.get('click')!.forEach((handler) => handler({}));

    expect(document.documentElement.dataset.dmhTheme).toBe('dark');
    expect(save).toHaveBeenCalledWith('danbooru-masonry.themeMode', 'dark');
    expect(button.setAttribute).toHaveBeenCalledWith('aria-label', '切换到浅色模式');
    expect(button.innerHTML).toContain('<circle');
  });

  it.each(['blacklist', 'download'])('opens and closes the %s editor and restores focus', async (name) => {
    boot(adapter);
    await vi.waitFor(() => expect(adapter.getPosts).toHaveBeenCalledOnce());
    const button = nodes.get(name === 'download' ? 'dmh-download-settings-templates' : 'dmh-blacklist-editor-open')!;
    const dialog = nodes.get('dmh-' + name + '-editor')!;
    button.handlers.get('click')!.forEach(fn => fn({}));
    expect(dialog.showModal).toHaveBeenCalledOnce();
    nodes.get('dmh-' + name + '-editor-close')!.handlers.get('click')!.forEach(fn => fn({}));
    expect(dialog.close).toHaveBeenCalledOnce();
    dialog.handlers.get('close')!.forEach(fn => fn({}));
    expect(button.focus).toHaveBeenCalledOnce();
    const event = { key: 'ArrowLeft', stopPropagation: vi.fn() };
    dialog.handlers.get('keydown')!.forEach(fn => fn(event));
    expect(event.stopPropagation).toHaveBeenCalledOnce();
    dialog.handlers.get('pointerdown')!.forEach(fn => fn({ target: dialog, button: 0, clientX: 0, clientY: 0 }));
    dialog.handlers.get('click')!.forEach(fn => fn({ target: dialog, clientX: 0, clientY: 0 }));
    expect(dialog.close).toHaveBeenCalledTimes(2);
  });
  it('defaults to unfiltered search and saves toggles without changing the entered query', async () => {
    const save = vi.fn();
    vi.stubGlobal('GM_setValue', save);
    boot(adapter);
    await vi.waitFor(() => expect(adapter.getPosts).toHaveBeenCalledOnce());
    const state = renderedState();
    expect(state.hideNsfw).toBe(false);
    expect(adapter.getPosts).toHaveBeenLastCalledWith(expect.objectContaining({ tags: 'old' }));
    state.tags = 'a or b';
    state.page = 9;
    const toggle = (checked: boolean) => nodes.get('dmh-show-nsfw')!.handlers.get('change')!.forEach(fn => fn({ target: { checked } }));
    toggle(false);
    await vi.waitFor(() => expect(state.loading).toBe(false));
    expect(adapter.getPosts).toHaveBeenLastCalledWith(expect.objectContaining({ tags: '( a or b ) rating:g', page: 1 }));
    expect(state.tags).toBe('a or b');
    expect(nodes.get('dmh-tags')!.value).toBe('a or b');
    expect(save).toHaveBeenLastCalledWith('danbooru-masonry.hideNsfw', true);
    toggle(true);
    await vi.waitFor(() => expect(state.loading).toBe(false));
    expect(adapter.getPosts).toHaveBeenLastCalledWith(expect.objectContaining({ tags: 'a or b', page: 1 }));
    expect(save).toHaveBeenLastCalledWith('danbooru-masonry.hideNsfw', false);
  });
  it('restores the NSFW preference for the first request', async () => {
    vi.stubGlobal('GM_getValue', (key: string, fallback: unknown) => key === 'danbooru-masonry.hideNsfw' ? true : fallback);
    boot(adapter);
    await vi.waitFor(() => expect(adapter.getPosts).toHaveBeenCalledOnce());
    expect(renderedState().hideNsfw).toBe(true);
    expect(adapter.getPosts).toHaveBeenLastCalledWith(expect.objectContaining({ tags: '( old ) rating:g' }));
  });
  it('ignores an unfiltered response arriving after the filter is enabled', async () => {
    let resolveOld!: (value: GetPostsResult) => void;
    vi.mocked(adapter.getPosts).mockImplementationOnce(() => new Promise(resolve => { resolveOld = resolve; }));
    boot(adapter);
    await vi.waitFor(() => expect(adapter.getPosts).toHaveBeenCalledOnce());
    nodes.get('dmh-show-nsfw')!.handlers.get('change')!.forEach(fn => fn({ target: { checked: false } }));
    await vi.waitFor(() => expect(renderedState().loading).toBe(false));
    resolveOld({ posts: [normalizePost({ id: 9, rating: 'e' }, adapter.origin)], hasSourcePosts: true });
    await Promise.resolve();
    expect(renderedState().posts).toEqual([]);
    expect(renderedState().sourcePosts).toEqual([]);
  });
});

describe('search error display', () => {
  it('shows the Chinese tag limit and a trusted upgrade link', async () => {
    vi.mocked(adapter.getPosts).mockRejectedValue(new ApiError(422, 'PostQuery::TagLimitError', 'You cannot search for more than 2 tags at a time.', 'posts.json'));
    boot(adapter);
    await vi.waitFor(() => expect(nodes.get('dmh-message')?.textContent).toContain('最多搜索 2 个标签'));
    const link = nodes.get('dmh-message')!.appendChild.mock.calls[0][0];
    expect(link.href).toBe('https://danbooru.donmai.us/upgrade');
    expect(link.textContent).toBe(' 升级账号');
    expect(link.rel).toBe('noreferrer');
  });
  it('renders unknown server details as text, not markup', async () => {
    vi.mocked(adapter.getPosts).mockRejectedValue(new ApiError(422, 'PostQuery::Error', '<img src=x onerror=alert(1)>', 'posts.json'));
    boot(adapter);
    await vi.waitFor(() => expect(nodes.get('dmh-message')?.textContent).toContain('<img'));
    expect(nodes.get('dmh-message')!.innerHTML).toBe('');
    expect(nodes.get('dmh-message')!.appendChild).not.toHaveBeenCalled();
  });
});

describe('account blacklist loading', () => {
  it('waits only for account rules, then fills in delayed translations without reloading posts', async () => {
    document.body.dataset.currentUserId = '42';
    vi.mocked(TagTranslationStore.prototype.load).mockRestore();
    const request = vi.fn<typeof GM_xmlhttpRequest>();
    vi.stubGlobal('GM_xmlhttpRequest', request);
    let resolveRules!: (rules: string) => void;
    vi.mocked(userSettings.fetchBlacklistedTags).mockReturnValue(new Promise(resolve => { resolveRules = resolve; }));
    vi.mocked(adapter.getPosts).mockResolvedValue({
      posts: [normalizePost({ id: 1, file_url: '/1.jpg', tag_string: 'cat' }, adapter.origin)],
      hasSourcePosts: true,
    });
    vi.mocked(adapter.getTagDetails).mockResolvedValue({
      kind: 'wiki', name: 'old', url: '/wiki_pages/old', summary: '', aliases: [], accounts: [], links: [], related: [],
    });
    const started = vi.fn();
    boot(adapter, { autoStart: true, onStarted: started });
    expect(request).toHaveBeenCalledOnce();
    expect(userSettings.fetchBlacklistedTags).toHaveBeenCalledOnce();
    expect(adapter.getPosts).not.toHaveBeenCalled();
    resolveRules('cat');
    await vi.waitFor(() => expect(started).toHaveBeenCalledOnce());
    const state = renderedState();
    expect(state.posts).toEqual([]);
    expect(state.translations.loaded).toBe(false);
    await nodes.get('dmh-tag-details-toggle')!.handlers.get('click')![0]({});
    const panel = nodes.get('dmh-tag-details-panel')!;
    const title = () => panel.append.mock.calls.at(-1)![0].append.mock.calls[0][0].textContent;
    expect(title()).toBe('old');
    request.mock.calls[0][0].onload({ status: 200, responseText: '{"old":"旧"}' });
    await vi.waitFor(() => expect(title()).toBe('旧'));
    expect(adapter.getTagDetails).toHaveBeenCalledOnce();
    expect(adapter.getPosts).toHaveBeenCalledOnce();
    expect(request).toHaveBeenCalledOnce();
    expect(state.posts).toEqual([]);
  });

  it('loads saved account rules before filtering posts without a blacklist DOM', async () => {
    document.body.dataset.currentUserId = '42';
    vi.mocked(userSettings.fetchBlacklistedTags).mockResolvedValue('cat');
    vi.mocked(adapter.getPosts).mockResolvedValue({
      posts: [normalizePost({ id: 1, file_url: '/1.jpg', tag_string: 'cat' }, adapter.origin)],
      hasSourcePosts: true,
    });
    boot(adapter);
    await vi.waitFor(() => expect(adapter.getPosts).toHaveBeenCalledOnce());
    expect(userSettings.fetchBlacklistedTags).toHaveBeenCalledWith(adapter.origin, '42');
    expect(renderedState().blacklistAvailable).toBe(true);
    expect(renderedState().blacklistText).toBe('cat');
    expect(renderedState().posts).toEqual([]);
    nodes.get('dmh-blacklist-editor-open')!.handlers.get('click')!.forEach(fn => fn({}));
    expect(nodes.get('dmh-blacklist-rules')!.value).toBe('cat');
  });

  it('retries a failed read on editor open and restores filtering and editing', async () => {
    document.body.dataset.currentUserId = '42';
    vi.mocked(userSettings.fetchBlacklistedTags)
      .mockRejectedValueOnce(new Error('network'))
      .mockRejectedValueOnce(new Error('network'))
      .mockResolvedValue('cat');
    vi.mocked(adapter.getPosts).mockResolvedValue({
      posts: [normalizePost({ id: 1, file_url: '/1.jpg', tag_string: 'cat' }, adapter.origin)],
      hasSourcePosts: true,
    });
    boot(adapter);
    await vi.waitFor(() => expect(adapter.getPosts).toHaveBeenCalledOnce());
    expect(renderedState().blacklistAvailable).toBe(false);
    const open = () => nodes.get('dmh-blacklist-editor-open')!.handlers.get('click')!.forEach(fn => fn({}));
    open();
    await vi.waitFor(() => expect(nodes.get('dmh-blacklist-editor')!.showModal).toHaveBeenCalledOnce());
    expect(nodes.get('dmh-blacklist-rule-list')!.textContent).toBe('未能读取黑名单规则');
    expect(nodes.get('dmh-blacklist-rules')!.disabled).toBe(true);
    expect(nodes.get('dmh-blacklist-save')!.disabled).toBe(true);
    open();
    await vi.waitFor(() => expect(renderedState().blacklistAvailable).toBe(true));
    expect(nodes.get('dmh-blacklist-rules')!.value).toBe('cat');
    expect(nodes.get('dmh-blacklist-rules')!.disabled).toBe(false);
    expect(nodes.get('dmh-blacklist-rule-list')!.dataset.i18n).toBeUndefined();
    expect(nodes.get('dmh-blacklist-save')!.disabled).toBe(false);
    expect(renderedState().posts).toEqual([]);
  });
});

describe('Chinese empty results and blacklist read failures', () => {
  it('shows a Chinese message for empty search results', async () => {
    boot(adapter);
    await vi.waitFor(() => expect(nodes.get('dmh-message')?.textContent).toBe('没有找到符合条件的图片。'));
  });
  it('never submits blacklist changes when capture was unavailable', async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    boot(adapter);
    await vi.waitFor(() => expect(adapter.getPosts).toHaveBeenCalledOnce());
    renderedState().blacklistAvailable = false;
    document.body.dataset.currentUserId = '42';
    nodes.get('dmh-blacklist-save')!.handlers.get('click')!.forEach(fn => fn({}));
    await Promise.resolve();
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe('settings editor selection and empty templates', () => {
  it.each(['blacklist', 'download'])('keeps the %s editor open when dragging from content to the backdrop', async name => {
    boot(adapter);
    await vi.waitFor(() => expect(adapter.getPosts).toHaveBeenCalledOnce());
    const dialog = nodes.get('dmh-' + name + '-editor')!;
    const fire = (type: string, event: unknown) => dialog.handlers.get(type)!.forEach(fn => fn(event));
    fire('pointerdown', { target: {}, button: 0, clientX: 50, clientY: 50 });
    fire('click', { target: dialog, clientX: 150, clientY: 50 });
    expect(dialog.close).not.toHaveBeenCalled();
    fire('pointerdown', { target: dialog, button: 0, clientX: 0, clientY: 0 });
    fire('pointercancel', {});
    fire('click', { target: dialog, clientX: 0, clientY: 0 });
    expect(dialog.close).not.toHaveBeenCalled();
    fire('pointerdown', { target: dialog, button: 0, clientX: 0, clientY: 0 });
    fire('click', { target: {}, clientX: 50, clientY: 50 });
    expect(dialog.close).not.toHaveBeenCalled();
    fire('pointerdown', { target: dialog, button: 0, clientX: 0, clientY: 0 });
    fire('click', { target: dialog, clientX: 0, clientY: 0 });
    expect(dialog.close).toHaveBeenCalledOnce();
  });
  it.each(['', '   '])('restores an empty template %j to the last saved value when closed', async empty => {
    const save = vi.fn();
    vi.stubGlobal('GM_setValue', save);
    boot(adapter);
    await vi.waitFor(() => expect(adapter.getPosts).toHaveBeenCalledOnce());
    const state = renderedState();
    state.downloadFilenameTemplates.pixiv = 'my_saved_{postid}.{ext}';
    const get = (id: string) => document.getElementById(id) as unknown as ReturnType<typeof node>;
    const input = get('dmh-download-template-pixiv');
    input.value = empty;
    const other = get('dmh-download-template-twitter');
    other.value = 'valid_{id}.{ext}';
    nodes.get('dmh-download-editor')!.handlers.get('close')!.forEach(fn => fn({}));
    expect(input.value).toBe('my_saved_{postid}.{ext}');
    expect(input.setCustomValidity).toHaveBeenCalledWith('');
    expect(other.value).toBe(state.downloadFilenameTemplates.twitter);
    nodes.get('dmh-download-settings-templates')!.handlers.get('click')!.forEach(fn => fn({}));
    expect(input.value).toBe('my_saved_{postid}.{ext}');
    expect(save).not.toHaveBeenCalled();
  });
});

describe('download template drafts', () => {
  async function setupDraft() {
    boot(adapter);
    await vi.waitFor(() => expect(adapter.getPosts).toHaveBeenCalledOnce());
    nodes.get('dmh-download-settings-templates')!.handlers.get('click')!.forEach(fn => fn({}));
    return nodes.get('dmh-download-template-pixiv')!;
  }
  it('returns focus to the download settings shortcut and discards a canceled draft', async () => {
    const input = await setupDraft();
    const editor = nodes.get('dmh-download-editor')!;
    const shortcut = nodes.get('dmh-download-settings-templates')!;
    editor.handlers.get('close')!.forEach(fn => fn({}));
    shortcut.handlers.get('click')!.forEach(fn => fn({}));
    expect(editor.showModal).toHaveBeenCalledTimes(2);
    input.value = 'temporary';
    editor.handlers.get('close')!.forEach(fn => fn({}));
    expect(input.value).toBe(renderedState().downloadFilenameTemplates.pixiv);
    expect(shortcut.focus).toHaveBeenCalledWith({ preventScroll: true });
  });

  it('resets only one source and saves the draft with Ctrl+Enter outside IME composition', async () => {
    const save = vi.fn();
    vi.stubGlobal('GM_setValue', save);
    const input = await setupDraft();
    const other = nodes.get('dmh-download-template-twitter')!;
    other.value = 'keep_{id}';
    input.value = 'temporary';
    nodes.get('dmh-reset-pixiv')!.handlers.get('click')!.forEach(fn => fn({}));
    expect(input.value).toBe('pixiv[{artist}]_{original}');
    expect(other.value).toBe('keep_{id}');
    const press = (isComposing: boolean) => nodes.get('dmh-download-editor')!.handlers.get('keydown')!
      .forEach(fn => fn({ key: 'Enter', ctrlKey: true, isComposing, preventDefault: vi.fn(), stopPropagation: vi.fn() }));
    press(true);
    expect(save).not.toHaveBeenCalled();
    press(false);
    expect(save).toHaveBeenCalledExactlyOnceWith('danbooru-masonry.downloadFilenameTemplates', expect.objectContaining({ twitter: 'keep_{id}' }));
  });

  it('inserts a placeholder at the selected range of the last focused template', async () => {
    const token = node();
    token.dataset.token = 'postid';
    vi.stubGlobal('document', { ...document, querySelectorAll: (selector: string) =>
      selector === '#dmh-template-tokens [data-token]' ? [token] : [] });
    const input = await setupDraft();
    const setRangeText = vi.fn();
    Object.assign(input, { value: 'a123b', selectionStart: 1, selectionEnd: 4, setRangeText });
    input.handlers.get('focus')!.forEach(fn => fn({}));
    token.handlers.get('click')!.forEach(fn => fn({}));
    expect(setRangeText).toHaveBeenCalledWith('{postid}', 1, 4, 'end');
    expect(input.focus).toHaveBeenCalled();
    nodes.get('dmh-download-editor')!.handlers.get('close')!.forEach(fn => fn({}));
    expect(token.disabled).toBe(true);
  });

  it('undoes a field reset with its selection and leaves typed changes to native undo', async () => {
    const input = await setupDraft();
    const setSelectionRange = vi.fn();
    Object.assign(input, { value: 'draft', selectionStart: 1, selectionEnd: 4, selectionDirection: 'backward', setSelectionRange });
    nodes.get('dmh-reset-pixiv')!.handlers.get('click')!.forEach(fn => fn({}));
    const resetValue = input.value;
    const preventDefault = vi.fn();
    const undo = () => input.handlers.get('keydown')!.forEach(fn => fn({ metaKey: true, key: 'z', preventDefault }));
    input.value += 'x';
    undo();
    expect(preventDefault).not.toHaveBeenCalled();
    input.value = resetValue;
    undo();
    expect(preventDefault).toHaveBeenCalledOnce();
    expect(input.value).toBe('draft');
    expect(setSelectionRange).toHaveBeenCalledWith(1, 4, 'backward');
  });

  it('saves fields together and keeps empty drafts out of storage', async () => {
    const save = vi.fn(); vi.stubGlobal('GM_setValue', save);
    const input = await setupDraft();
    const old = { ...renderedState().downloadFilenameTemplates };
    input.value = '  ';
    nodes.get('dmh-download-save')!.handlers.get('click')!.forEach(fn => fn({}));
    expect(save).not.toHaveBeenCalled();
    expect(renderedState().downloadFilenameTemplates).toEqual(old);
    expect(input.reportValidity).toHaveBeenCalledOnce();
    input.value = 'new_{postid}.{ext}';
    nodes.get('dmh-download-save')!.handlers.get('click')!.forEach(fn => fn({}));
    expect(save).toHaveBeenCalledExactlyOnceWith('danbooru-masonry.downloadFilenameTemplates', { ...old, pixiv: 'new_{postid}.{ext}' });
    expect(nodes.get('dmh-download-editor')!.close).toHaveBeenCalledOnce();
  });
  it('reset changes only the draft; cancel restores every saved template', async () => {
    const save = vi.fn(); vi.stubGlobal('GM_setValue', save);
    const input = await setupDraft();
    renderedState().downloadFilenameTemplates.pixiv = 'saved_{id}.{ext}';
    input.value = 'draft_{id}.{ext}';
    nodes.get('dmh-download-template-reset')!.handlers.get('click')!.forEach(fn => fn({}));
    expect(save).not.toHaveBeenCalled();
    expect(renderedState().downloadFilenameTemplates.pixiv).toBe('saved_{id}.{ext}');
    expect(input.value).toBe('pixiv[{artist}]_{original}');
    nodes.get('dmh-download-cancel')!.handlers.get('click')!.forEach(fn => fn({}));
    nodes.get('dmh-download-editor')!.handlers.get('close')!.forEach(fn => fn({}));
    expect(input.value).toBe('saved_{id}.{ext}');
    expect(save).not.toHaveBeenCalled();
  });
});

describe('blacklist draft lifecycle', () => {
  async function openDraft() {
    boot(adapter);
    await vi.waitFor(() => expect(adapter.getPosts).toHaveBeenCalledOnce());
    document.body.dataset.currentUserId = '42';
    renderedState().blacklistText = 'original_rule';
    nodes.get('dmh-blacklist-editor-open')!.handlers.get('click')!.forEach(fn => fn({}));
    return nodes.get('dmh-blacklist-rules')!;
  }
  it('discards edits on cancel without sending an account request', async () => {
    const save = vi.spyOn(userSettings, 'updateBlacklistedTags').mockResolvedValue();
    const input = await openDraft();
    input.value = 'draft_rule';
    nodes.get('dmh-blacklist-cancel')!.handlers.get('click')!.forEach(fn => fn({}));
    nodes.get('dmh-blacklist-editor')!.handlers.get('close')!.forEach(fn => fn({}));
    expect(input.value).toBe('original_rule');
    expect(save).not.toHaveBeenCalled();
  });
  it('blocks closing while saving and closes only after the account update succeeds', async () => {
    let resolve!: () => void;
    const save = vi.spyOn(userSettings, 'updateBlacklistedTags').mockImplementation(() => new Promise<void>(r => { resolve = r; }));
    const input = await openDraft();
    const dialog = nodes.get('dmh-blacklist-editor')!;
    input.value = 'draft_rule';
    nodes.get('dmh-blacklist-save')!.handlers.get('click')!.forEach(fn => fn({}));
    expect(input.readOnly).toBe(true);
    nodes.get('dmh-blacklist-cancel')!.handlers.get('click')!.forEach(fn => fn({}));
    const escape = { preventDefault: vi.fn() };
    dialog.handlers.get('cancel')!.forEach(fn => fn(escape));
    expect(escape.preventDefault).toHaveBeenCalledOnce();
    expect(dialog.close).not.toHaveBeenCalled();
    resolve();
    await vi.waitFor(() => expect(dialog.close).toHaveBeenCalledOnce());
    expect(renderedState().blacklistText).toBe('draft_rule');
    expect(input.readOnly).toBe(false);
    expect(save).toHaveBeenCalledExactlyOnceWith(adapter.origin, '42', 'draft_rule');
  });
  it('retains the failed draft and permits retry', async () => {
    vi.spyOn(userSettings, 'updateBlacklistedTags').mockRejectedValue(new Error('保存失败'));
    const input = await openDraft();
    input.value = 'draft_rule';
    nodes.get('dmh-blacklist-save')!.handlers.get('click')!.forEach(fn => fn({}));
    await vi.waitFor(() => expect(renderedState().blacklistSaving).toBe(false));
    expect(input.value).toBe('draft_rule');
    expect(renderedState().blacklistText).toBe('original_rule');
    expect(nodes.get('dmh-blacklist-editor')!.close).not.toHaveBeenCalled();
    expect(nodes.get('dmh-blacklist-cancel')!.disabled).toBe(false);
  });
  it('adds and removes rules through the structured editor without saving immediately', async () => {
    const save = vi.spyOn(userSettings, 'updateBlacklistedTags').mockResolvedValue();
    const input = await openDraft();
    const newRule = nodes.get('dmh-blacklist-new-rule')!;
    newRule.value = ' new_rule ';
    nodes.get('dmh-blacklist-composer')!.handlers.get('submit')!.forEach(
      (handler) => handler({ preventDefault: vi.fn() }),
    );
    expect(input.value).toBe('original_rule\nnew_rule');
    expect(nodes.get('dmh-blacklist-status')!.textContent).toBe('尚未保存');

    const requestRemoval = () =>
      nodes.get('dmh-blacklist-rule-list')!.handlers.get('click')!.forEach((handler) =>
        handler({
          target: { closest: () => ({ dataset: { blacklistRemove: '0' } }) },
        }),
      );
    requestRemoval();
    expect(input.value).toBe('new_rule');
    expect(nodes.get('dmh-blacklist-status')!.textContent).toBe('尚未保存');
    expect(renderedState().blacklistText).toBe('original_rule');
    expect(save).not.toHaveBeenCalled();

    nodes.get('dmh-blacklist-cancel')!.handlers.get('click')!.forEach(fn => fn({}));
    nodes.get('dmh-blacklist-editor')!.handlers.get('close')!.forEach(fn => fn({}));
    expect(input.value).toBe('original_rule');
    expect(save).not.toHaveBeenCalled();
  });

  it.each([0, 1, 2])('focuses an adjacent remove button after deleting rule %i', async (index) => {
    const input = await openDraft();
    input.value = 'first\nsecond\nthird';
    const buttons = [node(), node()];
    vi.spyOn(document, 'querySelectorAll').mockImplementation((selector) =>
      (selector === '#dmh-blacklist-rule-list button[data-blacklist-remove]'
        ? buttons : []) as unknown as NodeListOf<Element>,
    );
    nodes.get('dmh-blacklist-rule-list')!.handlers.get('click')!.forEach(handler =>
      handler({ target: { closest: () => ({ dataset: { blacklistRemove: String(index) } }) } }),
    );
    expect(input.value).toBe(['first', 'second', 'third'].filter((_, i) => i !== index).join('\n'));
    expect(buttons[Math.min(index, 1)].focus).toHaveBeenCalledOnce();
  });

  it('focuses the add input after deleting the last rule and saves only on Save', async () => {
    const save = vi.spyOn(userSettings, 'updateBlacklistedTags').mockResolvedValue();
    const input = await openDraft();
    const newRule = nodes.get('dmh-blacklist-new-rule')!;
    newRule.focus.mockClear();
    nodes.get('dmh-blacklist-rule-list')!.handlers.get('click')!.forEach(handler =>
      handler({ target: { closest: () => ({ dataset: { blacklistRemove: '0' } }) } }),
    );
    expect(input.value).toBe('');
    expect(newRule.focus).toHaveBeenCalledOnce();
    expect(save).not.toHaveBeenCalled();
    nodes.get('dmh-blacklist-save')!.handlers.get('click')!.forEach(fn => fn({}));
    await vi.waitFor(() => expect(renderedState().blacklistSaving).toBe(false));
    expect(save).toHaveBeenCalledExactlyOnceWith(adapter.origin, '42', '');
    expect(renderedState().blacklistText).toBe('');
  });

  it('ignores rule removal while saving', async () => {
    const input = await openDraft();
    renderedState().blacklistSaving = true;
    nodes.get('dmh-blacklist-rule-list')!.handlers.get('click')!.forEach(handler =>
      handler({ target: { closest: () => ({ dataset: { blacklistRemove: '0' } }) } }),
    );
    expect(input.value).toBe('original_rule');
  });

});

it('does not validate templates while typing, but validates on Save', async () => {
  const input = document.getElementById('dmh-download-template-pixiv') as unknown as ReturnType<typeof node>;
  vi.stubGlobal('document', { ...document, querySelectorAll: (selector: string) => selector === 'input[data-download-template]' ? [input] : [] });
  boot(adapter);
  await vi.waitFor(() => expect(adapter.getPosts).toHaveBeenCalledOnce());
  nodes.get('dmh-download-settings-templates')!.handlers.get('click')!.forEach(fn => fn({}));
  input.value = '  ';
  input.handlers.get('input')!.forEach(fn => fn({}));
  expect(input.setCustomValidity).toHaveBeenLastCalledWith('');
  expect(input.reportValidity).not.toHaveBeenCalled();
  nodes.get('dmh-download-save')!.handlers.get('click')!.forEach(fn => fn({}));
  expect(input.setCustomValidity).toHaveBeenLastCalledWith('模板不能为空');
  expect(input.reportValidity).toHaveBeenCalledOnce();
});
