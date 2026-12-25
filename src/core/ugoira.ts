import { fetchJson } from '../utils/fetch';
import { waitWithSignal } from '../utils/abort';

/** 动图（ugoira）下载格式。ZIP 和 WebM 直接下载，MP4 和 GIF 本地转换。 */
export const UGOIRA_CONVERT_FORMATS = ['zip', 'webm', 'mp4', 'gif'] as const;
export type UgoiraConvertFormat = (typeof UGOIRA_CONVERT_FORMATS)[number];

/** 转换设置，默认值与 Pixiv Downloader 一致。 */
export interface UgoiraConvertSettings {
  format: UgoiraConvertFormat;
  /** Mp4 的码率（Mbps）。 */
  mp4Bitrate: number;
  /** gif.js 的 quality：数值越低颜色越好，但处理更慢。 */
  gifQuality: number;
}

export const DEFAULT_UGOIRA_CONVERT_SETTINGS: UgoiraConvertSettings = {
  format: 'zip',
  mp4Bitrate: 20,
  gifQuality: 10,
};

function isUgoiraConvertFormat(value: unknown): value is UgoiraConvertFormat {
  return typeof value === 'string' && (UGOIRA_CONVERT_FORMATS as readonly string[]).includes(value);
}

function numberInRange(value: unknown, min: number, max: number, fallback: number): number {
  const number =
    typeof value === 'number'
      ? value
      : typeof value === 'string' && value.trim()
        ? Number(value)
        : NaN;
  return Number.isInteger(number) && number >= min && number <= max ? number : fallback;
}

/** 读取保存的设置；缺失或越界的字段回退到默认值。 */
export function parseUgoiraConvertSettings(value: unknown): UgoiraConvertSettings {
  const raw = value && typeof value === 'object' ? (value as Record<string, unknown>) : {};
  const defaults = DEFAULT_UGOIRA_CONVERT_SETTINGS;
  return {
    format: isUgoiraConvertFormat(raw.format) ? raw.format : defaults.format,
    mp4Bitrate: numberInRange(raw.mp4Bitrate, 1, 99, defaults.mp4Bitrate),
    gifQuality: numberInRange(raw.gifQuality, 1, 20, defaults.gifQuality),
  };
}

/** 将下载文件名的扩展名改为实际输出格式（zip 表示原始 ZIP）。 */
export function withUgoiraOutputExtension(filename: string, format: UgoiraConvertFormat): string {
  const trimmed = filename.trim();
  const dot = trimmed.lastIndexOf('.');
  const base = dot > 0 ? trimmed.slice(0, dot) : trimmed;
  return `${base || 'ugoira'}.${format}`;
}

export interface UgoiraFrameMeta {
  /** 每帧显示时长（毫秒）。 */
  delays: number[];
  /** 帧图片的 MIME 类型，如 image/jpeg。 */
  mimeType: string;
  /** 每帧在 ZIP 中的起始偏移，可选。 */
  offsets: number[];
  count: number;
}

/**
 * 解析 Danbooru 的 media_metadata 响应：
 * `/posts/{id}.json?only=media_metadata` 的 media_metadata.metadata 中包含
 * Ugoira:FrameDelays、Ugoira:FrameMimeType 等字段。
 */
export function parseUgoiraFrameMeta(data: unknown): UgoiraFrameMeta | null {
  if (!data || typeof data !== 'object') return null;
  const outer = data as Record<string, unknown>;
  const mediaMetadata =
    outer.media_metadata && typeof outer.media_metadata === 'object'
      ? (outer.media_metadata as Record<string, unknown>)
      : null;
  const candidate =
    mediaMetadata && mediaMetadata.metadata && typeof mediaMetadata.metadata === 'object'
      ? mediaMetadata.metadata
      : outer.metadata && typeof outer.metadata === 'object'
        ? outer.metadata
        : outer;
  const meta = candidate as Record<string, unknown>;
  const rawDelays = meta['Ugoira:FrameDelays'];
  if (!Array.isArray(rawDelays) || rawDelays.length === 0) return null;
  const delays: number[] = [];
  for (const value of rawDelays) {
    if (typeof value !== 'number' || !Number.isFinite(value) || value < 0) return null;
    delays.push(value);
  }
  const rawCount = meta['Ugoira:FrameCount'];
  if (typeof rawCount === 'number' && Number.isFinite(rawCount) && rawCount !== delays.length)
    return null;
  const rawMimeType = meta['Ugoira:FrameMimeType'];
  const mimeType =
    typeof rawMimeType === 'string' && rawMimeType.trim() ? rawMimeType.trim() : 'image/jpeg';
  const rawOffsets = meta['Ugoira:FrameOffsets'];
  const offsets =
    Array.isArray(rawOffsets) && rawOffsets.length === delays.length
      ? rawOffsets.filter(
          (value): value is number => typeof value === 'number' && Number.isFinite(value),
        )
      : [];
  return { delays, mimeType, offsets, count: delays.length };
}

