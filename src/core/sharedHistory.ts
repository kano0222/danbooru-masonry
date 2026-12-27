import hosts from '../adapters/danbooru-hosts.json';
import type { DownloadHistoryStore, DownloadRecord } from './downloads';

const ROOT = 'danbooru-masonry.history.v1.';
const GENERATION = ROOT + 'generation';
const CHANGE = ROOT + 'change';
const CHUNK = 500;

export function sharedHistoryHost() {
  if (typeof location === 'undefined' || !hosts.some(host => location.origin === `https://${host}`)) return;
  // 旧版开发加载器未声明新权限时继续使用原有 IndexedDB。
  if (typeof GM_listValues !== 'function' || typeof GM_deleteValue !== 'function' ||
      typeof GM_getValue !== 'function' || typeof GM_setValue !== 'function') return;
  return location.hostname;
}

function prefix() {
  return ROOT + 'records.' + GM_getValue(GENERATION, 'initial') + '.';
}

function read(keys: string[]): Record<string, unknown> {
  return typeof GM_getValues === 'function' ? GM_getValues(keys)
    : Object.fromEntries(keys.map(key => [key, GM_getValue(key)]));
}

function changeToken() {
  return prefix() + (GM_getValue<{ token: string }>(CHANGE)?.token ?? '');
}

// 后台页面的 setTimeout 会被限速，分批让出主线程时使用消息任务。
function yieldToPage() {
  return new Promise<void>(resolve => {
    const { port1, port2 } = new MessageChannel();
    port1.onmessage = () => {
      port1.close();
      port2.close();
      resolve();
    };
    port2.postMessage(null);
  });
}

function signal(id = '') {
  GM_setValue(CHANGE, { id, token: crypto.randomUUID() });
}

/** 同一脚本的各站点共用投稿记录，目录句柄始终归原站管理。 */
export class SharedHistoryStore implements DownloadHistoryStore {
  private lastRead?: string;

  constructor(
    private local: DownloadHistoryStore,
    private parse: (value: unknown) => DownloadRecord | null,
  ) {}

  loadDirectoryHandle() { return this.local.loadDirectoryHandle(); }
  generation() { return prefix(); }
  hasChanges() { return this.lastRead !== changeToken(); }
  saveDirectoryHandle(handle: Parameters<DownloadHistoryStore['saveDirectoryHandle']>[0]) {
    return this.local.saveDirectoryHandle(handle);
  }

  subscribeHistory(refresh: (id: string) => void) {
    if (typeof GM_addValueChangeListener === 'function') {
      GM_addValueChangeListener(CHANGE, (_key, _old, change, remote) => {
        if (remote) refresh(change?.id || '');
      });
    }
    const reconcile = () => {
      if (!document.hidden && this.hasChanges()) refresh('');
    };
    document.addEventListener('visibilitychange', reconcile);
    window.addEventListener('pageshow', reconcile);
  }

  async load(): Promise<DownloadRecord[]> {
    const base = prefix();
    const token = changeToken();
    const keys = GM_listValues().filter(key => key.startsWith(base));
    const records: DownloadRecord[] = [];
    for (let i = 0; i < keys.length; i += CHUNK) {
      const batch = keys.slice(i, i + CHUNK);
      const values = read(batch);
      for (const key of batch) {
        const record = this.parse(values[key]);
        if (record && base + record.id === key) records.push(record);
      }
      if (i + CHUNK < keys.length) await yieldToPage();
    }
    if (base !== prefix()) return this.load();
    this.lastRead = token;
    return records;
  }

  async get(id: string) {
    return this.parse(GM_getValue(prefix() + id));
  }

  async add(record: DownloadRecord) {
    GM_setValue(prefix() + record.id, record);
    signal(record.id);
  }

  async merge(records: DownloadRecord[], overwrite = false) {
    const base = prefix();
    let added = 0;
    try {
      for (let i = 0; i < records.length; i += CHUNK) {
        if (base !== prefix()) throw new Error('下载记录已清空，请重试。');
        const batch = records.slice(i, i + CHUNK);
        const existing = read(batch.map(r => base + r.id));
        const changes: Record<string, DownloadRecord> = {};
        for (const record of batch) {
          const key = base + record.id;
          const old = changes[key] ?? this.parse(existing[key]);
          if (old && !overwrite) continue;
          if (!old) added++;
          changes[key] = record;
        }
        if (Object.keys(changes).length && typeof GM_setValues === 'function') GM_setValues(changes);
        else for (const [key, value] of Object.entries(changes)) GM_setValue(key, value);
        if (i + CHUNK < records.length) await yieldToPage();
      }
    } finally {
      // 批量接口也可能部分写入。失败时仍要求其他页面重新读取，清空后沿用清空通知。
      if (base === prefix()) signal();
    }
    const snapshot = await this.load();
    if (base !== prefix()) throw new Error('下载记录已清空，请重试。');
    return { records: snapshot, added, version: 0 };
  }

  async clear() {
    // 只删除切换前已存在的记录，包括上次删除失败遗留的旧代记录。
    const keys = GM_listValues().filter(key => key.startsWith(ROOT + 'records.'));
    GM_setValue(GENERATION, crypto.randomUUID());
    signal();
    for (let i = 0; i < keys.length; i += CHUNK) {
      const batch = keys.slice(i, i + CHUNK);
      if (typeof GM_deleteValues === 'function') GM_deleteValues(batch);
      else for (const key of batch) GM_deleteValue(key);
    }
  }
}
