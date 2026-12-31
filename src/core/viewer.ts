import { downloadNotice, notifyFile } from '../ui/downloadNotice';
import { t, localizeText, localizeAttribute, textMarkup } from '../ui/i18n';
import { downloads } from './downloads';
import { updateDownloadButton } from '../ui/downloadButtons';
import { getPostUploaderId } from './blacklist';
import { getViewerTags, getTagSearchUrl } from './viewerTags';
import type { Post } from '../adapters/types';
import { getPostLoadError } from '../api/posts';
import {
  DEFAULT_DOWNLOAD_FILENAME_TEMPLATES,
  saveViewerTagsOpen,
  type AppState,
  type DownloadFilenamePlatform,
  type DownloadFilenameTemplates,
} from './state';
import type { DanbooruRawPost } from '../types/danbooru';
import { escapeAttr, escapeHtml } from '../utils/escape';
import { byId, openInTab } from '../utils/dom';
import { isHttpUrl } from '../utils/url';
import { getPostThumbnailUrl } from './postImage';
import { bindSwipe } from './viewerSwipe';
import {
  clearViewerImages,
  forgetViewerImage,
  getViewerImage,
  loadedViewerImageUrl,
  preloadViewerImages,
} from './viewerPreload';

let viewerPostRequest = 0;
let cancelSwipe: (() => void) | undefined;

export function bindViewerSwipe(state: AppState): void {
  const viewer = byId('dmh-viewer');
  if (!viewer) return;
  cancelSwipe = bindSwipe(viewer, () => !state.zoomMode, direction => {
    const sequence = state.downloadPreview?.sequence;
    let post: Post | undefined;
    if (sequence) {
      if (sequence.loading || state.downloadPreview?.closing || !sequence.canMove(direction)) return null;
      post = sequence.adjacent(state, direction);
    } else {
      if (state.viewerPost || state.viewerIndex < 0) return null;
      post = state.posts[state.viewerIndex + direction];
      if (!post && (direction < 0 || state.done || state.loading || !state.loadMore)) return null;
    }
    if (!post || post.available === false) return '';
    const cached = !post.playbackUrl && loadedViewerImageUrl(state, getViewerImageUrl(state, post));
    return cached || getPostThumbnailUrl(post);
  }, direction => void showAdjacentViewerPost(state, direction));
}

/** 当前查看器显示的帖子：优先临时外部帖子，否则取瀑布流中的当前索引。 */
export function getActiveViewerPost(state: AppState): Post | undefined {
  return state.viewerPost ?? state.posts[state.viewerIndex];
}

export function showViewer(state: AppState, index: number): void {
  if (index < 0 || index >= state.posts.length) return;
  state.downloadPreview?.sequence?.stop();
  state.downloadPreview = undefined;
  viewerPostRequest += 1;
  state.viewerPost = null;
  state.viewerIndex = index;
  presentViewerPost(state, state.posts[index], true);
}

interface HistoryPreview {
  current: () => boolean;
  signal?: AbortSignal;
  message: (text: string) => void;
  ready: (post: Post) => boolean | void;
}

export async function openPostInViewer(state: AppState, postId: string, preview?: HistoryPreview): Promise<boolean> {
  const id = postId.trim();
  if (!id) return false;
  const message = preview?.message ?? showSnackbar;
  const present = (post: Post) => {
    if (preview?.ready(post) === false) return false;
    showExternalViewerPost(state, post);
    return true;
  };
  const loadedIndex = state.posts.findIndex((post) => post.id === id);
  if (loadedIndex >= 0) {
    if (preview && state.posts[loadedIndex].available === false) {
      message('未找到该图片，可能已被删除。');
      return false;
    }
    if (preview) return present(state.posts[loadedIndex]);
    showViewer(state, loadedIndex);
    return true;
  }
  const adapter = state.adapter;
  if (!adapter.getPost) {
    message('加载失败');
    return false;
  }
  const token = ++viewerPostRequest;
  message('正在加载图片');
  let post;
  try {
    post = preview?.signal ? await adapter.getPost(id, preview.signal) : await adapter.getPost(id);
  } catch (error) {
    if (token !== viewerPostRequest || (preview && !preview.current())) return false;
    message(getPostLoadError(error).message);
    return false;
  }
  if (token !== viewerPostRequest || (preview && !preview.current())) return false;
  if (!post || !post.available) {
    message('未找到该图片，可能已被删除。');
    return false;
  }
  return present(post);
}

export function showExternalViewerPost(state: AppState, post: Post): void {
  const entering = !state.viewerPost;
  viewerPostRequest += 1;
  state.viewerIndex = -1;
  state.viewerPost = post;
  presentViewerPost(state, post, !!state.downloadPreview);
  if (state.downloadPreview && entering) byId('dmh-history-return')?.focus({ preventScroll: true });
}

export function updateHistoryNavigation(state: AppState): void {
  const sequence = state.downloadPreview?.sequence;
  const position = byId('dmh-history-position');
  if (position) position.textContent = sequence?.length
    ? `${sequence.index + 1} / ${sequence.length}${sequence.loading ? ' …' : ''}` : '';
  const prev = byId<HTMLButtonElement>('dmh-prev');
  const next = byId<HTMLButtonElement>('dmh-next');
  const focused = document.activeElement;
  if (prev) prev.disabled = !!sequence && !sequence.canMove(-1);
  if (next) next.disabled = !!sequence && !sequence.canMove(1);
  if (sequence && ((prev?.disabled && focused === prev) || (next?.disabled && focused === next))) {
    const target = [prev, next].find(button => button && !button.disabled) ?? byId('dmh-history-return');
    target?.focus({ preventScroll: true });
  }
}

