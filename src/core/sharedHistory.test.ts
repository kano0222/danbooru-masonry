import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { DownloadHistoryStore, DownloadRecord } from './downloads';
import { sharedHistoryHost, SharedHistoryStore } from './sharedHistory';

const values = new Map<string, unknown>();
const row = (id: string, downloadedAt = 1): DownloadRecord =>
  ({ id, filename: id + '.png', downloadedAt, source: '', url: 'https://cdn.donmai.us/' + id });
function store(records: DownloadRecord[] = []) {
  const local = {
    load: vi.fn(async () => ({ records, version: 1 })),
    saveDirectoryHandle: vi.fn(), loadDirectoryHandle: vi.fn(), clear: vi.fn(), add: vi.fn(),
  } satisfies DownloadHistoryStore;
  const shared = new SharedHistoryStore(local, value => value as DownloadRecord | null);
  return { shared, local };
}

beforeEach(() => {
  values.clear();
  vi.stubGlobal('GM_getValue', (key: string, fallback: unknown) => values.get(key) ?? fallback);
  vi.stubGlobal('GM_setValue', (key: string, value: unknown) => values.set(key, value));
  vi.stubGlobal('GM_listValues', () => [...values.keys()]);
  vi.stubGlobal('GM_deleteValue', (key: string) => values.delete(key));
});
afterEach(() => vi.unstubAllGlobals());

it('keeps local installations and old loaders isolated', () => {
  vi.stubGlobal('location', new URL('http://localhost:3000'));
  expect(sharedHistoryHost()).toBeUndefined();
  vi.stubGlobal('location', new URL('https://hijiribe.donmai.us/posts'));
  expect(sharedHistoryHost()).toBe('hijiribe.donmai.us');
  vi.stubGlobal('GM_listValues', undefined);
  expect(sharedHistoryHost()).toBeUndefined();
});

it('reads only shared records without writing migration markers', async () => {
  const { shared, local } = store([row('2')]);
  await shared.add(row('1'));
  const keys = [...values.keys()];
  expect(await shared.load()).toEqual([row('1')]);
  expect(local.load).not.toHaveBeenCalled();
  expect([...values.keys()]).toEqual(keys);
});

it('keeps directory handles local', async () => {
  const a = store();
  const b = store();
  await a.shared.saveDirectoryHandle(null);
  expect(a.local.saveDirectoryHandle).toHaveBeenCalledOnce();
  expect(b.local.saveDirectoryHandle).not.toHaveBeenCalled();
});

it('keeps concurrent IDs, imports missing records and replaces ZIP entries', async () => {
  const a = store().shared;
  const b = store().shared;
  await Promise.all([a.add(row('1')), b.add(row('2'))]);
  expect((await b.merge([row('1', 5), row('3')])).added).toBe(1);
  expect(await a.get('1')).toEqual(row('1'));
  await b.merge([{ ...row('1', 8), archive: 'a.zip' }], true);
  expect((await a.get('1'))?.archive).toBe('a.zip');
  expect(await a.load()).toHaveLength(3);
});

it('clears only shared history without importing local records', async () => {
  values.set('theme', 'dark');
  const a = store().shared;
  await a.add(row('1'));
  await a.clear();
  expect(await store([row('2')]).shared.load()).toEqual([]);
  expect(values.get('theme')).toBe('dark');
  await a.add(row('3'));
  expect(await store().shared.load()).toEqual([row('3')]);
});

it('uses bulk APIs for large histories without rewriting unrelated keys', async () => {
  vi.stubGlobal('GM_getValues', (keys: string[]) => Object.fromEntries(keys.map(k => [k, values.get(k)])));
  vi.stubGlobal('GM_setValues', vi.fn((entries: Record<string, unknown>) => {
    for (const [k, v] of Object.entries(entries)) values.set(k, v);
  }));
  vi.stubGlobal('GM_deleteValues', (keys: string[]) => keys.forEach(k => values.delete(k)));
  const { shared } = store();
  const rows = Array.from({ length: 1001 }, (_, i) => row(String(i + 1)));
  expect((await shared.merge(rows)).added).toBe(1001);
  expect(GM_setValues).toHaveBeenCalledTimes(3);
  await shared.add(row('5', 10));
  expect(GM_setValues).toHaveBeenCalledTimes(3);
  expect(await shared.get('5')).toEqual(row('5', 10));
  await shared.clear();
  expect(await shared.load()).toEqual([]);
});

it('does not resurrect an in-flight import after clear', async () => {
  const a = store().shared;
  const firstBatch = new Promise<void>(resolve => {
    vi.stubGlobal('GM_setValues', (entries: Record<string, unknown>) => {
      for (const [key, value] of Object.entries(entries)) values.set(key, value);
      resolve();
    });
  });
  const pending = a.merge(Array.from({ length: 501 }, (_, i) => row(String(i + 1))));
  await firstBatch;
  expect(values.size).toBe(500);
  await store().shared.clear();
  await expect(pending).rejects.toThrow('已清空');
  expect(await a.load()).toEqual([]);
});
