import { downloads, type DownloadRecord } from '../core/downloads';
import { getHistoryPageSize, HISTORY_PAGE_SIZES, saveHistoryPageSize } from '../core/state';
import { byId } from '../utils/dom';
import { escapeAttr, escapeHtml } from '../utils/escape';
import { attributeMarkup, localizeText, textMarkup } from './i18n';

export function renderHistoryList(): string {
  const button = (id: string, label: string, symbol: string) =>
    `<button type="button" id="dmh-history-${id}" class="dmh-template-reset" ${attributeMarkup('aria-label', label)} ${attributeMarkup('title', label)}>${symbol}</button>`;
  return `
    <p id="dmh-history-message" role="status"></p>
    <button class="dmh-template-reset" type="button" id="dmh-history-new" hidden></button>
    <div class="dmh-history-head" aria-hidden="true"><span>${textMarkup('图片 ID')}</span><span>${textMarkup('文件名')}</span><span>${textMarkup('下载时间')}</span></div>
    <ul class="dmh-download-history-list" id="dmh-download-history"></ul>
    <div class="dmh-history-summary">
      <p class="dmh-download-status" id="dmh-download-history-count" role="status"></p>
    <nav id="dmh-history-pager" ${attributeMarkup('aria-label', '下载记录分页')} hidden>
      ${button('first', '首页', '«')}${button('prev', '上一页', '‹')}
      <input id="dmh-history-page" type="text" inputmode="numeric" enterkeyhint="go" autocomplete="off" ${attributeMarkup('aria-label', '页码')}>
      <span>/ <span id="dmh-history-pages"></span></span>
      ${button('next', '下一页', '›')}${button('last', '末页', '»')}
    </nav>
      <label>${textMarkup('每页')}
        <select id="dmh-history-size">${HISTORY_PAGE_SIZES.map(n => `<option value="${n}">${n}</option>`).join('')}</select>
      </label>
    </div>`;
}

