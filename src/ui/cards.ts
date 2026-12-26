import { t, attributeMarkup } from './i18n';
import type { Post } from '../adapters/types';
import type { AppState } from '../core/state';
import { invalidateLayout, isVirtualized, scheduleLayoutMasonry } from '../core/masonry';
import { downloadPost } from '../core/viewer';
import { updateDownloadButton } from './downloadButtons';
import { canSelectDownload } from '../core/downloadScope';
import { getPostThumbnailUrl } from '../core/postImage';
import { escapeAttr, escapeHtml } from '../utils/escape';
import { openInTab } from '../utils/dom';
import { icons } from './icons';

export function renderPosts(
  state: AppState,
  posts: Post[],
  startIndex: number,
  onOpen: (index: number) => void,
): void {
  // A new search or rebuilt list replaces existing posts; don't reuse the old layout cache.
  if (startIndex === 0) {
    invalidateLayout(state);
    state.downloadSelection?.clearCards();
  }
  state.renderLayoutCards = (indices) => reconcileCards(state, indices, onOpen);
  // Large lists let layoutMasonry mount only cards near the viewport.
  if (isVirtualized(state)) return;
  appendCards(state, posts, startIndex, onOpen);
}

function reconcileCards(state: AppState, indices: number[], onOpen: (index: number) => void): void {
  const grid = document.getElementById('dmh-grid');
  if (!grid) return;
  const wanted = new Set(indices);
  const existing = new Set<number>();
  for (const card of grid.querySelectorAll<HTMLElement>('.dmh-card')) {
    const index = Number(card.dataset.index);
    if (!wanted.has(index) && !card.contains(document.activeElement)) {
      state.downloadSelection?.unmountCard(card);
      // Drop the thumbnail URL so the browser can release off-screen decoded images.
      const image = card.querySelector<HTMLImageElement>('img');
      if (image) {
        image.removeAttribute('src');
        image.removeAttribute('srcset');
      }
      card.remove();
    } else {
      existing.add(index);
    }
  }
  for (const index of indices) {
    if (!existing.has(index) && state.posts[index]) appendCards(state, [state.posts[index]], index, onOpen);
  }
  // Keep keyboard navigation in post order after scrolling back or leaving virtual mode.
  const activeElement = document.activeElement;
  const cards = Array.from(grid.querySelectorAll<HTMLElement>('.dmh-card'));
  const ordered = [...cards].sort((a, b) => Number(a.dataset.index) - Number(b.dataset.index));
  ordered.forEach((card, index) => {
    // Moving the focused card would make it lose keyboard focus.
    if (grid.children[index] !== card && !(activeElement && card.contains(activeElement))) {
      grid.insertBefore(card, grid.children[index] ?? null);
    }
  });
}