/** 读取帖子动图帧信息。帖子不是 ugoira 或没有帧信息时抛出可展示的错误。 */
export async function fetchUgoiraFrameMeta(
  origin: string,
  postId: string,
  signal?: AbortSignal,
): Promise<UgoiraFrameMeta> {
  signal?.throwIfAborted();
  const url = new URL(
    `/posts/${encodeURIComponent(postId)}.json`,
    origin || 'https://danbooru.donmai.us',
  );
  url.searchParams.set('only', 'media_metadata');
  let data: unknown;
  const controller = new AbortController();
  const cancel = () => controller.abort(signal?.reason);
  signal?.addEventListener('abort', cancel, { once: true });
  const timeout = setTimeout(() => controller.abort(new Error('动图帧信息请求超时。')), 15000);
  try {
    data = await waitWithSignal(fetchJson<unknown>(url.toString(), { signal: controller.signal }, `posts/${postId}.json`), controller.signal);
  } catch (error) {
    signal?.throwIfAborted();
    throw new Error(
      `无法读取动图帧信息：${error instanceof Error ? error.message : String(error)}`,
    );
  } finally {
    clearTimeout(timeout);
    signal?.removeEventListener('abort', cancel);
  }
  const meta = parseUgoiraFrameMeta(data);
  if (!meta) throw new Error('该动图缺少帧延迟信息，无法转换。');
  return meta;
}

export interface UgoiraZipEntry {
  name: string;
  data: Uint8Array;
  /** ZIP 中本地文件头的字节偏移。 */
  offset: number;
}

const EOCD_SIGNATURE = 0x06054b50;
const CENTRAL_SIGNATURE = 0x02014b50;
const LOCAL_SIGNATURE = 0x04034b50;

async function inflateRawBytes(data: Uint8Array, signal?: AbortSignal): Promise<Uint8Array> {
  const stream = new Blob([data as unknown as BlobPart])
    .stream()
    .pipeThrough(new DecompressionStream('deflate-raw'), { signal });
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

/** 读取 ZIP 的全部文件条目，并按本地文件头顺序（即帧顺序）返回。 */
export async function readUgoiraZipEntries(blob: Blob, signal?: AbortSignal): Promise<UgoiraZipEntry[]> {
  signal?.throwIfAborted();
  const bytes = new Uint8Array(await waitWithSignal(blob.arrayBuffer(), signal));
  signal?.throwIfAborted();
  let lastYield = performance.now();
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let eocd = -1;
  const searchStart = Math.max(0, bytes.byteLength - 22 - 0xffff);
  for (let index = bytes.byteLength - 22; index >= searchStart; index -= 1) {
    if (view.getUint32(index, true) === EOCD_SIGNATURE) {
      eocd = index;
      break;
    }
  }
  if (eocd < 0) throw new Error('无法读取动图 ZIP：找不到目录结尾。');
  const total = view.getUint16(eocd + 10, true);
  const centralOffset = view.getUint32(eocd + 16, true);
  const decoder = new TextDecoder();
  const records: Array<{
    name: string;
    method: number;
    compressedSize: number;
    localOffset: number;
  }> = [];
  let cursor = centralOffset;
  for (let index = 0; index < total; index += 1) {
    if (signal && index % 128 === 0 && performance.now() - lastYield >= 16) {
      await new Promise(resolve => setTimeout(resolve, 0));
      signal.throwIfAborted();
      lastYield = performance.now();
    }
    if (cursor + 46 > bytes.byteLength || view.getUint32(cursor, true) !== CENTRAL_SIGNATURE) {
      throw new Error('无法读取动图 ZIP：目录记录无效。');
    }
    const method = view.getUint16(cursor + 10, true);
    const compressedSize = view.getUint32(cursor + 20, true);
    const nameLength = view.getUint16(cursor + 28, true);
    const extraLength = view.getUint16(cursor + 30, true);
    const commentLength = view.getUint16(cursor + 32, true);
    const localOffset = view.getUint32(cursor + 42, true);
    const name = decoder.decode(bytes.subarray(cursor + 46, cursor + 46 + nameLength));
    records.push({ name, method, compressedSize, localOffset });
    cursor += 46 + nameLength + extraLength + commentLength;
  }
  records.sort((a, b) => a.localOffset - b.localOffset);
  const entries: UgoiraZipEntry[] = [];
  for (const record of records) {
    if (signal && performance.now() - lastYield >= 16) {
      await new Promise(resolve => setTimeout(resolve, 0));
      signal.throwIfAborted();
      lastYield = performance.now();
    }
    if (!/\.(?:jpe?g|png)$/i.test(record.name) && record.name !== 'animation.json') continue;
    const local = record.localOffset;
    if (local + 30 > bytes.byteLength || view.getUint32(local, true) !== LOCAL_SIGNATURE) {
      throw new Error('无法读取动图 ZIP：本地文件头无效。');
    }
    const localNameLength = view.getUint16(local + 26, true);
    const localExtraLength = view.getUint16(local + 28, true);
    const start = local + 30 + localNameLength + localExtraLength;
    if (start + record.compressedSize > centralOffset) {
      throw new Error('无法读取动图 ZIP：本地文件头无效。');
    }
    const compressed = bytes.subarray(start, start + record.compressedSize);
    let data: Uint8Array;
    if (record.method === 0) {
      data = compressed.slice();
    } else if (record.method === 8) {
      data = await inflateRawBytes(compressed, signal);
      signal?.throwIfAborted();
    } else {
      throw new Error(`无法读取动图 ZIP：不支持的压缩方式 ${record.method}。`);
    }
    entries.push({ name: record.name, data, offset: record.localOffset });
  }
  return entries;
}

/** 兼容 Danbooru、gallery-dl、PixivUtil2 和 PixivToolkit 的帧清单。 */
function manifestFrames(entry: UgoiraZipEntry) {
  try {
    const raw = JSON.parse(new TextDecoder().decode(entry.data));
    const list: unknown = Array.isArray(raw) ? raw : raw?.frames ?? raw?.ugokuIllustData?.frames;
    if (!Array.isArray(list) || !list.length) return null;
    const frames: { file: string; delay: number }[] = [];
    for (const frame of list) {
      if (typeof frame?.file !== 'string' || !Number.isFinite(frame.delay) || frame.delay <= 0)
        return null;
      frames.push({ file: frame.file, delay: frame.delay });
    }
    return frames;
  } catch {
    return null;
  }
}

function checkFrameCount(actual: number, expected: number) {
  if (actual !== expected) {
    throw new Error(
      `动图帧数量不一致：ZIP 中有 ${actual} 帧，帧信息有 ${expected} 帧。`,
    );
  }
}

function sameBytes(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) {
    if (a[i] !== b[i]) return false;
  }
  return true;
}

