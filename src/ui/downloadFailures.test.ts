import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { AppState } from '../core/state';
import type { Post } from '../adapters/types';
import { downloads } from '../core/downloads';
import { openPostInViewer } from '../core/viewer';
import { bindDownloadPanel, renderDownloadPanel } from './downloads';

vi.mock('../core/viewer', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../core/viewer')>()),
  openPostInViewer: vi.fn(async () => true),
}));

// 下载管理弹窗的失败列表是纯内存状态；这里用最小 DOM 替身验证渲染、重试与增量更新。
class FakeElement {
  id: string;
  className = '';
  hidden = false;
  disabled = false;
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
  historyList: FakeElement;
  historyMessage: FakeElement;
  recover: FakeElement;
  batchStatus: FakeElement;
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
  const historyList = make('dmh-download-history');
  const historyMessage = make('dmh-history-message');
  const recover = make('dmh-recover-downloads');
  const batchStatus = make('dmh-batch-status');
  for (const id of ['dmh-import-downloads', 'dmh-clear-downloads']) make(id);
  for (const id of ['dmh-edit-directory', 'dmh-directory-summary', 'dmh-download-directory', 'dmh-choose-directory',
    'dmh-browser-directory', 'dmh-directory-hint', 'dmh-directory-status', 'dmh-directory-warning', 'dmh-grant-directory']) make(id);
  const tabs = ['manager', 'history', 'settings'].map(name => {
    const tab = make(`dmh-download-tab-${name}`);
    tab.dataset.downloadTab = name;
    return tab;
  });
  const panes = ['manager', 'history', 'settings'].map(name => {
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
    historyList,
    historyMessage,
    recover,
    batchStatus,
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
  downloads.records = [];
  downloads.batch.running = false;
  downloads.batch.stopping = false;
  downloads.batch.failed = 0;
  downloads.batch.ignored = 0;
  downloads.batch.canceled = 0;
  vi.mocked(openPostInViewer).mockClear();
  vi.mocked(openPostInViewer).mockResolvedValue(true);
});

afterEach(() => {
  for (const unsubscribe of unsubscribers) unsubscribe();
  unsubscribers = [];
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

it('splits download manager, history and download settings into tab panels', () => {
  const html = renderDownloadPanel();
  expect(html).toMatch(/^<dialog class="dmh-settings-editor dmh-download-manager" id="dmh-download-manager"/);
  expect(html).toContain('class="dmh-settings-header"');
  expect(html).toContain('class="dmh-settings-close"');
  expect(html).toContain('class="dmh-download-tab"');
  expect(html).toContain('role="tablist"');
  expect(html).toContain('aria-label="下载管理功能"');
  for (const name of ['manager', 'history', 'settings']) {
    expect(html).toContain(`id="dmh-download-tab-${name}"`);
    expect(html).toContain(`aria-controls="dmh-download-pane-${name}"`);
    expect(html).toContain(`id="dmh-download-pane-${name}"`);
    expect(html).toContain(`aria-labelledby="dmh-download-tab-${name}"`);
  }
  const managerStart = html.indexOf('id="dmh-download-pane-manager"');
  const historyStart = html.indexOf('id="dmh-download-pane-history"');
  const settingsStart = html.indexOf('id="dmh-download-pane-settings"');
  expect(managerStart).toBeGreaterThan(0);
  expect(historyStart).toBeGreaterThan(managerStart);
  expect(settingsStart).toBeGreaterThan(historyStart);
  expect(html).toContain('class="dmh-settings-group"');
  expect(html).toContain('id="dmh-download-failures"');
  expect(html).toContain('id="dmh-download-failure-list"');
  expect(html).toContain('aria-labelledby="dmh-download-failures-title"');
  expect(html).toMatch(/id="dmh-download-pane-manager"[^>]*>[\s\S]*id="dmh-directory-summary"[\s\S]*id="dmh-empty-tasks"[\s\S]*id="dmh-download-failures"[\s\S]*<\/section>\s*<section class="dmh-download-pane" id="dmh-download-pane-history"/);
  expect(html).toMatch(/id="dmh-download-pane-history"[^>]*>[\s\S]*id="dmh-download-history-search"[\s\S]*id="dmh-export-downloads"[\s\S]*<\/section>\s*<section class="dmh-download-pane" id="dmh-download-pane-settings"/);
  const manager = html.slice(managerStart, historyStart);
  const settings = html.slice(settingsStart);
  expect(manager).toContain('id="dmh-edit-directory"');
  expect(manager).not.toContain('id="dmh-choose-directory"');
  expect(settings).toContain('id="dmh-choose-directory"');
  expect(settings).toContain('id="dmh-browser-directory"');
  expect(settings.indexOf('id="dmh-download-ugoira"')).toBeGreaterThan(settings.indexOf('id="dmh-choose-directory"'));
  expect(html).not.toContain('id="dmh-batch-selected"');
  expect(html).toContain('id="dmh-clear-downloads"');
  expect(html).toMatch(/class="dmh-download-pane" id="dmh-download-pane-history"[^>]*hidden/);
  expect(html).toMatch(/class="dmh-download-pane" id="dmh-download-pane-settings"[^>]*hidden/);
  expect(html).toContain('class="dmh-settings-editor-content dmh-download-content"');
});

it('opens download settings from the task summary without launching the directory picker', async () => {
  const harness = setup();
  unsubscribers.push(harness.unsub);
  await flush();
  const focus = vi.spyOn(harness.tabs[2], 'focus');
  const choose = vi.spyOn(downloads, 'chooseDirectory').mockResolvedValue();
  harness.opener.fire('click');
  const fire = (id: string) => (document.getElementById(id) as unknown as FakeElement).fire('click');
  fire('dmh-edit-directory');
  expect(harness.panes.map(pane => pane.hidden)).toEqual([true, true, false]);
  expect(focus).toHaveBeenCalledOnce();
  expect(choose).not.toHaveBeenCalled();
});

it('keeps the browser fallback available when the picker is unsupported', async () => {
  vi.spyOn(downloads, 'canChooseDirectory', 'get').mockReturnValue(false);
  const harness = setup();
  unsubscribers.push(harness.unsub);
  await flush();
  const original = downloads.directoryName;
  try {
    downloads.directoryName = 'old';
    harness.opener.fire('click');
    harness.tabs[2].fire('click');
    expect((document.getElementById('dmh-choose-directory') as HTMLButtonElement).disabled).toBe(true);
    expect((document.getElementById('dmh-browser-directory') as HTMLButtonElement).disabled).toBe(false);
    expect(document.getElementById('dmh-directory-hint')?.textContent).toContain('不支持');
    await flush();
  } finally {
    downloads.directoryName = original;
  }
});

it('queries permissions once across task and settings tabs and ignores stale permission results', async () => {
  const harness = setup();
  unsubscribers.push(harness.unsub);
  await flush();
  let finish!: (result: 'denied') => void;
  const check = vi.spyOn(downloads, 'directoryPermission')
    .mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }))
    .mockResolvedValue('granted');
  const original = downloads.directoryName;
  try {
    downloads.directoryName = 'old';
    harness.opener.fire('click');
    expect(check).toHaveBeenCalledOnce();
    harness.tabs[2].fire('click');
    harness.state.onDownloadPostsChanged?.();
    expect(check).toHaveBeenCalledOnce();
    downloads.directoryName = 'new';
    harness.state.onDownloadPostsChanged?.();
    await flush();
    finish('denied');
    await flush();
    expect(check).toHaveBeenCalledTimes(2);
    expect(document.getElementById('dmh-directory-status')?.textContent).toContain('已获得');
  } finally {
    downloads.directoryName = original;
  }
});

