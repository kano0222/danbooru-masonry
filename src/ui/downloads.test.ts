import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Post } from '../adapters/types';
import type { AppState } from '../core/state';
import { downloads } from '../core/downloads';
import { setLanguage } from './i18n';
import { bindDownloadPanel } from './downloads';

function makePost(id: string): Post {
  return {
    id,
    fileUrl: `https://example.test/${id}.jpg`,
    source: '',
    tags: [],
    tagGroups: { artist: [], copyright: [], character: [], general: [], meta: [] },
  } as unknown as Post;
}

function makeElement(id: string) {
  const element = Object.assign(new EventTarget(), {
    id,
    hidden: false,
    disabled: false,
    open: false,
    value: '',
    textContent: '',
    innerHTML: '',
    dataset: {} as Record<string, string>,
    classList: { toggle: vi.fn(), add: vi.fn(), remove: vi.fn(), contains: vi.fn(() => false) },
    style: { setProperty: vi.fn(), removeProperty: vi.fn() },
    setAttribute: vi.fn(),
    removeAttribute: vi.fn(),
    getAttribute: vi.fn(() => null),
    querySelector: vi.fn(() => null),
    querySelectorAll: vi.fn(() => []),
    appendChild: vi.fn(),
    replaceChildren: vi.fn(),
    matches: vi.fn(() => false),
    contains: vi.fn((node: unknown) => node === element),
    focus: vi.fn(),
    showModal: vi.fn(() => { element.open = true; }),
    close: vi.fn(() => { element.open = false; }),
  });
  return element;
}

function setup(posts = [makePost('1'), makePost('2'), makePost('3')]) {
  const ids = [
    'dmh-download-manager',
    'dmh-download-manager-open',
    'dmh-download-manager-close',
    'dmh-download-summary',
    'dmh-download-active-count',
    'dmh-download-selection-count',
    'dmh-download-loaded-count',
    'dmh-batch-selected',
    'dmh-batch-loaded',
    'dmh-batch-stop',
    'dmh-batch-status',
    'dmh-batch-progress',
    'dmh-download-directory',
    'dmh-download-error',
    'dmh-selection-bar',
    'dmh-selection-toggle',
    'dmh-selection-count',
    'dmh-selection-label',
    'dmh-selection-clear',
    'dmh-selection-download',
    'dmh-selection-all',
    'dmh-selection-invert',
    'dmh-selection-exit',
    'dmh-batch-confirm',
    'dmh-confirm-start',
  ];
  const elements = new Map(ids.map(id => [id, makeElement(id)]));
  const get = (id: string) => elements.get(id)!;
  const bar = get('dmh-selection-bar');
  const submit = get('dmh-selection-download');
  bar.contains = vi.fn((node: unknown) => node === bar || node === submit);
  const opener = get('dmh-download-manager-open');
  opener.focus = vi.fn(() => { doc.activeElement = opener; });
  submit.focus = vi.fn(() => { doc.activeElement = submit; });

  const doc = Object.assign(new EventTarget(), {
    activeElement: null as unknown,
    getElementById: (id: string) => elements.get(id) ?? null,
    querySelector: vi.fn(() => null),
    querySelectorAll: vi.fn(() => []),
    createElement: (tag: string) => makeElement(tag),
  });
  vi.stubGlobal('document', doc);
  vi.stubGlobal('window', new EventTarget());
  const frames: FrameRequestCallback[] = [];
  vi.stubGlobal('requestAnimationFrame', (callback: FrameRequestCallback) => frames.push(callback));
  const flushFrame = () => frames.splice(0).forEach(callback => callback(0));
  vi.spyOn(downloads, 'ready').mockResolvedValue();
  if (!vi.isMockFunction(downloads.subscribe)) vi.spyOn(downloads, 'subscribe').mockReturnValue(() => {});

  const state = {
    adapter: { getPostUrl: (id: string) => `https://example.test/posts/${id}` },
    posts,
    requestToken: 1,
    downloadFilenameTemplates: {
      danbooru: '{id}',
      pixiv: '{id}',
      fanbox: '{id}',
      fantia: '{id}',
      patreon: '{id}',
      weibo: '{id}',
      twitter: '{id}',
      bilibili: '{id}',
    },
  } as unknown as AppState;

  bindDownloadPanel(state);
  return { state, doc, get, opener, bar, submit, flushFrame };
}

const initialBatch = { ...downloads.batch };