function presentViewerPost(state: AppState, post: Post, notifyHistory: boolean): void {
  const viewer = byId('dmh-viewer');
  const img = byId<HTMLImageElement>('dmh-viewer-img');
  const video = byId<HTMLVideoElement>('dmh-viewer-video');
  const loading = byId('dmh-viewer-loading');
  const info = byId('dmh-viewer-info');
  if (!viewer || !img || !video || !loading || !info) return;

  setZoomMode(state, false);
  if (post.playbackUrl) {
    hideImageLoading(loading);
    img.hidden = true;
    img.src = '';
    video.hidden = false;
    video.poster = post.thumbnailUrl || post.previewUrl || '';
    video.src = post.playbackUrl;
    video.load();
    void video
      .play()
      .catch((error) => console.warn('[Danbooru Masonry] video autoplay failed:', error));
  } else {
    video.pause();
    video.hidden = true;
    video.removeAttribute('src');
    video.removeAttribute('poster');
    video.load();
    const imageUrl = getViewerImageUrl(state, post);
    const placeholderUrl = getPostThumbnailUrl(post);
    if (placeholderUrl) {
      img.onload = null;
      img.onerror = null;
      img.src = placeholderUrl;
      img.hidden = false;
    } else {
      img.hidden = true;
      img.removeAttribute('src');
    }
    showImageLoading(loading);
    const fullImage = getViewerImage(state, imageUrl);
    const isCurrentImage = () =>
      viewer.classList.contains('dmh-open') &&
      getActiveViewerPost(state)?.id === post.id &&
      getViewerImageUrl(state, post) === imageUrl;
    const showIfCurrentImage = () => {
      if (!isCurrentImage()) return;
      if (!fullImage.naturalWidth) {
        forgetViewerImage(state, imageUrl);
        showImageError(loading);
        return;
      }
      img.onload = null;
      img.onerror = null;
      img.src = imageUrl;
      img.hidden = false;
      hideImageLoading(loading);
    };
    const showErrorIfCurrentImage = () => {
      if (!isCurrentImage()) return;
      forgetViewerImage(state, imageUrl);
      if (!placeholderUrl) img.hidden = true;
      showImageError(loading);
    };
    fullImage.onload = showIfCurrentImage;
    fullImage.onerror = showErrorIfCurrentImage;
    if (fullImage.complete) {
      window.requestAnimationFrame(
        fullImage.naturalWidth ? showIfCurrentImage : showErrorIfCurrentImage,
      );
    }
  }

  const downloadButton = byId('dmh-download');
  if (downloadButton) updateDownloadButton(downloadButton, post.id);
  viewer.classList.remove('dmh-select-tags');
  refreshViewerTags(state);
  const cachedFavoriteState = state.favoriteStateCache.get(post.id);
  if (cachedFavoriteState !== undefined) {
    applyFavoriteState(state, post, cachedFavoriteState);
  } else if (post.favorited) {
    state.favoritePostIds.add(post.id);
  } else {
    state.favoritePostIds.delete(post.id);
  }
  updateFavoriteButton(state, post);
  void refreshFavoriteState(state, post);
  setButtonEnabled('dmh-open-source', isHttpUrl(post.source));
  updateButtonTooltip('dmh-open-source', `来源 ${post.source || ''}`.trim());
  updateZoomMode(state);
  updateViewerChromeVisibility(state);
  viewer.classList.add('dmh-open');
  viewer.classList.toggle('dmh-history-preview', !!state.downloadPreview);
  updateHistoryNavigation(state);
  viewer.setAttribute('aria-hidden', 'false');
  document.documentElement.classList.add('dmh-no-scroll');
  refreshViewerPreload(state);
  if (notifyHistory) state.onViewerShown?.(post.id);
}

export function refreshViewerPreload(state: AppState): void {
  const index = state.viewerIndex;
  const post = getActiveViewerPost(state);
  if (!post) return;
  const currentUrl = post.playbackUrl ? '' : getViewerImageUrl(state, post);
  const followingUrls: string[] = [];
  const sequence = state.downloadPreview?.sequence;
  if (sequence && !post.playbackUrl && state.viewerPreloadCount > 0) {
    // 仅预载已有元数据的下一张，不为预载额外请求帖子详情。
    const next = sequence.nearby(state, sequence.index + 1);
    if (next?.available && !next.playbackUrl) {
      const url = getViewerImageUrl(state, next);
      if (url) followingUrls.push(url);
    }
  } else if (!state.viewerPost && !post.playbackUrl && state.viewerPreloadCount > 0) {
    for (
      let nextIndex = index + 1;
      nextIndex < state.posts.length && followingUrls.length < state.viewerPreloadCount;
      nextIndex++
    ) {
      const next = state.posts[nextIndex];
      if (next.playbackUrl) continue;
      const url = getViewerImageUrl(state, next);
      if (url) followingUrls.push(url);
    }
  }
  void preloadViewerImages(state, currentUrl, followingUrls);
}

