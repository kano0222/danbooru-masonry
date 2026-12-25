import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Post } from '../adapters/types';
import type { AppState } from './state';
import { resetSearch } from './search';
import {
  AUTO_VIRTUAL_THRESHOLD,
  CARD_GAP,
  calculateLayout,
  invalidateLayout,
  isVirtualized,
  layoutMasonry,
  scheduleVirtualMasonry,
  type ListLayout,
} from './masonry';

function post(width = 200, height = 200): Post {
  return { width, height } as Post;
}

function stateWith(posts: Post[], listLayout: ListLayout = 'masonry'): AppState {
  return {
    posts,
    listLayout,
    cardWidth: 200,
    started: true,
    resizeRaf: 0,
    renderLayoutCards: null,
  } as unknown as AppState;
}

interface CardStub {
  dataset: { index: string };
  style: Record<string, string>;
  writes: Record<string, number>;
  classList: { toggle: ReturnType<typeof vi.fn> };
}

interface GridStub {
  clientWidth: number;
  dataset: Record<string, string>;
  style: Record<string, string>;
  cards: CardStub[];
  querySelector(selector: string): CardStub | null;
  querySelectorAll(selector: string): CardStub[];
  getBoundingClientRect(): { top: number };
}

function cardStub(index: number): CardStub {
  const values: Record<string, string> = {};
  const writes: Record<string, number> = {};
  const style = new Proxy(values, {
    set(target, property, value) {
      if (typeof property === 'string') writes[property] = (writes[property] ?? 0) + 1;
      return Reflect.set(target, property, value);
    },
  });
  return {
    dataset: { index: String(index) },
    style,
    writes,
    classList: { toggle: vi.fn() },
  };
}

function gridStub(width: number, cards: CardStub[] = []): GridStub {
  return {
    clientWidth: width,
    dataset: {},
    style: {},
    cards,
    querySelector: () => null,
    querySelectorAll: () => cards,
    getBoundingClientRect: () => ({ top: 0 }),
  };
}

function installDom(grid: GridStub): void {
  vi.stubGlobal('document', {
    getElementById: (id: string) => (id === 'dmh-grid' ? grid : null),
  });
  vi.stubGlobal('window', { innerHeight: 800 });
}

function resetWrites(cards: CardStub[]): void {
  for (const card of cards) {
    for (const key of Object.keys(card.writes)) delete card.writes[key];
  }
}

function writeCount(card: CardStub): number {
  return Object.values(card.writes).reduce((total, count) => total + count, 0);
}

afterEach(() => vi.unstubAllGlobals());

