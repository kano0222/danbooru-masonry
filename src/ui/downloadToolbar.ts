import { downloads } from '../core/downloads';
import { escapeHtml } from '../utils/escape';
import { describeDownloadProgress } from './downloadButtons';
import { textMarkup } from './i18n';

type Tasks = ReturnType<typeof downloads.getActiveDownloads>;
const DETAIL_LIMIT = 3;

function bar(percent?: number): string {
  const value = percent === undefined ? '' : ` value="${percent}"`;
  return `<progress aria-hidden="true" max="100"${value}></progress>`;
}

function summaryMarkup(tasks: Tasks, batchPercent?: number): string {
  const { batch, batchProcessed } = downloads;
  const queue = batch.running ? `
    <div class="dmh-summary-queue">
      <div>${textMarkup(batch.stopping ? '正在停止' : '批量下载')}
        ${textMarkup(`已处理 ${batchProcessed}/${batch.total}`)}</div>
      ${bar(batchPercent)}
    </div>` : '';
  const rows = tasks.slice(0, DETAIL_LIMIT).map(({ id, progress }) => `
    <div class="dmh-summary-task">
      <div><strong>${id === 'zip' ? 'ZIP ' + (downloads.archive?.current ? '#' + escapeHtml(downloads.archive.current) : '') : '#' + escapeHtml(id)}</strong>${textMarkup(describeDownloadProgress(progress))}</div>
      ${bar(progress.percent)}
    </div>`).join('');
  const more = tasks.length - DETAIL_LIMIT;
  return `<div class="dmh-summary-heading">${textMarkup(`下载中 · ${tasks.length}`)}</div>
    ${queue}${rows}
    ${more > 0 ? textMarkup(`另有 ${more} 个任务`) : ''}
    <div class="dmh-summary-footer">${textMarkup('点击图标查看下载管理')}</div>`;
}

export function bindDownloadToolbar(opener: HTMLButtonElement, dialog: HTMLDialogElement) {
  const panel = document.getElementById('dmh-download-summary');
  const counter = document.getElementById('dmh-download-active-count');
  if (!panel || !counter) return;

  let hovered = false;
  let focused = false;
  let dismissed = false;
  let frame = 0;
  let hideTimer: ReturnType<typeof setTimeout> | undefined;
  let lastMarkup = '';
  let wasActive = false;
  let lastPercent: number | undefined;

  const hide = () => {
    panel.hidden = true;
    opener.removeAttribute('aria-describedby');
  };
  const render = () => {
    const tasks = downloads.getActiveDownloads();
    const { batch, batchProcessed } = downloads;
    const active = batch.running || tasks.length > 0;
    if (!active && !wasActive) return;
    wasActive = active;
    // 并行任务的字节数和帧数不可相加。队列环只反映已处理的条目数。
    const queuePercent = batch.running && batch.total ? batchProcessed / batch.total * 100 : undefined;
    const single = !downloads.archive && (batch.running ? batch.total === 1 && batchProcessed === 0 : tasks.length === 1);
    const percent = single ? tasks[0]?.progress.percent : queuePercent;
    opener.classList.toggle('dmh-transferring', active);
    opener.classList.toggle('dmh-indeterminate', active && percent === undefined);
    if (percent !== lastPercent) {
      if (percent !== undefined) opener.style.setProperty('--dmh-remaining', String(100 - percent));
      else opener.style.removeProperty('--dmh-remaining');
      lastPercent = percent;
    }
    const queued = batch.running ? Math.max(tasks.length, batch.total - batchProcessed) : tasks.length;
    counter.hidden = queued < 2 && !(batch.running && batch.total > 1);
    const count = queued > 99 ? '99+' : String(queued);
    if (counter.textContent !== count) counter.textContent = count;

    if (!active || dialog.open || dismissed || !(hovered || focused)) {
      hide();
      return;
    }
    const markup = summaryMarkup(tasks, queuePercent);
    if (lastMarkup !== markup) {
      panel.innerHTML = markup;
      lastMarkup = markup;
    }
    panel.hidden = false;
    opener.setAttribute('aria-describedby', panel.id);
  };
  const enter = () => {
    clearTimeout(hideTimer);
    hovered = true;
    dismissed = false;
    render();
  };
  const leave = () => {
    clearTimeout(hideTimer);
    hideTimer = setTimeout(() => {
      hovered = false;
      if (!focused) hide();
    }, 160);
  };
  const dismiss = () => {
    dismissed = true;
    hide();
  };
  for (const element of [opener, panel]) {
    element.addEventListener('mouseenter', enter);
    element.addEventListener('mouseleave', leave);
  }
  opener.addEventListener('focus', () => {
    focused = opener.matches(':focus-visible');
    if (focused) {
      dismissed = false;
      render();
    }
  });
  opener.addEventListener('blur', () => {
    focused = false;
    if (!hovered) hide();
  });
  opener.addEventListener('click', dismiss);
  document.addEventListener('keydown', event => {
    if (event.key === 'Escape' && !panel.hidden) dismiss();
  });
  render();
  return () => {
    if (frame) return;
    frame = requestAnimationFrame(() => {
      frame = 0;
      render();
    });
  };
}