it('mirrors the destination and locks directory controls throughout a batch', async () => {
  vi.stubGlobal('showDirectoryPicker', vi.fn());
  const harness = setup();
  unsubscribers.push(harness.unsub);
  await flush();
  const original = downloads.directoryName;
  try {
    downloads.directoryName = 'Folder <1>';
    downloads.batch.running = true;
    harness.opener.fire('click');
    for (const id of ['dmh-directory-summary', 'dmh-download-directory']) {
      expect(document.getElementById(id)?.textContent).toBe('Folder <1>');
      expect(document.getElementById(id)?.dataset.i18n).toBeUndefined();
    }
    for (const id of ['dmh-choose-directory', 'dmh-browser-directory']) {
      expect((document.getElementById(id) as HTMLButtonElement).disabled).toBe(true);
    }
    downloads.directoryName = '';
    downloads.batch.running = false;
    harness.state.onDownloadPostsChanged?.();
    expect(document.getElementById('dmh-directory-summary')?.textContent).toBe('浏览器默认下载目录');
    expect(document.getElementById('dmh-download-directory')?.dataset.i18n).toBe('浏览器默认下载目录');
    expect((document.getElementById('dmh-choose-directory') as HTMLButtonElement).disabled).toBe(false);
  } finally {
    downloads.directoryName = original;
    downloads.batch.running = false;
  }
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
  expect(html).toContain('class="dmh-template-reset" id="dmh-recover-downloads"');
  expect(html).toContain('data-i18n="尝试恢复历史记录"');
  expect(html).toContain('class="dmh-template-reset dmh-download-danger" id="dmh-clear-downloads"');
});

