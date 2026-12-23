import type { Post } from '../adapters/types';
import type { AppState } from '../core/state';
import { downloads } from '../core/downloads';
import { buildDownloadFilename, showSnackbar } from '../core/viewer';
import { isHttpUrl } from '../utils/url';
import { escapeHtml } from '../utils/escape';
import { icons } from './icons';
import { attributeMarkup, textMarkup, localizeText, localizeAttribute, getLanguage, t } from './i18n';
import { refreshDownloadButtons } from './downloadButtons';
import { renderUgoiraSettings } from './ugoiraSettings';

export const selectedDownloadIds = new Set<string>();
let selectionMode = false;
const FAILURE_PAGE_SIZE = 20;

export function isDownloadSelectionMode(): boolean { return selectionMode; }

export function renderDownloadPanel(state?: AppState): string {
  return `<dialog id="dmh-download-manager" aria-labelledby="dmh-download-manager-title">
    <header><h2 id="dmh-download-manager-title">${textMarkup('下载管理')}</h2><button type="button" id="dmh-download-manager-close" ${attributeMarkup('aria-label', '关闭下载管理')} autofocus>${icons.close}</button></header>
    <section id="dmh-download-failures" aria-labelledby="dmh-download-failures-title" hidden>
      <h3 id="dmh-download-failures-title">${textMarkup('下载失败')}</h3>
      <p>${textMarkup('仅保留本页的失败记录。超时后，请先检查文件是否已保存。')}</p>
      <ul id="dmh-download-failure-list"></ul>
      <button id="dmh-download-failures-more" type="button">${textMarkup('显示更多')}</button>
    </section>
    <section aria-labelledby="dmh-destination-title"><h3 id="dmh-destination-title">${textMarkup('保存位置')}</h3>
      <p id="dmh-download-directory"></p><div class="dmh-download-controls"><button id="dmh-choose-directory" type="button">${textMarkup('选择文件夹')}</button><button id="dmh-browser-directory" type="button">${textMarkup('使用浏览器下载目录')}</button></div>
    </section>
    <section aria-labelledby="dmh-batch-title"><h3 id="dmh-batch-title">${textMarkup('批量下载')}</h3>
      <p>${textMarkup('已加载范围包含当前搜索中已显示的图片。已下载的图片会自动跳过。')}</p>
      <div class="dmh-download-controls"><button id="dmh-select-downloads" type="button">${textMarkup('选择图片')}</button><button id="dmh-select-all-downloads" type="button">${textMarkup('全选已加载')}</button><button id="dmh-clear-download-selection" type="button">${textMarkup('取消选择')}</button></div>
      <p id="dmh-download-selection-count"></p><div class="dmh-download-controls"><button id="dmh-batch-selected" type="button">${textMarkup('下载已选')}</button><button id="dmh-batch-loaded" type="button">${textMarkup('下载已加载')}</button><button id="dmh-batch-stop" type="button">${textMarkup('停止队列')}</button></div>
      <p id="dmh-batch-status" role="status" aria-live="polite"></p><progress id="dmh-batch-progress" max="1" value="0" ${attributeMarkup('aria-label', '下载进度')}></progress>
    </section>
    <section id="dmh-download-ugoira" aria-labelledby="dmh-download-ugoira-title"><h3 id="dmh-download-ugoira-title">${textMarkup('动图转换')}</h3>
      ${state ? `<div class="dmh-ugoira-settings">${renderUgoiraSettings(state.ugoiraConvert)}</div>` : ''}
    </section>
    <section aria-labelledby="dmh-history-title"><h3 id="dmh-history-title">${textMarkup('下载记录')}</h3>
      <div class="dmh-download-controls"><button id="dmh-export-downloads" type="button">${textMarkup('导出记录')}</button><button id="dmh-import-downloads" type="button">${textMarkup('导入记录')}</button><button id="dmh-clear-downloads" type="button">${textMarkup('清空记录')}</button><input id="dmh-import-download-file" type="file" accept=".json,application/json" hidden></div>
      <label class="dmh-history-search">${textMarkup('搜索下载记录')}<input id="dmh-download-history-search" type="search" ${attributeMarkup('placeholder', '图片 ID 或文件名')}></label>
      <p id="dmh-download-history-count"></p><ul id="dmh-download-history"></ul><button id="dmh-history-more" type="button">${textMarkup('显示更多')}</button>
    </section><p id="dmh-download-error" role="status" aria-live="polite"></p>
  </dialog>`;
}