export function closeViewer(state: AppState): void {
  viewerPostRequest += 1;
  const fromHistory = !!state.downloadPreview;
  state.downloadPreview?.sequence?.stop();
  state.downloadPreview = undefined;
  state.viewerPost = null;
  const viewer = byId('dmh-viewer');
  const img = byId<HTMLImageElement>('dmh-viewer-img');
  const video = byId<HTMLVideoElement>('dmh-viewer-video');
  const loading = byId('dmh-viewer-loading');
  if (!viewer || !img || !video || !loading) return;
  viewer.classList.remove('dmh-open', 'dmh-select-tags');
  viewer.setAttribute('aria-hidden', 'true');
  clearViewerImages(state);
  setZoomMode(state, false);
  hideImageLoading(loading);
  img.onload = null;
  img.onerror = null;
  img.src = '';
  video.pause();
  video.hidden = true;
  video.removeAttribute('src');
  video.removeAttribute('poster');
  video.load();
  if (!byId('dmh-settings-panel')?.classList.contains('dmh-open')) {
    document.documentElement.classList.remove('dmh-no-scroll');
  }
  if (!fromHistory) state.downloadSelection?.restorePreviewFocus();
}

export async function showAdjacentViewerPost(state: AppState, direction: 1 | -1): Promise<void> {
  const preview = state.downloadPreview;
  const sequence = preview?.sequence;
  if (preview && sequence) {
    if (preview.closing || !sequence.canMove(direction)) return;
    const current = () => state.downloadPreview === preview && !preview.closing && sequence.length > 0;
    const move = sequence.move(state, direction);
    updateHistoryNavigation(state);
    try {
      const post = await move;
      if (!current()) return;
      if (post === 'missing') showSnackbar('未找到该图片，可能已被删除。');
      else if (post && post === sequence.post) showExternalViewerPost(state, post);
    } catch (error) {
      if (current()) showSnackbar(getPostLoadError(error).message);
    } finally {
      if (current()) updateHistoryNavigation(state);
    }
    return;
  }
  if (state.viewerPost) return;
  const nextIndex = state.viewerIndex + direction;
  if (nextIndex >= 0 && nextIndex < state.posts.length) {
    showViewer(state, nextIndex);
    return;
  }
  if (direction < 0 || nextIndex < 0 || state.done || state.loading || !state.loadMore) return;
  const previousLength = state.posts.length;
  const request = viewerPostRequest;
  await state.loadMore();
  if (request !== viewerPostRequest) return;
  if (state.posts.length > previousLength && nextIndex < state.posts.length) {
    showViewer(state, nextIndex);
  }
}

export async function favoriteCurrentPost(state: AppState): Promise<void> {
  const post = getActiveViewerPost(state);
  await favoritePost(state, post);
}

export async function favoritePost(state: AppState, post: Post | undefined): Promise<void> {
  if (!post || state.favoriteLoading) return;
  state.favoriteLoading = true;
  const isFavorited = state.favoritePostIds.has(post.id);
  updateFavoriteButton(state, post, isFavorited ? '取消收藏中...' : '收藏中...');
  try {
    if (isFavorited) {
      await state.adapter.deleteFavorite(post.id);
      state.favoritePostIds.delete(post.id);
      state.favoriteStateCache.set(post.id, false);
      post.favorited = false;
    } else {
      await state.adapter.createFavorite(post.id);
      state.favoritePostIds.add(post.id);
      state.favoriteStateCache.set(post.id, true);
      post.favorited = true;
    }
    updateFavoriteButton(state, post);
  } catch (error) {
    console.warn('[Danbooru Masonry] favorite toggle failed:', error);
    const errorMessage = error instanceof TypeError
      ? '网络连接失败，请检查网络后重试。'
      : error instanceof Error ? error.message : '请稍后重试。';
    const message = '收藏操作失败：' + errorMessage;
    showSnackbar(message);
    updateFavoriteButton(state, post, message);
    window.setTimeout(() => {
      if (getActiveViewerPost(state)?.id === post.id) updateFavoriteButton(state, post);
    }, 1600);
  } finally {
    state.favoriteLoading = false;
    if (getActiveViewerPost(state)?.id === post.id) updateFavoriteButton(state, post);
  }
}

export function openCurrentPost(state: AppState): void {
  const post = getActiveViewerPost(state);
  if (post) openInTab(state.adapter.getPostUrl(post.id, state.tags));
}

export function openCurrentSource(state: AppState): void {
  const post = getActiveViewerPost(state);
  if (post?.source && isHttpUrl(post.source)) openInTab(post.source);
}

export function downloadCurrentPost(state: AppState): void {
  downloadPost(getActiveViewerPost(state), state.downloadFilenameTemplates);
}

export function downloadPost(
  post: Post | undefined,
  filenameTemplates: DownloadFilenameTemplates = DEFAULT_DOWNLOAD_FILENAME_TEMPLATES,
): void {
  if (!post || !isHttpUrl(post.fileUrl || post.viewerUrl)) return;
  const archive = downloads.archiveProgress(post.id);
  if (archive) {
    showSnackbar(archive.phase === 'packed' ? '等待压缩包保存' : archive.phase === 'waitingZip' ? '等待打包' : '正在打包');
    return;
  }
  // 下载按钮兼作取消开关：进行中或排队时再次点击只取消本条。
  if (downloads.isDownloading(post.id)) {
    downloads.cancelDownload(post.id);
    return;
  }
  if (downloads.isQueued(post.id)) {
    downloads.cancelQueued(post.id);
    return;
  }
  const alreadyDownloaded = downloads.has(post.id);
  const name = buildDownloadFilename(post, filenameTemplates);
  if (alreadyDownloaded) downloadNotice(t('已下载过，正在重新下载'));
  // 手动点击始终请求保存。初始化期间恢复的旧记录只影响提示，不能吞掉这次点击。
  const task = downloads.redownload(post, name, {
    templates: filenameTemplates,
    unavailable: typeof document === 'undefined'
      ? undefined : () => showSnackbar(t('无法暂存队列，刷新后将无法恢复。')),
  });
  void task.then(result => {
    if (result === 'downloaded') notifyFile(post.id);
  }).catch((error: unknown) => {
    if (error instanceof Error && error.name === 'AbortError') return;
    downloadNotice(t(error instanceof Error ? error.message : '下载失败'), '', true);
  });
}