it('recovers legacy history from the menu and reports progress in the history area', async () => {
  const harness = setup();
  unsubscribers.push(harness.unsub);
  await flush();
  let finish!: (value: { found: number; valid: number; added: number }) => void;
  const recover = vi.spyOn(downloads, 'recoverLegacyHistory')
    .mockImplementation(() => new Promise(resolve => { finish = resolve; }));

  harness.opener.fire('click');
  harness.recover.fire('click');
  expect(recover).toHaveBeenCalledOnce();
  expect(harness.historyMessage.textContent).toBe('正在读取旧版下载记录…');
  expect(harness.recover.disabled).toBe(true);

  finish({ found: 5, valid: 4, added: 2 });
  await flush();
  expect(harness.historyMessage.textContent).toBe('已恢复 2 条旧版下载记录，另有 2 条已在当前历史中。');
  expect(harness.historyMessage.dataset.i18n).toBe('已恢复 2 条旧版下载记录，另有 2 条已在当前历史中。');
  expect(harness.recover.disabled).toBe(false);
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

it('offers dismiss for failures and removes them without touching the queue when idle', async () => {
  const harness = setup();
  unsubscribers.push(harness.unsub);
  addFailure('5');
  addFailure('6');
  await flush();
  harness.opener.fire('click');
  expect(harness.failureList.innerHTML).toContain('data-dmh-dismiss-failed="5"');
  expect(harness.failureList.innerHTML).toContain('>忽略</button>');
  const dismiss = vi.spyOn(downloads, 'dismissFailure');
  const target = {
    closest: (selector: string) => (selector === '[data-dmh-dismiss-failed]' ? {
      getAttribute: (name: string) => (name === 'data-dmh-dismiss-failed' ? '5' : null),
      hasAttribute: () => false,
    } : null),
  };

  harness.failureList.fire('click', { target });
  await flush();

  expect(dismiss).toHaveBeenCalledWith('5');
  expect(downloads.failures.has('5')).toBe(false);
  expect(harness.failureList.innerHTML).not.toContain('data-dmh-dismiss-failed="5"');
  expect(harness.failureList.innerHTML).toContain('data-dmh-dismiss-failed="6"');
});

it('disables both retry and dismiss for a failure that is currently downloading', async () => {
  const harness = setup();
  unsubscribers.push(harness.unsub);
  addFailure('8');
  vi.spyOn(downloads, 'isDownloading').mockReturnValue(true);
  await flush();
  harness.opener.fire('click');

  expect(harness.failureList.innerHTML).toContain('data-dmh-retry-failed="8" disabled');
  expect(harness.failureList.innerHTML).toContain('data-dmh-dismiss-failed="8"');
  expect(harness.failureList.innerHTML).toMatch(/data-dmh-dismiss-failed="8"[^>]*disabled/);
});

it('renders just one history page on demand and skips unrelated panel updates', async () => {
  const harness = setup();
  unsubscribers.push(harness.unsub);
  await flush();
  downloads.records = Array.from({ length: 101 }, (_, i) => ({
    id: String(i + 1), filename: 'test.jpg', url: 'https://example.com/test.jpg', downloadedAt: 1000 - i, source: '',
  }));
  harness.opener.fire('click');
  expect(harness.historyList.innerHTMLWrites).toBe(0);
  harness.tabs[1].fire('click');
  expect(harness.historyList.innerHTML.match(/data-dmh-open-post=/g)).toHaveLength(50);
  harness.state.onDownloadPostsChanged?.();
  harness.tabs[0].fire('click');
  harness.tabs[1].fire('click');
  expect(harness.historyList.innerHTMLWrites).toBe(1);
});

it('opens a download history post in the viewer and keeps modifier clicks native', async () => {
  const harness = setup();
  unsubscribers.push(harness.unsub);
  downloads.records = [{
    id: '42',
    filename: '42.jpg',
    url: 'https://cdn.donmai.us/42.jpg',
    downloadedAt: 1000,
    source: 'https://example.com/42',
  }];
  await flush();
  harness.opener.fire('click');
  harness.tabs[1].fire('click');
  expect(harness.historyList.innerHTML).toContain('data-dmh-open-post="42"');

  const link = {
    dataset: { dmhOpenPost: '42' },
    closest: (selector: string) => (selector === 'a[data-dmh-open-post]' ? link : null),
  };
  const plain = {
    target: link,
    button: 0,
    ctrlKey: false,
    metaKey: false,
    shiftKey: false,
    altKey: false,
    defaultPrevented: false,
    preventDefault: vi.fn(),
  };
  harness.historyList.fire('click', plain);
  expect(plain.preventDefault).toHaveBeenCalledOnce();
  expect(harness.dialog.open).toBe(true);
  const preview = vi.mocked(openPostInViewer).mock.calls[0][2]!;
  expect(preview.current()).toBe(true);
  preview.ready({ id: '42' } as Post);
  expect(harness.dialog.open).toBe(false);
  expect(openPostInViewer).toHaveBeenCalledWith(harness.state, '42', preview);

  vi.mocked(openPostInViewer).mockClear();
  harness.opener.fire('click');
  const ctrl = { ...plain, ctrlKey: true, preventDefault: vi.fn() };
  harness.historyList.fire('click', ctrl);
  expect(ctrl.preventDefault).not.toHaveBeenCalled();
  expect(openPostInViewer).not.toHaveBeenCalled();
  expect(harness.dialog.open).toBe(true);

  const middle = { ...plain, button: 1, preventDefault: vi.fn() };
  harness.historyList.fire('click', middle);
  expect(middle.preventDefault).not.toHaveBeenCalled();
  expect(openPostInViewer).not.toHaveBeenCalled();
});

it('shows ignored failures in the batch summary', async () => {
  const harness = setup();
  unsubscribers.push(harness.unsub);
  Object.assign(downloads.batch, {
    running: false,
    total: 2,
    completed: 1,
    skipped: 0,
    failed: 0,
    ignored: 1,
    stopping: false,
  });
  await flush();
  harness.opener.fire('click');
  expect(harness.batchStatus.textContent).toBe('队列已结束 · 2/2 · 忽略 1');
});

it('shows canceled downloads separately from failures in the batch summary', async () => {
  const harness = setup();
  unsubscribers.push(harness.unsub);
  Object.assign(downloads.batch, {
    running: false,
    total: 2,
    completed: 0,
    skipped: 0,
    failed: 0,
    ignored: 0,
    canceled: 1,
    stopping: false,
  });
  await flush();
  harness.opener.fire('click');
  expect(harness.batchStatus.textContent).toBe('队列已结束 · 1/2 · 已取消 1');
});