export function bindDownloadHistory(postUrl: (id: string) => string, cancelPending: () => void) {
  const list = byId('dmh-download-history');
  const refresh = byId<HTMLButtonElement>('dmh-history-new');
  const count = byId('dmh-download-history-count');
  const search = byId<HTMLInputElement>('dmh-download-history-search');
  const size = byId<HTMLSelectElement>('dmh-history-size');
  const pager = byId('dmh-history-pager');
  const input = byId<HTMLInputElement>('dmh-history-page');
  const total = byId('dmh-history-pages');
  const first = byId<HTMLButtonElement>('dmh-history-first');
  const prev = byId<HTMLButtonElement>('dmh-history-prev');
  const next = byId<HTMLButtonElement>('dmh-history-next');
  const last = byId<HTMLButtonElement>('dmh-history-last');
  let pageSize = getHistoryPageSize();
  if (size) size.value = String(pageSize);
  let page = 1;
  let pages = 1;
  let matches: DownloadRecord[] | undefined;
  let snapshot: Map<string, DownloadRecord> | undefined;
  const added = new Set<string>();
  const changed = new Set<string>();
  let reordered = false;
  let deferred = false;
  const queryText = () => search?.value.trim().toLowerCase() ?? '';
  const includes = (r: DownloadRecord, query: string) => !query ||
    `${r.id} ${r.filename} ${r.archive || ''}`.toLowerCase().includes(query);
  function discard() {
    matches = undefined;
    snapshot = undefined;
    added.clear();
    changed.clear();
    reordered = false;
    deferred = false;
    if (refresh) refresh.hidden = true;
  }

  // 单条下载只检查变化的记录。导入或跨标签页全量同步时才重新核对整份列表。
  function invalidate(visible: boolean, previewing: boolean, record?: DownloadRecord) {
    if (!matches) return true;
    if (!downloads.records.length || (!record && matches.some(r => !downloads.has(r.id)))) {
      discard();
      return false;
    }
    if (!previewing && (!visible || (!deferred && page === 1 && !list?.scrollTop))) {
      discard();
      return true;
    }
    const query = queryText();
    snapshot ??= new Map(matches.map(r => [r.id, r]));
    if (!record) {
      added.clear();
      changed.clear();
      reordered = false;
    }
    let index = 0;
    for (const item of record ? [record] : downloads.records) {
      const previous = snapshot.get(item.id);
      const found = includes(item, query);
      if (!previous) {
        if (found) added.add(item.id);
        else added.delete(item.id);
        continue;
      }
      if (!record && matches[index++]?.id !== item.id) reordered = true;
      if (!found || previous.archive !== item.archive || previous.filename !== item.filename || previous.downloadedAt !== item.downloadedAt ||
          previous.url !== item.url || previous.source !== item.source) changed.add(item.id);
      else changed.delete(item.id);
    }
    deferred = added.size > 0 || changed.size > 0 || reordered;
    if (first) first.disabled = page === 1 && !deferred;
    if (refresh) {
      if (deferred) localizeText(refresh, added.size ? `↑ 有 ${added.size} 条新下载记录` : '下载记录已更新，点击刷新');
      refresh.hidden = !deferred;
    }
    return true;
  }

  function draw(requested: number, resetScroll = true) {
    if (!list) return;
    const active = document.activeElement;
    const focusedId = resetScroll ? undefined : (active as HTMLElement | null)?.dataset?.dmhOpenPost;
    if (resetScroll) cancelPending();
    const query = queryText();
    // 只复制引用。下载管理器会原地插入记录，不能直接用原数组作为浏览顺序。
    matches ??= query ? downloads.records.filter(r => includes(r, query)) : downloads.records.slice();
    const length = matches.length;
    pages = Math.max(1, Math.ceil(length / pageSize));
    page = Math.min(pages, Math.max(1, requested));
    const start = (page - 1) * pageSize;
    const end = Math.min(start + pageSize, length);
    if (count) localizeText(count, !length ? '' : query
      ? `第 ${start + 1}–${end} 条，匹配 ${length} 条`
      : `第 ${start + 1}–${end} 条，共 ${length} 条`);
    if (pager) pager.hidden = pages === 1;
    if (input && (resetScroll || document.activeElement !== input || pages === 1)) input.value = String(page);
    if (total) total.textContent = String(pages);
    if (first) first.disabled = page === 1 && !deferred;
    if (prev) prev.disabled = page === 1;
    for (const button of [next, last]) if (button) button.disabled = page === pages;
    list.innerHTML = length ? matches.slice(start, end).map(record =>
      `<li><a data-dmh-open-post="${escapeHtml(record.id)}" target="_blank" rel="noopener noreferrer" href="${escapeHtml(postUrl(record.id))}">#${escapeHtml(record.id)}</a><span title="${escapeAttr(record.archive ? record.filename + ' · ' + record.archive : record.filename)}">${escapeHtml(record.filename)}${record.archive ? `<small> · ZIP · ${escapeHtml(record.archive)}</small>` : ''}</span><time>${escapeHtml(new Date(record.downloadedAt).toLocaleString())}</time></li>`
    ).join('') : `<li class="dmh-history-empty">${textMarkup(downloads.records.length ? '没有匹配的下载记录' : '暂无下载记录')}</li>`;
    if (resetScroll) list.scrollTop = 0;
    if (focusedId) {
      const offset = matches.slice(start, end).findIndex(record => record.id === focusedId);
      (list.children[offset]?.querySelector('a') ?? list.querySelector('a') ?? search)?.focus({ preventScroll: true });
    } else if (active && (active === first || active === prev || active === next || active === last || active === input)
      && (pages === 1 || (active as HTMLButtonElement).disabled)) {
      (pages === 1 ? search : input)?.focus({ preventScroll: true });
    }
  }

  search?.addEventListener('input', () => { discard(); draw(1); });
  refresh?.addEventListener('click', () => {
    discard();
    draw(1);
    (list?.querySelector('a') ?? search)?.focus({ preventScroll: true });
  });
  first?.addEventListener('click', () => { if (deferred) discard(); draw(1); });
  prev?.addEventListener('click', () => draw(page - 1));
  next?.addEventListener('click', () => draw(page + 1));
  last?.addEventListener('click', () => draw(pages));
  input?.addEventListener('keydown', event => {
    if (event.key !== 'Enter' || event.isComposing) return;
    event.preventDefault();
    const value = input.value.trim();
    if (/^\d+$/.test(value)) draw(Number(value));
    else input.value = String(page);
    input.select();
  });
  input?.addEventListener('blur', () => { input.value = String(page); });
  size?.addEventListener('change', () => {
    const value = Number(size.value);
    if (!list || !HISTORY_PAGE_SIZES.includes(value)) return;
    // 仅在切换每页数量时读取布局，保留当前可见的第一条记录。
    const top = list.getBoundingClientRect().top;
    const visible = Array.from(list.children).findIndex(row => row.getBoundingClientRect().bottom > top);
    const anchor = (page - 1) * pageSize + Math.max(0, visible);
    pageSize = value;
    saveHistoryPageSize(value);
    draw(Math.floor(anchor / value) + 1);
    const row = list.children[anchor % value];
    if (row) list.scrollTop = row.getBoundingClientRect().top - top;
  });
  return {
    invalidate,
    reopen() {
      if (deferred) {
        discard();
        page = 1;
        if (list) list.scrollTop = 0;
      }
    },
    render() { if (!matches) draw(page, false); },
    // 保留搜索和页码。若后台更新改变了排序，优先定位原记录。
    capture(id: string) {
      // 历史已失效但下一帧尚未重绘时，也要使用最新筛选结果。
      if (!matches) draw(page, false);
      if (!matches) return;
      const scroll = list?.scrollTop ?? 0;
      const start = (page - 1) * pageSize;
      const offset = matches.slice(start, start + pageSize).findIndex(record => record.id === id);
      const index = offset < 0 ? matches.findIndex(record => record.id === id) : start + offset;
      if (index < 0) return;
      const restore = (lastId: string, lastIndex: number) => {
        if (!list) return;
        const current = matches?.[lastIndex]?.id === lastId ? lastIndex : matches?.findIndex(record => record.id === lastId) ?? -1;
        if (current < 0) {
          search?.focus({ preventScroll: true });
          return;
        }
        const targetPage = Math.floor(current / pageSize) + 1;
        if (page !== targetPage) draw(targetPage);
        list.scrollTop = scroll;
        const row = list.children[current % pageSize];
        const link = row?.querySelector('a');
        link?.focus({ preventScroll: true });
        if (offset < 0 || index !== current || id !== lastId) link?.scrollIntoView({ block: 'center' });
        if (row) {
          row.classList.add('dmh-history-current');
          window.setTimeout(() => row.classList.remove('dmh-history-current'), 1600);
        }
      };
      return { records: matches, index, restore };
    },
  };
}
