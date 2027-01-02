import { syncPostSort } from '../core/search';
import { getLanguage, textMarkup } from './i18n';
import type { AutocompleteItem } from '../adapters/types';
import type { AppState } from '../core/state';
import { escapeAttr, escapeHtml } from '../utils/escape';
import { closeSearchPanel, showSearchPanel } from './searchPanel';

export const AUTOCOMPLETE_DEBOUNCE_MS = 200;
const suggestions = new WeakMap<AppState, { search?: AutocompleteItem[]; blacklist?: AutocompleteItem[] }>();

export function refreshAutocompleteLanguage(state: AppState): void {
  const cached = suggestions.get(state);
  const searchIndex = state.autocompleteIndex;
  const blacklistIndex = state.blacklistAutocompleteIndex;
  if (cached?.search && document.querySelector('#dmh-ac .dmh-ac-item')) {
    renderAutocomplete(state, cached.search, false);
    state.autocompleteIndex = searchIndex;
    updateAutocompleteSelection(state);
  }
  if (cached?.blacklist && document.querySelector('#dmh-blacklist-ac .dmh-ac-item')) {
    renderBlacklistAutocomplete(state, cached.blacklist, false);
    state.blacklistAutocompleteIndex = blacklistIndex;
    updateBlacklistAutocompleteSelection(state);
  }
}

const DEFAULT_AUTOCOMPLETE_LABELS: Record<string, string> = {
  'order:rank': '排序：综合排名',
  'order:score': '排序：分数',
  'order:favcount': '排序：收藏数',
  'order:none': '排序：默认',
  'order:upvotes': '排序：赞同数',
  'rating:general': '分级：全年龄',
  'rating:questionable': '分级：可疑',
  'rating:explicit': '分级：限制级',
  'rating:sensitive': '分级：敏感',
  'order:landscape': '排序：横图',
  'order:portrait': '排序：竖图',
  'order:mpixels': '排序：像素数',
};

export function scheduleAutocomplete(state: AppState, value: string): void {
  window.clearTimeout(state.autocompleteTimer);
  state.autocompleteToken += 1;
  const fragment = getLastTagFragment(value);
  if (!fragment) {
    closeAutocomplete(state);
    return;
  }
  renderAutocompleteMessage(state, '正在加载标签联想…');
  state.autocompleteTimer = window.setTimeout(() => {
    void requestAutocomplete(state, fragment);
  }, AUTOCOMPLETE_DEBOUNCE_MS);
}

export function openAutocomplete(state: AppState, value: string): void {
  window.clearTimeout(state.autocompleteTimer);
  const fragment = getLastTagFragment(value);
  if (!fragment) {
    state.autocompleteToken += 1;
    closeAutocomplete(state);
    return;
  }
  renderAutocompleteMessage(state, '正在加载标签联想…');
  void requestAutocomplete(state, fragment);
}

export function closeAutocomplete(state: AppState, preservePanel = false): void {
  window.clearTimeout(state.autocompleteTimer);
  state.autocompleteToken += 1;
  const container = document.getElementById('dmh-ac');
  state.autocompleteIndex = -1;
  container?.classList.remove('dmh-open');
  container?.setAttribute('aria-hidden', 'true');
  if (!preservePanel) closeSearchPanel();
}

export function applyAutocompleteTag(state: AppState, tag: string): void {
  const input = document.getElementById('dmh-tags') as HTMLInputElement | null;
  if (!input || !tag) return;
  const value = input.value;
  const match = /\S*$/.exec(value);
  const start = match?.index ?? value.length;
  input.setRangeText(tag, start, value.length, 'end');
  syncPostSort();
  input.focus();
  closeAutocomplete(state);
}

export function renderAutocomplete(state: AppState, items: AutocompleteItem[], reveal = true): void {
  suggestions.set(state, { ...suggestions.get(state), search: items });
  const container = document.getElementById('dmh-ac');
  if (!container) return;
  if (!items.length) {
    renderAutocompleteMessage(state, '没有匹配的标签');
    return;
  }
  container.innerHTML = items
    .map((item, index) => {
      const cn = state.translations.translate(item.value) || (getLanguage() === 'zh-CN' ? DEFAULT_AUTOCOMPLETE_LABELS[item.value] : '') || '';
      return `
        <button class="dmh-ac-item" type="button" data-tag="${escapeAttr(item.value)}" data-index="${index}">
          <span class="dmh-ac-name dmh-ac-${autocompleteCategory(item.category)}">${escapeHtml(item.value)}${cn ? ` <span class="dmh-ac-cn">[ ${escapeHtml(cn)} ]</span>` : ''}</span>
        </button>`;
    })
    .join('');
  state.autocompleteIndex = -1;
  if (reveal) {
    container.classList.add('dmh-open');
    container.setAttribute('aria-hidden', 'false');
    showSearchPanel('suggestions');
  }
  updateAutocompleteSelection(state);
}