function appendCards(
  state: AppState,
  posts: Post[],
  startIndex: number,
  onOpen: (index: number) => void,
): void {
  const grid = document.getElementById('dmh-grid');
  if (!grid) return;
  const fragment = document.createDocumentFragment();
  posts.forEach((post, index) => {
    const postIndex = startIndex + index;
    const card = document.createElement('article');
    card.className = 'dmh-card';
    card.dataset.id = post.id;
    card.dataset.index = String(postIndex);
    card.innerHTML = `
      <img loading="lazy" decoding="async" alt="" src="${escapeAttr(getPostThumbnailUrl(post))}">
      <div class="dmh-card-error" hidden>
        <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M10,6 C10,4.8954305 10.8954305,4 12,4 C13.1045695,4 14,4.8954305 14,6 L14,12.5 C14,13.6045695 13.1045695,14.5 12,14.5 C10.8954305,14.5 10,13.6045695 10,12.5 L10,6 Z M12,20 C10.7573593,20 9.75,18.9926407 9.75,17.75 C9.75,16.5073593 10.7573593,15.5 12,15.5 C13.2426407,15.5 14.25,16.5073593 14.25,17.75 C14.25,18.9926407 13.2426407,20 12,20 Z"></path></svg>
        <span data-i18n="加载失败">${t("加载失败")}</span>
      </div>
      ${post.isVideo ? '<div class="dmh-video-badge">video</div>' : ''}
      <div class="dmh-card-meta">
        <span>#${escapeHtml(post.id)}</span>
        <span>${escapeHtml(post.width)} x ${escapeHtml(post.height)}</span>
      </div>
      <div class="dmh-card-actions">
        <button class="dmh-card-action dmh-card-source-button" type="button" data-card-action="source" ${attributeMarkup("aria-label", "打开来源")}>${icons.cardSource}</button>
        <button class="dmh-card-action dmh-card-download-button" type="button" data-card-action="download" ${attributeMarkup("aria-label", "下载原图")}>${icons.cardDownload}</button>
      </div>
      <input type="checkbox" class="dmh-download-select" ${attributeMarkup('aria-label', '选择这张图片')}>
      <button type="button" class="dmh-selection-preview" ${attributeMarkup('aria-label', '预览')} ${attributeMarkup('title', '预览（Alt + 点击图片）')}>${icons.preview}</button>
    `;
    const downloadButton = card.querySelector<HTMLElement>('.dmh-card-download-button');
    if (downloadButton) updateDownloadButton(downloadButton, post.id);
    const checkbox = card.querySelector<HTMLInputElement>('.dmh-download-select');
    if (checkbox) {
      checkbox.disabled = !canSelectDownload(post);
      checkbox.checked = state.downloadSelection?.has(post.id) ?? false;
      checkbox.addEventListener('click', event => {
        event.stopPropagation();
        state.downloadSelection?.toggle(post, card, event.shiftKey);
      });
      checkbox.addEventListener('keydown', event => {
        if (event.key === 'Enter' || (event.key === ' ' && event.shiftKey)) {
          event.preventDefault();
          if (event.repeat || !state.downloadSelection?.active) return;
          if (event.key === 'Enter') state.downloadSelection.preview(postIndex, true, onOpen);
          else state.downloadSelection.toggle(post, card, true);
        }
      });
      card.classList.toggle('dmh-download-selected', checkbox.checked);
    }
    card.addEventListener('click', event => {
      const selection = state.downloadSelection;
      if (!selection?.active) onOpen(postIndex);
      else if (event.altKey || (event.target as Element).closest('.dmh-selection-preview')) {
        event.preventDefault();
        selection.preview(postIndex, false, onOpen);
      } else selection.toggle(post, card, event.shiftKey);
    });
    card.querySelector<HTMLElement>('.dmh-card-actions')?.addEventListener('click', (event) => {
      event.stopPropagation();
      const button = (event.target as HTMLElement).closest<HTMLButtonElement>(
        'button[data-card-action]',
      );
      if (!button) return;
      if (button.dataset.cardAction === 'download') {
        downloadPost(post, state.downloadFilenameTemplates);
        return;
      }
      if (button.dataset.cardAction === 'source' && post.source) openInTab(post.source);
    });
    card.querySelector('img')?.addEventListener('load', (event) => {
      const image = event.currentTarget as HTMLImageElement;
      card.querySelector<HTMLElement>('.dmh-card-error')?.setAttribute('hidden', '');
      if (!post.width && image.naturalWidth) {
        post.width = image.naturalWidth;
        post.height = image.naturalHeight;
        post.aspectRatio = post.width / post.height;
        invalidateLayout(state);
        scheduleLayoutMasonry(state);
      }
    });
    card.querySelector('img')?.addEventListener('error', (event) => {
      const image = event.currentTarget as HTMLImageElement;
      image.hidden = true;
      card.querySelector<HTMLElement>('.dmh-card-error')?.removeAttribute('hidden');
    });
    state.downloadSelection?.mountCard(card);
    fragment.appendChild(card);
  });
  grid.appendChild(fragment);
}
