import type { Post } from '../adapters/types';
import { downloadNotice, notifyBatch, notifyFile } from './downloadNotice';
import { saveShowDownloaded, saveSkipDownloaded, saveBatchZip, type AppState } from '../core/state';
import { DIRECTORY_RESTORE_ERROR, DirectoryAccessError, downloads } from '../core/downloads';
import { buildDownloadFilename, openPostInViewer, showExternalViewerPost, showSnackbar, updateHistoryNavigation } from '../core/viewer';
import { HistorySequence } from '../core/historySequence';
import { createDownloadSelection } from './downloadSelection';
import { sharedHistoryHost } from '../core/sharedHistory';
import { DownloadScope } from '../core/downloadScope';
import { escapeHtml } from '../utils/escape';
import { icons } from './icons';
import { attributeMarkup, textMarkup, localizeText, localizeAttribute, getLanguage, t } from './i18n';
import { refreshDownloadButtons } from './downloadButtons';
import { bindDownloadRecovery, recoveryMarkup } from './downloadRecovery';
import { bindDownloadToolbar } from './downloadToolbar';
import { bindDownloadTasks } from './downloadTasks';
import { bindDownloadDirectory } from './downloadDirectory';
import { bindDownloadHistory, renderHistoryList } from './downloadHistory';
import { renderUgoiraSettings } from './ugoiraSettings';

const FAILURE_PAGE_SIZE = 20;

