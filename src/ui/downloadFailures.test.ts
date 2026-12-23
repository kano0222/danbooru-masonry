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
  dataset: Record<string, string> = {};
  tabIndex = -1;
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
  querySelectorAll(_selector = ''): FakeElement[] { void _selector; return []; }
  querySelector() { return null; }
}

const flush = () => new Promise(resolve => setTimeout(resolve, 0));

interface Harness {
  dialog: FakeElement;
  opener: FakeElement;
  failureSection: FakeElement;
  failureList: FakeElement;
  failureMore: FakeElement;
  tabs: FakeElement[];
  panes: FakeElement[];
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
  const tabs = ['manager', 'history', 'ugoira'].map(name => {
    const tab = make(`dmh-download-tab-${name}`);
    tab.dataset.downloadTab = name;
    return tab;
  });
  const panes = ['manager', 'history', 'ugoira'].map(name => {
    const pane = make(`dmh-download-pane-${name}`);
    pane.dataset.downloadPane = name;
    pane.hidden = name !== 'manager';
    return pane;
  });
  dialog.querySelectorAll = (selector: string) => {
    if (selector === '[role="tab"]') return tabs;
    if (selector === '[role="tabpanel"]') return panes;
    return [];
  };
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
  return {
    dialog,
    opener,
    failureSection,
    failureList,
    failureMore,
    tabs,
    panes,
    state,
    unsub: () => unsub?.(),
  };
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

it('splits download manager, history and ugoira settings into tab panels', () => {
  const html = renderDownloadPanel();
  expect(html).toMatch(/^<dialog class="dmh-settings-editor dmh-download-manager" id="dmh-download-manager"/);
  expect(html).toContain('class="dmh-settings-header"');
  expect(html).toContain('class="dmh-settings-close"');
  expect(html).toContain('class="dmh-download-tab"');
  expect(html).toContain('role="tablist"');
  expect(html).toContain('aria-label="下载管理功能"');
  for (const name of ['manager', 'history', 'ugoira']) {
    expect(html).toContain(`id="dmh-download-tab-${name}"`);
    expect(html).toContain(`aria-controls="dmh-download-pane-${name}"`);
    expect(html).toContain(`id="dmh-download-pane-${name}"`);
    expect(html).toContain(`aria-labelledby="dmh-download-tab-${name}"`);
  }
  const managerStart = html.indexOf('id="dmh-download-pane-manager"');
  const historyStart = html.indexOf('id="dmh-download-pane-history"');
  const ugoiraStart = html.indexOf('id="dmh-download-pane-ugoira"');
  expect(managerStart).toBeGreaterThan(0);
  expect(historyStart).toBeGreaterThan(managerStart);
  expect(ugoiraStart).toBeGreaterThan(historyStart);
  expect(html).toContain('class="dmh-settings-group"');
  expect(html).toContain('id="dmh-download-failures"');
  expect(html).toContain('id="dmh-download-failure-list"');
  expect(html).toContain('aria-labelledby="dmh-download-failures-title"');
  expect(html).toMatch(/id="dmh-download-pane-manager"[^>]*>[\s\S]*id="dmh-destination-title"[\s\S]*id="dmh-batch-title"[\s\S]*id="dmh-download-failures"[\s\S]*<\/section>\s*<section class="dmh-download-pane" id="dmh-download-pane-history"/);
  expect(html).toMatch(/id="dmh-download-pane-history"[^>]*>[\s\S]*id="dmh-export-downloads"[\s\S]*id="dmh-download-history-search"[\s\S]*<\/section>\s*<section class="dmh-download-pane" id="dmh-download-pane-ugoira"/);
  expect(html).toContain('id="dmh-choose-directory"');
  expect(html).toContain('id="dmh-batch-selected"');
  expect(html).toContain('id="dmh-clear-downloads"');
  expect(html).toMatch(/class="dmh-download-pane" id="dmh-download-pane-history"[^>]*hidden/);
  expect(html).toMatch(/class="dmh-download-pane" id="dmh-download-pane-ugoira"[^>]*hidden/);
  expect(html).toContain('class="dmh-settings-editor-content dmh-download-content"');
});

it('switches tab panels by click and keyboard while updating selected state and focus', () => {
  const harness = setup();
  unsubscribers.push(harness.unsub);
  const focus = harness.tabs.map(tab => {
    const fn = vi.fn();
    tab.focus = fn;
    return fn;
  });
  expect(harness.tabs.map(tab => tab.getAttribute('aria-selected'))).toEqual(['true', 'false', 'false']);
  expect(harness.tabs.map(tab => tab.tabIndex)).toEqual([0, -1, -1]);
  expect(harness.panes.map(pane => pane.hidden)).toEqual([false, true, true]);

  harness.tabs[1].fire('click');
  expect(harness.tabs.map(tab => tab.getAttribute('aria-selected'))).toEqual(['false', 'true', 'false']);
  expect(harness.tabs.map(tab => tab.tabIndex)).toEqual([-1, 0, -1]);
  expect(harness.panes.map(pane => pane.hidden)).toEqual([true, false, true]);

  const preventDefault = vi.fn();
  const press = (index: number, key: string) =>
    harness.tabs[index].fire('keydown', { key, preventDefault });
  harness.tabs[1].fire('keydown', { key: 'ArrowRight', preventDefault });
  expect(preventDefault).toHaveBeenCalledOnce();
  expect(harness.tabs[2].getAttribute('aria-selected')).toBe('true');
  expect(focus[2]).toHaveBeenCalledOnce();
  expect(harness.panes.map(pane => pane.hidden)).toEqual([true, true, false]);

  press(2, 'Home');
  expect(harness.tabs[0].getAttribute('aria-selected')).toBe('true');
  expect(focus[0]).toHaveBeenCalledOnce();
  press(0, 'ArrowLeft');
  expect(harness.tabs[2].getAttribute('aria-selected')).toBe('true');
  expect(focus[2]).toHaveBeenCalledTimes(2);
  press(2, 'End');
  expect(harness.tabs[2].focus).toHaveBeenCalledTimes(3);
  press(2, 'ArrowRight');
  expect(harness.tabs[0].getAttribute('aria-selected')).toBe('true');
  expect(harness.tabs[0].focus).toHaveBeenCalledTimes(2);
  expect(harness.panes.map(pane => pane.hidden)).toEqual([false, true, true]);
  expect(preventDefault).toHaveBeenCalledTimes(5);
});

it('renders action buttons using the existing settings button styles', () => {
  const html = renderDownloadPanel();
  expect(html).toContain('class="dmh-blacklist-save" id="dmh-choose-directory"');
  expect(html).toContain('class="dmh-template-reset" id="dmh-browser-directory"');
  expect(html).toContain('class="dmh-template-reset" id="dmh-export-downloads"');
  expect(html).toContain('class="dmh-template-reset dmh-download-danger" id="dmh-clear-downloads"');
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
