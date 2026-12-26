import { afterEach, expect, it, vi } from 'vitest';
import type { AppState } from '../core/state';
import type { Post } from '../adapters/types';
import { resetSearch } from '../core/search';
import { downloads } from '../core/downloads';
import { createDownloadSelection } from './downloadSelection';

function post(id: string, url = 'https://example.test/image.jpg') {
  return { id, fileUrl: url } as Post;
}

function setup() {
  const makeElement = () => Object.assign(new EventTarget(), {
    checked: false, disabled: false, hidden: true, dataset: { id: '' }, textContent: '',
    classList: { toggle: vi.fn(), contains: vi.fn(() => false) }, setAttribute: vi.fn(), focus: vi.fn(),
    querySelector: vi.fn(),
  });
  const elements = new Map(['bar', 'toggle', 'exit', 'count', 'clear', 'download', 'all', 'label', 'invert']
    .map(key => ['dmh-selection-' + key, makeElement()] as const));
  const get = (key: string) => elements.get('dmh-selection-' + key)!;
  const checkbox = makeElement();
  const card = makeElement();
  card.dataset.id = '1';
  Object.assign(card.dataset, { index: '0' });
  card.querySelector.mockReturnValue(checkbox);
  const scan = vi.fn(() => [card]);
  vi.stubGlobal('document', {
    getElementById: (id: string) => elements.get(id) ?? null,
    querySelectorAll: scan,
  });
  vi.stubGlobal('window', new EventTarget());
  const state = { posts: [post('1'), post('2'), post('3', '')], postPages: new Map(), requestToken: 0 } as AppState;
  const selection = state.downloadSelection = createDownloadSelection(state);
  return { state, selection, get, scan, checkbox, card: card as unknown as HTMLElement };
}

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

it('extends the anchor state in either direction across unmounted posts, including deselection', () => {
  const { state, selection, card, get } = setup();
  state.posts.push(post('4'), post('5'));
  selection.enter();
  function click(index: number, shift = false) {
    card.dataset.index = String(index);
    card.dataset.id = state.posts[index].id;
    selection.toggle(state.posts[index], card, shift);
  }
  click(3);
  click(0, true);
  expect(state.posts.map(p => selection.has(p.id))).toEqual([true, true, false, true, false]);
  click(4, true);
  expect(get('count').textContent).toBe('已选 4 张');
  click(1);
  click(3, true);
  expect(state.posts.map(p => selection.has(p.id))).toEqual([true, false, false, false, true]);
});

it('inverts eligible IDs once, keeps the mode active, and resets the range anchor', () => {
  const { state, selection, card, get } = setup();
  state.posts.push(post('2'), post('4'));
  selection.enter();
  selection.toggle(state.posts[0], card);
  get('invert').dispatchEvent(new Event('click'));
  expect(selection.active).toBe(true);
  expect(get('count').textContent).toBe('已选 2 张');
  expect(['1','2','3','4'].map(selection.has)).toEqual([false,true,false,true]);
  card.dataset.index = '4';
  selection.toggle(state.posts[4], card, true);
  expect(['1','2','3','4'].map(selection.has)).toEqual([false,true,false,false]);
});

it('forgets the previous range after clearing and after blacklist filtering', () => {
  const { state, selection, card, get } = setup();
  state.posts.push(post('4'));
  selection.enter();
  selection.toggle(state.posts[0], card);
  get('clear').dispatchEvent(new Event('click'));
  card.dataset.index = '3';
  selection.toggle(state.posts[3], card, true);
  expect(selection.scope.size).toBe(1);
  selection.prune();
  card.dataset.index = '0';
  selection.toggle(state.posts[0], card, true);
  expect(selection.has('2')).toBe(false);
});

it('restores the preview trigger without modifying the selection', () => {
  const { selection, state, card } = setup();
  const open = vi.fn();
  const focus = vi.fn();
  const trigger = { dataset: { id: '2', index: '1' }, querySelector: () => ({ focus }) };
  selection.mountCard(trigger as unknown as HTMLElement);
  selection.enter();
  selection.toggle(state.posts[0], card);
  const before = selection.revision;
  selection.preview(1, false, open);
  selection.restorePreviewFocus();
  expect(open).toHaveBeenCalledWith(1);
  expect(focus).toHaveBeenCalledWith({ preventScroll: true });
  expect(selection.revision).toBe(before);
  expect(selection.has('1')).toBe(true);
});

