import { downloads } from '../core/downloads';
import type { DownloadProgress } from '../core/downloadProgress';
import { icons } from './icons';
import { localizeAttribute } from './i18n';

function bytes(value: number): string {
  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  let unit = 0;
  while (value >= 1024 && unit < units.length - 1) {
    value /= 1024;
    unit++;
  }
  return `${Number(value.toFixed(unit ? 1 : 0))} ${units[unit]}`;
}

function formatName(format: DownloadProgress['format']) {
  return format === 'webm' ? 'WebM' : format?.toUpperCase();
}

export function describeDownloadProgress(progress: DownloadProgress) {
  const { phase, format, loaded, total, currentFrame, totalFrames, percent } = progress;
  const type = formatName(format);
  const caption = [type, percent === undefined ? '' : `${percent}%`].filter(Boolean).join(' ');
  switch (phase) {
    case 'waitingZip': return '等待打包';
    case 'packed': return '等待压缩包保存';
    case 'packing': return loaded === undefined ? '正在打包' : `写入 ZIP · ${bytes(loaded || 0)}`;
    case 'canceling': return '正在取消…';
    case 'preparing': return '下载中...';
    case 'authorizing': return '等待授权…';
    case 'extracting': return '解析动图…';
    case 'saving': return '保存中…';
    case 'finalizing': return `封装 ${type}…`;
    case 'converting': return `转换 ${caption}` + (totalFrames ? ` · ${currentFrame}/${totalFrames}` : '');
    case 'downloading': {
      const size = loaded === undefined ? '' : bytes(loaded) + (total ? ` / ${bytes(total)}` : '');
      const details = [caption, size].filter(Boolean).join(' · ');
      return details ? `正在下载 ${details}` : '下载中...';
    }
  }
}

export function updateDownloadButton(button: HTMLElement, postId: string): void {
  const archive = downloads.archiveProgress(postId);
  const queued = !archive && downloads.isQueued(postId);
  const loading = !!archive || queued || downloads.isDownloading(postId);
  const task = !archive && !queued && loading ? downloads.getDownloadTask(postId) : undefined;
  const cancelable = queued || (!!task && !task.canceling && !task.browserCancelOnly && task.progress.phase !== 'saving');
  const failure = downloads.failures.get(postId);
  const failed = !loading && !!failure && !failure.retryCanceled;
  const downloaded = !loading && !failed && downloads.has(postId);
  const iconState = downloaded ? 'downloaded' : loading ? 'loading' : failed ? 'failed' : 'idle';
  // 排队等待的图片还没有传输进度，用不确定进度的加载环表示下载中。
  const progress: DownloadProgress | undefined = archive ?? (loading ? downloads.getDownloadProgress(postId, true) : undefined)
    ?? (loading ? { phase: 'preparing' } : undefined);
  const status = progress ? describeDownloadProgress(progress) : '';
  const label = queued ? '取消排队'
    : cancelable ? (progress?.percent === undefined ? '取消下载' : `取消下载 · ${progress.percent}%`)
    : status || (failed ? '下载失败，点击重试' : downloaded ? '重新下载' : '下载原图');
  const data = button.dataset;
  if (!!archive !== (data.archiveBusy === 'true')) {
    data.archiveBusy = String(!!archive);
    button.setAttribute('aria-disabled', String(!!archive));
  }
  const previous = data.downloadIconState;
  if (data.downloadPostId === postId && previous === iconState &&
      data.downloadPhase === progress?.phase && data.downloadLabel === label &&
      data.downloadStatus === status && data.downloadCancelable === String(cancelable)) return;
  data.downloadPostId = postId;
  data.downloadLabel = label;
  data.downloadStatus = status;
  data.downloadCancelable = String(cancelable);
  const hadRing = data.downloadPhase !== undefined;
  if (previous !== iconState || hadRing !== Boolean(progress)) {
    const card = data.cardAction === 'download';
    const arrow = card ? icons.cardDownload : icons.download;
    const check = card ? icons.cardDownloaded : icons.downloaded;
    button.innerHTML = downloaded ? check + arrow : failed ? icons.downloadFailed : progress ? icons.downloadProgress : arrow;
    data.downloadIconState = iconState;
    button.classList.toggle('dmh-downloaded', downloaded);
    button.classList.toggle('dmh-download-loading', loading);
    button.classList.toggle('dmh-download-failed', failed);
    button.setAttribute('aria-busy', String(loading));
  }
  if (progress) data.downloadPhase = progress.phase;
  else delete data.downloadPhase;
  if (progress?.percent !== undefined) {
    button.style.setProperty('--dmh-remaining', String(100 - progress.percent));
    const prefix = formatName(progress.format);
    data.downloadCaption = (prefix ? prefix + ' ' : '') + progress.percent + '%';
  } else if (data.downloadCaption !== undefined) {
    delete data.downloadCaption;
    button.style.removeProperty('--dmh-remaining');
  }
  localizeAttribute(button, 'aria-label', label);
  if (cancelable) localizeAttribute(button, 'aria-description', status);
  else {
    button.removeAttribute('aria-description');
    button.removeAttribute('data-i18n-aria-description');
  }
  localizeAttribute(button, 'data-dmh-tooltip', label);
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
