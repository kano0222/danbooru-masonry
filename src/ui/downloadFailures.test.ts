import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { AppState } from '../core/state';
import type { Post } from '../adapters/types';
import { downloads } from '../core/downloads';
import { bindDownloadPanel, renderDownloadPanel } from './downloads';

// 下载管理弹窗的失败列表是纯内存状态；这里用最小 DOM 替身验证渲染、重试与增量更新。
class FakeElement {
  id: string;
  className = '';
  hidden = false;
  textContent = '';
  attributes = new Map<string, string>();
  handlers = new Map<string, Set<(event: any) => void>>();
  children: FakeElement[] = [];
  open = false;
  innerHTMLWrites = 0;
  private html = '';
  classList = { toggle: () => {} };

  constructor(id = '') { this.id = id; }
  get innerHTML(): string { return this.html; }
  set innerHTML(value: string) { this.html = value; this.innerHTMLWrites += 1; }
  setAttribute(name: string, value: string) { this.attributes.set(name, value); }
  getAttribute(name: string): string | null { return this.attributes.has(name) ? this.attributes.get(name)! : null; }
  hasAttribute(name: string): boolean { return this.attributes.has(name); }
  removeAttribute(name: string) { this.attributes.delete(name); }
  appendChild(child: FakeElement) { this.children.push(child); child.open = this.open; return child; }
  addEventListener(type: string, handler: (event: any) => void) {
    if (!this.handlers.has(type)) this.handlers.set(type, new Set());
    this.handlers.get(type)!.add(handler);
  }
  fire(type: string, event: any = {}) { for (const handler of this.handlers.get(type) ?? []) handler(event); }
  showModal() { this.open = true; }
  close() { this.open = false; }
  focus() {}
  querySelectorAll() { return []; }
  querySelector() { return null; }
}

const flush = () => new Promise(resolve => setTimeout(resolve, 0));

interface Harness {
  dialog: FakeElement;
  opener: FakeElement;
  failureSection: FakeElement;
  failureList: FakeElement;
  failureMore: FakeElement;
  state: AppState;
  unsub: () => void;
}

function setup(): Harness {
  const registry = new Map<string, FakeElement>();
  const make = (id: string) => { const element = new FakeElement(id); registry.set(id, element); return element; };
  const dialog = make('dmh-download-manager');
  const opener = make('dmh-download-manager-open');
  const failureSection = make('dmh-download-failures');
  const failureList = make('dmh-download-failure-list');
  const failureMore = make('dmh-download-failures-more');
  vi.stubGlobal('document', {
    getElementById: (id: string) => registry.get(id) ?? null,
    createElement: () => new FakeElement(''),
    querySelectorAll: () => [],
  });
  vi.stubGlobal('window', { addEventListener: vi.fn(), setTimeout: () => 0, confirm: () => true });
  vi.stubGlobal('CSS', { escape: (value: string) => value });
  vi.stubGlobal('BroadcastChannel', undefined);
  vi.stubGlobal('indexedDB', undefined);
  const state = {
    posts: [],
    adapter: { getPostUrl: (id: string) => `https://danbooru.donmai.us/posts/${id}` },
  } as unknown as AppState;
  const originalSubscribe = downloads.subscribe.bind(downloads);
  let unsub: (() => void) | undefined;
  vi.spyOn(downloads, 'subscribe').mockImplementation(listener => {
    unsub = originalSubscribe(listener);
    return unsub;
  });
  bindDownloadPanel(state);
  return { dialog, opener, failureSection, failureList, failureMore, state, unsub: () => unsub?.() };
}

function addFailure(id: string, overrides: Partial<{ filename: string; message: string; failedAt: number }> = {}): void {
  downloads.failures.set(id, {
    id,
    post: { id } as Post,
    filename: overrides.filename ?? `${id}.jpg`,
    message: overrides.message ?? '下载失败：网络错误。',
    failedAt: overrides.failedAt ?? 1000 + Number(id),
  });
}

let unsubscribers: Array<() => void> = [];

beforeEach(() => {
  downloads.failures.clear();
  downloads.batch.running = false;
  downloads.batch.stopping = false;
  downloads.batch.failed = 0;
});