it('allows saved images alongside running transfers and updates on history changes', () => {
  const { selection, get } = setup();
  const saved = vi.spyOn(downloads, 'has').mockImplementation(id => id === '1');
  const running = vi.spyOn(downloads, 'isDownloading').mockImplementation(id => id === '2');
  selection.selectAll();
  expect(get('count').textContent).toBe('已选 2 张');
  expect(selection.scope.downloaded).toBe(1);
  expect(get('label').textContent).toBe('下载');
  expect(selection.scope.pending).toBe(0);
  expect(get('download').disabled).toBe(false);
  running.mockReturnValue(false);
  selection.refresh('2');
  expect(get('label').textContent).toBe('下载');
  expect(selection.scope.pending).toBe(1);
  expect(get('download').disabled).toBe(false);
  saved.mockReturnValue(false);
  selection.refresh();
  expect(selection.scope.downloaded).toBe(0);
  expect(get('label').textContent).toBe('下载');
  expect(selection.scope.pending).toBe(2);
  selection.setBusy(true);
  expect(get('label').textContent).toBe('队列运行中');
  selection.setBusy(false);
  expect(get('label').textContent).toBe('下载');
  expect(selection.scope.pending).toBe(2);
});

it('updates only the clicked card, keeps selection mode on clear, and exits independently', () => {
  const { get, state, selection, scan, card, checkbox } = setup();
  selection.mountCard(card);
  vi.mocked(card.classList.contains).mockImplementation(() => checkbox.checked);
  get('toggle').dispatchEvent(new Event('click'));
  expect(get('bar').hidden).toBe(false);
  selection.toggle(state.posts[0], card);
  expect(checkbox.checked).toBe(true);
  expect(get('count').textContent).toBe('已选 1 张');
  expect(get('download').disabled).toBe(false);
  expect(scan).not.toHaveBeenCalled();
  get('clear').dispatchEvent(new Event('click'));
  expect(checkbox.checked).toBe(false);
  expect(selection.active).toBe(true);
  expect(get('download').disabled).toBe(true);
  get('exit').dispatchEvent(new Event('click'));
  expect(get('bar').hidden).toBe(true);
  expect(get('toggle').focus).toHaveBeenCalledOnce();
});

it('selects all eligible loaded posts including unmounted ones, excludes later arrivals and prunes filtered IDs', () => {
  const { selection, state, get } = setup();
  selection.selectAll();
  state.posts.push(post('4'));
  expect(['1','2','3','4'].map(selection.has)).toEqual([true, true, false, false]);
  state.posts.shift();
  selection.prune();
  expect(selection.has('1')).toBe(false);
  expect(selection.has('2')).toBe(true);
  expect(get('count').textContent).toBe('已选 1 张');
});

it('resets selection when starting a different search page', () => {
  const { state, selection } = setup();
  selection.selectAll();
  resetSearch(state, 'new', 3);
  expect(selection.active).toBe(false);
  expect(selection.has('1')).toBe(false);
});

it('keeps selection editable while another batch runs and invalidates stale submissions', () => {
  const { selection, get, state, card } = setup();
  selection.selectAll();
  const revision = selection.revision;
  selection.setBusy(true);
  selection.toggle(state.posts[0], card);
  expect(selection.revision).not.toBe(revision);
  expect(get('download').disabled).toBe(true);
  selection.setBusy(false);
  expect(get('download').disabled).toBe(false);
});

