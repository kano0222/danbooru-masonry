import { downloads } from '../core/downloads';
import { describeDownloadProgress } from './downloadButtons';
import { localizeAttribute, localizeText } from './i18n';

type ActiveTask = ReturnType<typeof downloads.getDownloadTasks>['active'][number];

function createRow(id: string, postUrl: string) {
  const row = document.createElement('li');
  const link = document.createElement('a');
  if (id === 'zip') link.hidden = true;
  else link.href = postUrl;
  link.target = '_blank';
  link.rel = 'noopener noreferrer';
  link.textContent = '#' + id;
  const name = document.createElement('span');
  const title = document.createElement('div');
  const batch = document.createElement('strong');
  if (id === 'zip') localizeText(batch, '打包为 ZIP');
  title.append(link, batch, name);
  const status = document.createElement('small');
  const hint = document.createElement('small');
  localizeText(hint, '请在浏览器下载列表中取消');
  const bar = document.createElement('progress');
  bar.max = 100;
  bar.setAttribute('aria-hidden', 'true');
  const cancel = document.createElement('button');
  cancel.type = 'button';
  cancel.className = 'dmh-template-reset';
  localizeText(cancel, '取消');
  localizeAttribute(cancel, 'aria-label', id === 'zip' ? '取消打包' : `取消下载 #${id}`);
  row.append(title, status, bar, hint, cancel);
  let queuedStopping: boolean | undefined;
  const update = (task?: ActiveTask) => {
    if (!task && queuedStopping === downloads.batch.stopping) return;
    queuedStopping = task ? undefined : downloads.batch.stopping;
    const zip = id === 'zip' && downloads.archive;
    const filename = zip ? zip.name + (zip.current ? ' · #' + zip.current : '') : task?.filename || '';
    if (name.textContent !== filename) name.textContent = name.title = filename;
    const description = task ? describeDownloadProgress(task.progress) : '等待下载';
    batch.hidden = !zip;
    if (status.dataset.i18n !== description) localizeText(status, description);
    bar.hidden = !task;
    const percent = zip ? Math.floor(downloads.batchProcessed * 100 / downloads.batch.total) : task?.progress.percent;
    if (percent === undefined) bar.removeAttribute('value');
    else bar.value = percent;
    hint.hidden = !task?.browserCancelOnly;
    cancel.disabled = !!task?.browserCancelOnly || !!task?.canceling || task?.progress.phase === 'saving' || (!task && downloads.batch.stopping);
    cancel.onclick = task ? task.cancel : () => downloads.cancelQueued(id);
  };
  return { row, update };
}

export function bindDownloadTasks(postUrl: (id: string) => string) {
  const section = document.getElementById('dmh-download-tasks');
  const list = document.getElementById('dmh-download-task-list');
  const count = document.getElementById('dmh-download-task-count');
  const more = document.getElementById('dmh-download-tasks-more');
  if (!section || !list || !count || !more) return;
  const rows = new Map<string, ReturnType<typeof createRow>>();
  let limit = 20;
  const render = (preparing = false) => {
    const { active, queued, waiting } = downloads.getDownloadTasks(limit);
    section.hidden = !active.length && !waiting && !preparing && !downloads.batch.running;
    more.hidden = queued.length === waiting;
    if (!waiting) limit = 20;
    localizeText(count, active.length && waiting ? `进行中 ${active.length} · 等待 ${waiting}`
      : active.length ? `进行中 ${active.length}` : waiting ? `等待 ${waiting}` : '');
    const keep = new Set([...active.map(task => task.id), ...queued]);
    const focused = document.activeElement;
    let removedFocus = -1;
    // 先移除失效行，避免把其后的所有按钮逐个移到它前面而丢失焦点。
    for (const [id, item] of rows) {
      if (keep.has(id)) continue;
      if (item.row.contains(focused)) removedFocus = Array.prototype.indexOf.call(list.children, item.row);
      item.row.remove();
      rows.delete(id);
    }
    let index = 0;
    const show = (id: string, task?: ActiveTask) => {
      let item = rows.get(id);
      if (!item) {
        item = createRow(id, id === 'zip' ? '' : postUrl(id));
        rows.set(id, item);
      }
      item.update(task);
      const current = list.children[index++];
      if (item.row !== current) list.insertBefore(item.row, current ?? null);
    };
    active.forEach(task => show(task.id, task));
    queued.forEach(id => show(id));
    if (removedFocus >= 0) {
      const next = list.children[Math.min(removedFocus, list.children.length - 1)];
      (next?.querySelector<HTMLButtonElement>('button:enabled') ?? document.getElementById('dmh-download-manager-close'))?.focus({ preventScroll: true });
    }
  };
  more.addEventListener('click', () => { limit += 20; render(); });
  return {
    render,
    clear() {
      rows.clear();
      list.replaceChildren();
      limit = 20;
    },
    updateProgress(id: string) {
      const item = rows.get(id);
      const task = downloads.getDownloadTask(id);
      if (item && task) item.update(task);
    },
  };
}