export function onViewerMediaClick(state: AppState, event: Event): void {
  event.stopPropagation();
  if (state.zoomMoved) {
    state.zoomMoved = false;
    return;
  }
  if (state.zoomMode) return;
  state.viewerChromeHidden = !state.viewerChromeHidden;
  updateViewerChromeVisibility(state);
}

export function toggleZoomMode(state: AppState, event?: Event): void {
  event?.stopPropagation();
  setZoomMode(state, !state.zoomMode);
}

export function setZoomMode(state: AppState, enabled: boolean): void {
  cancelSwipe?.();
  state.zoomMode = enabled;
  state.zoomScale = 1;
  state.zoomX = 0;
  state.zoomY = 0;
  state.zoomDragging = false;
  state.zoomMoved = false;
  updateZoomMode(state);
}

export function onViewerImageDoubleClick(state: AppState, event: Event): void {
  event.stopPropagation();
  if (state.zoomMode) setZoomMode(state, true);
}

export function onZoomPointerDown(state: AppState, event: PointerEvent): void {
  if (!state.zoomMode || event.button !== 0) return;
  event.preventDefault();
  event.stopPropagation();
  state.zoomDragging = true;
  state.zoomMoved = false;
  state.zoomStartX = event.clientX;
  state.zoomStartY = event.clientY;
  state.zoomBaseX = state.zoomX;
  state.zoomBaseY = state.zoomY;
  (event.currentTarget as HTMLElement).setPointerCapture?.(event.pointerId);
  updateZoomMode(state);
}

export function onZoomPointerMove(state: AppState, event: PointerEvent): void {
  if (!state.zoomMode || !state.zoomDragging) return;
  event.preventDefault();
  const dx = event.clientX - state.zoomStartX;
  const dy = event.clientY - state.zoomStartY;
  if (Math.abs(dx) > 2 || Math.abs(dy) > 2) state.zoomMoved = true;
  state.zoomX = state.zoomBaseX + dx;
  state.zoomY = state.zoomBaseY + dy;
  updateZoomTransform(state);
}

export function onZoomPointerEnd(state: AppState, event: PointerEvent): void {
  if (!state.zoomDragging) return;
  state.zoomDragging = false;
  (event.currentTarget as HTMLElement).releasePointerCapture?.(event.pointerId);
  updateZoomMode(state);
}

export function onViewerWheel(state: AppState, event: WheelEvent): void {
  const isOpen = byId('dmh-viewer')?.classList.contains('dmh-open');
  if (!isOpen || !event.deltaY) return;
  if ((event.target as Element).closest?.('#dmh-viewer-tags-panel')) return;
  event.preventDefault();
  event.stopPropagation();
  if (state.zoomMode) {
    zoomViewerImage(state, event);
    return;
  }
  if (!state.viewerWheelNavigation) return;
  const now = Date.now();
  if (now - state.lastViewerWheelAt < 300) return;
  state.lastViewerWheelAt = now;
  void showAdjacentViewerPost(state, event.deltaY > 0 ? 1 : -1);
}

export function onViewerKeydown(state: AppState, event: KeyboardEvent): void {
  const isOpen = byId('dmh-viewer')?.classList.contains('dmh-open');
  if (!isOpen) return;
  if (event.defaultPrevented) return;
  if (
    event.key === 'Escape' &&
    !state.downloadPreview &&
    state.viewerTagsOpen &&
    !state.viewerChromeHidden &&
    !byId('dmh-viewer-tags')?.hidden
  ) {
    event.preventDefault();
    setViewerTagsOpen(state, false, true);
    return;
  }
  if (event.key === 'Escape') {
    if (state.requestViewerClose) state.requestViewerClose();
    else closeViewer(state);
  }
  if (event.key === 'ArrowLeft') void showAdjacentViewerPost(state, -1);
  if (event.key === 'ArrowRight') void showAdjacentViewerPost(state, 1);
  if (event.key.toLowerCase() === 'e' && !getActiveViewerPost(state)?.isVideo)
    toggleZoomMode(state);
}

function updateViewerChromeVisibility(state: AppState): void {
  byId('dmh-viewer')?.classList.toggle('dmh-chrome-hidden', state.viewerChromeHidden);
}

function updateZoomMode(state: AppState): void {
  const viewer = byId('dmh-viewer');
  const img = byId<HTMLImageElement>('dmh-viewer-img');
  const button = byId<HTMLButtonElement>('dmh-zoom-toggle');
  viewer?.classList.toggle('dmh-zoom-mode', state.zoomMode);
  if (img) {
    img.draggable = !state.zoomMode;
    img.classList.toggle('dmh-dragging', state.zoomDragging);
  }
  if (button) {
    button.classList.toggle('dmh-active', state.zoomMode);
    updateButtonTooltip('dmh-zoom-toggle', state.zoomMode ? '退出原图模式' : '查看大图');
    button.hidden = getActiveViewerPost(state)?.isVideo || false;
  }
  updateZoomTransform(state);
}

