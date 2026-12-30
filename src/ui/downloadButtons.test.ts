import { afterEach, expect, it, vi } from 'vitest';
import type { AppState } from '../core/state';
import type { Post } from '../adapters/types';
import { downloads } from '../core/downloads';
import { icons } from './icons';
import { setLanguage } from './i18n';
import { updateDownloadButton } from './downloadButtons';
import { bindDownloadPanel } from './downloads';

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

function button(id = '') {
  const attributes = new Map<string, string>();
  const classes = new Map<string, boolean>();
  const element = {
    id, dataset: {}, innerHTML: '',
    style: { setProperty: vi.fn(), removeProperty: vi.fn() },
    setAttribute: attributes.set.bind(attributes),
    removeAttribute: attributes.delete.bind(attributes),
    classList: { toggle: classes.set.bind(classes) },
  } as unknown as HTMLElement;
  return { element, attributes, classes };
}

it('shows byte counts without inventing a percent and localizes viewer details', () => {
  const viewer = button('dmh-download');
  vi.spyOn(downloads, 'isDownloading').mockReturnValue(true);
  const progress = vi.spyOn(downloads, 'getDownloadProgress').mockReturnValue({ phase: 'downloading', loaded: 524288 });
  setLanguage('en');
  try {
    updateDownloadButton(viewer.element, '1');
    expect(viewer.element.dataset.downloadCaption).toBeUndefined();
    expect(viewer.attributes.get('data-dmh-tooltip')).toBe('Downloading 512 KB');
    progress.mockReturnValue({ phase: 'downloading', loaded: 524288, total: 1048576, percent: 50 });
    updateDownloadButton(viewer.element, '1');
    expect(viewer.element.dataset.downloadCaption).toBe('50%');
    expect(viewer.attributes.get('aria-label')).toBe('Downloading 50% · 512 KB / 1 MB');
    progress.mockReturnValue({ phase: 'finalizing', format: 'mp4' });
    updateDownloadButton(viewer.element, '2');
    expect(viewer.element.dataset.downloadCaption).toBeUndefined();
    expect(viewer.attributes.get('aria-label')).toBe('Finalizing MP4…');
  } finally {
    setLanguage('zh-CN');
  }
});

it('reflects GIF progress changes without switching the loading state', () => {
  const card = button();
  vi.spyOn(downloads, 'isDownloading').mockReturnValue(true);
  const progress = vi.spyOn(downloads, 'getDownloadProgress').mockReturnValue({ phase: 'downloading', format: 'zip', percent: 20 });
  updateDownloadButton(card.element, '1');
  expect(card.element.dataset.downloadCaption).toBe('ZIP 20%');
  expect(card.element.innerHTML).toBe(icons.downloadProgress);
  expect(card.element.style.setProperty).toHaveBeenCalledWith('--dmh-remaining', '80');
  progress.mockReturnValue({ phase: 'converting', format: 'gif', percent: 68, currentFrame: 17, totalFrames: 25 });
  updateDownloadButton(card.element, '1');
  expect(card.element.dataset.downloadCaption).toBe('GIF 68%');
  expect(card.attributes.get('aria-label')).toBe('转换 GIF 68% · 17/25');
  expect(card.attributes.get('data-dmh-tooltip')).toBe('转换 GIF 68% · 17/25');
  progress.mockReturnValue(undefined);
  updateDownloadButton(card.element, '1');
  expect(card.element.dataset.downloadCaption).toBeUndefined();
  expect(card.attributes.get('aria-label')).toBe('下载中...');
});

it('shows queued batch candidates with the loading ring before their turn', () => {
  const card = button();
  card.element.dataset.cardAction = 'download';
  const isDownloading = vi.spyOn(downloads, 'isDownloading').mockReturnValue(false);
  const isQueued = vi.spyOn(downloads, 'isQueued').mockReturnValue(true);
  updateDownloadButton(card.element, 'queued-1');
  expect(card.element.dataset.downloadIconState).toBe('loading');
  expect(card.classes.get('dmh-download-loading')).toBe(true);
  expect(card.element.innerHTML).toBe(icons.downloadProgress);
  expect(card.element.dataset.downloadPhase).toBe('preparing');
  expect(card.attributes.get('aria-busy')).toBe('true');
  expect(card.attributes.get('aria-label')).toBe('取消排队');
  expect(card.attributes.get('data-dmh-tooltip')).toBe('取消排队');
  // 轮到该图片开始传输时仍保持加载环，不会短暂退回普通下载箭头。
  isQueued.mockReturnValue(false);
  isDownloading.mockReturnValue(true);
  updateDownloadButton(card.element, 'queued-1');
  expect(card.element.dataset.downloadIconState).toBe('loading');
  expect(card.element.innerHTML).toBe(icons.downloadProgress);
  expect(card.element.dataset.downloadPhase).toBe('preparing');
  isDownloading.mockReturnValue(false);
  updateDownloadButton(card.element, 'queued-1');
  expect(card.element.dataset.downloadIconState).toBe('idle');
  expect(card.classes.get('dmh-download-loading')).toBe(false);
  expect(card.element.innerHTML).toBe(icons.cardDownload);
});

