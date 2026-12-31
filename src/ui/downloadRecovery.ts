import type { AppState } from '../core/state';
import { DirectoryAccessError, downloads, type DownloadBatchItem, type DownloadRecord } from '../core/downloads';
import { checkpointQueue, discardQueues, pendingQueues, readQueue, restorePosts, type SavedQueue } from '../core/downloadQueue';
import { buildDownloadFilename, showSnackbar } from '../core/viewer';
import { localizeText, textMarkup, t } from './i18n';
import { byId } from '../utils/dom';
import { notifyBatch } from './downloadNotice';

// 优先与任务开始时的记录快照比较，避免旧成功记录因时间戳偏斜被当成这次的新成功。
function savedDuringTask(queue: SavedQueue, record: DownloadRecord): boolean {
  if (queue.known && Object.hasOwn(queue.known, record.id)) {
    const baseline = queue.known[record.id];
    if (!baseline) return true;
    return record.downloadedAt !== baseline.downloadedAt || record.filename !== baseline.filename;
  }
  return record.downloadedAt > queue.created;
}

export function recoveryMarkup() {
  return `<section id="dmh-recovery" class="dmh-settings-group" aria-labelledby="dmh-recovery-title" hidden>
    <div class="dmh-recovery-info">
      <h3 class="dmh-settings-group-title" id="dmh-recovery-title">${textMarkup('是否继续上次的下载？')}</h3>
      <p class="dmh-setting-help" id="dmh-recovery-status" role="status"></p>
    </div>
    <div class="dmh-download-controls">
      <button type="button" class="dmh-blacklist-save" id="dmh-recovery-start">${textMarkup('继续下载')}</button>
      <button type="button" class="dmh-template-reset" id="dmh-recovery-dismiss">${textMarkup('忽略')}</button>
    </div>
  </section>`;
}