describe('automatic large-list virtualization', () => {
  it.each(['masonry', 'grid', 'justified'] as const)('matches a full scan after appends and resizing in %s', mode => {
    const state = stateWith([], mode);
    const grid = gridStub(1073);
    installDom(grid);
    let mounted: number[] = [];
    state.renderLayoutCards = indices => { mounted = indices; };
    for (const count of [211, 256, 257, 1025, 2049]) {
      while (state.posts.length < count) {
        const i = state.posts.length;
        state.posts.push(post(110 + i % 157, 50 + (i * 37) % 700));
      }
      if (count === 2049) grid.clientWidth = 733;
      const positions = calculateLayout(state.posts, grid.clientWidth, state.cardWidth, mode);
      for (const index of [0, 63, 64, 128, count - 1]) {
        const item = positions[index];
        const focus = count - 1 - index;
        grid.querySelector = () => cardStub(focus);
        for (const top of [item.top - 1600, item.top + item.height + 800, item.top + item.height + 801]) {
          grid.getBoundingClientRect = () => ({ top: -top });
          layoutMasonry(state);
          expect(mounted).toEqual(positions.flatMap((p, i) =>
            Math.abs(i - focus) <= 1 || (p.top + p.height >= top - 800 && p.top <= top + 1600) ? [i] : [],
          ));
        }
      }
    }
  });

  it('stays off at the threshold and applies to every layout above it', () => {
    const thresholdPosts = Array.from({ length: 200 }, () => post());
    for (const layout of ['masonry', 'grid', 'justified'] as const) {
      const state = stateWith([...thresholdPosts], layout);
      expect(isVirtualized(state)).toBe(false);
      state.posts.push(post());
      expect(isVirtualized(state)).toBe(true);
    }
  });

  it('mounts only viewport cards while keeping the full list height', () => {
    const posts = Array.from({ length: AUTO_VIRTUAL_THRESHOLD + 1 }, (_, index) =>
      post(200, index % 2 ? 200 : 300),
    );
    const state = stateWith(posts);
    const grid = gridStub(824);
    installDom(grid);
    const render = vi.fn();
    state.renderLayoutCards = render;

    layoutMasonry(state);

    expect(grid.dataset.layout).toBe('masonry');
    expect(grid.dataset.virtualized).toBe('true');
    const fullLayout = calculateLayout(posts, 824, 200, 'masonry');
    const expectedHeight = fullLayout.reduce(
      (bottom, item) => Math.max(bottom, item.top + item.height + 12),
      0,
    );
    expect(grid.style.height).toBe(`${expectedHeight}px`);
    expect(render).toHaveBeenCalledOnce();
    const mounted = render.mock.calls[0][0] as number[];
    expect(mounted).toEqual(fullLayout.flatMap((item, index) => item.top <= 1600 ? [index] : []));
  });

  it('keeps both keyboard neighbors of a distant focused card without mounting the gap', () => {
    const state = stateWith(Array.from({ length: 201 }, () => post()));
    const grid = gridStub(824);
    grid.querySelector = (selector) => selector === '.dmh-card:focus-within' ? cardStub(150) : null;
    installDom(grid);
    const render = vi.fn();
    state.renderLayoutCards = render;
    layoutMasonry(state);
    const mounted = render.mock.calls[0][0] as number[];
    expect(mounted.filter(index => index >= 100)).toEqual([149, 150, 151]);
  });

  it('keeps mounting every card below the threshold', () => {
    const state = stateWith([post(), post(), post()]);
    const grid = gridStub(824);
    installDom(grid);
    const render = vi.fn();
    state.renderLayoutCards = render;

    layoutMasonry(state);

    expect(grid.dataset.virtualized).toBe('false');
    expect(render).toHaveBeenCalledWith([0, 1, 2]);
  });

  it('refreshes visible cards on animation frames for an automatically virtualized list', () => {
    const posts = Array.from({ length: AUTO_VIRTUAL_THRESHOLD + 1 }, () => post());
    const state = stateWith(posts);
    const grid = gridStub(824);
    installDom(grid);
    const frames: FrameRequestCallback[] = [];
    vi.stubGlobal('requestAnimationFrame', (callback: FrameRequestCallback) => {
      frames.push(callback);
      return frames.length;
    });
    layoutMasonry(state);
    const render = vi.fn();
    state.renderLayoutCards = render;

    grid.getBoundingClientRect = () => ({ top: -2400 });
    scheduleVirtualMasonry(state);

    expect(frames).toHaveLength(1);
    frames[0](0);
    expect(render).toHaveBeenCalledOnce();
    const positions = calculateLayout(posts, 824, 200, 'masonry');
    expect(render.mock.calls[0][0]).toEqual(positions.flatMap((item, index) =>
      item.top + item.height >= 1600 && item.top <= 4000 ? [index] : [],
    ));
  });

  it('does not schedule virtual card refreshes for a small regular list', () => {
    const state = stateWith([post(), post()]);
    installDom(gridStub(824));
    const requestFrame = vi.fn();
    vi.stubGlobal('requestAnimationFrame', requestFrame);

    scheduleVirtualMasonry(state);

    expect(requestFrame).not.toHaveBeenCalled();
  });
});

