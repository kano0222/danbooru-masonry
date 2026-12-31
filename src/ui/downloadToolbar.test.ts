import { afterEach, expect, it, vi } from 'vitest';
import { downloads } from '../core/downloads';
import { bindDownloadToolbar } from './downloadToolbar';

function setup() {
  const classes = new Map<string, boolean>();
  const properties = new Map<string, string>();
  const opener = Object.assign(new EventTarget(), {
    classList: { toggle: classes.set.bind(classes) },
    style: { setProperty: properties.set.bind(properties), removeProperty: properties.delete.bind(properties) },
    setAttribute: vi.fn(), removeAttribute: vi.fn(), matches: () => true,
  });
  const counter = { hidden: true, textContent: '' };
  const panel = Object.assign(new EventTarget(), { id: 'dmh-download-summary', innerHTML: '', hidden: true });
  const doc = Object.assign(new EventTarget(), {
    getElementById: (id: string) => id === panel.id ? panel : counter,
  });
  vi.stubGlobal('document', doc);
  let callback!: FrameRequestCallback;
  const raf = vi.fn((cb: FrameRequestCallback) => { callback = cb; return 1; });
  vi.stubGlobal('requestAnimationFrame', raf);
  const tasks = vi.spyOn(downloads, 'getActiveDownloads').mockReturnValue([]);
  const update = bindDownloadToolbar(opener as unknown as HTMLButtonElement, { open: false } as HTMLDialogElement)!;
  return { opener, panel, counter, classes, properties, tasks, update, raf, flush: () => callback(0) };
}

const initialBatch = { ...downloads.batch };
afterEach(() => {
  Object.assign(downloads.batch, initialBatch);
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

it('coalesces transfers and builds details only on hover', () => {
  const ui = setup();
  ui.tasks.mockReturnValue([{ id: '12', progress: { phase: 'downloading', percent: 75, loaded: 768, total: 1024 } }]);
  ui.update();
  ui.update();
  expect(ui.raf).toHaveBeenCalledOnce();
  ui.flush();
  expect(ui.properties.get('--dmh-remaining')).toBe('25');
  expect(ui.panel.innerHTML).toBe('');
  ui.opener.dispatchEvent(new Event('mouseenter'));
  expect(ui.panel.hidden).toBe(false);
  expect(ui.panel.innerHTML).toContain('75% · 768 B / 1 KB');
  ui.tasks.mockReturnValue([]);
  ui.update();
  ui.flush();
  expect(ui.panel.hidden).toBe(true);
  expect(ui.classes.get('dmh-transferring')).toBe(false);
  expect(ui.properties.size).toBe(0);
});

it('limits the accessible summary to three tasks and supports Escape and click', () => {
  const ui = setup();
  ui.tasks.mockReturnValue(['1', '2', '3', '4'].map(id => ({ id, progress: { phase: 'saving' } })));
  ui.opener.dispatchEvent(new Event('focus'));
  expect(ui.classes.get('dmh-indeterminate')).toBe(true);
  expect(ui.counter.textContent).toBe('4');
  expect(ui.panel.innerHTML).toContain('另有 1 个任务');
  expect(ui.panel.innerHTML).not.toContain('#4');
  expect(ui.opener.setAttribute).toHaveBeenCalledWith('aria-describedby', ui.panel.id);
  document.dispatchEvent(Object.assign(new Event('keydown'), { key: 'Escape' }));
  ui.update();
  ui.flush();
  expect(ui.panel.hidden).toBe(true);
  ui.opener.dispatchEvent(new Event('mouseenter'));
  expect(ui.panel.hidden).toBe(false);
  ui.opener.dispatchEvent(new Event('click'));
  expect(ui.panel.hidden).toBe(true);
});

it('uses the actual file progress for a single-item batch and clears it when canceling', () => {
  const ui = setup();
  Object.assign(downloads.batch, { running: true, total: 1 });
  ui.tasks.mockReturnValue([{ id: '1', progress: { phase: 'downloading', percent: 90 } }]);
  ui.opener.dispatchEvent(new Event('mouseenter'));
  expect(ui.properties.get('--dmh-remaining')).toBe('10');
  expect(ui.panel.innerHTML).toContain('已处理 0/1');
  ui.tasks.mockReturnValue([{ id: '1', progress: { phase: 'canceling' } }]);
  ui.update();
  ui.flush();
  expect(ui.properties.size).toBe(0);
  expect(ui.panel.innerHTML).toContain('正在取消…');
});

it('keeps queue progress separate from the current conversion', () => {
  const ui = setup();
  Object.assign(downloads.batch, {
    running: true, total: 10, completed: 1, skipped: 1, failed: 1, ignored: 1, canceled: 1,
  });
  ui.tasks.mockReturnValue([{ id: '1', progress: { phase: 'converting', format: 'mp4', percent: 75 } }]);
  ui.opener.dispatchEvent(new Event('mouseenter'));
  expect(ui.properties.get('--dmh-remaining')).toBe('50');
  expect(ui.panel.innerHTML).toContain('已处理 5/10');
  expect(ui.panel.innerHTML).toContain('MP4 75%');
});

it('shows the remaining serial batch queue size on the toolbar badge', () => {
  const ui = setup();
  Object.assign(downloads.batch, { running: true, total: 5, completed: 2 });
  ui.tasks.mockReturnValue([{ id: '3', progress: { phase: 'downloading', percent: 40 } }]);
  ui.update();
  ui.flush();
  expect(ui.counter.hidden).toBe(false);
  expect(ui.counter.textContent).toBe('3');
  Object.assign(downloads.batch, { completed: 4 });
  ui.tasks.mockReturnValue([{ id: '5', progress: { phase: 'downloading', percent: 80 } }]);
  ui.update();
  ui.flush();
  expect(ui.counter.hidden).toBe(false);
  expect(ui.counter.textContent).toBe('1');
  Object.assign(downloads.batch, { running: false });
  ui.tasks.mockReturnValue([]);
  ui.update();
  ui.flush();
  expect(ui.counter.hidden).toBe(true);
});

it('keeps the badge hidden for a single batch item while retaining concurrent single counts', () => {
  const ui = setup();
  Object.assign(downloads.batch, { running: true, total: 1 });
  ui.tasks.mockReturnValue([{ id: '1', progress: { phase: 'downloading', percent: 50 } }]);
  ui.update();
  ui.flush();
  expect(ui.counter.hidden).toBe(true);
  Object.assign(downloads.batch, { running: false });
  ui.tasks.mockReturnValue([
    { id: '1', progress: { phase: 'downloading', percent: 50 } },
    { id: '2', progress: { phase: 'downloading', percent: 20 } },
  ]);
  ui.update();
  ui.flush();
  expect(ui.counter.hidden).toBe(false);
  expect(ui.counter.textContent).toBe('2');
});