it('shows the cancel cross only while a loading button can cancel its task', () => {
  const card = button();
  const archive = vi.spyOn(downloads, 'archiveProgress').mockReturnValue(undefined);
  const queued = vi.spyOn(downloads, 'isQueued').mockReturnValue(false);
  const downloading = vi.spyOn(downloads, 'isDownloading').mockReturnValue(true);
  vi.spyOn(downloads, 'getDownloadProgress').mockReturnValue({ phase: 'downloading', percent: 40 });
  const active = {
    id: '1', batch: false, filename: '1.png', progress: { phase: 'downloading' as const },
    canceling: false, browserCancelOnly: false, cancel: () => true,
  };
  const task = vi.spyOn(downloads, 'getDownloadTask').mockReturnValue(active);

  updateDownloadButton(card.element, '1');
  expect(card.element.dataset.downloadCancelable).toBe('true');
  expect(card.attributes.get('aria-label')).toBe('取消下载 · 40%');
  expect(card.attributes.get('aria-description')).toBe('正在下载 40%');
  expect(card.attributes.get('data-dmh-tooltip')).toBe('取消下载 · 40%');
  expect(card.element.innerHTML).toBe(icons.downloadProgress);
  expect(icons.downloadProgress).toContain('class="dmh-progress-cancel"');
  expect(icons.downloadProgress).toContain('d="M19,6.41L17.59,5L12,10.59L6.41,5L5,6.41L10.59,12L5,17.59L6.41,19L12,13.41L17.59,19L19,17.59L13.41,12L19,6.41Z"');

  task.mockReturnValue({ ...active, progress: { phase: 'saving' } });
  updateDownloadButton(card.element, '1');
  expect(card.element.dataset.downloadCancelable).toBe('false');

  task.mockReturnValue({ ...active, canceling: true });
  updateDownloadButton(card.element, '1');
  expect(card.element.dataset.downloadCancelable).toBe('false');

  task.mockReturnValue({ ...active, browserCancelOnly: true });
  updateDownloadButton(card.element, '1');
  expect(card.element.dataset.downloadCancelable).toBe('false');
  expect(card.attributes.has('aria-description')).toBe(false);
  expect(card.attributes.get('data-dmh-tooltip')).toBe('正在下载 40%');

  archive.mockReturnValue({ phase: 'packing' });
  updateDownloadButton(card.element, '1');
  expect(card.element.dataset.archiveBusy).toBe('true');
  expect(card.element.dataset.downloadCancelable).toBe('false');

  archive.mockReturnValue(undefined);
  downloading.mockReturnValue(false);
  queued.mockReturnValue(true);
  updateDownloadButton(card.element, '1');
  expect(card.element.dataset.downloadCancelable).toBe('true');
});