function updateZoomTransform(state: AppState): void {
  const img = byId<HTMLImageElement>('dmh-viewer-img');
  if (!img) return;
  img.style.transform = state.zoomMode
    ? `translate(${state.zoomX}px, ${state.zoomY}px) scale(${state.zoomScale})`
    : '';
}

function zoomViewerImage(state: AppState, event: WheelEvent): void {
  const oldScale = state.zoomScale;
  const nextScale = Math.min(5, Math.max(0.25, oldScale * (event.deltaY < 0 ? 1.12 : 0.88)));
  if (nextScale === oldScale) return;
  const img = byId<HTMLImageElement>('dmh-viewer-img');
  if (!img) return;
  const rect = img.getBoundingClientRect();
  const centerX = rect.left + rect.width / 2;
  const centerY = rect.top + rect.height / 2;
  const factor = nextScale / oldScale - 1;
  state.zoomX -= (event.clientX - centerX) * factor;
  state.zoomY -= (event.clientY - centerY) * factor;
  state.zoomScale = nextScale;
  updateZoomTransform(state);
}

function updateFavoriteButton(state: AppState, post: Post, title = '收藏'): void {
  const button = byId<HTMLButtonElement>('dmh-favorite');
  if (!button) return;
  const favorited = state.favoritePostIds.has(post.id) || post.favorited;
  button.classList.toggle('dmh-favorited', favorited);
  button.disabled = state.favoriteLoading;
  const label = normalizeFavoriteLabel(title, favorited);
  localizeAttribute(button, 'data-dmh-tooltip', label);
  localizeAttribute(button, 'aria-label', label);
  button.removeAttribute('title');
}

async function refreshFavoriteState(state: AppState, post: Post): Promise<void> {
  if (!state.adapter.isFavorited) return;
  const cached = state.favoriteStateCache.get(post.id);
  if (cached !== undefined) {
    applyFavoriteState(state, post, cached);
    return;
  }
  if (state.favoriteStateLoading.has(post.id)) return;
  state.favoriteStateLoading.add(post.id);
  try {
    const favorited = await state.adapter.isFavorited(post.id);
    state.favoriteStateCache.set(post.id, favorited);
    if (getActiveViewerPost(state)?.id !== post.id) return;
    applyFavoriteState(state, post, favorited);
  } catch (error) {
    console.warn('[Danbooru Masonry] favorite state check failed:', error);
  } finally {
    state.favoriteStateLoading.delete(post.id);
  }
}

function applyFavoriteState(state: AppState, post: Post, favorited: boolean): void {
  post.favorited = favorited;
  if (favorited) {
    state.favoritePostIds.add(post.id);
  } else {
    state.favoritePostIds.delete(post.id);
  }
  updateFavoriteButton(state, post);
}

function setButtonEnabled(id: string, enabled: boolean): void {
  const button = byId<HTMLButtonElement>(id);
  if (!button) return;
  button.hidden = !enabled;
  button.disabled = !enabled;
}

function updateButtonTooltip(id: string, label: string): void {
  const button = byId<HTMLButtonElement>(id);
  if (!button) return;
  button.removeAttribute('title');
  localizeAttribute(button, 'data-dmh-tooltip', label);
  localizeAttribute(button, 'aria-label', label);
}

function normalizeFavoriteLabel(title: string, favorited: boolean): string {
  if (title.includes('失败')) return title;
  if (title.includes('中')) return title;
  return favorited ? '取消收藏' : '收藏';
}

export function showSnackbar(message: string): void {
  const snackbar = byId('dmh-snackbar');
  if (!snackbar) return;
  snackbar.innerHTML = '';
  const label = document.createElement('span');
  localizeText(label, message);
  snackbar.appendChild(label);
  snackbar.classList.add('dmh-open');
  window.clearTimeout(Number(snackbar.dataset.timer || 0));
  const timer = window.setTimeout(
    () => snackbar.classList.remove('dmh-open'),
    2600,
  );
  snackbar.dataset.timer = String(timer);
}

function showImageLoading(loading: HTMLElement): void {
  loading.hidden = false;
  loading.setAttribute('aria-hidden', 'false');
  byId('dmh-viewer-progress')?.removeAttribute('hidden');
  byId('dmh-viewer-error')?.setAttribute('hidden', '');
}

function hideImageLoading(loading: HTMLElement): void {
  loading.hidden = true;
  loading.setAttribute('aria-hidden', 'true');
  byId('dmh-viewer-progress')?.removeAttribute('hidden');
  byId('dmh-viewer-error')?.setAttribute('hidden', '');
}

function showImageError(loading: HTMLElement): void {
  loading.hidden = false;
  loading.setAttribute('aria-hidden', 'false');
  byId('dmh-viewer-progress')?.setAttribute('hidden', '');
  byId('dmh-viewer-error')?.removeAttribute('hidden');
}

function getViewerImageUrl(state: AppState, post: Post): string {
  if (state.viewerUseOriginal && !post.isUgoira)
    return post.fileUrl || post.thumbnailUrl || post.previewUrl || '';
  return post.viewerUrl || post.thumbnailUrl || post.previewUrl || post.listUrl || '';
}

interface DownloadFilenameContext {
  platform: DownloadFilenamePlatform;
  artist: string;
  username: string;
  userid: string;
  id: string;
  postid: string;
  original: string;
  ext: string;
}