/** 按文件头偏移关联帧，缺少有效偏移时按清单文件名或 ZIP 中的物理顺序读取。 */
export async function readUgoiraAnimation(zipBlob: Blob, meta: UgoiraFrameMeta | null, metadataError?: unknown, signal?: AbortSignal) {
  const entries = await readUgoiraZipEntries(zipBlob, signal);
  signal?.throwIfAborted();
  const images = entries.filter((entry) => entry.name !== 'animation.json');
  if (meta) checkFrameCount(images.length, meta.delays.length);
  let delays = meta?.delays;
  let ordered = images;
  const offsets = meta?.offsets ?? [];
  const byOffset = new Map(images.map((entry) => [entry.offset, entry]));
  const validOffsets =
    offsets.length > 0 &&
    offsets.length === images.length &&
    new Set(offsets).size === images.length &&
    offsets.every((offset) => byOffset.has(offset));
  if (validOffsets) {
    ordered = offsets.map((offset) => byOffset.get(offset)!);
  } else {
    const json = entries.find((entry) => entry.name === 'animation.json');
    const manifest = json && manifestFrames(json);
    if (manifest) {
      checkFrameCount(images.length, manifest.length);
      const byName = new Map(images.map((entry) => [entry.name, entry]));
      ordered = manifest.map(({ file }) => {
        const entry = byName.get(file);
        if (!entry) throw new Error('动图帧清单与 ZIP 中的图片不匹配。');
        byName.delete(file);
        return entry;
      });
      delays = manifest.map(({ delay }) => delay);
    }
  }
  if (!delays?.length) throw metadataError ?? new Error('该动图缺少帧延迟信息，无法转换。');
  // 同一动图常有重复帧。长度仅用于筛选候选，逐字节相同才共享不可变 Blob。
  const seen = new Map<number, { bytes: Uint8Array; blob: Blob }>();
  const frames: Blob[] = [];
  let lastYield = performance.now();
  for (const { name, data } of ordered) {
    if (signal && performance.now() - lastYield >= 16) {
      await new Promise(resolve => setTimeout(resolve, 0));
      signal.throwIfAborted();
      lastYield = performance.now();
    }
    const type = /\.png$/i.test(name) ? 'image/png' : 'image/jpeg';
    const previous = seen.get(data.length);
    if (previous?.blob.type === type && sameBytes(previous.bytes, data)) {
      frames.push(previous.blob);
      continue;
    }
    const blob = new Blob([data as unknown as BlobPart], { type });
    seen.set(data.length, { bytes: data, blob });
    frames.push(blob);
  }
  return { frames, delays };
}
