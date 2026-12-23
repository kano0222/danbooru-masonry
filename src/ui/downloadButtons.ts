import { downloads, type DownloadProgress } from '../core/downloads';
import { icons } from './icons';
import { localizeAttribute, t } from './i18n';

export function formatDownloadBytes(value: number): string {
  if (!Number.isFinite(value) || value <= 0) return '0 B';
  if (value < 1024) return `${Math.round(value)} B`;
  const units = ['KB', 'MB', 'GB', 'TB'];
  let scaled = value / 1024;
  let unit = 0;
  while (scaled >= 1024 && unit < units.length - 1) {
    scaled /= 1024;
    unit += 1;
  }
  return `${scaled >= 100 ? scaled.toFixed(0) : scaled.toFixed(1)} ${units[unit]}`;
}

export function downloadProgressPercent(progress: DownloadProgress | undefined): number | null {
  if (!progress) return null;
  if (progress.phase === 'converting') {
    const value = progress.conversionProgress;
    return typeof value === 'number' && Number.isFinite(value)
      ? Math.max(0, Math.min(100, Math.round(value)))
      : null;
  }
  if (
    progress.phase !== 'downloading'
    || progress.total <= 0
    || !Number.isFinite(progress.total)
  ) return null;
  return Math.max(0, Math.min(100, Math.floor((progress.loaded / progress.total) * 100)));
}

export function downloadProgressLabel(progress: DownloadProgress | undefined): string {
  if (!progress) return t('下载中...');
  if (progress.phase === 'converting') {
    const percent = downloadProgressPercent(progress);
    return percent === null
      ? t('动图转换中...')
      : `${t('动图转换中')} ${percent}%`;
  }
  if (progress.phase === 'saving') return t('正在保存文件...');
  const percent = downloadProgressPercent(progress);
  if (percent !== null) return `${t('正在下载')} ${percent}%`;
  if (progress.loaded > 0) {
    return t(`已接收 ${formatDownloadBytes(progress.loaded)}`);
  }
  return t('下载中...');
}

export function updateDownloadButton(button: HTMLElement, postId: string): void {
  const downloaded = downloads.has(postId);
  // 重试进行中失败记录仍在表内，忙碌状态优先，避免图标在失败和加载之间闪烁。
  const loading = !downloaded && downloads.isDownloading(postId);
  const failed = !downloaded && !loading && downloads.failures.has(postId);
  const iconState = downloaded ? 'downloaded' : loading ? 'loading' : failed ? 'failed' : 'idle';
  const previous = button.dataset.downloadIconState;
  if (button.dataset.downloadPostId !== postId) button.dataset.downloadPostId = postId;
  if (previous !== iconState) {
    if (downloaded || failed || !previous || previous === 'downloaded' || previous === 'failed') {
      button.innerHTML = downloaded ? icons.downloaded : failed ? icons.downloadFailed : icons.download;
    }
    button.dataset.downloadIconState = iconState;
  }
  button.classList.toggle('dmh-downloaded', downloaded);
  button.classList.toggle('dmh-download-loading', loading);
  button.classList.toggle('dmh-download-failed', failed);
  button.setAttribute('aria-busy', String(loading));
  // 失败状态仍可点击重试，用可访问名称说明失败与重试动作，不改变原有点击行为。
  const progress = loading ? downloads.progressFor(postId) : undefined;
  const label = failed
    ? '下载失败，点击重试'
    : loading
      ? downloadProgressLabel(progress)
      : downloaded ? '已下载，点击重新下载' : '下载原图';
  if (button.dataset.downloadLabel !== label) {
    button.dataset.downloadLabel = label;
    localizeAttribute(button, 'aria-label', label);
    if (button.id === 'dmh-download') localizeAttribute(button, 'data-dmh-tooltip', label);
  }
}

// 虚拟列表会重建卡片，始终查找当前挂载的按钮，不保留点击时的 DOM 引用。
export function refreshDownloadButtons(postId?: string): void {
  const selector = postId === undefined
    ? '[data-download-post-id]'
    : `[data-download-post-id="${CSS.escape(postId)}"]`;
  for (const button of document.querySelectorAll<HTMLElement>(selector)) {
    updateDownloadButton(button, button.dataset.downloadPostId!);
  }
}
