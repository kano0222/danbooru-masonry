import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { BooruAdapter, Post } from '../adapters/types';
import { ApiError } from '../utils/fetch';
import { normalizePost } from './normalizePost';
import { createState, type AppState } from './state';
import {
  closeViewer,
  getActiveViewerPost,
  openPostInViewer,
  showAdjacentViewerPost,
} from './viewer';

const origin = 'https://danbooru.donmai.us';

class FakeElement {
  hidden = false;
  disabled = false;
  scrollTop = 0;
  textContent = '';
  dataset: Record<string, string> = {};
  attributes = new Map<string, string>();
  children: FakeElement[] = [];
  style: Record<string, string> = {};
  src = '';
  poster = '';
  draggable = true;
  onload: (() => void) | null = null;
  onerror: (() => void) | null = null;
  private html = '';
  readonly classes = new Set<string>();
  readonly classList = {
    add: (name: string) => this.classes.add(name),
    remove: (name: string) => this.classes.delete(name),
    contains: (name: string) => this.classes.has(name),
    toggle: (name: string, force?: boolean) => {
      const next = force === undefined ? !this.classes.has(name) : force;
      if (next) this.classes.add(name);
      else this.classes.delete(name);
      return next;
    },
  };

  constructor(readonly id = '') {}

  get innerHTML(): string { return this.html; }
  set innerHTML(value: string) {
    this.html = value;
    this.children = [];
  }

  setAttribute(name: string, value: string): void { this.attributes.set(name, value); }
  getAttribute(name: string): string | null { return this.attributes.get(name) ?? null; }
  removeAttribute(name: string): void { this.attributes.delete(name); }
  hasAttribute(name: string): boolean { return this.attributes.has(name); }
  appendChild(child: FakeElement): FakeElement { this.children.push(child); return child; }
  remove(): void {}
  focus(): void {}
  pause(): void {}
  load(): void {}
  play(): Promise<void> { return Promise.resolve(); }
  addEventListener(): void {}
  removeEventListener(): void {}
}

class FakeImage extends FakeElement {
  complete = false;
  naturalWidth = 100;
}

let nodes: Map<string, FakeElement>;
let state: AppState;
let adapter: { getPost: ReturnType<typeof vi.fn>; [key: string]: unknown };