export function renderDownloadPanel(state?: AppState): string {
  return `<dialog class="dmh-settings-editor dmh-download-manager" id="dmh-download-manager" aria-labelledby="dmh-download-manager-title">
    <div class="dmh-settings-header">
      <h2 id="dmh-download-manager-title">${textMarkup('下载管理')}</h2>
      <button class="dmh-settings-close" type="button" id="dmh-download-manager-close" ${attributeMarkup('aria-label', '关闭下载管理')} autofocus>${icons.close}</button>
    </div>
    <div class="dmh-download-tabs" role="tablist" ${attributeMarkup('aria-label', '下载管理功能')}>
      <button class="dmh-download-tab" id="dmh-download-tab-manager" type="button" role="tab" aria-selected="true" aria-controls="dmh-download-pane-manager" data-download-tab="manager" tabindex="0">${textMarkup('下载任务')}</button>
      <button class="dmh-download-tab" id="dmh-download-tab-history" type="button" role="tab" aria-selected="false" aria-controls="dmh-download-pane-history" data-download-tab="history" tabindex="-1">${textMarkup('下载记录')}</button>
      <button class="dmh-download-tab" id="dmh-download-tab-settings" type="button" role="tab" aria-selected="false" aria-controls="dmh-download-pane-settings" data-download-tab="settings" tabindex="-1">${textMarkup('下载设置')}</button>
    </div>
    <div class="dmh-settings-editor-content dmh-download-content" id="dmh-download-content">
      <section class="dmh-download-pane" id="dmh-download-pane-manager" role="tabpanel" aria-labelledby="dmh-download-tab-manager" data-download-pane="manager" tabindex="0">
        <div class="dmh-settings-group dmh-destination-summary">
          <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true">
            <path d="M3 7V5a2 2 0 0 1 2-2h5l3 3h6a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7Z"/>
          </svg>
          <div>
            <p class="dmh-download-directory" id="dmh-directory-summary" dir="auto"></p>
            <span class="dmh-setting-help" id="dmh-summary-kind">${textMarkup('保存位置')}</span>
          </div>
          <button class="dmh-template-reset" id="dmh-edit-directory" type="button" aria-controls="dmh-download-pane-settings" ${attributeMarkup('aria-label', '修改保存位置')}>${textMarkup('修改')}</button>
        </div>
        ${recoveryMarkup()}
        <div id="dmh-empty-tasks" hidden>
          ${icons.download}
          <strong>${textMarkup('尚无下载任务')}</strong>
          <span class="dmh-setting-help">${textMarkup('选择图片即可批量下载')}</span>
          <button class="dmh-template-reset" id="dmh-select-downloads" type="button">${textMarkup('选择图片')}</button>
        </div>
        <section class="dmh-settings-group" id="dmh-download-tasks" aria-labelledby="dmh-download-tasks-title" hidden>
          <div class="dmh-queue-row">
            <h3 class="dmh-settings-group-title" id="dmh-download-tasks-title">${textMarkup('下载任务')} <small id="dmh-download-task-count"></small></h3>
            <button class="dmh-template-reset" id="dmh-batch-stop" type="button" hidden>${textMarkup('停止队列')}</button>
          </div>
          <div class="dmh-download-progress" id="dmh-queue-summary" hidden>
            <p class="dmh-setting-help dmh-download-status" id="dmh-batch-status" role="status" aria-live="polite"></p>
            <progress id="dmh-batch-progress" max="1" value="0" ${attributeMarkup('aria-label', '下载进度')}></progress>
          </div>
          <ul id="dmh-download-task-list"></ul>
          <button class="dmh-template-reset" id="dmh-download-tasks-more" type="button">${textMarkup('显示更多')}</button>
        </section>
        <section class="dmh-settings-group" id="dmh-archive-failure" hidden>
          <h3 class="dmh-settings-group-title">${textMarkup('压缩包未保存')}</h3>
          <p class="dmh-setting-help" id="dmh-archive-message" role="alert"></p>
          <div class="dmh-download-controls">
            <button class="dmh-blacklist-save" type="button" id="dmh-archive-retry">${textMarkup('重新打包')}</button>
            <button class="dmh-template-reset" type="button" id="dmh-archive-dismiss">${textMarkup('忽略')}</button>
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
        <div class="dmh-settings-group">
          <div class="dmh-history-tools">
            <label class="dmh-history-search">
              <input id="dmh-download-history-search" type="search" ${attributeMarkup('aria-label', '搜索下载记录')} ${attributeMarkup('placeholder', '图片 ID、文件名或压缩包名称')}>
            </label>
            <button class="dmh-template-reset" id="dmh-history-actions" type="button" popovertarget="dmh-history-menu" ${attributeMarkup('aria-label', '记录操作')} ${attributeMarkup('title', '记录操作')}>•••</button>
            <div id="dmh-history-menu" popover>
              <button class="dmh-template-reset" id="dmh-export-downloads" type="button">${textMarkup('导出记录')}</button>
              <button class="dmh-template-reset" id="dmh-import-downloads" type="button">${textMarkup('导入记录')}</button>
              <button class="dmh-template-reset dmh-download-danger" id="dmh-clear-downloads" type="button">${textMarkup('清空记录')}</button>
              <input id="dmh-import-download-file" type="file" accept=".json,application/json" hidden>
            </div>
          </div>
          ${renderHistoryList()}
        </div>
      </section>
      <section class="dmh-download-pane" id="dmh-download-pane-settings" role="tabpanel" aria-labelledby="dmh-download-tab-settings" data-download-pane="settings" tabindex="0" hidden>
        <section class="dmh-settings-group dmh-folder-settings" aria-labelledby="dmh-destination-title">
          <h3 class="dmh-settings-group-title" id="dmh-destination-title">${textMarkup('保存位置')}</h3>
          <p id="dmh-download-directory" class="dmh-download-directory" dir="auto"></p>
          <p class="dmh-setting-help" id="dmh-directory-status" role="status"></p>
          <div class="dmh-download-controls">
            <button class="dmh-blacklist-save" id="dmh-choose-directory" type="button" aria-describedby="dmh-directory-hint">${textMarkup('选择文件夹')}</button>
            <button class="dmh-template-reset" id="dmh-grant-directory" type="button" hidden>${textMarkup('授权写入')}</button>
            <button class="dmh-template-reset" id="dmh-browser-directory" type="button">${textMarkup('使用浏览器下载目录')}</button>
          </div>
          <p class="dmh-setting-help" id="dmh-directory-warning" role="alert"></p>
          <p class="dmh-setting-help" id="dmh-directory-hint"></p>
        </section>
        <section class="dmh-settings-group" id="dmh-download-ugoira" aria-labelledby="dmh-download-ugoira-title">
          <h3 class="dmh-settings-group-title" id="dmh-download-ugoira-title">${textMarkup('下载方式')}</h3>
          <div class="dmh-setting-row">
            <span class="dmh-setting-label" id="dmh-batch-mode-label">${textMarkup('批量下载方式')}</span>
            <div class="dmh-download-choices" id="dmh-batch-mode" role="radiogroup" aria-labelledby="dmh-batch-mode-label">
              <label><input type="radio" name="dmh-batch-mode" value="individual"${state?.batchZip ? '' : ' checked'}>${textMarkup('逐个下载')}</label>
              <label><input type="radio" name="dmh-batch-mode" value="zip"${state?.batchZip ? ' checked' : ''}>${textMarkup('打包为 ZIP')}</label>
            </div>
          </div>
          <div class="dmh-setting-row">
            <span class="dmh-setting-copy"><span class="dmh-setting-label">${textMarkup('跳过已下载的图片')}</span>
              <span class="dmh-setting-help">${textMarkup('仅限批量下载')}</span></span>
            <label class="dmh-setting-switch" ${attributeMarkup('aria-label', '跳过已下载的图片')}>
              <input id="dmh-skip-downloaded" type="checkbox" ${state?.skipDownloaded ? 'checked' : ''}>
              <span class="dmh-setting-switch-track" aria-hidden="true"></span>
            </label>
          </div>
          <div class="dmh-setting-row">
            <span class="dmh-setting-label">${textMarkup('显示已下载标记')}</span>
            <label class="dmh-setting-switch" ${attributeMarkup('aria-label', '显示已下载标记')}>
              <input id="dmh-show-downloaded" type="checkbox" ${state?.showDownloaded !== false ? 'checked' : ''}>
              <span class="dmh-setting-switch-track" aria-hidden="true"></span>
            </label>
          </div>
          ${state ? `<div class="dmh-ugoira-settings">${renderUgoiraSettings(state.ugoiraConvert)}</div>` : ''}
          <button class="dmh-setting-editor-button" id="dmh-download-settings-templates" type="button" aria-haspopup="dialog" aria-controls="dmh-download-editor">
            <span>${textMarkup('下载文件名模板')}</span><span aria-hidden="true">›</span>
          </button>
        </section>
      </section>
      <p class="dmh-download-error" id="dmh-download-error" role="status" aria-live="polite"></p>
    </div>
  </dialog>
  <dialog id="dmh-download-options" ${attributeMarkup('aria-label', '下载方式')}>
    <button type="button" class="dmh-template-reset" id="dmh-individual">${textMarkup('逐个下载')}</button>
    <button type="button" class="dmh-template-reset" id="dmh-archive">${textMarkup('打包为 ZIP')}</button>
  </dialog>
  <dialog id="dmh-batch-confirm" class="dmh-settings-editor" aria-labelledby="dmh-confirm-title">
    <div class="dmh-settings-editor-content">
      <h2 id="dmh-confirm-title">${textMarkup('打包为 ZIP')}</h2>
      <dl>
        <dt>${textMarkup('可下载总数')}</dt><dd id="dmh-confirm-total"></dd>
        <dt>${textMarkup('已下载')}</dt><dd id="dmh-confirm-saved"></dd>
        <dt>${textMarkup('正在下载')}</dt><dd id="dmh-confirm-running"></dd>
        <dt>${textMarkup('等待下载')}</dt><dd id="dmh-confirm-queued"></dd>
        <dt id="dmh-confirm-count-label">${textMarkup('本次打包')}</dt><dd id="dmh-confirm-pending"></dd>
        <dt>${textMarkup('保存位置')}</dt><dd id="dmh-confirm-directory"></dd>
      </dl>
      <div id="dmh-zip-fields">
        <label><input type="text" id="dmh-zip-name" maxlength="120" ${attributeMarkup('aria-label', '压缩包名称')}>.zip</label>
        <label><input type="checkbox" id="dmh-zip-saved">${textMarkup('包含已下载的帖子')}</label>
        <small id="dmh-zip-format"></small>
      </div>
      <p class="dmh-setting-help" id="dmh-confirm-note"></p>
      <div class="dmh-download-controls">
        <button class="dmh-template-reset" id="dmh-confirm-cancel" type="button" autofocus>${textMarkup('取消')}</button>
        <button class="dmh-blacklist-save" id="dmh-confirm-start" type="button">${textMarkup('开始下载')}</button>
      </div>
    </div>
  </dialog>`;
}

