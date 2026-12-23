import type { AppState } from './state';

export const LOAD_OFFSET_PX = 900;
export const CARD_WIDTH = 220;
export const DEFAULT_CARD_WIDTH = 280;
export const CARD_GAP = 12;
/** Above this count only cards near the viewport are mounted; thousands of DOM nodes would slow the page. */
export const AUTO_VIRTUAL_THRESHOLD = 200;
const MAX_CARD_HEIGHT_RATIO = 2;
export const LAYOUT_OPTIONS = [
  { key: 'masonry', label: '瀑布流' },
  { key: 'grid', label: '网格' },
  { key: 'justified', label: '等高排列' },
] as const;
export type ListLayout = (typeof LAYOUT_OPTIONS)[number]['key'];
export const CARD_SIZE_OPTIONS = [
  { key: 'small', label: '小', value: 180 },
  { key: 'medium', label: '中', value: CARD_WIDTH },
  { key: 'big', label: '大', value: DEFAULT_CARD_WIDTH },
] as const;

export interface CardPosition {
  left: number;
  top: number;
  width: number;
  height: number;
}

export function isCroppedLongImage(width: number, height: number, layout: ListLayout): boolean {
  return layout === 'masonry' && width > 0 && height > width * MAX_CARD_HEIGHT_RATIO;
}

export function calculateLayout(
  posts: ReadonlyArray<{ width: number; height: number }>,
  availableWidth: number,
  targetCardWidth: number,
  layout: ListLayout,
): CardPosition[] {
  if (availableWidth <= 0) return [];
  if (layout === 'justified') {
    const positions: CardPosition[] = [];
    let top = 0;
    let row: number[] = [];
    let ratioSum = 0;
    const flush = () => {
      const height = Math.min(targetCardWidth, (availableWidth - (row.length - 1) * CARD_GAP) / ratioSum);
      let left = 0;
      for (const ratio of row) {
        const width = ratio * height;
        positions.push({ left, top, width, height });
        left += width + CARD_GAP;
      }
      top += height + CARD_GAP;
      row = [];
      ratioSum = 0;
    };
    for (const post of posts) {
      const ratio = post.width > 0 && post.height > 0 ? post.width / post.height : 1;
      // Avoid adding more gaps than the container can accommodate.
      if (row.length && (row.length * CARD_GAP >= availableWidth)) flush();
      row.push(ratio);
      ratioSum += ratio;
      if (ratioSum * targetCardWidth + (row.length - 1) * CARD_GAP >= availableWidth) flush();
    }
    if (row.length) flush();
    return positions;
  }
  const columnCount = Math.max(
    1,
    Math.floor((availableWidth + CARD_GAP) / (targetCardWidth + CARD_GAP)),
  );
  const columnWidth = (availableWidth - (columnCount - 1) * CARD_GAP) / columnCount;
  const columnHeights = Array.from({ length: columnCount }, () => 0);
  return posts.map((post, index) => {
    const columnIndex = layout === 'grid' ? index % columnCount : findShortestColumn(columnHeights);
    const left = columnIndex * (columnWidth + CARD_GAP);
    const top = columnHeights[columnIndex];
    const height = layout === 'grid' ? columnWidth : getCardHeight(post.width, post.height, columnWidth);
    columnHeights[columnIndex] += height + CARD_GAP;
    return { left, top, width: columnWidth, height };
  });
}

interface LayoutSnapshot {
  signature: string;
  positions: CardPosition[];
  count: number;
}

const layoutSnapshots = new WeakMap<AppState, LayoutSnapshot>();
const virtualFrames = new WeakMap<AppState, number>();

export function isVirtualized(state: AppState): boolean {
  return state.posts.length > AUTO_VIRTUAL_THRESHOLD;
}

/** Discard the cached layout when post dimensions or layout inputs change; next layout recalculates all. */
export function invalidateLayout(state: AppState): void {
  layoutSnapshots.delete(state);
}

