import { downloads } from '../core/downloads';
import { icons } from './icons';
import { localizeAttribute } from './i18n';

export function updateDownloadButton(button: HTMLElement, postId: string): void {
  const downloaded = downloads.has(postId);
  // 重试进行中失败记录仍在表内，忙碌状态优先，避免图标在失败和加载之间闪烁。
  const loading = !downloaded && downloads.isDownloading(postId);
  const failed = !downloaded && !loading && downloads.failures.has(postId);
  const iconState = downloaded ? 'downloaded' : loading ? 'loading' : failed ? 'failed' : 'idle';
  const previous = button.dataset.downloadIconState;
  if (button.dataset.downloadPostId !== postId) button.dataset.downloadPostId = postId;
  if (previous === iconState) return;
  if (downloaded || failed || !previous || previous === 'downloaded' || previous === 'failed') {
    button.innerHTML = downloaded ? icons.downloaded : failed ? icons.downloadFailed : icons.download;
  }
  button.dataset.downloadIconState = iconState;
  button.classList.toggle('dmh-downloaded', downloaded);
  button.classList.toggle('dmh-download-loading', loading);
  button.classList.toggle('dmh-download-failed', failed);
  button.setAttribute('aria-busy', String(loading));
  // 失败状态仍可点击重试，用可访问名称说明失败与重试动作，不改变原有点击行为。
  const label = failed ? '下载失败，点击重试' : loading ? '下载中...' : downloaded ? '已下载，点击重新下载' : '下载原图';
  localizeAttribute(button, 'aria-label', label);
  if (button.id === 'dmh-download') localizeAttribute(button, 'data-dmh-tooltip', label);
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
