import type { Post } from '../adapters/types';
import type { AppState } from '../core/state';
import { downloads, type DownloadProgress } from '../core/downloads';
import { buildDownloadFilename, openPostInViewer, showSnackbar } from '../core/viewer';
import { isHttpUrl } from '../utils/url';
import { escapeHtml } from '../utils/escape';
import { icons } from './icons';
import { attributeMarkup, textMarkup, localizeText, localizeAttribute, getLanguage, t } from './i18n';
import {
  downloadProgressPercent,
  formatDownloadBytes,
  refreshDownloadButtons,
} from './downloadButtons';
import { renderUgoiraSettings } from './ugoiraSettings';

export const selectedDownloadIds = new Set<string>();
let selectionMode = false;
const FAILURE_PAGE_SIZE = 20;

export function isDownloadSelectionMode(): boolean { return selectionMode; }

export function renderDownloadPanel(state?: AppState): string {
  return `<dialog class="dmh-settings-editor dmh-download-manager" id="dmh-download-manager" aria-labelledby="dmh-download-manager-title">
    <div class="dmh-settings-header">
      <h2 id="dmh-download-manager-title">${textMarkup('下载管理')}</h2>
      <button class="dmh-settings-close" type="button" id="dmh-download-manager-close" ${attributeMarkup('aria-label', '关闭下载管理')} autofocus>${icons.close}</button>
    </div>
    <div class="dmh-download-tabs" role="tablist" ${attributeMarkup('aria-label', '下载管理功能')}>
      <button class="dmh-download-tab" id="dmh-download-tab-manager" type="button" role="tab" aria-selected="true" aria-controls="dmh-download-pane-manager" data-download-tab="manager" tabindex="0">${textMarkup('下载管理')}</button>
      <button class="dmh-download-tab" id="dmh-download-tab-history" type="button" role="tab" aria-selected="false" aria-controls="dmh-download-pane-history" data-download-tab="history" tabindex="-1">${textMarkup('下载记录')}</button>
      <button class="dmh-download-tab" id="dmh-download-tab-ugoira" type="button" role="tab" aria-selected="false" aria-controls="dmh-download-pane-ugoira" data-download-tab="ugoira" tabindex="-1">${textMarkup('动图转换')}</button>
    </div>
    <div class="dmh-settings-editor-content dmh-download-content">
      <section class="dmh-download-pane" id="dmh-download-pane-manager" role="tabpanel" aria-labelledby="dmh-download-tab-manager" data-download-pane="manager" tabindex="0">
        <section class="dmh-settings-group" aria-labelledby="dmh-destination-title">
          <h3 class="dmh-settings-group-title" id="dmh-destination-title">${textMarkup('保存位置')}</h3>
          <p class="dmh-setting-help">${textMarkup('默认保存到浏览器下载目录，也可选择本地文件夹。')}</p>
          <p id="dmh-download-directory" class="dmh-download-directory"></p>
          <div class="dmh-download-controls">
            <button class="dmh-blacklist-save" id="dmh-choose-directory" type="button">${textMarkup('选择文件夹')}</button>
            <button class="dmh-template-reset" id="dmh-browser-directory" type="button">${textMarkup('使用浏览器下载目录')}</button>
          </div>
        </section>
        <section class="dmh-settings-group" aria-labelledby="dmh-batch-title">
          <h3 class="dmh-settings-group-title" id="dmh-batch-title">${textMarkup('批量下载')}</h3>
          <p class="dmh-setting-help">${textMarkup('已加载范围包含当前搜索中已显示的图片。已下载的图片会自动跳过。')}</p>
          <div class="dmh-download-controls">
            <button class="dmh-template-reset" id="dmh-select-downloads" type="button">${textMarkup('选择图片')}</button>
            <button class="dmh-template-reset" id="dmh-select-all-downloads" type="button">${textMarkup('全选已加载')}</button>
            <button class="dmh-template-reset" id="dmh-clear-download-selection" type="button">${textMarkup('取消选择')}</button>
          </div>
          <p class="dmh-setting-help dmh-download-status" id="dmh-download-selection-count" role="status" aria-live="polite"></p>
          <div class="dmh-download-controls">
            <button class="dmh-blacklist-save" id="dmh-batch-selected" type="button">${textMarkup('下载已选')}</button>
            <button class="dmh-blacklist-save" id="dmh-batch-loaded" type="button">${textMarkup('下载已加载')}</button>
            <button class="dmh-template-reset" id="dmh-batch-stop" type="button">${textMarkup('停止队列')}</button>
          </div>
          <div class="dmh-download-activity" id="dmh-download-activity" hidden>
            <p class="dmh-setting-label dmh-download-activity-label" id="dmh-download-activity-label"></p>
            <progress id="dmh-download-progress" max="100" value="0" ${attributeMarkup('aria-label', '下载进度')}></progress>
            <p class="dmh-setting-help dmh-download-status" id="dmh-download-activity-detail"></p>
          </div>
          <div class="dmh-download-progress">
            <p class="dmh-setting-help dmh-download-status" id="dmh-batch-status" role="status" aria-live="polite"></p>
            <progress id="dmh-batch-progress" max="1" value="0" ${attributeMarkup('aria-label', '下载进度')}></progress>
          </div>
        </section>
        <section class="dmh-settings-group" id="dmh-download-failures" aria-labelledby="dmh-download-failures-title" hidden>
          <h3 class="dmh-settings-group-title" id="dmh-download-failures-title">${textMarkup('下载失败')}</h3>
          <p class="dmh-setting-help">${textMarkup('仅保留本页的失败记录。超时后，请先检查文件是否已保存。')}</p>
          <ul class="dmh-download-failure-list" id="dmh-download-failure-list"></ul>
          <div class="dmh-download-controls">
            <button class="dmh-template-reset" id="dmh-download-failures-more" type="button">${textMarkup('显示更多')}</button>
          </div>
        </section>
      </section>
      <section class="dmh-download-pane" id="dmh-download-pane-history" role="tabpanel" aria-labelledby="dmh-download-tab-history" data-download-pane="history" tabindex="0" hidden>
        <section class="dmh-settings-group" aria-labelledby="dmh-history-title">
          <h3 class="dmh-settings-group-title" id="dmh-history-title">${textMarkup('下载记录')}</h3>
          <div class="dmh-download-controls">
            <button class="dmh-template-reset" id="dmh-export-downloads" type="button">${textMarkup('导出记录')}</button>
            <button class="dmh-template-reset" id="dmh-import-downloads" type="button">${textMarkup('导入记录')}</button>
            <button class="dmh-template-reset dmh-download-danger" id="dmh-clear-downloads" type="button">${textMarkup('清空记录')}</button>
            <input id="dmh-import-download-file" type="file" accept=".json,application/json" hidden>
          </div>
          <label class="dmh-history-search" for="dmh-download-history-search">
            <span class="dmh-setting-label">${textMarkup('搜索下载记录')}</span>
            <input id="dmh-download-history-search" type="search" ${attributeMarkup('placeholder', '图片 ID 或文件名')}>
          </label>
          <p class="dmh-setting-help dmh-download-status" id="dmh-download-history-count"></p>
          <ul class="dmh-download-history-list" id="dmh-download-history"></ul>
          <div class="dmh-download-controls">
            <button class="dmh-template-reset" id="dmh-history-more" type="button">${textMarkup('显示更多')}</button>
          </div>
        </section>
      </section>
      <section class="dmh-download-pane" id="dmh-download-pane-ugoira" role="tabpanel" aria-labelledby="dmh-download-tab-ugoira" data-download-pane="ugoira" tabindex="0" hidden>
        <section class="dmh-settings-group" id="dmh-download-ugoira" aria-labelledby="dmh-download-ugoira-title">
          <h3 class="dmh-settings-group-title" id="dmh-download-ugoira-title">${textMarkup('动图转换')}</h3>
          ${state ? `<div class="dmh-ugoira-settings">${renderUgoiraSettings(state.ugoiraConvert)}</div>` : ''}
        </section>
      </section>
      <p class="dmh-download-error" id="dmh-download-error" role="status" aria-live="polite"></p>
    </div>
  </dialog>`;
}