function eligiblePosts(state: AppState): Post[] {
  return state.posts.filter(post => isHttpUrl(post.fileUrl || post.viewerUrl));
}

export function toggleDownloadSelection(id: string): void {
  if (selectedDownloadIds.has(id)) selectedDownloadIds.delete(id);
  else selectedDownloadIds.add(id);
  refreshSelection();
}

function refreshSelection(): void {
  document.getElementById('dmh-app')?.classList.toggle('dmh-selecting-downloads', selectionMode);
  for (const card of document.querySelectorAll<HTMLElement>('.dmh-card')) {
    const selected = selectedDownloadIds.has(card.dataset.id || '');
    card.classList.toggle('dmh-download-selected', selected);
    const checkbox = card.querySelector<HTMLInputElement>('.dmh-download-select');
    if (checkbox) checkbox.checked = selected;
  }
}

export function bindDownloadPanel(state: AppState): void {
  const get = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T | null;
  const dialog = get<HTMLDialogElement>('dmh-download-manager');
  const opener = get<HTMLButtonElement>('dmh-download-manager-open');
  if (!dialog || !opener) return;
  let historyLimit = 50;
  const error = (cause: unknown) => {
    const message = cause instanceof Error ? cause.message : String(cause);
    const output = get('dmh-download-error');
    if (output) output.textContent = t(message);
    showSnackbar(t(message));
  };
  const run = (action: () => Promise<unknown>) => {
    const output = get('dmh-download-error');
    if (output) output.textContent = '';
    void action().catch(error);
  };
  let countedPosts: Post[] | undefined;
  let countedLength = -1;
  let loadedCount = 0;
  let selectedCount = 0;
  let historyDirty = true;
  let failureLimit = FAILURE_PAGE_SIZE;
  let failureCount = -1;
  let failuresDirty = true;
  let renderedBatchRunning = false;
  let renderedLanguage = getLanguage();
  const failureList = get('dmh-download-failure-list');
  const failureSection = get('dmh-download-failures');
  const failureMore = get<HTMLButtonElement>('dmh-download-failures-more');
  let failureBadge: HTMLElement | null = null;
  const ensureFailureBadge = (): HTMLElement | null => {
    if (failureBadge && failureBadge.id === 'dmh-download-failure-badge') return failureBadge;
    const existing = get('dmh-download-failure-badge');
    if (existing && existing.id === 'dmh-download-failure-badge') {
      failureBadge = existing;
      return failureBadge;
    }
    if (typeof document.createElement !== 'function' || typeof opener.appendChild !== 'function') return null;
    const created = document.createElement('span');
    created.id = 'dmh-download-failure-badge';
    created.className = 'dmh-download-failure-badge';
    created.setAttribute('aria-hidden', 'true');
    created.hidden = true;
    opener.appendChild(created);
    failureBadge = created;
    return failureBadge;
  };
  // 角标与工具栏提示常驻，弹窗关闭时也要同步，用户才能看到失败数量。
  const updateFailureBadge = () => {
    const count = downloads.failures.size;
    if (failureCount === count) return;
    failureCount = count;
    failuresDirty = true;
    const badge = ensureFailureBadge();
    if (badge) {
      badge.textContent = count ? String(count) : '';
      badge.hidden = count === 0;
    }
    if (typeof opener.setAttribute === 'function') {
      const label = count ? `下载管理，${count} 张下载失败` : '下载管理';
      localizeAttribute(opener, 'aria-label', label);
      localizeAttribute(opener, 'data-dmh-tooltip', label);
    }
  };
  // 普通下载进度通知不需要扫描或排序失败列表。
  const renderFailures = () => {
    if (!failureList) return;
    if (!failuresDirty && renderedBatchRunning === downloads.batch.running && renderedLanguage === getLanguage()) return;
    failuresDirty = false;
    renderedBatchRunning = downloads.batch.running;
    renderedLanguage = getLanguage();
    if (failureSection) failureSection.hidden = downloads.failures.size === 0;
    const entries = [...downloads.failures.values()].sort((a, b) => b.failedAt - a.failedAt);
    failureList.innerHTML = entries.slice(0, failureLimit).map(failure => {
      const url = state.adapter.getPostUrl(failure.id);
      // 批量队列可能还在执行其他图片；是否禁用只看这一张是否正在重试下载。
      const disabled = downloads.isDownloading(failure.id);
      return `<li><a target="_blank" rel="noopener noreferrer" href="${escapeHtml(url)}">#${escapeHtml(failure.id)}</a><div><span>${escapeHtml(failure.filename)}</span><small>${escapeHtml(t(failure.message))}</small></div><button type="button" data-dmh-retry-failed="${escapeHtml(failure.id)}"${disabled ? ' disabled' : ''}>${escapeHtml(t('重试'))}</button></li>`;
    }).join('');
    if (failureMore) failureMore.hidden = entries.length <= failureLimit;
  };
  const render = () => {
    updateFailureBadge();
    if (!dialog.open) return;
    renderFailures();
    if (countedPosts !== state.posts || countedLength !== state.posts.length) {
      countedPosts = state.posts;
      countedLength = state.posts.length;
      const posts = eligiblePosts(state);
      loadedCount = posts.length;
      selectedCount = posts.filter(post => selectedDownloadIds.has(post.id)).length;
      const selectionCount = get('dmh-download-selection-count');
      if (selectionCount) localizeText(selectionCount, `已选择 ${selectedCount} 张 / 已加载 ${loadedCount} 张`);
    }
    const directory = get('dmh-download-directory');
    if (directory) directory.textContent = downloads.directoryName || t('浏览器默认下载目录');
    const selected = get<HTMLButtonElement>('dmh-batch-selected');
    if (selected) selected.disabled = downloads.batch.running || selectedCount === 0;
    const loaded = get<HTMLButtonElement>('dmh-batch-loaded');
    if (loaded) loaded.disabled = downloads.batch.running || loadedCount === 0;
    const stop = get<HTMLButtonElement>('dmh-batch-stop');
    if (stop) stop.disabled = !downloads.batch.running || downloads.batch.stopping;
    for (const id of ['dmh-choose-directory', 'dmh-browser-directory', 'dmh-import-downloads', 'dmh-clear-downloads']) {
      const button = get<HTMLButtonElement>(id);
      if (button) button.disabled = downloads.batch.running;
    }
    const batch = downloads.batch;
    const status = get('dmh-batch-status');
    const processed = batch.completed + batch.skipped + batch.failed;
    if (status) status.textContent = batch.total ? `${t(batch.running ? (batch.stopping ? '正在停止' : '正在下载') : '队列已结束')} · ${processed}/${batch.total} · ${t('跳过')} ${batch.skipped} · ${t('失败')} ${batch.failed}` : t('尚无下载任务');
    const progress = get<HTMLProgressElement>('dmh-batch-progress');
    if (progress) { progress.max = batch.total || 1; progress.value = processed; }
    const warning = get('dmh-download-error');
    if (warning && downloads.persistenceError) warning.textContent = t(downloads.persistenceError);
    if (!historyDirty) return;
    historyDirty = false;
    const query = get<HTMLInputElement>('dmh-download-history-search')?.value.trim().toLowerCase() || '';
    const records = query ? downloads.records.filter(record => `${record.id} ${record.filename}`.toLowerCase().includes(query)) : downloads.records;
    const historyCount = get('dmh-download-history-count');
    if (historyCount) localizeText(historyCount, `共 ${downloads.records.length} 条记录，匹配 ${records.length} 条`);
    const list = get('dmh-download-history');
    if (list) list.innerHTML = records.length ? records.slice(0, historyLimit).map(record => `<li><a target="_blank" rel="noopener noreferrer" href="${escapeHtml(state.adapter.getPostUrl(record.id))}">#${escapeHtml(record.id)}</a><span>${escapeHtml(record.filename)}</span><time>${escapeHtml(new Date(record.downloadedAt).toLocaleString())}</time></li>`).join('') : `<li>${t('暂无下载记录')}</li>`;
    const more = get<HTMLButtonElement>('dmh-history-more');
    if (more) more.hidden = records.length <= historyLimit;
  };
  opener.addEventListener('click', () => {
    dialog.showModal();
    countedPosts = undefined;
    historyDirty = true;
    render();
  });
  get('dmh-download-manager-close')?.addEventListener('click', () => dialog.close());
  dialog.addEventListener('close', () => {
    countedPosts = undefined;
    opener.focus();
  });
  dialog.addEventListener('keydown', event => event.stopPropagation());
  get('dmh-select-downloads')?.addEventListener('click', () => {
    selectionMode = true;
    refreshSelection();
    dialog.close();
  });
  get('dmh-select-all-downloads')?.addEventListener('click', () => {
    selectionMode = true;
    eligiblePosts(state).forEach(post => selectedDownloadIds.add(post.id));
    refreshSelection();
    countedPosts = undefined;
    render();
  });
  get('dmh-clear-download-selection')?.addEventListener('click', () => {
    selectionMode = false;
    selectedDownloadIds.clear();
    refreshSelection();
    countedPosts = undefined;
    render();
  });
  get('dmh-choose-directory')?.addEventListener('click', () => run(async () => { await downloads.chooseDirectory(); render(); }));
  get('dmh-browser-directory')?.addEventListener('click', () => run(async () => { await downloads.useBrowserDirectory(); render(); }));
  const batch = (selectedOnly: boolean) => {
    const posts = eligiblePosts(state).filter(post => !selectedOnly || selectedDownloadIds.has(post.id));
    run(async () => {
      await downloads.ready();
      if (downloads.directoryName) await downloads.prepareDirectory();
      const templates = state.downloadFilenameTemplates;
      await downloads.downloadBatch(posts.map(post => ({ post, filename: () => buildDownloadFilename(post, templates) })));
      render();
    });
  };
  get('dmh-batch-selected')?.addEventListener('click', () => batch(true));
  get('dmh-batch-loaded')?.addEventListener('click', () => batch(false));
  get('dmh-batch-stop')?.addEventListener('click', () => downloads.stopBatch());
  get('dmh-download-history-search')?.addEventListener('input', () => { historyLimit = 50; historyDirty = true; render(); });
  get('dmh-history-more')?.addEventListener('click', () => { historyLimit += 50; historyDirty = true; render(); });
  failureMore?.addEventListener('click', () => { failureLimit += FAILURE_PAGE_SIZE; failuresDirty = true; render(); });
  failureList?.addEventListener('click', event => {
    const target = event.target as HTMLElement | null;
    const button = target && typeof target.closest === 'function'
      ? target.closest<HTMLElement>('[data-dmh-retry-failed]')
      : null;
    if (!button || button.hasAttribute('disabled')) return;
    const id = button.getAttribute('data-dmh-retry-failed') || '';
    if (!id || downloads.isDownloading(id) || !downloads.failures.has(id)) return;
    run(async () => { await downloads.retryFailed(id); render(); });
  });
  get('dmh-import-downloads')?.addEventListener('click', () => get<HTMLInputElement>('dmh-import-download-file')?.click());
  get('dmh-import-download-file')?.addEventListener('change', event => {
    const input = event.currentTarget as HTMLInputElement;
    const file = input.files?.[0];
    if (file) run(async () => { await downloads.importHistory(await file.text()); input.value = ''; render(); });
  });
  get('dmh-export-downloads')?.addEventListener('click', () => {
    const url = URL.createObjectURL(new Blob([downloads.exportHistory()], { type: 'application/json' }));
    const link = document.createElement('a');
    link.href = url;
    link.download = `danbooru-download-history-${new Date().toISOString().slice(0, 10)}.json`;
    link.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  });
  get('dmh-clear-downloads')?.addEventListener('click', () => {
    if (window.confirm(t('清空下载记录？已保存的文件会保留。'))) run(async () => { await downloads.clearHistory(); render(); });
  });
  let scheduledRender = 0;
  downloads.subscribe(change => {
    // 卡片和查看器的状态同步不依赖管理弹窗，也不等待下一帧。
    if (change) refreshDownloadButtons('postId' in change ? change.postId : undefined);
    if (change?.history) historyDirty = true;
    if (change && 'postId' in change && downloads.failures.has(change.postId)) failuresDirty = true;
    updateFailureBadge();
    if (!dialog.open) return;
    if (typeof requestAnimationFrame !== 'function') {
      render();
      return;
    }
    if (scheduledRender) return;
    scheduledRender = requestAnimationFrame(() => {
      scheduledRender = 0;
      render();
    });
  });
  window.addEventListener('beforeunload', event => {
    if (downloads.batch.running) { event.preventDefault(); event.returnValue = ''; }
  });
  run(async () => { await downloads.ready(); render(); });
}