afterEach(() => {
  Object.assign(downloads.batch, initialBatch);
  downloads.directoryName = '';
  setLanguage('zh-CN');
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('download manager queued counts and refresh', () => {
  it('combines active and queued selections and translates the main action', () => {
    const { get, state, opener } = setup();
    vi.spyOn(downloads, 'ready').mockResolvedValue();
    vi.spyOn(downloads, 'has').mockReturnValue(false);
    vi.spyOn(downloads, 'isDownloading').mockImplementation(id => id === '1');
    vi.spyOn(downloads, 'isQueued').mockImplementation(id => id === '2');

    state.downloadSelection!.selectAll();
    opener.dispatchEvent(new Event('click'));

    expect(state.downloadSelection!.scope.pending).toBe(1);
    expect(state.downloadSelection!.scope.running + state.downloadSelection!.scope.queued).toBe(2);
    setLanguage('en');
    get('dmh-selection-label').dataset.i18n = '';
    state.downloadSelection!.selectAll();
    expect(get('dmh-selection-label').textContent).toBe('Download');
  });

  it('refreshes the selection scope on batch enqueue, dequeue, removal, and stop/finish', () => {
    vi.stubGlobal('CSS', { escape: (id: string) => id });
    let listener!: Parameters<typeof downloads.subscribe>[0];
    vi.spyOn(downloads, 'ready').mockResolvedValue();
    vi.spyOn(downloads, 'subscribe').mockImplementation((cb) => {
      listener = cb as typeof listener;
      return () => {};
    });
    const { state: s2, opener: op2, flushFrame } = setup();
    const isDownloading = vi.spyOn(downloads, 'isDownloading').mockReturnValue(false);
    const isQueued = vi.spyOn(downloads, 'isQueued').mockReturnValue(false);

    s2.downloadSelection!.selectAll();
    op2.dispatchEvent(new Event('click'));
    expect(s2.downloadSelection!.scope.pending).toBe(3);

    // Enqueue 1 (active) + 2, 3 (queued)
    isDownloading.mockImplementation(id => id === '1');
    isQueued.mockImplementation(id => id === '2' || id === '3');
    listener({ queue: true });
    flushFrame();
    expect(s2.downloadSelection!.scope.pending).toBe(0);

    // Remove queued item '3'
    isQueued.mockImplementation(id => id === '2');
    listener({ postId: '3', queue: true });
    flushFrame();
    expect(s2.downloadSelection!.scope.pending).toBe(1);

    // Stop / finish
    isDownloading.mockReturnValue(false);
    isQueued.mockReturnValue(false);
    listener({ queue: true });
    flushFrame();
    expect(s2.downloadSelection!.scope.pending).toBe(3);
  });

  it('refreshes card download buttons when queue membership changes', () => {
    vi.stubGlobal('CSS', { escape: (id: string) => id });
    let listener!: Parameters<typeof downloads.subscribe>[0];
    vi.spyOn(downloads, 'ready').mockResolvedValue();
    vi.spyOn(downloads, 'subscribe').mockImplementation((cb) => {
      listener = cb as typeof listener;
      return () => {};
    });
    const { doc } = setup();
    const card = makeElement('card');
    card.dataset.downloadPostId = '2';
    (doc.querySelectorAll as any).mockImplementation((selector: string) =>
      selector === '[data-download-post-id]' || selector === '[data-download-post-id="2"]' ? [card] : []);
    vi.spyOn(downloads, 'isDownloading').mockReturnValue(false);
    vi.spyOn(downloads, 'isQueued').mockImplementation(id => id === '2');

    listener({ queue: true });
    expect(card.dataset.downloadIconState).toBe('loading');
    expect(card.dataset.downloadPhase).toBe('preparing');
    expect(card.classList.toggle).toHaveBeenCalledWith('dmh-download-loading', true);
    vi.spyOn(downloads, 'isQueued').mockReturnValue(false);
    listener({ postId: '2', queue: true });
    expect(card.dataset.downloadIconState).toBe('idle');
  });
});

describe('floating download submission focus', () => {
  it('moves focus to manager opener with preventScroll when queued from the floating bar even after submit disables', async () => {
    const { state, doc, opener, submit } = setup();
    vi.spyOn(downloads, 'ready').mockImplementation(async () => {
      // Simulate browser blurring submit when submit.disabled becomes true.
      if (submit.disabled) doc.activeElement = null;
    });
    vi.spyOn(downloads, 'downloadBatch').mockImplementation(() => {
      downloads.batch.running = true;
      return Promise.resolve();
    });

    state.downloadSelection!.selectAll();
    doc.activeElement = submit;
    submit.dispatchEvent(new Event('click'));

    await vi.waitFor(() => expect(opener.focus).toHaveBeenCalledWith({ preventScroll: true }));
    expect(doc.activeElement).toBe(opener);
  });

  it('does not steal focus when queued from outside the floating bar or when user moves focus', async () => {
    const { state, doc, opener, submit } = setup();
    const elsewhere = makeElement('elsewhere');
    vi.spyOn(downloads, 'ready').mockImplementation(async () => {
      doc.activeElement = elsewhere;
    });
    vi.spyOn(downloads, 'downloadBatch').mockImplementation(() => {
      downloads.batch.running = true;
      return Promise.resolve();
    });

    state.downloadSelection!.selectAll();
    doc.activeElement = submit;
    submit.dispatchEvent(new Event('click'));

    await vi.waitFor(() => expect(downloads.downloadBatch).toHaveBeenCalledOnce());
    expect(opener.focus).not.toHaveBeenCalled();
    expect(doc.activeElement).toBe(elsewhere);
  });

  it('restores focus to submit on directory auth cancel or failure without stealing moved focus', async () => {
    const { state, doc, submit } = setup();
    downloads.directoryName = 'my-folder';
    vi.spyOn(downloads, 'ready').mockResolvedValue();
    const prepare = vi.spyOn(downloads, 'prepareDirectory').mockImplementation(async () => {
      if (submit.disabled) doc.activeElement = null;
      throw Object.assign(new Error('canceled'), { name: 'AbortError' });
    });

    state.downloadSelection!.selectAll();
    doc.activeElement = submit;
    submit.dispatchEvent(new Event('click'));

    await vi.waitFor(() => expect(submit.focus).toHaveBeenCalled());
    expect(doc.activeElement).toBe(submit);

    // If user moved focus away before auth failed, do not steal it back.
    const elsewhere = makeElement('elsewhere');
    submit.focus.mockClear();
    prepare.mockImplementationOnce(async () => {
      doc.activeElement = elsewhere;
      throw new Error('permission denied');
    });
    doc.activeElement = submit;
    submit.dispatchEvent(new Event('click'));

    await vi.waitFor(() => expect(prepare).toHaveBeenCalledTimes(2));
    expect(submit.focus).not.toHaveBeenCalled();
    expect(doc.activeElement).toBe(elsewhere);
  });
});