export function bindDownloadPanel(state: AppState): void {
  const get = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T | null;
  const dialog = get<HTMLDialogElement>('dmh-download-manager');
  const opener = get<HTMLButtonElement>('dmh-download-manager-open');
  if (!dialog || !opener) return;
  const selection = createDownloadSelection(state);
  state.downloadSelection = selection;
  selection.setBusy(downloads.batch.running);
  const skip = get<HTMLInputElement>('dmh-skip-downloaded');
  skip?.addEventListener('change', () => {
    state.skipDownloaded = skip.checked;
    saveSkipDownloaded(skip.checked);
  });
  const marker = get<HTMLInputElement>('dmh-show-downloaded');
  marker?.addEventListener('change', () => {
    state.showDownloaded = marker.checked;
    saveShowDownloaded(marker.checked);
    const app = get('dmh-app');
    if (app) app.dataset.showDownloaded = String(marker.checked);
  });
  get('dmh-batch-mode')?.addEventListener('change', event => {
    state.batchZip = (event.target as HTMLInputElement).value === 'zip';
    saveBatchZip(state.batchZip);
    selection.updateCount();
  });
  const menu = get('dmh-history-menu');
  menu?.addEventListener('click', event => {
    if ((event.target as Element).closest('button')) menu.hidePopover();
  });
  let preparingBatch = false;
  const updateToolbar = bindDownloadToolbar(opener, dialog);
  const tasks = bindDownloadTasks(id => state.adapter.getPostUrl(id));
  const historyMessage = get('dmh-history-message');
  let previewRequest: AbortController | undefined;
  const cancelPending = () => {
    previewRequest?.abort();
    previewRequest = undefined;
    if (historyMessage) localizeText(historyMessage, '');
    state.resumeDownloadPreview = undefined;
  };
  const history = bindDownloadHistory(id => state.adapter.getPostUrl(id), cancelPending);
  type DownloadTab = 'manager' | 'history' | 'settings';
  let activeTab: DownloadTab = 'manager';
  const tabs = Array.from(dialog.querySelectorAll<HTMLButtonElement>('[role="tab"]'));
  const panes = Array.from(dialog.querySelectorAll<HTMLElement>('[role="tabpanel"]'));
  const content = get('dmh-download-content');
  const selectTab = (name: DownloadTab, focus = false) => {
    if (name !== 'history') cancelPending();
    if (name !== activeTab && content) content.scrollTop = 0;
    activeTab = name;
    for (const tab of tabs) {
      const selected = tab.dataset.downloadTab === activeTab;
      tab.setAttribute('aria-selected', String(selected));
      tab.tabIndex = selected ? 0 : -1;
      if (selected && focus) tab.focus();
    }
    for (const pane of panes) pane.hidden = pane.dataset.downloadPane !== activeTab;
    if (dialog.open && name === 'manager') tasks?.render(preparingBatch);
    if (dialog.open && name === 'history') history.render();
    if (dialog.open) directory.render(name !== 'history', preparingBatch || downloads.batch.running);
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
  const directory = bindDownloadDirectory(() => {
    selection.setBusy(directory.busy || preparingBatch || downloads.batch.running, preparingBatch);
    render();
  });
  selectTab(activeTab);
  get('dmh-notice-tasks')?.addEventListener('click', () => {
    selectTab('manager');
    if (!dialog.open) dialog.showModal();
    if (content) content.scrollTop = 0;
    render();
  });
  get('dmh-edit-directory')?.addEventListener('click', () => selectTab('settings', true));
  const error = (cause: unknown) => {
    if (cause instanceof Error && cause.name === 'AbortError') return;
    const message = cause instanceof Error ? cause.message : String(cause);
    const output = get('dmh-download-error');
    if (output && !(cause instanceof DirectoryAccessError)) output.textContent = t(message);
    if (downloads.archiveFailure || downloads.failures.size) downloadNotice(t(message), '', true);
    else showSnackbar(t(message));
  };
  const run = (action: () => Promise<unknown>) => {
    const output = get('dmh-download-error');
    if (output) output.textContent = '';
    void action().catch(error);
  };
  const confirm = get<HTMLDialogElement>('dmh-batch-confirm');
  const start = get<HTMLButtonElement>('dmh-confirm-start');
  const zipName = get<HTMLInputElement>('dmh-zip-name');
  const include = get<HTMLInputElement>('dmh-zip-saved');
  let preview: { source: Post[]; token: number; posts: Post[]; scope: DownloadScope } | undefined;
  const setLabel = (id: string, label: string) => {
    const element = get(id);
    if (element && element.dataset.i18n !== label) localizeText(element, label);
  };
  const renderPreview = () => {
    if (!preview || !confirm) return;
    const { scope, source, token } = preview;
    const count = scope.pending + (include?.checked ? scope.downloaded : 0);
    setLabel('dmh-zip-format', '动图格式 · ' + downloads.ugoiraSettings.format.toUpperCase());
    if (source !== state.posts || token !== state.requestToken) {
      confirm.close();
      return;
    }
    for (const [name, value] of Object.entries({
      total: scope.size, saved: scope.downloaded, running: scope.running, queued: scope.queued, pending: count,
      directory: downloads.directoryName || t(downloads.directoryRestoreFailed ? '需重新选择文件夹' : '浏览器默认下载目录'),
    })) {
      const field = get('dmh-confirm-' + name);
      if (field) field.textContent = String(value);
    }
    setLabel('dmh-confirm-note', downloads.directoryRestoreFailed ? DIRECTORY_RESTORE_ERROR : downloads.directoryName
      ? '开始前可能需要授权写入此文件夹。'
      : '浏览器下载限 256 MiB。大文件请使用自定义文件夹。');
    setLabel('dmh-confirm-start', `打包 ${count} 张`);
    if (start) start.disabled = !count || !zipName?.value.trim() || downloads.batch.running || preparingBatch;
  };
  const recovery = bindDownloadRecovery(state, preparing => {
    preparingBatch = preparing;
    selection.setBusy(directory.busy || preparing || downloads.batch.running, preparing);
    render();
  });
  let hasRecovery = false;
  let failureLimit = FAILURE_PAGE_SIZE;
  let failureCount = -1;
  let archiveFailed = false;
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
    const count = downloads.failures.size + Number(!!downloads.archiveFailure);
    if (failureCount === count && archiveFailed === !!downloads.archiveFailure && hasRecovery === recovery.pending) return;
    hasRecovery = recovery.pending;
    if (hasRecovery) opener.dataset.recovery = count ? 'with-failures' : 'true';
    else if (opener.dataset) delete opener.dataset.recovery;
    failureCount = count;
    archiveFailed = !!downloads.archiveFailure;
    failuresDirty = true;
    const badge = ensureFailureBadge();
    if (badge) {
      badge.textContent = count ? String(count) : '';
      badge.hidden = count === 0;
    }
    if (typeof opener.setAttribute === 'function') {
      const baseLabel = archiveFailed ? `下载管理，${count} 个任务失败（含 ZIP）` : count ? `下载管理，${count} 张下载失败` : hasRecovery ? '下载管理，有待恢复的队列' : '下载管理';
      const label = hasRecovery && count ? `${baseLabel}，有待恢复的队列` : baseLabel;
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
      const disabled = downloads.isDownloading(failure.id) || downloads.isQueued(failure.id);
      return `<li><a target="_blank" rel="noopener noreferrer" href="${escapeHtml(url)}">#${escapeHtml(failure.id)}</a><div><span>${escapeHtml(failure.filename)}</span><small>${escapeHtml(t(failure.message))}</small></div><span class="dmh-download-failure-actions"><button class="dmh-template-reset dmh-download-retry" type="button" data-dmh-retry-failed="${escapeHtml(failure.id)}"${disabled ? ' disabled' : ''}>${escapeHtml(t('重试'))}</button><button class="dmh-template-reset dmh-download-dismiss" type="button" data-dmh-dismiss-failed="${escapeHtml(failure.id)}" ${attributeMarkup('aria-label', '忽略下载失败')}${disabled ? ' disabled' : ''}>${escapeHtml(t('忽略'))}</button></span></li>`;
    }).join('');
    if (failureMore) failureMore.hidden = entries.length <= failureLimit;
  };
  const render = () => {
    updateFailureBadge();
    if (!dialog.open) return;
    if (activeTab === 'manager') tasks?.render();
    renderFailures();
    const busy = preparingBatch || downloads.batch.running || directory.busy;
    recovery.render(busy);
    const failedZip = downloads.archiveFailure;
    const failure = get('dmh-archive-failure');
    if (failure) failure.hidden = !failedZip;
    if (failedZip) {
      const message = get('dmh-archive-message');
      if (message) message.textContent = failedZip.name + ' · ' + t(failedZip.message);
      const retry = get<HTMLButtonElement>('dmh-archive-retry');
      if (retry) retry.disabled = busy;
    }
    renderPreview();
    directory.render(activeTab !== 'history', preparingBatch || downloads.batch.running);
    const stop = get<HTMLButtonElement>('dmh-batch-stop');
    if (stop) stop.disabled = !downloads.batch.running || downloads.batch.stopping ||
      (!!downloads.archive && downloads.getDownloadTask('zip')?.progress.phase === 'saving');
    for (const id of ['dmh-import-downloads', 'dmh-clear-downloads']) {
      const button = get<HTMLButtonElement>(id);
      if (button) button.disabled = busy;
    }
    const batch = downloads.batch;
    const summary = get('dmh-queue-summary');
    if (summary) summary.hidden = !batch.running && !preparingBatch;
    const empty = get('dmh-empty-tasks');
    if (empty) empty.hidden = recovery.pending || batch.running || preparingBatch || downloads.hasActiveDownloads ||
      !!failedZip || downloads.failures.size > 0;
    if (stop) stop.hidden = !batch.running;
    const status = get('dmh-batch-status');
    const processed = downloads.batchProcessed;
    if (status) {
      const phase = !batch.running ? '队列已结束' : batch.stopping ? '正在停止' : downloads.archive ? '打包为 ZIP' : '正在下载';
      const stats = [
        t(phase), `${processed}/${batch.total}`,
        batch.skipped && `${t('跳过')} ${batch.skipped}`,
        batch.failed && `${t('失败')} ${batch.failed}`,
        batch.ignored && `${t('忽略')} ${batch.ignored}`,
        batch.canceled && `${t('已取消')} ${batch.canceled}`,
        downloads.archiveUnsaved && `${t('未保存')} ${downloads.archiveUnsaved}`,
      ];
      status.textContent = preparingBatch && !batch.running
        ? t(downloads.directoryName ? '等待文件夹授权…' : '准备中…')
        : batch.total ? stats.filter(Boolean).join(' · ') : t('尚无下载任务');
    }
    const progress = get<HTMLProgressElement>('dmh-batch-progress');
    if (progress) {
      progress.hidden = !batch.running || !batch.total;
      progress.max = batch.total || 1;
      progress.value = processed;
    }
    const warning = get('dmh-download-error');
    if (warning && downloads.persistenceError) warning.textContent = t(downloads.persistenceError);
    if (activeTab === 'history') history.render();
  };
  state.onDownloadPostsChanged = () => { if (dialog.open) render(); else renderPreview(); };
  state.openDownloadHistory = () => {
    selectTab('history');
    if (!dialog.open) dialog.showModal();
    render();
    if (dialog.dataset.previewTransition) {
      void dialog.offsetWidth;
      delete dialog.dataset.previewTransition;
    }
  };
  opener.addEventListener('click', () => {
    delete dialog.dataset.previewTransition;
    history.reopen();
    if (recovery.pending || downloads.batch.running || downloads.getDownloadTasks(0).active.length) {
      selectTab('manager');
      if (content) content.scrollTop = 0;
    }
    dialog.showModal();
    render();
  });
  get('dmh-download-manager-close')?.addEventListener('click', () => dialog.close());
  // 只有按下和松开都在遮罩上时才关闭，保留窗口内选中文字、拖动滚动条的操作。
  const onBackdrop = (event: MouseEvent) => {
    if (event.target !== dialog) return false;
    const { left, right, top, bottom } = dialog.getBoundingClientRect();
    return event.clientX < left || event.clientX > right || event.clientY < top || event.clientY > bottom;
  };
  let pressedOutside = false;
  dialog.addEventListener('pointerdown', event => {
    pressedOutside = event.button === 0 && onBackdrop(event);
  });
  dialog.addEventListener('click', event => {
    if (pressedOutside && onBackdrop(event)) dialog.close();
    pressedOutside = false;
  });
  dialog.addEventListener('close', () => {
    if (dialog.open) return;
    cancelPending();
    directory.render(false, preparingBatch || downloads.batch.running);
    tasks?.clear();
    if (!state.downloadPreview && !options?.open && !confirm?.open &&
        (document.activeElement === document.body || dialog.contains?.(document.activeElement))) opener.focus();
  });
  dialog.addEventListener('keydown', event => event.stopPropagation());
  get('dmh-select-downloads')?.addEventListener('click', () => {
    selection.enter();
    dialog.close();
  });
  const batch = (zip?: { name: string; saved: boolean; posts: Post[]; scope: DownloadScope }) => {
    if (directory.busy || preparingBatch || downloads.batch.running) return;
    if (!zip && recovery.pending) {
      selectTab('manager');
      if (!dialog.open) dialog.showModal();
      render();
      get('dmh-download-tab-manager')?.focus();
      return;
    }
    const source = state.posts;
    const includeSaved = zip?.saved ?? !state.skipDownloaded;
    const scope = zip?.scope ?? selection.scope;
    const posts = scope.candidates(zip?.posts ?? source, includeSaved);
    let saved = includeSaved ? 0 : scope.downloaded;
    const showSkipped = () => downloadNotice(saved ? t(`已跳过 ${saved} 张`) : t('没有需要新增下载的文件。'));
    if (!posts.length) {
      showSkipped();
      return;
    }
    const revision = selection.revision;
    const token = state.requestToken;
    const stale = () => source !== state.posts || token !== state.requestToken || revision !== selection.revision;
    // 禁用提交按钮后浏览器可能到下一帧才清除焦点。只记录用户随后主动的焦点转移。
    const submit = get<HTMLButtonElement>(zip ? zipTrigger : 'dmh-selection-download');
    const fromSubmit = !!submit && document.activeElement === submit;
    let focusChanged = false;
    const onInteraction = () => { focusChanged = true; };
    if (fromSubmit) {
      document.addEventListener('focusin', onInteraction);
      document.addEventListener('pointerdown', onInteraction, true);
    }
    const removeFocusListener = () => {
      if (!fromSubmit) return;
      document.removeEventListener('focusin', onInteraction);
      document.removeEventListener('pointerdown', onInteraction, true);
    };
    const canMoveFocus = () => {
      const current = document.activeElement;
      return fromSubmit && !focusChanged && (
        current === submit || !current || current === document.body || current === document.documentElement
      );
    };
    preparingBatch = true;
    selection.setBusy(true, true);
    render();
    let queued = false;
    let exitedRevision: number | undefined;
    run(async () => {
      try {
        if (includeSaved) await downloads.ready();
        else await downloads.requireHistory();
        if (stale() || downloads.batch.running) return;
        // 确认、恢复历史和授权后逐步收窄范围，不能因其他标签页清空历史而扩大。
        const eligible = (post: Post) => {
          if (downloads.isDownloading(post.id) || downloads.isQueued(post.id)) return false;
          if (includeSaved || !downloads.has(post.id)) return true;
          saved++;
          return false;
        };
        let pending = posts.filter(eligible);
        if (!pending.length) return showSkipped();
        if (downloads.directoryName || downloads.directoryRestoreFailed) {
          await downloads.prepareDirectory();
          if (stale() || downloads.batch.running) return;
          pending = pending.filter(eligible);
          if (!pending.length) return showSkipped();
        }
        if (includeSaved) saved = pending.filter(post => downloads.has(post.id)).length;
        const templates = state.downloadFilenameTemplates;
        const items = pending.map(post => ({
          post, filename: zip ? buildDownloadFilename(post, templates) : () => buildDownloadFilename(post, templates),
        }));
        if (saved && includeSaved) downloadNotice(t(`下载 ${items.length} 张 · ${saved} 张曾下载过`));
        const queue = zip ? downloads.downloadArchive(items, zip.name, zip.saved) : recovery.submit(items, includeSaved);
        const archive = downloads.archive;
        preparingBatch = false;
        selection.setBusy(downloads.batch.running);
        if (downloads.batch.running) {
          queued = true;
          const shouldMoveFocus = canMoveFocus();
          removeFocusListener();
          selection.exit();
          exitedRevision = selection.revision;
          if (shouldMoveFocus) opener.focus({ preventScroll: true });
        }
        await queue;
        notifyBatch(archive?.name, includeSaved ? 0 : saved);
      } catch (cause) {
        if (zip && exitedRevision === selection.revision && source === state.posts && token === state.requestToken) {
          selection.restore(posts);
        }
        throw cause;
      } finally {
        removeFocusListener();
        preparingBatch = false;
        selection.setBusy(downloads.batch.running);
        render();
        if (!queued && canMoveFocus() && selection.active && submit && !submit.disabled) {
          submit.focus({ preventScroll: true });
        }
      }
    });
  };
  get('dmh-archive-dismiss')?.addEventListener('click', () => {
    downloads.archiveFailure = undefined;
    render();
  });
  get('dmh-archive-retry')?.addEventListener('click', () => {
    if (directory.busy || preparingBatch || downloads.batch.running || !downloads.archiveFailure) return;
    run(async () => {
      const retry = downloads.retryArchive();
      const archive = downloads.archive;
      await retry;
      notifyBatch(archive?.name);
    });
  });
  const options = get<HTMLDialogElement>('dmh-download-options');
  const individual = get<HTMLButtonElement>('dmh-individual');
  let zipTrigger = 'dmh-selection-options';
  const button = get<HTMLButtonElement>('dmh-selection-options');
  button?.addEventListener('click', () => {
    if (!options || !individual) return;
    individual.disabled = !(selection.scope.pending + selection.scope.downloaded);
    const box = button.getBoundingClientRect();
    options.showModal();
    options.style.left = Math.max(4, box.right - options.offsetWidth) + 'px';
    options.style.top = (box.bottom + options.offsetHeight + 6 < innerHeight
      ? box.bottom + 4 : Math.max(4, box.top - options.offsetHeight - 4)) + 'px';
  });
  options?.addEventListener('keydown', event => event.stopPropagation());
  options?.addEventListener('click', event => { if (event.target === options) options.close(); });
  individual?.addEventListener('click', () => {
    options?.close();
    batch();
  });
  const openZip = (trigger: string) => {
    zipTrigger = trigger;
    options?.close();
    if (!confirm || !zipName || !include || directory.busy || preparingBatch || downloads.batch.running) return;
    const posts = state.posts.filter(post => selection.scope.has(post.id));
    const scope = new DownloadScope(downloads);
    scope.reset(posts);
    preview = { source: state.posts, token: state.requestToken, posts, scope };
    include.checked = !state.skipDownloaded;
    const now = new Date();
    zipName.value = 'Danbooru_' + new Date(now.getTime() - now.getTimezoneOffset() * 60000)
      .toISOString().slice(0, 19).replace(/[-:]/g, '').replace('T', '_');
    renderPreview();
    confirm.showModal();
  };
  get('dmh-archive')?.addEventListener('click', () => openZip('dmh-selection-options'));
  get('dmh-selection-download')?.addEventListener('click', () => {
    if (state.batchZip) openZip('dmh-selection-download');
    else batch();
  });
  include?.addEventListener('change', renderPreview);
  zipName?.addEventListener('input', renderPreview);
  confirm?.addEventListener('keydown', event => event.stopPropagation());
  confirm?.addEventListener('close', () => {
    if (confirm.open) return;
    if (preview && !preparingBatch && !downloads.batch.running && document.activeElement === document.body) {
      get(zipTrigger)?.focus({ preventScroll: true });
    }
    preview = undefined;
  });
  get('dmh-confirm-cancel')?.addEventListener('click', () => confirm?.close());
  start?.addEventListener('click', () => {
    if (!preview || !confirm?.open) return;
    const { source, token, posts, scope } = preview;
    const saved = !!include?.checked;
    confirm.close();
    if (document.activeElement === document.body) get(zipTrigger)?.focus({ preventScroll: true });
    if (source === state.posts && token === state.requestToken) batch({ name: zipName!.value, saved, posts, scope });
  });
  get('dmh-batch-stop')?.addEventListener('click', () => downloads.stopBatch());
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
    cancelPending();
    // 在请求帖子之前核对旧 DOM 中的 ID，避免向已移除的记录发出请求。
    const capture = (id: string) => {
      const origin = history.capture(id);
      if (!origin && historyMessage) localizeText(historyMessage, '该记录已不在当前列表中。');
      return origin;
    };
    const initial = capture(postId);
    if (!initial) return;
    const request = new AbortController();
    previewRequest = request;
    const current = () => request === previewRequest && dialog.open && activeTab === 'history';
    const enter = (post: Post, origin = capture(post.id)) => {
      if (!origin) return false;
      cancelPending();
      const sequence = new HistorySequence(origin.records, origin.index, post);
      const scroll = content?.scrollTop ?? 0;
      const chromeHidden = state.viewerChromeHidden;
      state.viewerChromeHidden = false;
      state.downloadPreview = {
        sequence,
        restore() {
          state.viewerChromeHidden = chromeHidden;
          state.openDownloadHistory?.();
          if (content) content.scrollTop = scroll;
          const last = sequence.post;
          origin.restore(last.id, sequence.index);
          if (!downloads.has(last.id)) return;
          state.resumeDownloadPreview = id => {
            if (id !== last.id || !dialog.open || activeTab !== 'history') return false;
            if (!enter(last)) return false;
            showExternalViewerPost(state, last);
            return true;
          };
        },
      };
      // 预览往返直接切换，避免滑入时焦点定位改变记录列表的滚动位置。
      dialog.dataset.previewTransition = 'true';
      dialog.close();
      return true;
    };
    void openPostInViewer(state, postId, {
      current,
      signal: request.signal,
      message(text) { if (historyMessage) localizeText(historyMessage, text); },
      ready: post => enter(post, initial),
    }).finally(() => {
      if (previewRequest === request) previewRequest = undefined;
    });
  });
  failureMore?.addEventListener('click', () => { failureLimit += FAILURE_PAGE_SIZE; failuresDirty = true; render(); });
  failureList?.addEventListener('click', event => {
    const target = event.target as HTMLElement | null;
    const button = target && typeof target.closest === 'function'
      ? target.closest<HTMLElement>('[data-dmh-retry-failed]')
      : null;
    if (!button || button.hasAttribute('disabled')) return;
    const id = button.getAttribute('data-dmh-retry-failed') || '';
    if (!id || downloads.isDownloading(id) || downloads.isQueued(id) || !downloads.failures.has(id)) return;
    run(async () => {
      if (await downloads.retryFailed(id, {
        templates: state.downloadFilenameTemplates,
        unavailable: () => showSnackbar(t('无法暂存队列，刷新后将无法恢复。')),
      }) === 'downloaded') notifyFile(id);
      render();
    });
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
    input.value = '';
    if (file) run(async () => { await downloads.importHistory(file); render(); });
  });
  get('dmh-export-downloads')?.addEventListener('click', () => run(async () => {
    await downloads.requireHistory();
    const url = URL.createObjectURL(new Blob([downloads.exportHistory()], { type: 'application/json' }));
    const link = document.createElement('a');
    link.href = url;
    link.download = `danbooru-download-history-${new Date().toISOString().slice(0, 10)}.json`;
    link.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  }));
  get('dmh-clear-downloads')?.addEventListener('click', () => {
    const prompt = sharedHistoryHost() ? '清空五个站点的下载记录？已保存的文件会保留。' : '清空下载记录？已保存的文件会保留。';
    if (window.confirm(t(prompt))) run(async () => { await downloads.clearHistory(); render(); });
  });
  let scheduledRender = 0;
  downloads.subscribe(change => {
    if (change && 'directoryPermission' in change) {
      directory.permissionChanged(change.directoryPermission);
      return;
    }
    updateToolbar?.();
    // 卡片和查看器的状态同步不依赖管理弹窗，也不等待下一帧。
    if (change && 'archiveButtons' in change) refreshDownloadButtons();
    else if (change && 'queue' in change) {
      refreshDownloadButtons('postId' in change ? change.postId : undefined);
    } else if (change) {
      const id = 'postId' in change ? change.postId : undefined;
      if (id === 'zip') {
        if (downloads.archive?.current) refreshDownloadButtons(downloads.archive.current);
      } else refreshDownloadButtons(id);
    }
    if (change && 'progressOnly' in change && change.progressOnly) {
      if (dialog.open && activeTab === 'manager') tasks?.updateProgress(change.postId);
      return;
    }
    if (change) {
      const id = 'postId' in change ? change.postId : undefined;
      selection.refresh(id);
      preview?.scope.refresh(id);
      if (!dialog.open) renderPreview();
    }
    selection.setBusy(directory.busy || preparingBatch || downloads.batch.running, preparingBatch);
    if (change && 'history' in change && change.history) {
      const sequence = state.downloadPreview?.sequence;
      const kept = history.invalidate(dialog.open && activeTab === 'history', !!sequence || !!previewRequest,
        'record' in change ? change.record : undefined);
      if (!kept) {
        cancelPending();
        if (sequence) {
          sequence.stop();
          updateHistoryNavigation(state);
        }
      }
    }
    failuresDirty = true;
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