it('updates all mounted duplicate-ID cards without DOM scans and respects unmountCard/clearCards', () => {
  const { state, selection, scan, get } = setup();
  const makeCard = (id: string, index: number) => {
    const checkbox = { checked: false, disabled: false };
    const card = Object.assign(new EventTarget(), {
      dataset: { id, index: String(index) },
      classList: { toggle: vi.fn(), contains: vi.fn(() => false) },
      querySelector: vi.fn((selector: string) => (selector === '.dmh-download-select' ? checkbox : null)),
    }) as unknown as HTMLElement & { classList: { toggle: ReturnType<typeof vi.fn> } };
    return { card, checkbox };
  };
  const copy1 = makeCard('1', 0);
  const copy2 = makeCard('1', 1);
  selection.mountCard(copy1.card);
  selection.mountCard(copy2.card);

  selection.enter();
  scan.mockClear();
  selection.toggle(state.posts[0], copy1.card);
  expect(scan).not.toHaveBeenCalled();
  expect(copy1.checkbox.checked).toBe(true);
  expect(copy2.checkbox.checked).toBe(true);
  expect(copy1.card.classList.toggle).toHaveBeenCalledWith('dmh-download-selected', true);
  expect(copy2.card.classList.toggle).toHaveBeenCalledWith('dmh-download-selected', true);

  selection.unmountCard(copy2.card);
  selection.toggle(state.posts[0], copy1.card);
  expect(scan).not.toHaveBeenCalled();
  expect(copy1.checkbox.checked).toBe(false);
  expect(copy2.checkbox.checked).toBe(true);

  get('all').dispatchEvent(new Event('click'));
  expect(scan).not.toHaveBeenCalled();
  expect(copy1.checkbox.checked).toBe(true);

  selection.clearCards();
  get('clear').dispatchEvent(new Event('click'));
  expect(scan).not.toHaveBeenCalled();
  expect(copy1.checkbox.checked).toBe(true);
});

it('keeps running and queued items out of the download candidates', () => {
  const { state, selection, get } = setup();
  state.posts.push(post('4'));
  vi.spyOn(downloads, 'has').mockReturnValue(false);
  const running = vi.spyOn(downloads, 'isDownloading').mockImplementation(id => id === '1');
  const queued = vi.spyOn(downloads, 'isQueued').mockImplementation(id => id === '2');

  selection.selectAll();
  expect(get('count').textContent).toBe('已选 3 张');
  expect(selection.scope.running + selection.scope.queued).toBe(2);
  expect(get('label').textContent).toBe('下载');
  expect(selection.scope.pending).toBe(1);
  expect(get('download').disabled).toBe(false);

  queued.mockReturnValue(false);
  selection.refresh('2');
  expect(selection.scope.queued).toBe(0);
  expect(get('label').textContent).toBe('下载');
  expect(selection.scope.pending).toBe(2);

  running.mockReturnValue(false);
  selection.refresh('1');
  expect(selection.scope.running).toBe(0);
  expect(get('label').textContent).toBe('下载');
  expect(selection.scope.pending).toBe(3);
});

it('restores preview focus by original post ID after blacklist index shifts, or falls back to toggle when removed', () => {
  const { state, selection, get } = setup();
  const makeCard = (id: string, index: number) => {
    const previewBtn = { focus: vi.fn() };
    const card = Object.assign(new EventTarget(), {
      dataset: { id, index: String(index) },
      classList: { toggle: vi.fn(), contains: vi.fn(() => false) },
      querySelector: vi.fn((selector: string) => (selector === '.dmh-selection-preview' ? previewBtn : null)),
    }) as unknown as HTMLElement;
    return { card, previewBtn };
  };
  const card1 = makeCard('1', 0);
  const card2 = makeCard('2', 1);
  selection.mountCard(card1.card);
  selection.mountCard(card2.card);

  selection.enter();
  selection.preview(1, false, vi.fn());

  // Blacklist removes post '1', shifting post '2' to index 0 and mounting a rebuilt card.
  state.posts.shift();
  selection.prune();
  selection.clearCards();
  const rebuilt2 = makeCard('2', 0);
  const rebuiltOther = makeCard('99', 1);
  selection.mountCard(rebuilt2.card);
  selection.mountCard(rebuiltOther.card);

  selection.restorePreviewFocus();
  expect(rebuilt2.previewBtn.focus).toHaveBeenCalledWith({ preventScroll: true });
  expect(rebuiltOther.previewBtn.focus).not.toHaveBeenCalled();

  // When the previewed post is removed by blacklist, focus the selection toggle without scrolling.
  selection.preview(0, false, vi.fn());
  state.posts.shift();
  selection.prune();
  selection.clearCards();
  selection.restorePreviewFocus();
  expect(get('toggle').focus).toHaveBeenCalledWith({ preventScroll: true });
});
