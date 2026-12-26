import type { Post } from '../adapters/types';
import type { AppState } from '../core/state';
import { DIRECTORY_RESTORE_ERROR, DirectoryAccessError, downloads } from '../core/downloads';
import { buildDownloadFilename, openPostInViewer, showExternalViewerPost, showSnackbar, updateHistoryNavigation } from '../core/viewer';
import { HistorySequence } from '../core/historySequence';
import { createDownloadSelection } from './downloadSelection';
import { canSelectDownload, DownloadScope } from '../core/downloadScope';
import { escapeHtml } from '../utils/escape';
import { icons } from './icons';
import { attributeMarkup, textMarkup, localizeText, localizeAttribute, getLanguage, t } from './i18n';
import { refreshDownloadButtons } from './downloadButtons';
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
        <section class="dmh-settings-group" id="dmh-download-tasks" aria-labelledby="dmh-download-tasks-title" hidden>
          <h3 class="dmh-settings-group-title" id="dmh-download-tasks-title">${textMarkup('下载任务')} <small id="dmh-download-task-count"></small></h3>
          <ul id="dmh-download-task-list"></ul>
          <button class="dmh-template-reset" id="dmh-download-tasks-more" type="button">${textMarkup('显示更多')}</button>
        </section>
        <div class="dmh-settings-group dmh-destination-summary">
          <div>
            <span class="dmh-setting-help">${textMarkup('保存位置')}</span>
            <p class="dmh-download-directory" id="dmh-directory-summary" dir="auto"></p>
          </div>
          <button class="dmh-template-reset" id="dmh-edit-directory" type="button" aria-controls="dmh-download-pane-settings" ${attributeMarkup('aria-label', '修改保存位置')}>${textMarkup('修改')}</button>
        </div>
        <section class="dmh-settings-group" aria-labelledby="dmh-batch-title">
          <h3 class="dmh-settings-group-title" id="dmh-batch-title">${textMarkup('批量下载')}</h3>
          <p class="dmh-setting-help">${textMarkup('仅下载当前搜索中已加载的可用文件，自动跳过已下载和进行中的任务。')}</p>
          <p class="dmh-setting-help">${textMarkup('多选时按住 Shift 点击可连续选择或取消。Ctrl / ⌘ + A 全选，I 反选，Esc 退出。按住 Alt 点击图片，或聚焦勾选框后按 Enter 即可预览。')}</p>
          <div class="dmh-download-controls">
            <button class="dmh-template-reset" id="dmh-select-downloads" type="button">${textMarkup('选择图片')}</button>
            <button class="dmh-template-reset" id="dmh-select-all-downloads" type="button">${textMarkup('全选已加载')}</button>
            <button class="dmh-template-reset" id="dmh-clear-download-selection" type="button">${textMarkup('取消选择')}</button>
          </div>
          <div class="dmh-batch-summary" role="status">
            <span id="dmh-download-selection-count"></span>
            <span id="dmh-download-loaded-count"></span>
          </div>
          <div class="dmh-download-controls">
            <div class="dmh-split"><button class="dmh-blacklist-save" id="dmh-batch-selected" type="button">${textMarkup('下载已选')}</button>
              <button type="button" class="dmh-blacklist-save" id="dmh-selected-options" aria-haspopup="dialog" ${attributeMarkup('aria-label', '已选下载方式')}>▾</button></div>
            <div class="dmh-split"><button class="dmh-blacklist-save" id="dmh-batch-loaded" type="button" aria-haspopup="dialog" aria-controls="dmh-batch-confirm">${textMarkup('下载已加载')}</button>
              <button type="button" class="dmh-blacklist-save" id="dmh-loaded-options" aria-haspopup="dialog" ${attributeMarkup('aria-label', '已加载下载方式')}>▾</button></div>
            <button class="dmh-template-reset" id="dmh-batch-stop" type="button">${textMarkup('停止队列')}</button>
          </div>
          <div class="dmh-download-progress">
            <p class="dmh-setting-help dmh-download-status" id="dmh-batch-status" role="status" aria-live="polite"></p>
            <progress id="dmh-batch-progress" max="1" value="0" ${attributeMarkup('aria-label', '下载进度')}></progress>
          </div>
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
          ${renderHistoryList()}
        </section>
      </section>
      <section class="dmh-download-pane" id="dmh-download-pane-settings" role="tabpanel" aria-labelledby="dmh-download-tab-settings" data-download-pane="settings" tabindex="0" hidden>
        <section class="dmh-settings-group" aria-labelledby="dmh-destination-title">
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
        <button class="dmh-setting-editor-button" id="dmh-download-settings-templates" type="button" aria-haspopup="dialog" aria-controls="dmh-download-editor">
          <span class="dmh-setting-copy">
            <span>${textMarkup('下载文件名模板')}</span>
            <span class="dmh-setting-help">${textMarkup('按图片来源自定义下载文件名')}</span>
          </span>
          <span aria-hidden="true">›</span>
        </button>
        <section class="dmh-settings-group" id="dmh-download-ugoira" aria-labelledby="dmh-download-ugoira-title">
          <h3 class="dmh-settings-group-title" id="dmh-download-ugoira-title">${textMarkup('动图下载')}</h3>
          ${state ? `<div class="dmh-ugoira-settings">${renderUgoiraSettings(state.ugoiraConvert)}</div>` : ''}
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
      <h2 id="dmh-confirm-title">${textMarkup('下载已加载的图片？')}</h2>
      <dl>
        <dt>${textMarkup('可下载总数')}</dt><dd id="dmh-confirm-total"></dd>
        <dt>${textMarkup('已下载')}</dt><dd id="dmh-confirm-saved"></dd>
        <dt>${textMarkup('正在下载')}</dt><dd id="dmh-confirm-running"></dd>
        <dt>${textMarkup('等待下载')}</dt><dd id="dmh-confirm-queued"></dd>
        <dt id="dmh-confirm-count-label">${textMarkup('预计新增下载')}</dt><dd id="dmh-confirm-pending"></dd>
        <dt>${textMarkup('保存位置')}</dt><dd id="dmh-confirm-directory"></dd>
      </dl>
      <div id="dmh-zip-fields" hidden>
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
    if (dialog.open && name === 'manager') tasks?.render();
    if (dialog.open && name === 'history') history.render();
    if (dialog.open) directory.render(name === 'settings', preparingBatch || downloads.batch.running);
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
  get('dmh-edit-directory')?.addEventListener('click', () => selectTab('settings', true));
  const error = (cause: unknown) => {
    if (cause instanceof Error && cause.name === 'AbortError') return;
    const message = cause instanceof Error ? cause.message : String(cause);
    const output = get('dmh-download-error');
    if (output && !(cause instanceof DirectoryAccessError)) output.textContent = t(message);
    showSnackbar(t(message));
  };
  const run = (action: () => Promise<unknown>) => {
    const output = get('dmh-download-error');
    if (output) output.textContent = '';
    void action().catch(error);
  };
  let countedPosts: Post[] | undefined;
  let countedLength = -1;
  const loadedScope = new DownloadScope(downloads);
  const confirm = get<HTMLDialogElement>('dmh-batch-confirm');
  const start = get<HTMLButtonElement>('dmh-confirm-start');
  const zipName = get<HTMLInputElement>('dmh-zip-name');
  const include = get<HTMLInputElement>('dmh-zip-saved');
  let preview: { zip?: boolean; selected?: boolean; source: Post[]; token: number; posts: Post[]; scope: DownloadScope } | undefined;
  const setLabel = (id: string, label: string) => {
    const element = get(id);
    if (element && element.dataset.i18n !== label) localizeText(element, label);
  };
  const renderPreview = () => {
    if (!preview || !confirm) return;
    const { scope, source, token, zip } = preview;
    const count = scope.pending + (zip && include?.checked ? scope.downloaded : 0);
    const fields = get('dmh-zip-fields');
    if (fields) fields.hidden = !zip;
    setLabel('dmh-confirm-title', zip ? '打包为 ZIP' : '下载已加载的图片？');
    setLabel('dmh-confirm-count-label', zip ? '本次打包' : '预计新增下载');
    if (zip) setLabel('dmh-zip-format', '动图格式 · ' + downloads.ugoiraSettings.format.toUpperCase());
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
      : zip ? '浏览器下载限 256 MiB。大文件请使用自定义文件夹。' : '浏览器可能会询问是否允许下载多个文件。');
    setLabel('dmh-confirm-start', zip ? `打包 ${count} 张` : `下载 ${count} 张`);
    if (start) start.disabled = !count || (!!zip && !zipName?.value.trim()) || downloads.batch.running || preparingBatch;
  };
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
      const disabled = downloads.isDownloading(failure.id) || (!!downloads.archive && downloads.isQueued(failure.id));
      return `<li><a target="_blank" rel="noopener noreferrer" href="${escapeHtml(url)}">#${escapeHtml(failure.id)}</a><div><span>${escapeHtml(failure.filename)}</span><small>${escapeHtml(t(failure.message))}</small></div><span class="dmh-download-failure-actions"><button class="dmh-template-reset dmh-download-retry" type="button" data-dmh-retry-failed="${escapeHtml(failure.id)}"${disabled ? ' disabled' : ''}>${escapeHtml(t('重试'))}</button><button class="dmh-template-reset dmh-download-dismiss" type="button" data-dmh-dismiss-failed="${escapeHtml(failure.id)}" ${attributeMarkup('aria-label', '忽略下载失败')}${disabled ? ' disabled' : ''}>${escapeHtml(t('忽略'))}</button></span></li>`;
    }).join('');
    if (failureMore) failureMore.hidden = entries.length <= failureLimit;
  };
  const render = () => {
    updateFailureBadge();
    if (!dialog.open) return;
    if (activeTab === 'manager') tasks?.render();
    renderFailures();
    if (countedPosts !== state.posts || countedLength !== state.posts.length) {
      if (countedPosts === state.posts && countedLength < state.posts.length) {
        for (let i = countedLength; i < state.posts.length; i++) {
          const post = state.posts[i];
          if (canSelectDownload(post)) loadedScope.add(post.id);
        }
      } else loadedScope.reset(state.posts);
      countedPosts = state.posts;
      countedLength = state.posts.length;
    }
    const picked = selection.scope;
    const busy = preparingBatch || downloads.batch.running || directory.busy;
    const failedZip = downloads.archiveFailure;
    const failure = get('dmh-archive-failure');
    if (failure) failure.hidden = !failedZip;
    if (failedZip) {
      const message = get('dmh-archive-message');
      if (message) message.textContent = failedZip.name + ' · ' + t(failedZip.message);
      const retry = get<HTMLButtonElement>('dmh-archive-retry');
      if (retry) retry.disabled = busy;
    }
    const breakdown = (scope: DownloadScope) =>
      `已下载 ${scope.downloaded} · 进行中 ${scope.running} · 等待 ${scope.queued} · 新增 ${scope.pending}`;
    setLabel('dmh-download-selection-count', `已选 ${picked.size} 张 · ${breakdown(picked)}`);
    setLabel('dmh-download-loaded-count', `已加载 ${loadedScope.size} 张 · ${breakdown(loadedScope)}`);
    setLabel('dmh-batch-selected', `下载已选（${picked.pending}）`);
    setLabel('dmh-batch-loaded', `下载已加载（${loadedScope.pending}）`);
    renderPreview();
    directory.render(activeTab === 'settings', preparingBatch || downloads.batch.running);
    const selected = get<HTMLButtonElement>('dmh-batch-selected');
    if (selected) selected.disabled = busy || !picked.pending;
    const loaded = get<HTMLButtonElement>('dmh-batch-loaded');
    for (const [key, scope] of [['selected', picked], ['loaded', loadedScope]] as const) {
      const button = get<HTMLButtonElement>('dmh-' + key + '-options');
      if (button) button.disabled = busy || !(scope.pending + scope.downloaded);
    }
    if (loaded) loaded.disabled = busy || !loadedScope.pending;
    const stop = get<HTMLButtonElement>('dmh-batch-stop');
    if (stop) stop.disabled = !downloads.batch.running || downloads.batch.stopping ||
      (!!downloads.archive && downloads.getDownloadTask('zip')?.progress.phase === 'saving');
    for (const id of ['dmh-import-downloads', 'dmh-clear-downloads']) {
      const button = get<HTMLButtonElement>(id);
      if (button) button.disabled = busy;
    }
    const batch = downloads.batch;
    const status = get('dmh-batch-status');
    const processed = downloads.batchProcessed;
    if (status) {
      const unsaved = downloads.archiveUnsaved ? ` · ${t('未保存')} ${downloads.archiveUnsaved}` : '';
      const ignored = batch.ignored ? ` · ${t('忽略')} ${batch.ignored}` : '';
      const canceled = batch.canceled ? ` · ${t('已取消')} ${batch.canceled}` : '';
      status.textContent = preparingBatch && !batch.running
        ? t(downloads.directoryName ? '等待文件夹授权…' : '准备中…')
        : batch.total
        ? `${t(batch.running ? (batch.stopping ? '正在停止' : downloads.archive ? '打包为 ZIP' : '正在下载') : '队列已结束')} · ${processed}/${batch.total} · ${t('跳过')} ${batch.skipped} · ${t('失败')} ${batch.failed}${ignored}${canceled}${unsaved}`
        : t('尚无下载任务');
    }
    const progress = get<HTMLProgressElement>('dmh-batch-progress');
    if (progress) { progress.max = batch.total || 1; progress.value = processed; }
    const warning = get('dmh-download-error');
    if (warning && downloads.persistenceError) warning.textContent = t(downloads.persistenceError);
    if (activeTab === 'history') history.render();
  };
  state.onDownloadPostsChanged = () => { if (dialog.open) render(); else renderPreview(); };
  state.openDownloadHistory = () => {
    selectTab('history');
    if (!dialog.open) dialog.showModal();
    render();
  };
  opener.addEventListener('click', () => {
    history.reopen();
    if (downloads.batch.running || downloads.getDownloadTasks(0).active.length) {
      selectTab('manager');
      if (content) content.scrollTop = 0;
    }
    dialog.showModal();
    countedPosts = undefined;
    render();
  });
  get('dmh-download-manager-close')?.addEventListener('click', () => dialog.close());
  dialog.addEventListener('close', () => {
    if (dialog.open) return;
    cancelPending();
    directory.render(false, preparingBatch || downloads.batch.running);
    if (confirm?.open && !(preview?.zip && origin === 'selection')) confirm.close();
    loadedScope.clear();
    tasks?.clear();
    countedPosts = undefined;
    if (!state.downloadPreview && !options?.open && !confirm?.open &&
        (document.activeElement === document.body || dialog.contains?.(document.activeElement))) opener.focus();
  });
  dialog.addEventListener('keydown', event => event.stopPropagation());
  get('dmh-select-downloads')?.addEventListener('click', () => {
    selection.enter();
    dialog.close();
  });
  get('dmh-select-all-downloads')?.addEventListener('click', () => {
    selection.selectAll();
    render();
  });
  get('dmh-clear-download-selection')?.addEventListener('click', () => {
    selection.exit();
    render();
  });
  const batch = (confirmed?: Post[], zip?: { name: string; saved: boolean; selected: boolean }) => {
    if (directory.busy || preparingBatch || downloads.batch.running) return;
    const source = state.posts;
    const posts = confirmed ?? selection.scope.candidates(source);
    if (!posts.length) return;
    const revision = selection.revision;
    const token = state.requestToken;
    const stale = () => source !== state.posts || token !== state.requestToken || ((!confirmed || zip?.selected) && revision !== selection.revision);
    // 禁用提交按钮后浏览器可能到下一帧才清除焦点。只记录用户随后主动的焦点转移。
    const submit = get<HTMLButtonElement>(zip ? 'dmh-selection-options' : 'dmh-selection-download');
    const fromSubmit = (!confirmed || zip?.selected) && !!submit && document.activeElement === submit;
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
        await downloads.ready();
        if (stale()) return;
        if (downloads.directoryName || downloads.directoryRestoreFailed) {
          await downloads.prepareDirectory();
        }
        if (stale() || downloads.batch.running) return;
        // 授权期间其他标签页可能已下载部分文件，只允许缩小确认过的范围。
        const templates = state.downloadFilenameTemplates;
        const items = [];
        for (const post of posts) {
          if ((!zip?.saved && downloads.has(post.id)) || downloads.isDownloading(post.id) || downloads.isQueued(post.id)) continue;
          items.push({ post, filename: zip ? buildDownloadFilename(post, templates) : () => buildDownloadFilename(post, templates) });
        }
        if (!items.length) {
          showSnackbar('没有需要新增下载的文件。');
          return;
        }
        const queue = zip ? downloads.downloadArchive(items, zip.name, zip.saved) : downloads.downloadBatch(items);
        preparingBatch = false;
        selection.setBusy(downloads.batch.running);
        if ((!confirmed || zip?.selected) && downloads.batch.running) {
          queued = true;
          const shouldMoveFocus = canMoveFocus();
          removeFocusListener();
          selection.exit();
          exitedRevision = selection.revision;
          if (shouldMoveFocus) opener.focus({ preventScroll: true });
        }
        await queue;
        if (zip && downloads.batch.completed) showSnackbar(downloads.persistenceError || t(`打包完成 · 保存 ${downloads.batch.completed} 项 · 失败 ${downloads.batch.failed} 项`));
      } catch (cause) {
        if (zip?.selected && exitedRevision === selection.revision && source === state.posts && token === state.requestToken) {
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
      await downloads.retryArchive();
      if (downloads.batch.completed) showSnackbar(downloads.persistenceError || t(`打包完成 · 保存 ${downloads.batch.completed} 项 · 失败 ${downloads.batch.failed} 项`));
    });
  });
  get('dmh-selection-download')?.addEventListener('click', () => batch());
  get('dmh-batch-selected')?.addEventListener('click', () => batch());
  get('dmh-batch-loaded')?.addEventListener('click', () => {
    if (!confirm || directory.busy || preparingBatch || downloads.batch.running) return;
    const posts = state.posts.slice();
    const scope = new DownloadScope(downloads);
    scope.reset(posts);
    preview = { source: state.posts, token: state.requestToken, posts, scope };
    renderPreview();
    confirm.showModal();
  });
  const options = get<HTMLDialogElement>('dmh-download-options');
  const individual = get<HTMLButtonElement>('dmh-individual');
  let origin = '';
  for (const key of ['selection', 'selected', 'loaded']) {
    const button = get<HTMLButtonElement>('dmh-' + key + '-options');
    button?.addEventListener('click', () => {
      if (!options || !individual) return;
      origin = key;
      const scope = key === 'loaded' ? loadedScope : selection.scope;
      individual.disabled = !scope.pending;
      const box = button.getBoundingClientRect();
      options.showModal();
      options.style.left = Math.max(4, box.right - options.offsetWidth) + 'px';
      options.style.top = (box.bottom + options.offsetHeight + 6 < innerHeight
        ? box.bottom + 4 : Math.max(4, box.top - options.offsetHeight - 4)) + 'px';
    });
  }
  options?.addEventListener('keydown', event => event.stopPropagation());
  options?.addEventListener('click', event => { if (event.target === options) options.close(); });
  individual?.addEventListener('click', () => {
    options?.close();
    if (origin === 'loaded') get('dmh-batch-loaded')?.click();
    else batch();
  });
  get('dmh-archive')?.addEventListener('click', () => {
    options?.close();
    if (!confirm || !zipName || !include || directory.busy || preparingBatch || downloads.batch.running) return;
    const selected = origin !== 'loaded';
    const posts = selected ? state.posts.filter(post => selection.scope.has(post.id)) : state.posts.slice();
    const scope = new DownloadScope(downloads);
    scope.reset(posts);
    preview = { zip: true, selected, source: state.posts, token: state.requestToken, posts, scope };
    include.checked = false;
    const now = new Date();
    zipName.value = 'Danbooru_' + new Date(now.getTime() - now.getTimezoneOffset() * 60000)
      .toISOString().slice(0, 19).replace(/[-:]/g, '').replace('T', '_');
    renderPreview();
    confirm.showModal();
  });
  include?.addEventListener('change', renderPreview);
  zipName?.addEventListener('input', renderPreview);
  confirm?.addEventListener('keydown', event => event.stopPropagation());
  confirm?.addEventListener('close', () => {
    if (confirm.open) return;
    if (preview?.zip && !preparingBatch && !downloads.batch.running && document.activeElement === document.body) {
      get('dmh-' + origin + '-options')?.focus({ preventScroll: true });
    }
    preview = undefined;
  });
  get('dmh-confirm-cancel')?.addEventListener('click', () => confirm?.close());
  start?.addEventListener('click', () => {
    if (!preview || !confirm?.open) return;
    const { source, token, posts, scope, zip, selected } = preview;
    const saved = !!zip && !!include?.checked;
    confirm.close();
    if (zip && document.activeElement === document.body) get('dmh-' + origin + '-options')?.focus({ preventScroll: true });
    if (source === state.posts && token === state.requestToken) batch(scope.candidates(posts, saved),
      zip ? { name: zipName!.value, saved, selected: !!selected } : undefined);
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
    if (change && 'directoryPermission' in change) {
      directory.permissionChanged(change.directoryPermission);
      return;
    }
    updateToolbar?.();
    // 卡片和查看器的状态同步不依赖管理弹窗，也不等待下一帧。
    if (change && 'archiveButtons' in change) refreshDownloadButtons();
    else if (change && !('queue' in change)) {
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
      if (dialog.open) loadedScope.refresh(id);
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
