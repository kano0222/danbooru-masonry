import type { AppState } from './state';
import { invalidateLayout } from './masonry';
import { setText } from '../utils/dom';

export function syncPostSort(): void {
  const input = document.getElementById('dmh-tags') as HTMLInputElement | null;
  const toggle = document.getElementById('dmh-sort-toggle');
  toggle?.classList.toggle('dmh-sorted', !!parseSearchOrder(input?.value ?? '').order);
}

export function setSearchInput(tags: string): void {
  const input = document.getElementById('dmh-tags') as HTMLInputElement | null;
  if (input) input.value = tags;
  syncPostSort();
}

export function resetSearch(state: AppState, tags: string, page = 1): void {
  state.downloadSelection?.exit();
  invalidateLayout(state);
  state.tags = tags.trim();
  state.page = page;
  state.totalPages = null;
  state.posts = [];
  state.sourcePosts = [];
  state.postPages.clear();
  state.done = false;
  state.loading = false;
  state.viewerIndex = -1;
  state.viewerPost = null;
  state.downloadPreview?.sequence?.stop();
  state.downloadPreview = undefined;
  state.resumeDownloadPreview = undefined;
  state.requestToken += 1;
  state.onDownloadPostsChanged?.();
  setSearchInput(state.tags);
  const pageInput = document.getElementById('dmh-page') as HTMLInputElement | null;
  if (pageInput) pageInput.value = String(state.page);
  setText('dmh-total-pages', '…');
  const grid = document.getElementById('dmh-grid');
  if (grid) {
    grid.innerHTML = '';
    grid.style.height = '0px';
  }
  state.downloadSelection?.clearCards();
  setText('dmh-message', '');
}

// Only offer details when the search identifies one positive, literal tag.
export function getDetailsTag(query: string): string {
  const terms = query.trim().split(/\s+/).filter((term) => !/^(order|rating):\S+$/i.test(term));
  if (terms.length !== 1 || /^[-~]|^[a-z_]+:|[*"]|^[()]$/i.test(terms[0])) return '';
  return terms[0];
}

export function getRequestTags(tags: string, hideNsfw: boolean): string {
  if (!hideNsfw) return tags;
  const query = tags.trim();
  return query ? '( ' + query + ' ) rating:g' : 'rating:g';
}

export function parseSearchOrder(query: string): { filters: string; order: string } {
  const filters: string[] = [];
  let order = '';
  // Keep quoted metatag values intact, including spaces and literal "order:" text.
  for (const term of query.match(/(?:[^\s"]|"(?:\\.|[^"\\])*(?:"|$))+/g) ?? []) {
    if (/^order:/i.test(term)) order = term.toLowerCase();
    else filters.push(term);
  }
  return { filters: filters.join(' '), order };
}

export function getFavoriteSearchTag(userId: string, username: string, isAnonymous: boolean): string {
  if (!userId || isAnonymous || !username.trim()) return '';
  return `ordfav:${username.trim().replace(/\s+/g, '_')}`;
}
