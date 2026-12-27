import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { DownloadManager, type DownloadHistoryStore, type DownloadRecord } from './downloads';
import { sharedHistoryHost, SharedHistoryStore } from './sharedHistory';
import type { Post } from '../adapters/types';

const values = new Map<string, unknown>();
const row = (id: string, downloadedAt = 1): DownloadRecord =>
  ({ id, filename: id + '.png', downloadedAt, source: '', url: 'https://cdn.donmai.us/' + id });
function store(records: DownloadRecord[] = []) {
  const local = {
    load: vi.fn(async () => ({ records, version: 1 })),
    saveDirectoryHandle: vi.fn(), loadDirectoryHandle: vi.fn(async () => null), clear: vi.fn(), add: vi.fn(),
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

it.each(['danbooru', 'safebooru', 'sonohara', 'hijiribe', 'shima'])('shares existing records with %s on HTTPS only', async name => {
  const host = name + '.donmai.us';
  vi.stubGlobal('location', new URL('https://' + host + '/posts'));
  expect(sharedHistoryHost()).toBe(host);
  values.set('danbooru-masonry.history.v1.records.initial.42', row('42'));
  expect(await store().shared.get('42')).toEqual(row('42'));
  for (const origin of ['http://' + host, 'https://' + host + ':8443', 'https://' + host + '.example.org']) {
    vi.stubGlobal('location', new URL(origin));
    expect(sharedHistoryHost()).toBeUndefined();
  }
});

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

it.each([true, false])('invalidates pending file reads when history is cleared locally=%s', async local => {
  const manager = new DownloadManager({ store: store().shared, broadcastChannel: null });
  await manager.ready();
  const file = new Blob();
  let finish!: (text: string) => void;
  vi.spyOn(file, 'text').mockImplementation(() => new Promise(resolve => { finish = resolve; }));
  const work = manager.importHistory(file);
  if (local) await manager.clearHistory();
  else await store().shared.clear();
  finish(JSON.stringify([row('1')]));
  await expect(work).rejects.toThrow('已清空');
  expect(await store().shared.load()).toEqual([]);
});

it('reconciles and broadcasts a partial import, retrying only missing IDs', async () => {
  const { shared } = store();
  const manager = new DownloadManager({ store: shared, broadcastChannel: null });
  const file = JSON.stringify(Array.from({ length: 501 }, (_, i) => row(String(i + 1))));
  let calls = 0;
  vi.stubGlobal('GM_setValues', (entries: Record<string, unknown>) => {
    if (++calls === 2) throw new Error('quota');
    for (const [key, value] of Object.entries(entries)) values.set(key, value);
  });
  await expect(manager.importHistory(file)).rejects.toThrow('500 / 501');
  expect(manager.records).toHaveLength(500);
  expect([...values.keys()].some(key => key.endsWith('.change'))).toBe(true);
  await expect(manager.importHistory(file)).resolves.toBe(1);
  expect(manager.records).toHaveLength(501);
  expect(manager.persistenceAvailable).toBe(true);
});

it('keeps a partial ZIP write in the backup until the shared generation changes', async () => {
  const { shared } = store();
  const manager = new DownloadManager({
    store: shared, broadcastChannel: null,
    gmXmlHttpRequest: request => request.onload?.({ status: 200, response: new Blob(['image']) }),
    gmDownload: request => request.onload?.(),
  });
  vi.stubGlobal('GM_setValues', (entries: Record<string, unknown>) => {
    const [key, value] = Object.entries(entries)[0];
    values.set(key, value);
    throw new Error('quota');
  });
  const items = ['1', '2'].map(id => ({
    post: { id, fileUrl: row(id).url } as Post, filename: id + '.png',
  }));
  await manager.downloadArchive(items, 'pack');
  expect(manager.batch.completed).toBe(2);
  expect(await shared.load()).toHaveLength(1);
  expect(JSON.parse(manager.exportHistory())).toHaveLength(2);
  expect(manager.persistenceAvailable).toBe(false);
  await store().shared.clear();
  await manager.requireHistory();
  expect(manager.records).toEqual([]);
  expect(manager.persistenceAvailable).toBe(true);
});

it('clears the visible history on cleanup failure and sweeps orphan keys on retry', async () => {
  const manager = new DownloadManager({ store: store().shared, broadcastChannel: null });
  await manager.importHistory(JSON.stringify([row('1'), row('2')]));
  values.set('theme', 'dark');
  vi.stubGlobal('GM_deleteValues', vi.fn().mockImplementationOnce(() => { throw new Error('disk'); })
    .mockImplementation((keys: string[]) => keys.forEach(key => values.delete(key))));
  await expect(manager.clearHistory()).rejects.toThrow('旧数据清理未完成');
  expect(manager.records).toEqual([]);
  expect(await store().shared.load()).toEqual([]);
  await manager.clearHistory();
  expect([...values.keys()].filter(key => key.includes('.records.'))).toEqual([]);
  expect(values.get('theme')).toBe('dark');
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

it('refreshes missed GM notifications before backup and skip decisions', async () => {
  const manager = new DownloadManager({ store: store().shared, broadcastChannel: null });
  await manager.ready();
  await store().shared.add(row('3'));
  await manager.requireHistory();
  expect(JSON.parse(manager.exportHistory())).toEqual([row('3')]);
  await store().shared.add(row('4'));
  await manager.downloadBatch([{ post: { id: '4', fileUrl: row('4').url } as Post, filename: '4.png' }]);
  expect(manager.batch.skipped).toBe(1);
});

it('rejects an import cleared during the final readback', async () => {
  const { shared } = store();
  const manager = new DownloadManager({ store: shared, broadcastChannel: null });
  await manager.ready();
  const load = shared.load.bind(shared);
  vi.spyOn(shared, 'load').mockImplementationOnce(async () => {
    const snapshot = await load();
    await store().shared.clear();
    return snapshot;
  });
  await expect(manager.importHistory(JSON.stringify([row('1')]))).rejects.toThrow('已清空');
  expect(manager.records).toEqual([]);
});

it('does not attach a stale startup snapshot to a new generation', async () => {
  const { shared } = store();
  await shared.add(row('1'));
  const load = shared.load.bind(shared);
  vi.spyOn(shared, 'load').mockImplementationOnce(async () => {
    const snapshot = await load();
    await store().shared.clear();
    return snapshot;
  });
  const manager = new DownloadManager({ store: shared, broadcastChannel: null });
  await manager.ready();
  expect(manager.records).toEqual([]);
});

it('does not restore cleared ZIP entries as pending records after readback', async () => {
  const { shared } = store();
  const manager = new DownloadManager({
    store: shared, broadcastChannel: null,
    gmXmlHttpRequest: request => request.onload?.({ status: 200, response: new Blob(['image']) }),
    gmDownload: request => request.onload?.(),
  });
  await manager.ready();
  const load = shared.load.bind(shared);
  vi.spyOn(shared, 'load').mockImplementationOnce(async () => {
    const snapshot = await load();
    await manager.clearHistory();
    return snapshot;
  });
  await manager.downloadArchive([{ post: { id: '1', fileUrl: row('1').url } as Post, filename: '1.png' }], 'pack');
  expect(manager.batch.completed).toBe(1);
  expect(manager.records).toEqual([]);
  expect(manager.persistenceAvailable).toBe(true);
});