it('updates remounted cards and the current viewer with the panel closed, including failure and retry', async () => {
  const dialog = { open: false, addEventListener: vi.fn(), querySelectorAll: vi.fn(() => []) };
  let card = button();
  const viewer = button('dmh-download');
  const querySelectorAll = vi.fn((selector: string) => [card.element, viewer.element].filter(el =>
    selector === '[data-download-post-id]' || selector === `[data-download-post-id="${el.dataset.downloadPostId}"]`,
  ));
  vi.stubGlobal('CSS', { escape: (id: string) => id });
  vi.stubGlobal('window', { addEventListener: vi.fn() });
  vi.stubGlobal('document', {
    getElementById: (id: string) => ['dmh-download-manager', 'dmh-download-manager-open'].includes(id) ? dialog : null,
    querySelectorAll,
  });
  vi.stubGlobal('BroadcastChannel', undefined);
  vi.stubGlobal('indexedDB', undefined);
  const gm = vi.fn();
  vi.stubGlobal('GM_download', gm);
  bindDownloadPanel({} as AppState);
  await downloads.ready();
  querySelectorAll.mockClear();
  const post = { id: '9001', fileUrl: 'https://example.com/9001.jpg' } as Post;
  updateDownloadButton(card.element, post.id);
  updateDownloadButton(viewer.element, post.id);
  const first = downloads.download(post, '9001.jpg');
  expect(card.classes.get('dmh-download-loading')).toBe(true);
  expect(viewer.attributes.get('aria-busy')).toBe('true');
  card = button();
  updateDownloadButton(card.element, post.id);
  expect(card.attributes.get('aria-busy')).toBe('true');
  await Promise.resolve();
  gm.mock.calls[0][0].onerror({ error: 'network' });
  await expect(first).rejects.toThrow('下载失败');
  expect(card.classes.get('dmh-download-loading')).toBe(false);
  expect(viewer.attributes.get('aria-busy')).toBe('false');
  expect(downloads.failures.has(post.id)).toBe(true);
  expect(card.classes.get('dmh-download-failed')).toBe(true);
  expect(card.element.dataset.downloadIconState).toBe('failed');
  expect(card.element.innerHTML).toBe(icons.downloadFailed);
  expect(card.attributes.get('aria-label')).toBe('下载失败，点击重试');
  expect(card.attributes.get('data-i18n-aria-label')).toBe('下载失败，点击重试');
  expect(viewer.classes.get('dmh-download-failed')).toBe(true);
  expect(viewer.element.innerHTML).toBe(icons.downloadFailed);
  expect(viewer.attributes.get('aria-label')).toBe('下载失败，点击重试');
  expect(viewer.attributes.get('data-dmh-tooltip')).toBe('下载失败，点击重试');

  // 重新挂载的卡片也要读取失败表，而不是依赖之前的 DOM 状态。
  card = button();
  updateDownloadButton(card.element, post.id);
  expect(card.classes.get('dmh-download-failed')).toBe(true);
  expect(card.element.innerHTML).toBe(icons.downloadFailed);

  const canceledRetry = downloads.retryFailed(post.id);
  await vi.waitFor(() => expect(gm).toHaveBeenCalledTimes(2));
  gm.mock.calls[1][0].onabort();
  await expect(canceledRetry).rejects.toMatchObject({ name: 'AbortError' });
  expect(downloads.failures.has(post.id)).toBe(true);
  expect(card.element.dataset.downloadIconState).toBe('idle');
  expect(viewer.element.dataset.downloadIconState).toBe('idle');
  gm.mockClear();

  // 重试进行中失败记录仍在表内，忙碌状态优先于失败状态，图标不应残留失败提示。
  const retry = downloads.download(post, '9001.jpg');
  expect(card.classes.get('dmh-download-failed')).toBe(false);
  expect(card.classes.get('dmh-download-loading')).toBe(true);
  expect(card.element.dataset.downloadIconState).toBe('loading');
  expect(card.attributes.get('aria-label')).toBe('取消下载');
  expect(viewer.classes.get('dmh-download-failed')).toBe(false);
  expect(viewer.attributes.get('aria-busy')).toBe('true');
  await Promise.resolve();
  gm.mock.calls[0][0].onerror({ error: 'network' });
  await expect(retry).rejects.toThrow('下载失败');
  expect(card.classes.get('dmh-download-loading')).toBe(false);
  expect(card.classes.get('dmh-download-failed')).toBe(true);
  expect(card.element.innerHTML).toBe(icons.downloadFailed);

  // 此按钮测试没有 IndexedDB，使用默认的包含已下载模式。
  const batch = downloads.downloadBatch([{ post, filename: '9001.jpg' }], true);
  updateDownloadButton(viewer.element, '9002');
  card = button();
  updateDownloadButton(card.element, post.id);
  await Promise.resolve();
  gm.mock.calls[1][0].onload();
  await batch;
  expect(card.attributes.get('aria-busy')).toBe('false');
  expect(card.classes.get('dmh-downloaded')).toBe(true);
  expect(card.classes.get('dmh-download-failed')).toBe(false);
  expect(downloads.failures.has(post.id)).toBe(false);
  const again = downloads.redownload(post, '9001.jpg');
  expect(card.attributes.get('aria-busy')).toBe('true');
  await Promise.resolve();
  gm.mock.calls[2][0].onerror({ error: 'not_succeeded', details: { error: 'USER_CANCELED' } });
  await expect(again).rejects.toMatchObject({ name: 'AbortError' });
  expect(card.attributes.get('aria-busy')).toBe('false');
  expect(card.classes.get('dmh-downloaded')).toBe(true);
  expect(downloads.failures.has(post.id)).toBe(false);
  expect(viewer.element.dataset.downloadPostId).toBe('9002');
  expect(viewer.classes.get('dmh-downloaded')).toBe(false);
  expect(querySelectorAll.mock.calls.every(([selector]) =>
    selector === '[data-download-post-id="9001"]' || selector === '[data-download-post-id]')).toBe(true);
});