export function layoutMasonry(state: AppState): void {
  const grid = document.getElementById('dmh-grid');
  if (!grid) return;
  const width = grid.clientWidth;
  const signature = `${state.listLayout}|${width}|${state.cardWidth}`;
  const previous = layoutSnapshots.get(state);
  const reusable = Boolean(
    previous && previous.signature === signature && previous.count === state.posts.length,
  );
  const positions = reusable && previous
    ? previous.positions
    : calculateLayout(state.posts, width, state.cardWidth, state.listLayout);
  // Only appended posts need their coordinates written; width, layout or card-size changes recalculate all.
  const fromIndex = reusable
    ? positions.length
    : previous && previous.signature === signature && previous.count < state.posts.length &&
        state.listLayout !== 'justified'
      ? previous.count
      : 0;
  layoutSnapshots.set(state, { signature, positions, count: state.posts.length });
  grid.dataset.layout = state.listLayout;
  const virtualized = isVirtualized(state);
  grid.dataset.virtualized = String(virtualized);
  const height = `${positions.reduce((bottom, item) => Math.max(bottom, item.top + item.height + CARD_GAP), 0)}px`;
  if (grid.style.height !== height) grid.style.height = height;
  updateLayoutCards(state, grid, positions, fromIndex, virtualized);
}

export function getVisibleCardIndices(
  positions: CardPosition[], top: number, height: number, focusedIndex?: number,
): number[] {
  const indices: number[] = [];
  positions.forEach((item, index) => {
    // Keep Tab and Shift+Tab adjacent even after scrolling away from the focused card.
    const nearFocus = focusedIndex !== undefined && Math.abs(index - focusedIndex) <= 1;
    if (nearFocus || (item.top + item.height >= top - height && item.top <= top + height * 2)) {
      indices.push(index);
    }
  });
  return indices;
}

function updateLayoutCards(
  state: AppState,
  grid: HTMLElement,
  positions: CardPosition[],
  fromIndex: number,
  virtualized: boolean,
): void {
  if (virtualized) {
    const focused = grid.querySelector<HTMLElement>('.dmh-card:focus-within');
    const indices = getVisibleCardIndices(
      positions,
      -grid.getBoundingClientRect().top,
      window.innerHeight,
      focused ? Number(focused.dataset.index) : undefined,
    );
    state.renderLayoutCards?.(indices);
  } else if (fromIndex === 0) {
    // A shorter list may need cards that were previously off screen.
    state.renderLayoutCards?.(positions.map((_, index) => index));
  }
  const cards = Array.from(grid.querySelectorAll<HTMLElement>('.dmh-card')).filter(
    (card) => virtualized || Number(card.dataset.index) >= fromIndex,
  );
  for (const card of cards) {
    const index = Number(card.dataset.index);
    const position = positions[index];
    if (!position) continue;
    const post = state.posts[index];
    card.classList.toggle(
      'dmh-long-image',
      isCroppedLongImage(post.width, post.height, state.listLayout),
    );
    // Coordinates rarely change while virtual scrolling; skip identical writes to avoid style recalculation.
    const width = `${position.width}px`;
    const left = `${position.left}px`;
    const top = `${position.top}px`;
    const height = `${position.height}px`;
    if (card.style.width !== width) card.style.width = width;
    if (card.style.left !== left) card.style.left = left;
    if (card.style.top !== top) card.style.top = top;
    if (card.style.height !== height) card.style.height = height;
  }
}

export function scheduleVirtualMasonry(state: AppState): void {
  if (!state.started || !isVirtualized(state) || virtualFrames.has(state)) return;
  virtualFrames.set(state, requestAnimationFrame(() => {
    virtualFrames.delete(state);
    const grid = document.getElementById('dmh-grid');
    const snapshot = layoutSnapshots.get(state);
    if (grid && snapshot && state.started && isVirtualized(state)) {
      updateLayoutCards(state, grid, snapshot.positions, snapshot.count, true);
    }
  }));
}

export function scheduleLayoutMasonry(state: AppState): void {
  if (!state.started) return;
  cancelAnimationFrame(state.resizeRaf);
  state.resizeRaf = requestAnimationFrame(() => layoutMasonry(state));
}

export function shouldLoadMore(): boolean {
  const remaining = document.documentElement.scrollHeight - window.innerHeight - window.scrollY;
  return remaining < LOAD_OFFSET_PX;
}

export function shouldFillViewport(): boolean {
  return document.documentElement.scrollHeight <= window.innerHeight + LOAD_OFFSET_PX;
}

export function findShortestColumn(
  columnHeights: number[],
  tieTolerance = CARD_GAP,
): number {
  const shortestHeight = Math.min(...columnHeights);
  return columnHeights.findIndex((height) => height <= shortestHeight + tieTolerance);
}

function getCardHeight(width: number, height: number, cardWidth: number): number {
  if (!width || !height) return cardWidth;
  return Math.min(
    cardWidth * MAX_CARD_HEIGHT_RATIO,
    Math.max(80, Math.round((cardWidth * height) / width)),
  );
}
