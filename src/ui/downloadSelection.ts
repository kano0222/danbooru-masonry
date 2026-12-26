import type { Post } from '../adapters/types';
import type { AppState } from '../core/state';
import { downloads } from '../core/downloads';
import { canSelectDownload, DownloadScope } from '../core/downloadScope';
import { localizeText } from './i18n';

export type DownloadSelection = ReturnType<typeof createDownloadSelection>;

export function createDownloadSelection(state: AppState) {
  const ids = new DownloadScope(downloads);
  const app = document.getElementById('dmh-app');
  const toggle = document.getElementById('dmh-selection-toggle');
  const bar = document.getElementById('dmh-selection-bar');
  const count = document.getElementById('dmh-selection-count');
  const label = document.getElementById('dmh-selection-label');
  const clear = document.getElementById('dmh-selection-clear') as HTMLButtonElement | null;
  const submit = document.getElementById('dmh-selection-download') as HTMLButtonElement | null;
  const options = document.getElementById('dmh-selection-options') as HTMLButtonElement | null;
  let active = false;
  let busy = false;
  let preparing = false;
  let revision = 0;
  let anchor: { index: number; id: string; selected: boolean } | undefined;
  let previewOrigin: { index: number; id: string; checkbox: boolean } | undefined;
  const mountedCards = new Map<string, Set<HTMLElement>>();

  function mountCard(card: HTMLElement) {
    const id = card.dataset.id;
    if (!id) return;
    let group = mountedCards.get(id);
    if (!group) {
      group = new Set();
      mountedCards.set(id, group);
    }
    group.add(card);
    if (active || state.showThumbnailButtons === false) setActionsInert(card, true);
  }

  function setActionsInert(card: HTMLElement, inert: boolean) {
    const actions = card.querySelector<HTMLElement>('.dmh-card-actions');
    if (actions) actions.inert = inert;
  }

  function unmountCard(card: HTMLElement) {
    const id = card.dataset.id;
    if (!id) return;
    const group = mountedCards.get(id);
    if (!group) return;
    group.delete(card);
    if (!group.size) mountedCards.delete(id);
  }

  function clearCards() {
    mountedCards.clear();
  }

  function updateCount() {
    if (count) localizeText(count, `已选 ${ids.size} 张`);
    if (clear) clear.hidden = clear.disabled = !ids.size;
    const group = document.getElementById('dmh-selection-submit');
    if (group) group.hidden = !ids.size;
    if (label) {
      const waiting = downloads.directoryName ? '等待文件夹授权…' : '准备中…';
      const caption = preparing ? waiting : busy ? '队列运行中' : state.batchZip ? '打包下载' : '下载';
      if (label.dataset.i18n !== caption) localizeText(label, caption);
    }
    if (options) options.disabled = busy || !(ids.pending + ids.downloaded);
    if (submit) submit.disabled = busy || !(ids.pending + ids.downloaded);
  }

  function syncCard(card: HTMLElement, selected: boolean) {
    card.classList.toggle('dmh-download-selected', selected);
    const checkbox = card.querySelector<HTMLInputElement>('.dmh-download-select');
    if (checkbox) checkbox.checked = selected;
  }

  function syncCardsById(id: string, selected: boolean, fallback?: HTMLElement) {
    const group = mountedCards.get(id);
    if (group) {
      for (const mounted of group) syncCard(mounted, selected);
    }
    if (fallback && !group?.has(fallback)) syncCard(fallback, selected);
  }

  function refreshActions() {
    const inert = active || state.showThumbnailButtons === false;
    for (const group of mountedCards.values()) for (const card of group) setActionsInert(card, inert);
  }

  function setMode(next: boolean) {
    if (active !== next) {
      active = next;
      refreshActions();
    }
    revision++;
    app?.classList.toggle('dmh-selecting-downloads', active);
    toggle?.setAttribute('aria-pressed', String(active));
    if (bar) bar.hidden = !active;
    updateCount();
  }

  function clearSelection() {
    anchor = undefined;
    ids.clear();
    syncMounted();
  }

  function exit() {
    if (!active) return;
    anchor = undefined;
    previewOrigin = undefined;
    if (ids.size) clearSelection();
    setMode(false);
  }

  function selectAll() {
    anchor = undefined;
    ids.reset(state.posts);
    syncMounted();
    setMode(true);
  }

  function syncMounted(endpoint?: HTMLElement) {
    for (const [id, group] of mountedCards) {
      const selected = ids.has(id);
      for (const card of group) {
        // 浏览器会在 click 之前翻转复选框，范围终点即使状态未变也须校正。
        if (card === endpoint || card.classList.contains('dmh-download-selected') !== selected) syncCard(card, selected);
      }
    }
  }

  function invert() {
    if (!active) return;
    anchor = undefined;
    ids.invert(state.posts);
    syncMounted();
    revision++;
    updateCount();
  }

  toggle?.addEventListener('click', () => active ? exit() : setMode(true));
  document.getElementById('dmh-selection-all')?.addEventListener('click', selectAll);
  document.getElementById('dmh-selection-invert')?.addEventListener('click', invert);
  clear?.addEventListener('click', () => {
    clearSelection();
    revision++;
    updateCount();
  });
  document.getElementById('dmh-selection-exit')?.addEventListener('click', () => {
    exit();
    toggle?.focus();
  });
  window.addEventListener('keydown', event => {
    if (!active || event.defaultPrevented || event.isComposing || event.altKey || event.shiftKey) return;
    const modified = event.ctrlKey || event.metaKey;
    const key = event.key.toLowerCase();
    let action: (() => void) | undefined;
    if (modified && key === 'a') action = selectAll;
    if (!modified && key === 'i') action = invert;
    if (!modified && key === 'escape') action = exit;
    if (!action ||
        document.querySelector('dialog[open], #dmh-viewer.dmh-open, #dmh-settings-panel.dmh-open') ||
        (event.target instanceof HTMLElement && (event.target.isContentEditable ||
          event.target.closest('input:not(.dmh-download-select),textarea,select,[role=textbox]')))) return;
    event.preventDefault();
    if (event.repeat) return;
    action();
    if (action === exit) toggle?.focus();
  });

  return {
    get active() { return active; },
    get revision() { return revision; },
    scope: ids,
    updateCount,
    refresh(id?: string) {
      if (active && ids.refresh(id)) updateCount();
    },
    has: (id: string) => ids.has(id),
    refreshActions,
    mountCard,
    unmountCard,
    clearCards,
    enter: () => setMode(true),
    selectAll,
    restore(posts: Post[]) {
      ids.reset(posts);
      anchor = undefined;
      syncMounted();
      setMode(true);
    },
    exit,
    preview(index: number, checkbox: boolean, open: (index: number) => void) {
      previewOrigin = { index, id: state.posts[index]?.id || '', checkbox };
      open(index);
      document.getElementById('dmh-close')?.focus({ preventScroll: true });
    },
    restorePreviewFocus() {
      if (!previewOrigin) return;
      const { index, id, checkbox } = previewOrigin;
      previewOrigin = undefined;
      const selector = checkbox ? '.dmh-download-select' : '.dmh-selection-preview';
      // 过滤后索引可能被别的帖子占用，只在原 ID 的已挂载副本中恢复焦点。
      let origin: HTMLElement | undefined;
      for (const card of mountedCards.get(id) ?? []) {
        const current = Number(card.dataset.index);
        if (state.posts[current]?.id !== id) continue;
        origin ??= card;
        if (current === index) {
          origin = card;
          break;
        }
      }
      const target = origin?.querySelector<HTMLElement>(selector);
      (target ?? toggle)?.focus({ preventScroll: true });
    },
    setBusy(value: boolean, starting = false) {
      if (busy === value && preparing === starting) return;
      busy = value;
      preparing = starting;
      if (active) updateCount();
    },
    toggle(post: Post, card: HTMLElement, extend = false) {
      if (!active || !canSelectDownload(post)) return;
      const index = Number(card.dataset.index);
      if (extend && anchor && state.posts[anchor.index]?.id === anchor.id && state.posts[index]?.id === post.id) {
        ids.setRange(state.posts, anchor.index, index, anchor.selected);
        syncMounted(card);
      } else {
        if (!ids.delete(post.id)) ids.add(post.id);
        const selected = ids.has(post.id);
        anchor = { index, id: post.id, selected };
        syncCardsById(post.id, selected, card);
      }
      revision++;
      updateCount();
    },
    // 黑名单变更后卡片会重建，只需保留仍在结果集中的选择。
    prune() {
      anchor = undefined;
      if (!active || !ids.size) return;
      ids.reset(state.posts.filter(post => ids.has(post.id)));
      revision++;
      updateCount();
    },
  };
}
