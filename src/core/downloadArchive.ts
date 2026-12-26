import { Zip, ZipPassThrough } from 'fflate';

const CHUNK = 512 * 1024;
export const BROWSER_ZIP_LIMIT = 256 * 1024 * 1024;
export const DIRECTORY_ZIP_LIMIT = 0xfffffffe;

export class ArchiveLimitError extends Error {}

export function archiveName(name: string) {
  return safeName(name.trim().replace(/(\.zip)+$/i, '').trim() || 'Danbooru') + '.zip';
}

function safeName(name: string) {
  const clean = Array.from(name.normalize('NFC'), c =>
    c.charCodeAt(0) < 32 || /[\\/:*?"<>|]/.test(c) ? '_' : c
  ).join('').trim().replace(/[. ]+$/, '') || 'download';
  const safe = /^(con|prn|aux|nul|com\d|lpt\d)(\.|$)/i.test(clean) ? '_' + clean : clean;
  const ext = safe.match(/\.[a-z0-9]{1,12}$/i)?.[0] || '';
  let base = safe.slice(0, safe.length - ext.length);
  const encoder = new TextEncoder();
  if (base.length > 220) base = Array.from(base).slice(0, 220).join('');
  while (encoder.encode(base).length > 220) base = Array.from(base).slice(0, -1).join('');
  return base + ext;
}

/** Store only. ZipPassThrough emits synchronously, so drain before reading another slice. */
export class DownloadArchive {
  private readonly zip: Zip;
  private readonly names = new Map<string, number>();
  private pending: Uint8Array<ArrayBuffer>[] = [];
  private finished = false;
  private count = 0;
  // End record plus a central directory entry for each completed file.
  private directoryBytes = 22;
  bytes = 0;

  constructor(
    private readonly signal: AbortSignal,
    private readonly write: (chunk: Uint8Array<ArrayBuffer>) => Promise<void>,
    private readonly limit = BROWSER_ZIP_LIMIT,
  ) {
    this.zip = new Zip((error, chunk, final) => {
      if (error) throw error;
      this.check(chunk.length);
      this.pending.push(chunk as Uint8Array<ArrayBuffer>);
      this.bytes += chunk.length;
      this.finished = final;
    });
  }

  private check(extra: number) {
    this.signal.throwIfAborted();
    if (this.bytes + extra > this.limit) throw new ArchiveLimitError(this.limit === BROWSER_ZIP_LIMIT
      ? 'ZIP 超过 256 MiB，请减少文件或改用自定义文件夹。'
      : 'ZIP 超过容量限制，请分批下载。');
  }

  private async drain() {
    for (const chunk of this.pending) {
      // fflate emits the whole central directory in one callback.
      for (let offset = 0; offset < chunk.length; offset += CHUNK) {
        this.signal.throwIfAborted();
        await this.write(chunk.length <= CHUNK ? chunk : chunk.subarray(offset, offset + CHUNK));
      }
    }
    this.pending = [];
    this.signal.throwIfAborted();
  }

  private next(name: string) {
    const original = safeName(name);
    const key = original.toLowerCase();
    let index = this.names.get(key) ?? 0;
    let filename = original;
    while (this.names.has(filename.toLowerCase())) {
      filename = original.replace(/(\.[^.]+)?$/, ' (' + ++index + ')$1');
    }
    const length = new TextEncoder().encode(filename).length;
    // Local header (30), descriptor (16), central header (46), two UTF-8 names.
    const overhead = this.directoryBytes + 92 + length * 2;
    return { filename, key, index, length, overhead };
  }

  transferGuard(name: string) {
    const { overhead } = this.next(name);
    this.check(overhead + 1);
    return (size: number) => this.check(size + overhead);
  }

  async add(name: string, blob: Blob, report: (bytes: number) => void) {
    if (!blob.size) throw new Error('下载失败：服务器返回了空文件。');
    if (++this.count >= 65535) throw new ArchiveLimitError('ZIP 文件数量过多，请分批下载。');
    const { filename, key, index, length, overhead } = this.next(name);
    this.check(blob.size + overhead);
    this.directoryBytes += 46 + length;
    this.names.set(key, index);
    this.names.set(filename.toLowerCase(), 0);
    const entry = new ZipPassThrough(filename);
    this.zip.add(entry);
    for (let offset = 0; offset < blob.size; offset += CHUNK) {
      const chunk = new Uint8Array(await blob.slice(offset, offset + CHUNK).arrayBuffer());
      this.signal.throwIfAborted();
      entry.push(chunk, offset + CHUNK >= blob.size);
      await this.drain();
      report(this.bytes);
    }
    return filename;
  }

  async finish() {
    this.signal.throwIfAborted();
    this.zip.end();
    await this.drain();
    if (!this.finished) throw new Error('ZIP 写入未完成。');
  }
}