afterEach(() => {
  for (const unsubscribe of unsubscribers) unsubscribe();
  unsubscribers = [];
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

it('renders the failure region and list containers ahead of the other sections', () => {
  const html = renderDownloadPanel();
  expect(html).toContain('id="dmh-download-failures"');
  expect(html).toContain('id="dmh-download-failure-list"');
  expect(html).toContain('aria-labelledby="dmh-download-failures-title"');
  expect(html.indexOf('id="dmh-download-failures"')).toBeLessThan(html.indexOf('id="dmh-destination-title"'));
});

it('updates the toolbar badge and accessible label while the dialog is closed', async () => {
  const harness = setup();
  unsubscribers.push(harness.unsub);
  addFailure('1');
  addFailure('2', { failedAt: 2002 });
  await flush();

  const badge = harness.opener.children.find(child => child.id === 'dmh-download-failure-badge');
  expect(badge).toBeDefined();
  expect(badge!.textContent).toBe('2');
  expect(badge!.hidden).toBe(false);
  expect(harness.opener.getAttribute('aria-label')).toBe('下载管理，2 张下载失败');
  expect(harness.opener.getAttribute('data-dmh-tooltip')).toBe('下载管理，2 张下载失败');
});

it('lists failures with a link, filename, reason and retry button, escaping user data', async () => {
  const harness = setup();
  unsubscribers.push(harness.unsub);
  addFailure('42', { filename: '<img src=x onerror=alert(1)>.png', message: '下载失败：服务器返回 HTTP 500。' });
  await flush();
  harness.opener.fire('click');

  expect(harness.failureSection.hidden).toBe(false);
  const markup = harness.failureList.innerHTML;
  expect(markup).toContain('https://danbooru.donmai.us/posts/42');
  expect(markup).toContain('>#42</a>');
  expect(markup).toContain('&lt;img src=x onerror=alert(1)&gt;.png');
  expect(markup).not.toContain('<img src=x');
  expect(markup).toMatch(/<div><span>[^<]*<\/span><small>[^<]*<\/small><\/div>/);
  expect(markup).toContain('data-dmh-retry-failed="42"');
  expect(markup).toContain('>重试</button>');
  expect(harness.failureMore.hidden).toBe(true);
});

it('calls retryFailed for the clicked failure and keeps it in the list', async () => {
  const harness = setup();
  unsubscribers.push(harness.unsub);
  addFailure('7');
  const retry = vi.spyOn(downloads, 'retryFailed').mockResolvedValue('downloaded');
  await flush();
  harness.opener.fire('click');

  const retryButton = {
    closest: (selector: string) => (selector === '[data-dmh-retry-failed]' ? retryButton : null),
    getAttribute: (name: string) => (name === 'data-dmh-retry-failed' ? '7' : null),
    hasAttribute: () => false,
  };
  harness.failureList.fire('click', { target: retryButton });
  await flush();

  expect(retry).toHaveBeenCalledWith('7');
  expect(downloads.failures.has('7')).toBe(true);
});

it('keeps retry available while a batch download is running', async () => {
  const harness = setup();
  unsubscribers.push(harness.unsub);
  addFailure('9');
  downloads.batch.running = true;
  await flush();
  harness.opener.fire('click');

  expect(harness.failureList.innerHTML).not.toContain('data-dmh-retry-failed="9" disabled');
  const retry = vi.spyOn(downloads, 'retryFailed').mockResolvedValue('downloaded');
  const retryButton = {
    closest: (selector: string) => (selector === '[data-dmh-retry-failed]' ? retryButton : null),
    getAttribute: (name: string) => (name === 'data-dmh-retry-failed' ? '9' : null),
    hasAttribute: () => false,
  };
  harness.failureList.fire('click', { target: retryButton });
  await flush();
  expect(retry).toHaveBeenCalledWith('9');
  downloads.batch.running = false;
});

it('disables retry for a failure that is currently being downloaded', async () => {
  const harness = setup();
  unsubscribers.push(harness.unsub);
  addFailure('8');
  vi.spyOn(downloads, 'isDownloading').mockReturnValue(true);
  await flush();
  harness.opener.fire('click');

  expect(harness.failureList.innerHTML).toContain('data-dmh-retry-failed="8" disabled');
});

it('shows a limited page of failures and expands with the show-more button', async () => {
  const harness = setup();
  unsubscribers.push(harness.unsub);
  for (let index = 0; index < 25; index += 1) addFailure(String(index));
  await flush();
  harness.opener.fire('click');

  const countItems = (markup: string) => (markup.match(/<li>/g) ?? []).length;
  expect(countItems(harness.failureList.innerHTML)).toBe(20);
  expect(harness.failureMore.hidden).toBe(false);

  harness.failureMore.fire('click');
  expect(countItems(harness.failureList.innerHTML)).toBe(25);
  expect(harness.failureMore.hidden).toBe(true);
});

it('keeps the failure list on reopen and does not rebuild it when nothing changed', async () => {
  const harness = setup();
  unsubscribers.push(harness.unsub);
  addFailure('3');
  addFailure('4');
  await flush();
  harness.opener.fire('click');
  const firstMarkup = harness.failureList.innerHTML;
  const writesAfterOpen = harness.failureList.innerHTMLWrites;

  harness.opener.fire('click');
  expect(harness.failureList.innerHTML).toBe(firstMarkup);
  expect(harness.failureList.innerHTMLWrites).toBe(writesAfterOpen);

  harness.dialog.close();
  harness.opener.fire('click');
  expect(harness.failureList.innerHTML).toContain('>#3</a>');
  expect(harness.failureList.innerHTML).toContain('>#4</a>');
});