export function buildDownloadFilename(post: Post, filenameTemplates: DownloadFilenameTemplates): string {
  const context = buildDownloadFilenameContext(post);
  const template =
    filenameTemplates[context.platform] ||
    DEFAULT_DOWNLOAD_FILENAME_TEMPLATES[context.platform] ||
    DEFAULT_DOWNLOAD_FILENAME_TEMPLATES.danbooru;
  return renderDownloadFilenameTemplate(
    validateDownloadFilenameTemplate(template)
      ? DEFAULT_DOWNLOAD_FILENAME_TEMPLATES[context.platform] : template,
    context,
  );
}

function buildDownloadFilenameContext(post: Post): DownloadFilenameContext {
  const raw = (post.raw || {}) as DanbooruRawPost;
  const rawSource = typeof raw.source === 'string' ? raw.source : '';
  const source = rawSource || post.source || '';
  const sourceUrl = parseUrl(source);
  const normalizedSourceUrl = parseUrl(post.source || source);
  const extension = sanitizeFilenamePart(post.fileExt || extensionFromUrl(post.fileUrl) || 'jpg');
  const artist = sanitizeFilenamePart(
    firstTag(raw.tag_string_artist) || post.tagGroups.artist[0] || 'unknown',
  );
  const baseContext = createBaseFilenameContext(post, artist, extension, sourceUrl);
  const pixivId = String(raw.pixiv_id || extractPixivId(sourceUrl, source) || '').trim();

  if (pixivId) {
    const sourceFile = sourceUrl ? lastPathSegment(sourceUrl) : '';
    const pixivPart = sanitizeFilenamePart(sourceFile.replace(/\.[^.]+$/, '') || pixivId);
    return { ...baseContext, platform: 'pixiv', id: pixivId, original: pixivPart };
  }

  if (normalizedSourceUrl && isFanboxSource(normalizedSourceUrl)) {
    const author = sanitizeFilenamePart(extractFanboxAuthor(normalizedSourceUrl) || artist);
    const id = sanitizeFilenamePart(extractFanboxId(normalizedSourceUrl) || post.id);
    return { ...baseContext, platform: 'fanbox', username: author, artist: author, id };
  }

  if (sourceUrl && isFantiaSource(sourceUrl)) {
    const id = sanitizeFilenamePart(extractFantiaId(sourceUrl) || post.id);
    return { ...baseContext, platform: 'fantia', id };
  }

  if (normalizedSourceUrl && isFantiaSource(normalizedSourceUrl)) {
    const id = sanitizeFilenamePart(extractFantiaId(normalizedSourceUrl) || post.id);
    return { ...baseContext, platform: 'fantia', id };
  }

  if (sourceUrl && isPatreonSource(sourceUrl)) {
    const id = sanitizeFilenamePart(extractPatreonId(sourceUrl) || post.id);
    return { ...baseContext, platform: 'patreon', id };
  }

  if (normalizedSourceUrl && isPatreonSource(normalizedSourceUrl)) {
    const id = sanitizeFilenamePart(extractPatreonId(normalizedSourceUrl) || post.id);
    return { ...baseContext, platform: 'patreon', id };
  }

  if (sourceUrl && isWeiboSource(sourceUrl)) {
    const userId = sanitizeFilenamePart(extractWeiboUserId(sourceUrl) || 'unknown');
    const id = sanitizeFilenamePart(extractWeiboId(sourceUrl) || post.id);
    return { ...baseContext, platform: 'weibo', userid: userId, id };
  }

  if (sourceUrl && isTwitterSource(sourceUrl)) {
    const author = sanitizeFilenamePart(
      sourceUrl.pathname.split('/').filter(Boolean)[0] || 'unknown',
    );
    const id = sanitizeFilenamePart(
      extractTwitterStatusId(sourceUrl) || extractSourceId(sourceUrl) || post.id,
    );
    return { ...baseContext, platform: 'twitter', username: author, id };
  }

  if (sourceUrl && isBilibiliSource(sourceUrl)) {
    const id = sanitizeFilenamePart(
      extractBilibiliId(sourceUrl) || extractSourceId(sourceUrl) || post.id,
    );
    return { ...baseContext, platform: 'bilibili', id };
  }

  return baseContext;
}

function parseUrl(value: string): URL | null {
  try {
    return value ? new URL(value) : null;
  } catch {
    return null;
  }
}

function firstTag(value: unknown): string {
  return typeof value === 'string' ? value.split(/\s+/).filter(Boolean)[0] || '' : '';
}