function eligiblePosts(state: AppState): Post[] {
  return state.posts.filter(post => isHttpUrl(post.fileUrl || post.viewerUrl));
}

function describeDownloadActivity(progress: DownloadProgress): { label: string; detail: string } {
  const phase = progress.phase === 'converting'
    ? t('动图转换中')
    : progress.phase === 'saving'
      ? t('正在保存文件')
      : t('正在下载');
  const label = `${phase} · #${progress.postId}${progress.filename ? ` · ${progress.filename}` : ''}`;
  const percent = downloadProgressPercent(progress);
  if (progress.phase === 'converting') {
    return { label, detail: percent === null ? t('动图转换中...') : `${percent}%` };
  }
  if (progress.phase === 'saving') return { label, detail: t('正在保存文件...') };
  if (percent !== null) {
    return {
      label,
      detail: `${formatDownloadBytes(progress.loaded)} / ${formatDownloadBytes(progress.total)} · ${percent}%`,
    };
  }
  if (progress.loaded > 0) {
    return {
      label,
      detail: t(`已接收 ${formatDownloadBytes(progress.loaded)}，总大小未知`),
    };
  }
  return { label, detail: t('未提供下载进度，请查看浏览器下载栏。') };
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
  type DownloadTab = 'manager' | 'history' | 'ugoira';
  let activeTab: DownloadTab = 'manager';
  const tabs = Array.from(dialog.querySelectorAll<HTMLButtonElement>('[role="tab"]'));
  const panes = Array.from(dialog.querySelectorAll<HTMLElement>('[role="tabpanel"]'));
  const selectTab = (name: DownloadTab, focus = false) => {
    activeTab = name;
    for (const tab of tabs) {
      const selected = tab.dataset.downloadTab === activeTab;
      tab.setAttribute('aria-selected', String(selected));
      tab.tabIndex = selected ? 0 : -1;
      if (selected && focus) tab.focus();
    }
    for (const pane of panes) pane.hidden = pane.dataset.downloadPane !== activeTab;
  };
  tabs.forEach((tab, index) => {
    tab.addEventListener('click', () => {
      const name = tab.dataset.downloadTab as DownloadTab | undefined;
      if (name) selectTab(name);
    });
    tab.addEventListener('keydown', (event) => {
      let next: number;
      if (event.key === 'ArrowRight') next = (index + 1) % tabs.length;
      else if (event.key === 'ArrowLeft') next = (index - 1 + tabs.length) % tabs.length;
      else if (event.key === 'Home') next = 0;
      else if (event.key === 'End') next = tabs.length - 1;
      else return;
      event.preventDefault();
      const name = tabs[next]?.dataset.downloadTab as DownloadTab | undefined;
      if (name) selectTab(name, true);
    });
  });
  selectTab(activeTab);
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
      return `<li><a target="_blank" rel="noopener noreferrer" href="${escapeHtml(url)}">#${escapeHtml(failure.id)}</a><div><span>${escapeHtml(failure.filename)}</span><small>${escapeHtml(t(failure.message))}</small></div><span class="dmh-download-failure-actions"><button class="dmh-template-reset dmh-download-retry" type="button" data-dmh-retry-failed="${escapeHtml(failure.id)}"${disabled ? ' disabled' : ''}>${escapeHtml(t('重试'))}</button><button class="dmh-template-reset dmh-download-dismiss" type="button" data-dmh-dismiss-failed="${escapeHtml(failure.id)}" ${attributeMarkup('aria-label', '忽略下载失败')}${disabled ? ' disabled' : ''}>${escapeHtml(t('忽略'))}</button></span></li>`;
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
    const activeProgress = downloads.activeProgress();
    const currentTransfer = activeProgress.at(-1);
    const activity = get('dmh-download-activity');
    if (activity) {
      activity.hidden = !currentTransfer;
      if (currentTransfer) {
        const text = describeDownloadActivity(currentTransfer);
        const label = get('dmh-download-activity-label');
        const detail = get('dmh-download-activity-detail');
        if (label) label.textContent = text.label;
        if (detail) detail.textContent = text.detail;
        const transferProgress = get<HTMLProgressElement>('dmh-download-progress');
        if (transferProgress) {
          const percent = downloadProgressPercent(currentTransfer);
          if (percent === null) transferProgress.removeAttribute('value');
          else {
            transferProgress.max = 100;
            transferProgress.value = percent;
          }
        }
      }
    }
    const batch = downloads.batch;
    const status = get('dmh-batch-status');
    const processed = batch.completed + batch.skipped + batch.failed + batch.ignored;
    if (status) {
      const ignored = batch.ignored ? ` · ${t('忽略')} ${batch.ignored}` : '';
      status.textContent = batch.total
        ? `${t(batch.running ? (batch.stopping ? '正在停止' : '正在下载') : '队列已结束')} · ${processed}/${batch.total} · ${t('跳过')} ${batch.skipped} · ${t('失败')} ${batch.failed}${ignored}`
        : t('尚无下载任务');
    }
    const progress = get<HTMLProgressElement>('dmh-batch-progress');
    if (progress) {
      progress.hidden = batch.total === 0;
      progress.max = batch.total || 1;
      progress.value = processed;
    }
    const warning = get('dmh-download-error');
    if (warning && downloads.persistenceError) warning.textContent = t(downloads.persistenceError);
    if (!historyDirty) return;
    historyDirty = false;
    const query = get<HTMLInputElement>('dmh-download-history-search')?.value.trim().toLowerCase() || '';
    const records = query ? downloads.records.filter(record => `${record.id} ${record.filename}`.toLowerCase().includes(query)) : downloads.records;
    const historyCount = get('dmh-download-history-count');
    if (historyCount) localizeText(historyCount, `共 ${downloads.records.length} 条记录，匹配 ${records.length} 条`);
    const list = get('dmh-download-history');
    if (list) list.innerHTML = records.length ? records.slice(0, historyLimit).map(record => `<li><a data-dmh-open-post="${escapeHtml(record.id)}" target="_blank" rel="noopener noreferrer" href="${escapeHtml(state.adapter.getPostUrl(record.id))}">#${escapeHtml(record.id)}</a><span>${escapeHtml(record.filename)}</span><time>${escapeHtml(new Date(record.downloadedAt).toLocaleString())}</time></li>`).join('') : `<li>${t('暂无下载记录')}</li>`;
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
  const historyList = get('dmh-download-history');
  historyList?.addEventListener('click', (event) => {
    const target = event.target as HTMLElement | null;
    const link = target && typeof target.closest === 'function'
      ? target.closest<HTMLAnchorElement>('a[data-dmh-open-post]')
      : null;
    if (!link || event.defaultPrevented || event.button !== 0) return;
    if (event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
    const postId = link.dataset.dmhOpenPost || '';
    if (!postId) return;
    event.preventDefault();
    dialog.close();
    void openPostInViewer(state, postId);
  });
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
  failureList?.addEventListener('click', (event) => {
    const target = event.target as HTMLElement | null;
    const button = target && typeof target.closest === 'function'
      ? target.closest<HTMLElement>('[data-dmh-dismiss-failed]')
      : null;
    if (!button || button.hasAttribute('disabled')) return;
    const id = button.getAttribute('data-dmh-dismiss-failed') || '';
    if (!id || downloads.isDownloading(id)) return;
    if (downloads.dismissFailure(id)) render();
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
    const progressOnly = Boolean(change && 'progress' in change && change.progress);
    if (!progressOnly) failuresDirty = true;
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