function renderAutocompleteMessage(state: AppState, message: string): void {
  const container = document.getElementById('dmh-ac');
  if (!container) return;
  state.autocompleteIndex = -1;
  container.classList.remove('dmh-open');
  container.innerHTML = `<div class="dmh-search-empty" role="status">${textMarkup(message)}</div>`;
  showSearchPanel('suggestions');
}

function autocompleteCategory(category: string): string {
  switch (category.toLowerCase()) {
    case '1': case 'artist': return 'artist';
    case '3': case 'copyright': return 'copyright';
    case '4': case 'character': return 'character';
    case '5': case 'meta': return 'meta';
    default: return 'general';
  }
}

export function moveAutocompleteSelection(state: AppState, direction: 1 | -1): void {
  const items = autocompleteButtons();
  if (!items.length) return;
  if (state.autocompleteIndex < 0) {
    state.autocompleteIndex = direction === 1 ? 0 : items.length - 1;
    updateAutocompleteSelection(state);
    return;
  }
  state.autocompleteIndex = (state.autocompleteIndex + direction + items.length) % items.length;
  updateAutocompleteSelection(state);
}

export function applySelectedAutocomplete(state: AppState): boolean {
  const items = autocompleteButtons();
  if (!items.length || state.autocompleteIndex < 0) return false;
  const item = items[state.autocompleteIndex];
  if (!item) return false;
  applyAutocompleteTag(state, item.dataset.tag || '');
  return true;
}

function updateAutocompleteSelection(state: AppState): void {
  const items = autocompleteButtons();
  items.forEach((item, index) => {
    const selected = index === state.autocompleteIndex;
    item.classList.toggle('dmh-selected', selected);
    if (selected) item.scrollIntoView({ block: 'nearest' });
  });
}

function autocompleteButtons(): HTMLButtonElement[] {
  const container = document.getElementById('dmh-ac');
  if (!container?.classList.contains('dmh-open')) return [];
  return Array.from(container.querySelectorAll<HTMLButtonElement>('.dmh-ac-item'));
}

export function scheduleBlacklistAutocomplete(state: AppState, value: string): void {
  window.clearTimeout(state.blacklistAutocompleteTimer);
  state.blacklistAutocompleteToken += 1;
  const fragment = getBlacklistTagFragment(value);
  if (!fragment) {
    closeBlacklistAutocomplete(state);
    return;
  }
  state.blacklistAutocompleteTimer = window.setTimeout(() => {
    void requestBlacklistAutocomplete(state, fragment);
  }, AUTOCOMPLETE_DEBOUNCE_MS);
}

export function openBlacklistAutocomplete(state: AppState, value: string): void {
  window.clearTimeout(state.blacklistAutocompleteTimer);
  state.blacklistAutocompleteToken += 1;
  const fragment = getBlacklistTagFragment(value);
  if (!fragment) {
    closeBlacklistAutocomplete(state);
    return;
  }
  void requestBlacklistAutocomplete(state, fragment);
}

export function closeBlacklistAutocomplete(state: AppState): void {
  window.clearTimeout(state.blacklistAutocompleteTimer);
  state.blacklistAutocompleteToken += 1;
  const container = document.getElementById('dmh-blacklist-ac');
  if (!container) return;
  state.blacklistAutocompleteIndex = -1;
  container.classList.remove('dmh-open');
  container.setAttribute('aria-hidden', 'true');
}

export function applyBlacklistAutocompleteTag(state: AppState, tag: string): void {
  const input = document.getElementById('dmh-blacklist-new-rule') as HTMLInputElement | null;
  if (!input || !tag) return;
  const { start, end, prefix } = getActiveBlacklistToken(input);
  input.setRangeText(`${prefix}${tag}`, start, end, 'end');
  input.focus();
  closeBlacklistAutocomplete(state);
}

