import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Post } from '../adapters/types';
import type { AppState } from '../core/state';
import { renderPosts } from './cards';

interface CardStub {
  dataset: { index: string };
  removed: boolean;
  attributes: Record<string, string>;
  image: { removeAttribute(name: string): void };
  classList: { toggle: ReturnType<typeof vi.fn> };
  style: Record<string, string>;
  contains(node: unknown): boolean;
  querySelector(selector: string): unknown;
  remove(): void;
}

interface GridStub {
  dataset: Record<string, string>;
  style: Record<string, string>;
  readonly children: CardStub[];
  querySelectorAll(selector: string): CardStub[];
  insertBefore(node: CardStub, reference: CardStub | null): void;
}

interface DocumentStub {
  activeElement: unknown;
  getElementById(id: string): GridStub | null;
}

function cardStub(index: number): CardStub {
  const card: CardStub = {
    dataset: { index: String(index) },
    removed: false,
    attributes: {
      src: `https://example.test/thumb-${index}.jpg`,
      srcset: `https://example.test/thumb-${index}.jpg 1x`,
    },
    image: null as unknown as CardStub['image'],
    classList: { toggle: vi.fn() },
    style: {},
    contains: () => false,
    querySelector: () => null,
    remove() {
      card.removed = true;
    },
  };
  card.image = {
    removeAttribute(name: string) {
      delete card.attributes[name];
    },
  };
  card.contains = (node: unknown) => node === card;
  card.querySelector = (selector: string) => (selector === 'img' ? card.image : null);
  return card;
}

function gridStub(cards: CardStub[]): GridStub {
  let order = [...cards];
  return {
    dataset: {},
    style: {},
    get children() {
      return order.filter((card) => !card.removed);
    },
    querySelectorAll: () => order.filter((card) => !card.removed),
    insertBefore(node: CardStub, reference: CardStub | null) {
      const visible = order.filter((card) => !card.removed);
      const from = visible.indexOf(node);
      if (from >= 0) visible.splice(from, 1);
      const target = reference ? visible.indexOf(reference) : -1;
      if (target >= 0) visible.splice(target, 0, node);
      else visible.push(node);
      order = visible;
    },
  };
}

function installDocument(grid: GridStub, activeElement: unknown = null): DocumentStub {
  const documentStub: DocumentStub = {
    activeElement,
    getElementById: (id: string) => (id === 'dmh-grid' ? grid : null),
  };
  vi.stubGlobal('document', documentStub);
  return documentStub;
}

function virtualState(): AppState {
  const posts = Array.from({ length: 3 }, (_, index) =>
    ({ id: String(index), width: 200, height: 200 }) as Post,
  );
  return {
    posts,
    listLayout: 'virtual',
    started: true,
    renderLayoutCards: null,
  } as unknown as AppState;
}

afterEach(() => vi.unstubAllGlobals());

describe('card reconciliation for virtualized lists', () => {
  it('defers card creation to layoutMasonry for automatically virtualized lists', () => {
    const posts = Array.from({ length: 801 }, (_, index) =>
      ({ id: String(index), width: 200, height: 200 }) as Post,
    );
    const state = {
      posts,
      listLayout: 'masonry',
      started: true,
      renderLayoutCards: null,
    } as unknown as AppState;
    const createElement = vi.fn(() => {
      throw new Error('Cards should be mounted by layoutMasonry for a large list.');
    });
    vi.stubGlobal('document', { createElement });

    renderPosts(state, posts, 0, vi.fn());

    expect(createElement).not.toHaveBeenCalled();
    expect(state.renderLayoutCards).toBeTypeOf('function');
  });

  it('clears thumbnail sources before removing off-screen cards', () => {
    const state = virtualState();
    renderPosts(state, state.posts, 0, vi.fn());
    const cards = [0, 1, 2].map(cardStub);
    const grid = gridStub(cards);
    installDocument(grid);

    state.renderLayoutCards!([0]);

    expect(grid.children.map((card) => card.dataset.index)).toEqual(['0']);
    expect(cards[1].removed).toBe(true);
    expect(cards[2].removed).toBe(true);
    expect(cards[1].attributes).toEqual({});
    expect(cards[2].attributes).toEqual({});
    expect(cards[0].removed).toBe(false);
    expect(cards[0].attributes.src).toContain('thumb-0');
  });

  it('keeps the focused card mounted until focus leaves it', () => {
    const state = virtualState();
    renderPosts(state, state.posts, 0, vi.fn());
    const cards = [0, 1, 2].map(cardStub);
    const grid = gridStub(cards);
    const documentStub = installDocument(grid, cards[1]);

    state.renderLayoutCards!([0]);

    expect(cards[1].removed).toBe(false);
    expect(cards[1].attributes.src).toContain('thumb-1');
    expect(cards[2].removed).toBe(true);
    expect(grid.children.map((card) => card.dataset.index)).toEqual(['0', '1']);

    documentStub.activeElement = null;
    state.renderLayoutCards!([0]);

    expect(cards[1].removed).toBe(true);
    expect(cards[1].attributes).toEqual({});
    expect(grid.children.map((card) => card.dataset.index)).toEqual(['0']);
  });

  it('does not move the focused card while restoring post order', () => {
    const state = virtualState();
    renderPosts(state, state.posts, 0, vi.fn());
    const cards = [0, 1].map(cardStub);
    const grid = gridStub([cards[1], cards[0]]);
    const documentStub = installDocument(grid, cards[0]);

    state.renderLayoutCards!([0, 1]);
    expect(grid.children.map((card) => card.dataset.index)).toEqual(['1', '0']);

    documentStub.activeElement = null;
    state.renderLayoutCards!([0, 1]);
    expect(grid.children.map((card) => card.dataset.index)).toEqual(['0', '1']);
  });
});
