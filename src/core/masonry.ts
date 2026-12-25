import type { AppState } from './state';

// 油猴沙箱可能代理全局访问，布局和滚动循环复用本地引用。
const { floor, min, max, round } = Math;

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
  return computeLayout(posts, availableWidth, targetCardWidth, layout).positions;
}

interface LayoutData {
  positions: CardPosition[];
  height: number;
  columnHeights?: number[];
}

function computeLayout(
  posts: ReadonlyArray<{ width: number; height: number }>,
  availableWidth: number,
  targetCardWidth: number,
  layout: ListLayout,
  previous?: LayoutData,
): LayoutData {
  if (availableWidth <= 0) return { positions: [], height: 0 };
  if (layout === 'justified') {
    const positions: CardPosition[] = [];
    let top = 0;
    let row: number[] = [];
    let ratioSum = 0;
    const flush = () => {
      const height = min(targetCardWidth, (availableWidth - (row.length - 1) * CARD_GAP) / ratioSum);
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
    const height = positions.reduce((bottom, item) => max(bottom, item.top + item.height + CARD_GAP), 0);
    return { positions, height };
  }
  const columnCount = max(
    1,
    floor((availableWidth + CARD_GAP) / (targetCardWidth + CARD_GAP)),
  );
  const columnWidth = (availableWidth - (columnCount - 1) * CARD_GAP) / columnCount;
  // 追加时沿用列高和坐标数组，避免复制或扫描旧位置。
  const columnHeights = previous?.columnHeights ?? Array.from({ length: columnCount }, () => 0);
  const positions = previous?.positions ?? [];
  let bottom = previous?.height ?? 0;
  for (let index = positions.length; index < posts.length; index++) {
    const post = posts[index];
    const columnIndex = layout === 'grid' ? index % columnCount : findShortestColumn(columnHeights);
    const left = columnIndex * (columnWidth + CARD_GAP);
    const top = columnHeights[columnIndex];
    const height = layout === 'grid' ? columnWidth : getCardHeight(post.width, post.height, columnWidth);
    columnHeights[columnIndex] += height + CARD_GAP;
    positions.push({ left, top, width: columnWidth, height });
    bottom = max(bottom, top + height + CARD_GAP);
  }
  return { positions, height: bottom, columnHeights };
}

interface LayoutSnapshot extends LayoutData {
  signature: string;
  posts: AppState['posts'];
  count: number;
  blockBottoms: number[];
}

const BLOCK_SIZE = 64;

// 每块保存截至块末尾的最大底边。追加时从旧末尾继续，包含尚未填满的块。
function indexBottoms(positions: CardPosition[], from: number, bottoms: number[]): number[] {
  let bottom = bottoms.at(-1) ?? 0;
  for (let i = from; i < positions.length; i++) {
    const item = positions[i];
    bottom = max(bottom, item.top + item.height);
    if ((i + 1) % BLOCK_SIZE === 0 || i === positions.length - 1) {
      bottoms[floor(i / BLOCK_SIZE)] = bottom;
    }
  }
  return bottoms;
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
  const cached = layoutSnapshots.get(state);
  const previous = cached?.signature === signature && cached.posts === state.posts ? cached : undefined;
  const count = state.posts.length;
  // 等高排列追加时可能改变上一行，只有列布局能从旧末尾继续。
  let layout = previous;
  let fromIndex = count;
  if (!layout || layout.count !== count) {
    const base = previous?.columnHeights && previous.count < count ? previous : undefined;
    fromIndex = base?.count ?? 0;
    const data = computeLayout(state.posts, width, state.cardWidth, state.listLayout, base);
    const blockBottoms = indexBottoms(data.positions, fromIndex, base?.blockBottoms ?? []);
    layout = { ...data, signature, posts: state.posts, count, blockBottoms };
    layoutSnapshots.set(state, layout);
  }
  grid.dataset.layout = state.listLayout;
  const virtualized = isVirtualized(state);
  grid.dataset.virtualized = String(virtualized);
  const height = `${layout.height}px`;
  if (grid.style.height !== height) grid.style.height = height;
  updateLayoutCards(state, grid, layout, fromIndex, virtualized);
}

export function getVisibleCardIndices(
  positions: CardPosition[], top: number, height: number, focusedIndex?: number,
  blockBottoms?: number[],
): number[] {
  const start = top - height;
  const end = top + height * 2;
  let low = 0;
  let high = blockBottoms?.length ?? 0;
  while (low < high) {
    const mid = (low + high) >>> 1;
    if (blockBottoms![mid] < start) low = mid + 1;
    else high = mid;
  }
  const indices: number[] = [];
  for (let i = low * BLOCK_SIZE; i < positions.length; i++) {
    const item = positions[i];
    // 最短列允许 CARD_GAP 的并列误差，下一张的顶边可能略低于当前数值。
    if (blockBottoms && item.top > end + CARD_GAP) break;
    if (item.top + item.height >= start && item.top <= end) indices.push(i);
  }
  // 离屏焦点及其键盘导航邻居单独合并，不扫描焦点到视口之间的帖子。
  if (focusedIndex !== undefined && Number.isInteger(focusedIndex)) {
    let at = 0;
    for (let i = max(0, focusedIndex - 1); i <= min(positions.length - 1, focusedIndex + 1); i++) {
      while (at < indices.length && indices[at] < i) at++;
      if (indices[at] !== i) indices.splice(at, 0, i);
    }
  }
  return indices;
}

function updateLayoutCards(
  state: AppState,
  grid: HTMLElement,
  layout: LayoutSnapshot,
  fromIndex: number,
  virtualized: boolean,
): void {
  const { positions, blockBottoms } = layout;
  if (virtualized) {
    const focused = grid.querySelector<HTMLElement>('.dmh-card:focus-within');
    const indices = getVisibleCardIndices(
      positions,
      -grid.getBoundingClientRect().top,
      window.innerHeight,
      focused ? Number(focused.dataset.index) : undefined,
      blockBottoms,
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
      updateLayoutCards(state, grid, snapshot, snapshot.count, true);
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
  const shortestHeight = min(...columnHeights);
  return columnHeights.findIndex((height) => height <= shortestHeight + tieTolerance);
}

function getCardHeight(width: number, height: number, cardWidth: number): number {
  if (!width || !height) return cardWidth;
  return min(
    cardWidth * MAX_CARD_HEIGHT_RATIO,
    max(80, round((cardWidth * height) / width)),
  );
}