export function renderBlacklistAutocomplete(
  state: AppState,
  items: AutocompleteItem[],
  reveal = true,
): void {
  suggestions.set(state, { ...suggestions.get(state), blacklist: items });
  const container = document.getElementById('dmh-blacklist-ac');
  if (!container || !items.length) {
    closeBlacklistAutocomplete(state);
    return;
  }
  container.innerHTML = items
    .map((item, index) => {
      const cn = state.translations.translate(item.value) || '';
      return `
        <button class="dmh-ac-item" type="button" data-tag="${escapeAttr(item.value)}" data-index="${index}">
          <span class="dmh-ac-name dmh-ac-${autocompleteCategory(item.category)}">${escapeHtml(item.value)}${cn ? ` <span class="dmh-ac-cn">[ ${escapeHtml(cn)} ]</span>` : ''}</span>
        </button>`;
    })
    .join('');
  state.blacklistAutocompleteIndex = -1;
  if (reveal) {
    container.classList.add('dmh-open');
    container.setAttribute('aria-hidden', 'false');
  }
  updateBlacklistAutocompleteSelection(state);
}

export function moveBlacklistAutocompleteSelection(
  state: AppState,
  direction: 1 | -1,
): void {
  const items = blacklistAutocompleteButtons();
  if (!items.length) return;
  if (state.blacklistAutocompleteIndex < 0) {
    state.blacklistAutocompleteIndex = direction === 1 ? 0 : items.length - 1;
    updateBlacklistAutocompleteSelection(state);
    return;
  }
  state.blacklistAutocompleteIndex = (
    state.blacklistAutocompleteIndex + direction + items.length
  ) % items.length;
  updateBlacklistAutocompleteSelection(state);
}

export function applySelectedBlacklistAutocomplete(state: AppState): boolean {
  const items = blacklistAutocompleteButtons();
  if (!items.length || state.blacklistAutocompleteIndex < 0) return false;
  const item = items[state.blacklistAutocompleteIndex];
  if (!item) return false;
  applyBlacklistAutocompleteTag(state, item.dataset.tag || '');
  return true;
}

function getBlacklistTagFragment(value: string): string {
  const input = document.getElementById('dmh-blacklist-new-rule') as HTMLInputElement | null;
  const { start, end, prefix } = getActiveBlacklistToken(input, value);
  return value.slice(start + prefix.length, end).trim();
}

function getActiveBlacklistToken(
  input: HTMLInputElement | null,
  fallbackValue = input?.value ?? '',
): { start: number; end: number; prefix: string } {
  const value = input?.value ?? fallbackValue;
  const cursor = Math.max(0, Math.min(input?.selectionStart ?? value.length, value.length));
  let start = cursor;
  let end = cursor;
  while (start > 0 && !/\s/.test(value[start - 1] || '')) start -= 1;
  while (end < value.length && !/\s/.test(value[end] || '')) end += 1;
  return { start, end, prefix: value[start] === '-' ? '-' : '' };
}

function updateBlacklistAutocompleteSelection(state: AppState): void {
  const items = blacklistAutocompleteButtons();
  items.forEach((item, index) => {
    const selected = index === state.blacklistAutocompleteIndex;
    item.classList.toggle('dmh-selected', selected);
    if (selected) item.scrollIntoView({ block: 'nearest' });
  });
}

function blacklistAutocompleteButtons(): HTMLButtonElement[] {
  const container = document.getElementById('dmh-blacklist-ac');
  if (!container?.classList.contains('dmh-open')) return [];
  return Array.from(container.querySelectorAll<HTMLButtonElement>('.dmh-ac-item'));
}

async function requestBlacklistAutocomplete(
  state: AppState,
  fragment: string,
): Promise<void> {
  const token = ++state.blacklistAutocompleteToken;
  try {
    const items = await state.adapter.getAutocomplete(fragment);
    if (token === state.blacklistAutocompleteToken) {
      renderBlacklistAutocomplete(state, items);
    }
  } catch (error) {
    if (token === state.blacklistAutocompleteToken) closeBlacklistAutocomplete(state);
    console.warn('[Danbooru Masonry] blacklist autocomplete failed:', error);
  }
}

function getLastTagFragment(value: string): string {
  const parts = value.split(/\s+/);
  return (parts[parts.length - 1] || '').trim();
}

async function requestAutocomplete(state: AppState, fragment: string): Promise<void> {
  const token = ++state.autocompleteToken;
  try {
    const items = await state.adapter.getAutocomplete(fragment);
    if (token === state.autocompleteToken) renderAutocomplete(state, items);
  } catch (error) {
    if (token === state.autocompleteToken) renderAutocompleteMessage(state, '标签联想暂时不可用');
    console.warn('[Danbooru Masonry] autocomplete failed:', error);
  }
}