beforeEach(() => {
  nodes = new Map();
  for (const id of [
    'dmh-viewer', 'dmh-viewer-img', 'dmh-viewer-video', 'dmh-viewer-loading',
    'dmh-viewer-info', 'dmh-viewer-progress', 'dmh-viewer-error', 'dmh-viewer-tags',
    'dmh-viewer-tags-list', 'dmh-viewer-tags-panel', 'dmh-viewer-tags-toggle',
    'dmh-favorite', 'dmh-open-source', 'dmh-zoom-toggle', 'dmh-download', 'dmh-snackbar',
  ]) nodes.set(id, new FakeElement(id));
  const html = new FakeElement('html');
  vi.stubGlobal('location', { search: '' });
  vi.stubGlobal('GM_getValue', (_key: string, fallback: unknown) => fallback);
  vi.stubGlobal('GM_setValue', vi.fn());
  vi.stubGlobal('Image', FakeImage);
  vi.stubGlobal('window', {
    clearTimeout: vi.fn(),
    setTimeout: vi.fn(() => 1),
    requestAnimationFrame: vi.fn((callback: FrameRequestCallback) => {
      callback(0);
      return 1;
    }),
  });
  vi.stubGlobal('document', {
    documentElement: html,
    getElementById: (id: string) => nodes.get(id) ?? null,
    createElement: () => new FakeElement(),
  });
  adapter = {
    origin,
    getPost: vi.fn(),
    getPostUrl: (id: string) => `${origin}/posts/${id}`,
    getPostsPageUrl: (tags = '', page = 1) =>
      `${origin}/posts?tags=${encodeURIComponent(tags)}&page=${page}`,
    createFavorite: vi.fn(async () => {}),
    deleteFavorite: vi.fn(async () => {}),
  };
  state = createState(adapter as unknown as BooruAdapter);
  state.viewerPreloadCount = 0;
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

function post(id: string): Post {
  return normalizePost(
    { id, file_url: `https://cdn.donmai.us/original/${id}.jpg`, tag_string_general: 'cat' },
    origin,
  );
}

function snackbarText(): string {
  const snackbar = nodes.get('dmh-snackbar')!;
  return snackbar.children.map((child) => child.textContent).join('');
}

describe('opening download history posts in the viewer', () => {
  it('does not reopen the viewer when the next page arrives after closing', async () => {
    state.posts = [post('1')];
    await openPostInViewer(state, '1');
    state.loadMore = vi.fn(async () => { state.posts.push(post('2')); });
    const pending = showAdjacentViewerPost(state, 1);
    closeViewer(state);
    await pending;
    expect(state.loadMore).toHaveBeenCalledOnce();
    expect(state.viewerIndex).toBe(0);
  });

  it('keeps loaded history previews outside masonry navigation', async () => {
    state.posts = [post('1'), post('2')];
    const shown = vi.fn();
    state.onViewerShown = shown;
    const ready = vi.fn(() => { state.downloadPreview = { restore: vi.fn() }; });
    await openPostInViewer(state, '1', { ready, current: () => true, message: vi.fn() });
    expect(ready).toHaveBeenCalledWith(state.posts[0]);
    expect(adapter.getPost).not.toHaveBeenCalled();
    expect(shown).toHaveBeenCalledWith('1');
    await showAdjacentViewerPost(state, 1);
    expect(getActiveViewerPost(state)?.id).toBe('1');
    closeViewer(state);
    expect(state.downloadPreview).toBeUndefined();
  });

  it('ignores a response after the user left the history panel', async () => {
    vi.mocked(adapter.getPost).mockResolvedValue(post('9'));
    const ready = vi.fn();
    let current = true;
    const result = openPostInViewer(state, '9', { current: () => current, message: vi.fn(), ready });
    current = false;
    await expect(result).resolves.toBe(false);
    expect(ready).not.toHaveBeenCalled();
    expect(state.viewerPost).toBeNull();
  });

  it('shows a loaded post at its existing masonry index without fetching', async () => {
    state.posts = [post('1'), post('2')];
    const shown = vi.fn();
    state.onViewerShown = shown;

    await expect(openPostInViewer(state, '2')).resolves.toBe(true);

    expect(adapter.getPost).not.toHaveBeenCalled();
    expect(state.viewerIndex).toBe(1);
    expect(state.viewerPost).toBeNull();
    expect(shown).toHaveBeenCalledWith('2');
    expect(nodes.get('dmh-viewer')!.classes.has('dmh-open')).toBe(true);
  });

  it('fetches an unloaded post and shows it without changing the masonry list', async () => {
    const current = post('1');
    const fetched = post('9');
    state.posts = [current];
    state.viewerIndex = 0;
    vi.mocked(adapter.getPost).mockResolvedValue(fetched);
    const shown = vi.fn();
    state.onViewerShown = shown;

    await expect(openPostInViewer(state, '9')).resolves.toBe(true);

    expect(adapter.getPost).toHaveBeenCalledWith('9');
    expect(state.posts).toEqual([current]);
    expect(state.viewerIndex).toBe(-1);
    expect(state.viewerPost).toBe(fetched);
    expect(getActiveViewerPost(state)).toBe(fetched);
    expect(shown).not.toHaveBeenCalled();
    expect(nodes.get('dmh-viewer-info')!.innerHTML).toContain('#9');
    expect(nodes.get('dmh-viewer-img')!.src).toContain('/9.jpg');

    await showAdjacentViewerPost(state, 1);
    expect(state.viewerPost).toBe(fetched);
    closeViewer(state);
    expect(state.viewerPost).toBeNull();
  });

  it('reports a missing or unavailable post without opening the viewer', async () => {
    state.posts = [post('1')];
    vi.mocked(adapter.getPost).mockResolvedValue(null);

    await expect(openPostInViewer(state, '404')).resolves.toBe(false);

    expect(state.viewerPost).toBeNull();
    expect(state.viewerIndex).toBe(-1);
    expect(nodes.get('dmh-viewer')!.classes.has('dmh-open')).toBe(false);
    expect(snackbarText()).toContain('未找到该图片');
  });

  it('surfaces request errors and ignores a stale fetch after another post opens', async () => {
    state.posts = [post('1')];
    vi.mocked(adapter.getPost).mockRejectedValueOnce(
      new ApiError(404, '', '', 'posts/9.json'),
    );
    await expect(openPostInViewer(state, '9')).resolves.toBe(false);
    expect(snackbarText()).toContain('HTTP 404');

    let resolveFetch!: (value: Post | null) => void;
    vi.mocked(adapter.getPost).mockReturnValueOnce(
      new Promise<Post | null>((resolve) => { resolveFetch = resolve; }),
    );
    const pending = openPostInViewer(state, '10');
    await Promise.resolve();
    await expect(openPostInViewer(state, '1')).resolves.toBe(true);
    resolveFetch(post('10'));
    await expect(pending).resolves.toBe(false);
    expect(state.viewerIndex).toBe(0);
    expect(state.viewerPost).toBeNull();
  });
});
