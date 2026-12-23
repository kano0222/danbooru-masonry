import { afterEach, expect, it, vi } from 'vitest';
import type { AppState } from '../core/state';
import type { Post } from '../adapters/types';
import { downloads, type DownloadProgress } from '../core/downloads';
import { icons } from './icons';
import {
  downloadProgressLabel,
  downloadProgressPercent,
  formatDownloadBytes,
  updateDownloadButton,
} from './downloadButtons';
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
    setAttribute: attributes.set.bind(attributes),
    classList: { toggle: classes.set.bind(classes) },
  } as unknown as HTMLElement;
  return { element, attributes, classes };
}

it('updates remounted cards and the current viewer with the panel closed, including failure and retry', async () => {
  const dialog = { open: false, addEventListener: vi.fn(), querySelectorAll: vi.fn(() => []) };
  let card = button();
  const viewer = button('dmh-download');
  const querySelectorAll = vi.fn((selector: string) => [card.element, viewer.element].filter(el =>
    selector === '[data-download-post-id]' || selector === `[data-download-post-id="${el.dataset.downloadPostId}"]`,
  ));
  vi.stubGlobal('CSS', { escape: (id: string) => id });
  vi.stubGlobal('window', { addEventListener: vi.fn() });
  vi.stubGlobal('document', { getElementById: () => dialog, querySelectorAll });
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

  // 重试进行中失败记录仍在表内，忙碌状态优先于失败状态，图标不应残留失败提示。
  const retry = downloads.download(post, '9001.jpg');
  expect(card.classes.get('dmh-download-failed')).toBe(false);
  expect(card.classes.get('dmh-download-loading')).toBe(true);
  expect(card.element.dataset.downloadIconState).toBe('loading');
  expect(card.attributes.get('aria-label')).toBe('下载中...');
  expect(viewer.classes.get('dmh-download-failed')).toBe(false);
  expect(viewer.attributes.get('aria-busy')).toBe('true');
  await Promise.resolve();
  gm.mock.calls[1][0].onerror({ error: 'network' });
  await expect(retry).rejects.toThrow('下载失败');
  expect(card.classes.get('dmh-download-loading')).toBe(false);
  expect(card.classes.get('dmh-download-failed')).toBe(true);
  expect(card.element.innerHTML).toBe(icons.downloadFailed);

  const batch = downloads.downloadBatch([{ post, filename: '9001.jpg' }]);
  updateDownloadButton(viewer.element, '9002');
  card = button();
  updateDownloadButton(card.element, post.id);
  await Promise.resolve();
  gm.mock.calls[2][0].onload();
  await batch;
  expect(card.attributes.get('aria-busy')).toBe('false');
  expect(card.classes.get('dmh-downloaded')).toBe(true);
  expect(card.classes.get('dmh-download-failed')).toBe(false);
  expect(downloads.failures.has(post.id)).toBe(false);
  expect(viewer.element.dataset.downloadPostId).toBe('9002');
  expect(viewer.classes.get('dmh-downloaded')).toBe(false);
  expect(querySelectorAll.mock.calls.every(([selector]) => selector === '[data-download-post-id="9001"]')).toBe(true);
});

it('formats download progress for labels and byte counts', () => {
  const base: DownloadProgress = {
    postId: '1',
    filename: '1.bin',
    phase: 'downloading',
    loaded: 50,
    total: 100,
    lengthComputable: true,
    conversionProgress: null,
  };
  expect(formatDownloadBytes(0)).toBe('0 B');
  expect(formatDownloadBytes(512)).toBe('512 B');
  expect(formatDownloadBytes(1024)).toBe('1.0 KB');
  expect(formatDownloadBytes(5 * 1024 * 1024)).toBe('5.0 MB');
  expect(downloadProgressPercent(base)).toBe(50);
  expect(downloadProgressLabel(base)).toBe('正在下载 50%');
  expect(downloadProgressPercent({ ...base, total: 0 })).toBeNull();
  expect(downloadProgressLabel({ ...base, total: 0, loaded: 0 })).toBe('下载中...');
  expect(downloadProgressLabel({ ...base, total: 0, loaded: 2048 })).toBe('已接收 2.0 KB');
  expect(downloadProgressPercent({ ...base, phase: 'converting', conversionProgress: 42 })).toBe(42);
  expect(downloadProgressLabel({ ...base, phase: 'converting', conversionProgress: 42 }))
    .toBe('动图转换中 42%');
  expect(downloadProgressPercent({ ...base, phase: 'saving' })).toBeNull();
  expect(downloadProgressLabel({ ...base, phase: 'saving' })).toBe('正在保存文件...');
});

it('updates the download button label with byte progress', async () => {
  const gm = vi.fn();
  vi.stubGlobal('GM_download', gm);
  vi.stubGlobal('window', { addEventListener: vi.fn() });
  vi.stubGlobal('document', { getElementById: () => null, querySelectorAll: () => [] });
  vi.stubGlobal('CSS', { escape: (value: string) => value });
  vi.stubGlobal('indexedDB', undefined);
  vi.stubGlobal('BroadcastChannel', undefined);
  await downloads.ready();
  const card = button();
  const post = { id: '9100', fileUrl: 'https://example.com/9100.bin' } as Post;

  const task = downloads.download(post, '9100.bin');
  updateDownloadButton(card.element, post.id);
  expect(card.attributes.get('aria-label')).toBe('下载中...');
  await vi.waitFor(() => expect(gm).toHaveBeenCalled());
  gm.mock.calls[0][0].onprogress({ loaded: 512, total: 1024, lengthComputable: true });
  updateDownloadButton(card.element, post.id);
  expect(card.element.dataset.downloadLabel).toBe('正在下载 50%');
  expect(card.attributes.get('aria-label')).toBe('正在下载 50%');

  gm.mock.calls[0][0].onload();
  await expect(task).resolves.toBe('downloaded');
  updateDownloadButton(card.element, post.id);
  expect(card.attributes.get('aria-label')).toBe('已下载，点击重新下载');
});