export function bindDownloadRecovery(state: AppState, setPreparing: (value: boolean) => void) {
  const panel = byId('dmh-recovery');
  const start = byId<HTMLButtonElement>('dmh-recovery-start');
  const dismiss = byId<HTMLButtonElement>('dmh-recovery-dismiss');
  const status = byId('dmh-recovery-status');
  let pending: SavedQueue[] = panel ? pendingQueues() : [];
  let loading: AbortController | undefined;

  function message(text: string) {
    if (!status) return;
    status.hidden = !text;
    localizeText(status, text);
  }

  function showQueue() {
    if (panel) panel.hidden = !pending.length;
    message('');
  }

  function render(busy: boolean) {
    if (!pending.length || !start || !dismiss) return;
    start.disabled = busy;
    dismiss.disabled = busy && !loading;
    localizeText(dismiss, loading ? '取消准备' : '忽略');
  }

  function discard() {
    try { discardQueues(sessionStorage, pending); } catch { /* 存储已被禁用。 */ }
    pending = [];
    showQueue();
  }

  // 所有普通批量任务共用同一个提交入口。存储不可用时仍可正常下载。
  async function submit(items: DownloadBatchItem[], includeSaved: boolean, previous?: SavedQueue) {
    const snapshot: SavedQueue = {
      mode: 'batch', ids: items.map(item => item.post.id), active: null, includeSaved,
      total: previous?.total ?? items.length, completed: previous?.completed ?? 0,
      created: previous?.created ?? Date.now(),
      templates: previous?.templates ?? state.downloadFilenameTemplates,
      settings: previous?.settings ?? { ...downloads.ugoiraSettings },
    };
    const unavailable = () => showSnackbar(t('无法暂存队列，刷新后将无法恢复。'));
    let checkpoint;
    try { checkpoint = checkpointQueue(sessionStorage, snapshot, unavailable); }
    catch { unavailable(); }
    pending = pending.filter(queue => queue.mode === 'single');
    showQueue();
    try {
      await downloads.downloadBatch(items, includeSaved, { checkpoint, settings: previous?.settings });
    } catch (error) {
      try {
        const failed = readQueue(sessionStorage);
        pending = [...pending.filter(queue => queue.mode === 'single'), ...(failed ? [failed] : [])];
      } catch { /* 保留其他待恢复队列。 */ }
      showQueue();
      throw error;
    }
  }

  type ResumeOutcome = 'started' | 'skipped' | 'failed';

  async function resume(queue: SavedQueue): Promise<ResumeOutcome> {
    const controller = new AbortController();
    loading = controller;
    setPreparing(true);
    message('准备中…');
    try {
      await downloads.ready();
      controller.signal.throwIfAborted();
      if (downloads.directoryName || downloads.directoryRestoreFailed) await downloads.prepareDirectory();
      controller.signal.throwIfAborted();
      await downloads.requireHistory();
      const single = queue.mode === 'single';
      const collectSaved = () => {
        const saved = new Set<string>();
        if (queue.includeSaved) {
          for (const record of downloads.records) {
            if (savedDuringTask(queue, record)) saved.add(record.id);
          }
        }
        return saved;
      };
      const isSaved = (id: string, saved: Set<string>) =>
        saved.has(id) || (!queue.includeSaved && downloads.has(id));
      // 先按下载记录排除已确认保存的图片，不为它们读取帖子；提交下载前再核对一次记录变化。
      let saved = collectSaved();
      const ids = queue.ids.filter(id => !downloads.isDownloading(id) && !isSaved(id, saved));
      const posts = await restorePosts(ids, state.posts, state.adapter, controller.signal,
        index => message(`正在读取帖子 ${index}/${ids.length}`));
      saved = collectSaved();
      const items = posts.filter(post => !downloads.isDownloading(post.id) && !isSaved(post.id, saved)).map(post => ({
        post, filename: () => buildDownloadFilename(post, queue.templates),
      }));
      if (!items.length) {
        // 记录里的图片都已有新下载记录或正在下载时视为无需恢复；帖子读取不到等准备失败保留重试。
        const handled = queue.ids.every(id => downloads.isDownloading(id) || isSaved(id, saved));
        if (!handled) {
          message('没有可继续的图片，请检查下载记录或帖子是否可用。');
          return 'failed';
        }
        try { discardQueues(sessionStorage, [queue]); } catch { /* 存储已被禁用。 */ }
        pending = pending.filter(item => item !== queue);
        showQueue();
        showSnackbar(t('待恢复的图片已全部保存或正在下载，无需继续。'));
        return 'skipped';
      }
      loading = undefined;
      pending = pending.filter(item => item !== queue);
      showQueue();
      if (single) {
        const snapshot: SavedQueue = {
          ...queue, mode: 'single', active: null, ids: items.map(item => item.post.id),
          completed: Math.max(0, queue.total - items.length),
        };
        const unavailable = () => showSnackbar(t('无法暂存队列，刷新后将无法恢复。'));
        setPreparing(false);
        void downloads.resumeSingles(snapshot, items, unavailable).catch(error => {
          console.warn('[Danbooru Masonry] single download recovery failed:', error);
          showSnackbar(t('无法恢复队列，请重试。'));
        });
        if (panel?.closest('dialog')?.open && byId('dmh-download-pane-manager')?.hidden === false) {
          byId('dmh-download-tab-manager')?.focus();
        }
        return 'started';
      }
      const work = submit(items, queue.includeSaved, queue);
      setPreparing(false);
      if (panel?.closest('dialog')?.open && byId('dmh-download-pane-manager')?.hidden === false) {
        byId('dmh-download-tab-manager')?.focus();
      }
      await work;
      notifyBatch(undefined, queue.ids.length - items.length);
      return 'started';
    } catch (error) {
      if (controller.signal.aborted) message('');
      else if (pending.length) message(error instanceof DirectoryAccessError ? error.message : '无法恢复队列，请重试。');
      else showSnackbar(t('无法恢复队列，请重试。'));
      return 'failed';
    } finally {
      loading = undefined;
      setPreparing(false);
    }
  }

  async function resumeAll() {
    for (const queue of [...pending]) {
      if (!pending.includes(queue)) continue;
      if (await resume(queue) === 'failed') break;
    }
  }

  dismiss?.addEventListener('click', () => {
    if (loading) { loading.abort(); return; }
    discard();
    setPreparing(false);
    byId('dmh-download-tab-manager')?.focus();
  });
  start?.addEventListener('click', () => {
    if (pending.length && !loading && !start.disabled) void resumeAll();
  });
  showQueue();
  return { submit, render, get pending() { return pending.length > 0; } };
}