describe('layout snapshots', () => {
  it('discards the old snapshot even if the next search never renders', () => {
    const old = Array.from({ length: 201 }, () => post());
    const state = stateWith(old);
    state.postPages = new Map();
    const grid = gridStub(836);
    installDom(grid);
    layoutMasonry(state);
    resetSearch(state, 'empty');
    expect(grid.style.height).toBe('0px');
    // 同一数组被复用时也必须重新计算。
    state.posts = old;
    old[0].height = 400;
    grid.cards.push(cardStub(0));
    layoutMasonry(state);
    expect(grid.cards[0].style.height).toBe('400px');
  });

  it('does not read old image dimensions when appending to a column layout', () => {
    const first = post();
    const readWidth = vi.fn(() => 200);
    Object.defineProperty(first, 'width', { get: readWidth });
    const state = stateWith([first]);
    installDom(gridStub(824));
    layoutMasonry(state);
    expect(readWidth).toHaveBeenCalled();
    readWidth.mockClear();
    state.posts.push(post(300, 400));
    layoutMasonry(state);
    expect(readWidth).not.toHaveBeenCalled();
  });

  it.each(['masonry', 'grid'] as const)('matches full %s layout across batches and cache resets', mode => {
    const state = stateWith([], mode);
    const grid = gridStub(919);
    installDom(grid);
    const check = () => {
      layoutMasonry(state);
      const positions = calculateLayout(state.posts, grid.clientWidth, state.cardWidth, state.listLayout);
      const bottom = positions.reduce((height, p) => Math.max(height, p.top + p.height + CARD_GAP), 0);
      expect(grid.style.height).toBe(`${bottom}px`);
      positions.forEach((p, index) => {
        expect(grid.cards[index].style).toEqual({
          left: `${p.left}px`, top: `${p.top}px`, width: `${p.width}px`, height: `${p.height}px`,
        });
      });
    };
    for (let i = 0; i < 35; i++) {
      grid.cards.push(cardStub(i));
      state.posts.push(post(100 + i, 50 + (i * 37) % 350));
      if (i % 7 === 6) check();
    }
    grid.clientWidth = 647;
    check();
    state.posts = state.posts.slice().reverse();
    check();
    state.posts.length = 10;
    grid.cards.length = 10;
    check();
    state.posts[0].height = 100;
    invalidateLayout(state);
    check();
  });

  it('styles only appended cards for masonry and skips unchanged snapshots', () => {
    const posts = [post(), post(), post()];
    const state = stateWith(posts);
    const cards = posts.map((_, index) => cardStub(index));
    const grid = gridStub(424, cards);
    installDom(grid);

    layoutMasonry(state);
    expect(cards.map(writeCount)).toEqual([4, 4, 4]);
    resetWrites(cards);
    const render = vi.fn();
    state.renderLayoutCards = render;
    const appendedCard = cardStub(3);
    cards.push(appendedCard);
    state.posts.push(post());

    layoutMasonry(state);

    expect(render).not.toHaveBeenCalled();
    expect(cards.slice(0, 3).map(writeCount)).toEqual([0, 0, 0]);
    expect(appendedCard.writes).toEqual({ width: 1, left: 1, top: 1, height: 1 });

    resetWrites(cards);
    layoutMasonry(state);
    expect(cards.map(writeCount)).toEqual([0, 0, 0, 0]);
  });

  it('reapplies an earlier justified row when appending completes it', () => {
    const posts = [post(100, 200), post(200, 100), post(300, 200)];
    const state = stateWith(posts, 'justified');
    const cards = posts.map((_, index) => cardStub(index));
    const grid = gridStub(412, cards);
    installDom(grid);
    const render = vi.fn();
    state.renderLayoutCards = render;

    layoutMasonry(state);
    render.mockClear();
    resetWrites(cards);
    expect(cards[2].style.width).toBe('300px');
    cards.push(cardStub(3));
    state.posts.push(post(200, 200));

    layoutMasonry(state);

    expect(render).toHaveBeenCalledWith([0, 1, 2, 3]);
    expect(writeCount(cards[2])).toBeGreaterThan(0);
    expect(cards[2].style.width).toBe('240px');
    expect(cards[2].style.height).toBe('160px');
    expect(writeCount(cards[3])).toBe(4);
  });

  it('re-renders every card after the layout cache is invalidated', () => {
    const posts = [post(), post(), post()];
    const state = stateWith(posts);
    const cards = posts.map((_, index) => cardStub(index));
    const grid = gridStub(824, cards);
    installDom(grid);
    const render = vi.fn();
    state.renderLayoutCards = render;
    layoutMasonry(state);
    render.mockClear();

    invalidateLayout(state);
    layoutMasonry(state);

    expect(render).toHaveBeenCalledWith([0, 1, 2]);
  });
});
