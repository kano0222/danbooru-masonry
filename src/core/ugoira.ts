import { fetchJson } from '../utils/fetch';

/** 动图（ugoira）转换格式。zip 表示不转换，直接下载原始 ZIP。 */
export const UGOIRA_CONVERT_FORMATS = ['zip', 'gif', 'webp', 'png', 'webm', 'mp4'] as const;
export type UgoiraConvertFormat = (typeof UGOIRA_CONVERT_FORMATS)[number];
export type UgoiraOutputFormat = Exclude<UgoiraConvertFormat, 'zip'>;

/** 转换设置，默认值与 Pixiv Downloader 一致。 */
export interface UgoiraConvertSettings {
  format: UgoiraConvertFormat;
  /** Mbps */
  mp4Bitrate: number;
  /** Mbps */
  webmBitrate: number;
  /** gif.js 的 quality：数值越低颜色越好，但处理更慢。 */
  gifQuality: number;
  /** APNG 的颜色数量；0 表示全部颜色（无损）。 */
  pngColor: number;
  losslessWebp: boolean;
  webpQuality: number;
  webpMethod: number;
}

export const DEFAULT_UGOIRA_CONVERT_SETTINGS: UgoiraConvertSettings = {
  format: 'zip',
  mp4Bitrate: 20,
  webmBitrate: 20,
  gifQuality: 10,
  pngColor: 256,
  losslessWebp: false,
  webpQuality: 95,
  webpMethod: 4,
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
    webmBitrate: numberInRange(raw.webmBitrate, 1, 120, defaults.webmBitrate),
    gifQuality: numberInRange(raw.gifQuality, 1, 20, defaults.gifQuality),
    pngColor: numberInRange(raw.pngColor, 0, 256, defaults.pngColor),
    losslessWebp: typeof raw.losslessWebp === 'boolean' ? raw.losslessWebp : defaults.losslessWebp,
    webpQuality: numberInRange(raw.webpQuality, 0, 100, defaults.webpQuality),
    webpMethod: numberInRange(raw.webpMethod, 0, 6, defaults.webpMethod),
  };
}

/** 将下载文件名（通常以 .zip 结尾）的扩展名改为转换后的格式。 */
export function withUgoiraOutputExtension(filename: string, format: UgoiraOutputFormat): string {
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
): Promise<UgoiraFrameMeta> {
  const url = new URL(
    `/posts/${encodeURIComponent(postId)}.json`,
    origin || 'https://danbooru.donmai.us',
  );
  url.searchParams.set('only', 'media_metadata');
  let data: unknown;
  try {
    data = await fetchJson<unknown>(url.toString(), {}, `posts/${postId}.json`);
  } catch (error) {
    throw new Error(
      `无法读取动图帧信息：${error instanceof Error ? error.message : String(error)}`,
    );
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

async function inflateRawBytes(data: Uint8Array): Promise<Uint8Array> {
  const stream = new Blob([data as unknown as BlobPart])
    .stream()
    .pipeThrough(new DecompressionStream('deflate-raw'));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

/** 读取 ZIP 的全部文件条目，并按本地文件头顺序（即帧顺序）返回。 */
export async function readUgoiraZipEntries(blob: Blob): Promise<UgoiraZipEntry[]> {
  const bytes = new Uint8Array(await blob.arrayBuffer());
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let eocd = -1;
  for (
    let index = bytes.byteLength - 22;
    index >= Math.max(0, bytes.byteLength - 22 - 0xffff);
    index -= 1
  ) {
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
    if (record.name.endsWith('/')) continue;
    const local = record.localOffset;
    if (local + 30 > bytes.byteLength || view.getUint32(local, true) !== LOCAL_SIGNATURE) {
      throw new Error('无法读取动图 ZIP：本地文件头无效。');
    }
    const localNameLength = view.getUint16(local + 26, true);
    const localExtraLength = view.getUint16(local + 28, true);
    const start = local + 30 + localNameLength + localExtraLength;
    const compressed = bytes.subarray(start, start + record.compressedSize);
    let data: Uint8Array;
    if (record.method === 0) {
      data = compressed.slice();
    } else if (record.method === 8) {
      data = await inflateRawBytes(compressed);
    } else {
      throw new Error(`无法读取动图 ZIP：不支持的压缩方式 ${record.method}。`);
    }
    entries.push({ name: record.name, data, offset: record.localOffset });
  }
  return entries;
}

/** 把 ugoira 的 ZIP 原文件解码成按帧顺序排列的图片 Blob。 */
export async function readUgoiraFrames(zipBlob: Blob, meta: UgoiraFrameMeta): Promise<Blob[]> {
  const entries = await readUgoiraZipEntries(zipBlob);
  if (entries.length !== meta.delays.length) {
    throw new Error(
      `动图帧数量不一致：ZIP 中有 ${entries.length} 帧，帧信息有 ${meta.delays.length} 帧。`,
    );
  }
  return entries.map(
    (entry) =>
      new Blob([entry.data as unknown as BlobPart], { type: meta.mimeType || 'image/jpeg' }),
  );
}