function sanitizeFilenamePart(value: string): string {
  return (
    value
      .trim()
      .replace(/[<>:"/\\|?*]+/g, '_')
      .replace(/[\n\r\t]+/g, '_')
      .replace(/\s+/g, '_')
      .replace(/_+/g, '_')
      .replace(/^_+|_+$/g, '')
      .slice(0, 120) || 'unknown'
  );
}

function sanitizeFilename(value: string): string {
  return (
    value
      .trim()
      .replace(/[<>:"/\\|?*]+/g, '_')
      .replace(/[\n\r\t]+/g, '_')
      .replace(/\s+/g, '_')
      .replace(/_+/g, '_')
      .replace(/^\.+/g, '')
      .slice(0, 180) || 'danbooru'
  );
}

function createBaseFilenameContext(
  post: Post,
  artist: string,
  extension: string,
  sourceUrl: URL | null,
): DownloadFilenameContext {
  const original = sanitizeFilenamePart(
    stripExtension(
      (sourceUrl && lastPathSegment(sourceUrl)) || lastPathSegmentFromUrl(post.fileUrl) || post.id,
    ),
  );
  return {
    platform: 'danbooru',
    artist,
    username: artist,
    userid: '',
    id: sanitizeFilenamePart(post.id),
    postid: sanitizeFilenamePart(post.id),
    original,
    ext: extension,
  };
}

function renderDownloadFilenameTemplate(
  template: string,
  context: DownloadFilenameContext,
): string {
  const basename = template.replace(/\.\{ext\}$/, '').replace(/\.(?:jpe?g|png|gif|webp|avif|webm|mp4|zip)$/i, '');
  const rendered = basename.replace(/\{([a-zA-Z]+)\}/g, (_, key: string) => {
    if (!(key in context)) return '';
    return sanitizeFilenameToken(String(context[key as keyof DownloadFilenameContext] ?? ''));
  });
  const filename = sanitizeFilename(rendered);
  return `${filename}.${context.ext}`;
}

function sanitizeFilenameToken(value: string): string {
  return value ? sanitizeFilenamePart(value) : '';
}

function extensionFromUrl(value: string): string {
  try {
    const path = new URL(value).pathname;
    return path.match(/\.([a-z0-9]+)$/i)?.[1]?.toLowerCase() || '';
  } catch {
    return value.match(/\.([a-z0-9]+)(?:\?|#|$)/i)?.[1]?.toLowerCase() || '';
  }
}

function stripExtension(value: string): string {
  return value.replace(/\.[^.]+$/, '');
}

function lastPathSegmentFromUrl(value: string): string {
  try {
    return lastPathSegment(new URL(value));
  } catch {
    return decodeURIComponent(value.split('?')[0]?.split('/').filter(Boolean).pop() || '');
  }
}

function lastPathSegment(url: URL): string {
  return decodeURIComponent(url.pathname.split('/').filter(Boolean).pop() || '');
}

function extractPixivId(url: URL | null, source: string): string {
  if (url?.hostname.toLowerCase().includes('pixiv.net')) {
    const artworkId = url.pathname.match(/\/(?:en\/)?artworks\/(\d+)/)?.[1];
    const imageId = lastPathSegment(url).match(/^(\d+)_p\d+/)?.[1];
    return artworkId || imageId || '';
  }
  return source.match(/(\d+)_p\d+/)?.[1] || '';
}

function isFanboxSource(url: URL): boolean {
  const host = url.hostname.toLowerCase();
  return host === 'fanbox.cc' || host.endsWith('.fanbox.cc') || host.includes('pixiv.net');
}

function extractFanboxAuthor(url: URL): string {
  const host = url.hostname.toLowerCase();
  if (host.endsWith('.fanbox.cc') && host !== 'www.fanbox.cc') return host.split('.')[0] || '';
  const creator = url.searchParams.get('creatorId');
  return creator || '';
}

function extractFanboxId(url: URL): string {
  return url.pathname.match(/\/posts\/(\d+)/)?.[1] || '';
}

function isFantiaSource(url: URL): boolean {
  const host = url.hostname.toLowerCase();
  return host === 'fantia.jp' || host.endsWith('.fantia.jp');
}

function extractFantiaId(url: URL): string {
  return (
    url.pathname.match(/\/posts\/(\d+)/)?.[1] ||
    url.pathname.match(/\/uploads\/post\/file\/(\d+)\//)?.[1] ||
    ''
  );
}

function isPatreonSource(url: URL): boolean {
  const host = url.hostname.toLowerCase();
  return (
    host === 'patreon.com' ||
    host.endsWith('.patreon.com') ||
    host.endsWith('patreonusercontent.com')
  );
}

function extractPatreonId(url: URL): string {
  return (
    url.pathname.match(/\/posts\/(\d+)/)?.[1] || url.pathname.match(/\/post\/(\d+)\//)?.[1] || ''
  );
}

function isWeiboSource(url: URL): boolean {
  const host = url.hostname.toLowerCase();
  return host === 'weibo.com' || host === 'www.weibo.com' || host.endsWith('.weibo.com');
}

function extractWeiboUserId(url: URL): string {
  return url.pathname.split('/').filter(Boolean)[0] || '';
}

function extractWeiboId(url: URL): string {
  return url.pathname.split('/').filter(Boolean)[1] || '';
}

function isTwitterSource(url: URL): boolean {
  const host = url.hostname.toLowerCase();
  return (
    host === 'x.com' ||
    host === 'twitter.com' ||
    host.endsWith('.twitter.com') ||
    host.endsWith('.x.com')
  );
}

function extractTwitterStatusId(url: URL): string {
  return url.pathname.match(/\/status(?:es)?\/(\d+)/)?.[1] || '';
}

function isBilibiliSource(url: URL): boolean {
  const host = url.hostname.toLowerCase();
  return host === 'bilibili.com' || host.endsWith('.bilibili.com') || host === 'b23.tv';
}

function extractBilibiliId(url: URL): string {
  const path = url.pathname;
  return (
    path.match(/\/video\/(BV[a-zA-Z0-9]+)/)?.[1] ||
    path.match(/\/video\/av(\d+)/i)?.[1] ||
    path.match(/\/opus\/(\d+)/)?.[1] ||
    path.match(/\/dynamic\/(\d+)/)?.[1] ||
    path.match(/\/read\/cv(\d+)/i)?.[1] ||
    ''
  );
}

function extractSourceId(url: URL): string {
  const segments = url.pathname.split('/').filter(Boolean).map(decodeURIComponent);
  const last = segments.at(-1) || url.hostname;
  return last.replace(/\.[^.]+$/, '');
}

function renderViewerTag(
  state: AppState,
  tag: string,
  label: string,
  className: string,
): string {
  return `<a class="dmh-info-pill ${escapeAttr(className)}" data-viewer-tag="${escapeAttr(tag)}" href="${escapeAttr(getTagSearchUrl(state.adapter, tag, state.tagClickBehavior))}" target="_blank" rel="noreferrer">${escapeHtml(label)}</a>`;
}


function renderViewerInfo(state: AppState, post: Post): string {
  const pills = [
    `<a class="dmh-info-pill dmh-pill-id" href="${escapeAttr(state.adapter.getPostUrl(post.id, state.tags))}" target="_blank" rel="noreferrer">#${escapeHtml(post.id)}</a>`,
  ];
  const labels = { artist: '作者', copyright: '版权', character: '角色' };
  if (state.downloadPreview) {
    pills.unshift(`<button type="button" id="dmh-history-return" class="dmh-info-pill dmh-pill-id">← ${textMarkup('返回下载记录')}</button>`);
    pills.splice(1, 0, '<span class="dmh-info-pill dmh-pill-id" id="dmh-history-position" role="status"></span>');
  }
  for (const type of ['artist', 'copyright', 'character'] as const) {
    for (const tag of post.tagGroups[type]) {
      const translated = state.translations.translate(tag);
      const label = `[ ${t(labels[type])} ] ${tag}${translated ? ` [ ${translated} ]` : ''}`;
      pills.push(renderViewerTag(state, tag, label, `dmh-pill-${type}`));
    }
  }
  return pills.join('');
}

export function setViewerTagsOpen(state: AppState, open: boolean, restoreFocus = false): void {
  const nextOpen = open;
  if (state.viewerTagsOpen !== nextOpen) {
    state.viewerTagsOpen = nextOpen;
    saveViewerTagsOpen(nextOpen);
  }
  const panel = byId('dmh-viewer-tags-panel');
  if (panel) panel.hidden = !state.viewerTagsOpen;
  const toggle = byId('dmh-viewer-tags-toggle');
  toggle?.setAttribute('aria-expanded', String(state.viewerTagsOpen));
  if (toggle) localizeText(toggle, state.viewerTagsOpen ? '隐藏标签' : '显示标签');
  if (restoreFocus) byId('dmh-viewer-tags-toggle')?.focus();
}

export function refreshViewerTags(state: AppState): void {
  const post = getActiveViewerPost(state);
  const root = byId('dmh-viewer-tags');
  const list = byId('dmh-viewer-tags-list');
  if (!root || !list) return;
  const tags = post ? getViewerTags(post) : [];
  root.hidden = !tags.length;
  setViewerTagsOpen(state, state.viewerTagsOpen);
  if (post) {
    const info = byId('dmh-viewer-info');
    if (info) {
      const focused = document.activeElement?.id === 'dmh-history-return';
      info.innerHTML = renderViewerInfo(state, post);
      if (state.downloadPreview) updateHistoryNavigation(state);
      if (focused) byId('dmh-history-return')?.focus({ preventScroll: true });
    }
  }
  list.innerHTML = tags
    .map((tag) => {
      const translated = state.translations.translate(tag);
      return renderViewerTag(state, tag, `${tag}${translated ? ` [ ${translated} ]` : ''}`, 'dmh-pill-id');
    })
    .join('');
  list.scrollTop = 0;
  const toggle = byId('dmh-viewer-tags-toggle');
  if (toggle) localizeText(toggle, state.viewerTagsOpen ? '隐藏标签' : '显示标签');
}

export function renderViewerBlacklistChoices(state: AppState): string {
  const post = getActiveViewerPost(state);
  if (!post) return '';
  const entries = [
    ...post.tagGroups.artist.map((tag) => ({ tag, className: 'dmh-pill-artist' })),
    ...post.tagGroups.copyright.map((tag) => ({ tag, className: 'dmh-pill-copyright' })),
    ...post.tagGroups.character.map((tag) => ({ tag, className: 'dmh-pill-character' })),
    ...getViewerTags(post).map((tag) => ({ tag, className: 'dmh-pill-id' })),
  ];
  const uploaderId = getPostUploaderId(post);
  const uploaderChoice = uploaderId
    ? `<button class="dmh-viewer-blacklist-choice dmh-pill-id" type="button" data-blacklist-choice="uploaderid:${uploaderId}" aria-pressed="false">${textMarkup(`上传者 ID：${uploaderId}`)}</button>`
    : '';
  const seen = new Set<string>();
  return uploaderChoice + entries
    .filter(({ tag }) => {
      if (!tag || seen.has(tag)) return false;
      seen.add(tag);
      return true;
    })
    .map(({ tag, className }) => {
      const translated = state.translations.translate(tag);
      const label = `${tag}${translated ? ` [ ${translated} ]` : ''}`;
      return `<button class="dmh-viewer-blacklist-choice ${className}" type="button" data-blacklist-choice="${escapeAttr(tag)}" aria-pressed="false">${escapeHtml(label)}</button>`;
    })
    .join('');
}

export function validateDownloadFilenameTemplate(template: string): string {
  return template.trim() ? '' : '模板不能为空';
}

export function previewDownloadFilenameTemplate(template: string): string {
  return renderDownloadFilenameTemplate(template, {
    platform: 'danbooru', original: t('原文件名'), artist: t('作者名称'),
    username: t('用户名'), userid: '123456', id: '12345', postid: '67890', ext: 'png',
  });
}
