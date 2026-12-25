import GIFEncoder from 'gif.js/src/GIFEncoder.js';
import { encodeGifFrame, gifCheckpoint, repeatGifFrame, type GifFrameData } from './gifFrame';
import { ArrayBufferTarget as Mp4ArrayBufferTarget, Muxer as Mp4Muxer } from 'mp4-muxer';
import { fetchUgoiraFrameMeta, readUgoiraAnimation, type UgoiraConvertSettings } from './ugoira';

type FrameSource = Blob[] | ImageBitmap[];
type ConvertProgress = (progress: number, currentFrame?: number, totalFrames?: number) => void;
type VideoScope = { VideoEncoder?: typeof VideoEncoder; VideoFrame?: typeof VideoFrame };

declare const unsafeWindow: VideoScope | undefined;

function isBlobArray(frames: FrameSource): frames is Blob[] {
  return frames.length > 0 && frames[0] instanceof Blob;
}

function getVideoScope(): VideoScope {
  try {
    if (
      typeof unsafeWindow !== 'undefined' &&
      unsafeWindow &&
      (typeof unsafeWindow.VideoEncoder === 'function' || typeof unsafeWindow.VideoFrame === 'function')
    ) {
      return unsafeWindow;
    }
  } catch {
    // 某些脚本管理器访问 unsafeWindow 时会抛错，退回页面全局。
  }
  return globalThis as unknown as VideoScope;
}

/** 当前浏览器是否支持 WebCodecs 视频编码（MP4）。 */
export function isVideoEncodingSupported(): boolean {
  const scope = getVideoScope();
  return typeof scope.VideoEncoder === 'function' && typeof scope.VideoFrame === 'function';
}

// Danbooru 的 CSP 不允许 blob Worker。直接使用 gif.js 的编码器，逐帧释放位图。
export async function gif(
  frames: FrameSource,
  delays: number[],
  quality: number,
  signal?: AbortSignal,
  onProgress?: ConvertProgress,
): Promise<Blob> {
  const canvas = document.createElement('canvas');
  const context = canvas.getContext('2d', { willReadFrequently: true })!;
  let encoder: GIFEncoder | undefined;
  const checkpoint = gifCheckpoint(signal);
  const cache = new WeakMap<Blob, GifFrameData>();
  const timings = { paletteMs: 0, mappingMs: 0, compressionMs: 0, decodeMs: 0, reused: 0 };
  const startedAt = performance.now();
  let elapsed = 0;
  let encoded = 0;
  let next = 0;
  try {
    while (next < frames.length) {
      signal?.throwIfAborted();
      const index = next++;
      // GIF 以 10ms 为单位。重复帧仍按本次的时间边界写入延迟。
      elapsed += delays[index];
      const duration = Math.max(10, Math.round(elapsed / 10) * 10 - encoded);
      encoded += duration;
      const source = frames[index];
      const cached = source instanceof Blob ? cache.get(source) : undefined;
      if (cached && encoder) {
        timings.reused++;
        encoder.setDelay(duration);
        await repeatGifFrame(encoder, cached, checkpoint);
      } else {
        const decodeStart = performance.now();
        const bitmap = source instanceof Blob ? await createImageBitmap(source) : source;
        try {
          signal?.throwIfAborted();
          if (!encoder) {
            canvas.width = bitmap.width;
            canvas.height = bitmap.height;
            encoder = new GIFEncoder(canvas.width, canvas.height);
            encoder.setRepeat(0);
            encoder.writeHeader();
          }
          context.clearRect(0, 0, canvas.width, canvas.height);
          context.drawImage(bitmap, 0, 0);
          encoder.setDelay(duration);
          const rgba = context.getImageData(0, 0, canvas.width, canvas.height).data;
          timings.decodeMs += performance.now() - decodeStart;
          const data = await encodeGifFrame(encoder, rgba, canvas.width, canvas.height, quality, timings, checkpoint);
          if (source instanceof Blob) cache.set(source, data);
        } finally {
          bitmap.close();
        }
      }
      onProgress?.(((index + 1) / frames.length) * 100, index + 1, frames.length);
      await checkpoint();
    }
    signal?.throwIfAborted();
    if (!encoder) throw new Error('该动图缺少帧延迟信息，无法转换。');
    encoder.finish();
    const { pages, cursor } = encoder.stream();
    pages[pages.length - 1] = pages[pages.length - 1].subarray(0, cursor);
    return new Blob(pages, { type: 'image/gif' });
  } finally {
    const elapsedMs = Math.round(performance.now() - startedAt);
    if (elapsedMs >= 5000) {
      console.info('[Danbooru Masonry] GIF 耗时', { ...timings, elapsedMs, quality, frames: next });
    }
    if (!isBlobArray(frames)) {
      for (; next < frames.length; next++) frames[next].close();
    }
    canvas.width = canvas.height = 0;
  }
}

const MP4_QUEUE_LIMIT = 3;
const MP4_STALL_MS = 30_000;



export async function mp4(
  frames: FrameSource,
  delays: number[],
  bitrate: number,
  signal?: AbortSignal,
  onProgress?: ConvertProgress,
): Promise<Blob> {
  const durations = delays.map((delay) => delay * 1000);
  let timestamp = 0;
  let next = 0;
  let encoder: VideoEncoder | undefined;
  let muxer: Mp4Muxer<Mp4ArrayBufferTarget>;
  let failure: unknown;
  let wake: (() => void) | undefined;
  let progressAt = performance.now();
  // 正常由 dequeue 唤醒。事件缺失时定期复查，编码或最终输出停滞时也能退出。
  const wait = async (pending: () => boolean) => {
    progressAt = performance.now();
    while (!failure && pending()) {
      signal?.throwIfAborted();
      if (performance.now() - progressAt >= MP4_STALL_MS) throw new Error('MP4 编码长时间无进展，请重试。');
      await new Promise<void>(resolve => {
        const timer = setTimeout(resolve, 100);
        wake = () => {
          clearTimeout(timer);
          resolve();
        };
      });
      wake = undefined;
    }
  };
  const stop = () => {
    wake?.();
    if (encoder && encoder.state !== 'closed') encoder.close();
  };
  try {
    signal?.throwIfAborted();
    if (!frames.length || frames.length !== delays.length) throw new Error('MP4 帧数量与延迟不匹配。');
    const scope = getVideoScope();
    const VideoEncoderCtor = scope.VideoEncoder ?? VideoEncoder;
    const VideoFrameCtor = scope.VideoFrame ?? VideoFrame;
    encoder = new VideoEncoderCtor({
      output: (chunk, meta) => {
        try {
          muxer.addVideoChunk(chunk, meta);
          progressAt = performance.now();
        } catch (error) {
          failure = error;
          stop();
        }
      },
      error: (error) => {
        failure = error;
        wake?.();
      },
    });
    if ('ondequeue' in encoder) encoder.ondequeue = () => wake?.();
    signal?.addEventListener('abort', stop, { once: true });
    while (next < frames.length) {
      // 等编码器腾出空间再解码，避免一次保留整段动画的原始像素。
      if (encoder.encodeQueueSize >= MP4_QUEUE_LIMIT) {
        await wait(() => encoder!.encodeQueueSize >= MP4_QUEUE_LIMIT);
      }
      signal?.throwIfAborted();
      if (failure) throw failure;
      const index = next++;
      const source = frames[index];
      const bitmap = source instanceof Blob ? await createImageBitmap(source) : source;
      try {
        signal?.throwIfAborted();
        if (failure) throw failure;
        if (index === 0) {
          // H.264 要求宽高为偶数。
          const width = bitmap.width + bitmap.width % 2;
          const height = bitmap.height + bitmap.height % 2;
          muxer = new Mp4Muxer({
            target: new Mp4ArrayBufferTarget(),
            video: { codec: 'avc', width, height },
            fastStart: 'in-memory',
          });
          encoder.configure({ codec: 'avc1.420034', width, height, bitrate: bitrate * 1e6 });
        }
        const frame = new VideoFrameCtor(bitmap, { duration: durations[index], timestamp });
        try {
          encoder.encode(frame);
        } finally {
          frame.close();
        }
        timestamp += durations[index];
        onProgress?.((next / frames.length) * 100, next, frames.length);
      } finally {
        bitmap.close();
      }
    }
    let flushing = true;
    void encoder.flush().catch(error => { failure = error; }).finally(() => {
      flushing = false;
      wake?.();
    });
    await wait(() => flushing);
    signal?.throwIfAborted();
    if (failure) throw failure;
    muxer!.finalize();
    return new Blob([repairMp4FrameDurations(muxer!.target.buffer, durations)], { type: 'video/mp4' });
  } catch (error) {
    signal?.throwIfAborted();
    throw failure ?? error;
  } finally {
    signal?.removeEventListener('abort', stop);
    stop();
    if (!isBlobArray(frames)) {
      for (; next < frames.length; next++) frames[next].close();
    }
  }
}

interface Mp4Box {
  start: number;
  contentStart: number;
  end: number;
}

function findMp4Boxes(data: Uint8Array, start: number, end: number, type: string): Mp4Box[] {
  const view = new DataView(data.buffer, data.byteOffset, data.byteLength);
  const boxes: Mp4Box[] = [];
  let offset = start;
  while (offset + 8 <= end) {
    let size = view.getUint32(offset);
    let headerSize = 8;
    if (size === 1) {
      if (offset + 16 > end) return boxes;
      size = Number(view.getBigUint64(offset + 8));
      headerSize = 16;
    } else if (size === 0) {
      size = end - offset;
    }
    if (size < headerSize || offset + size > end) return boxes;
    let matches = true;
    for (let index = 0; index < 4; index += 1) {
      if (data[offset + 4 + index] !== type.charCodeAt(index)) {
        matches = false;
        break;
      }
    }
    if (matches) boxes.push({ start: offset, contentStart: offset + headerSize, end: offset + size });
    offset += size;
  }
  return boxes;
}

function findMp4Box(data: Uint8Array, start: number, end: number, type: string): Mp4Box | null {
  return findMp4Boxes(data, start, end, type)[0] ?? null;
}

function readSttsEntries(view: DataView, box: Mp4Box): Array<[number, number]> | null {
  if (box.contentStart + 8 > box.end) return null;
  const count = view.getUint32(box.contentStart + 4);
  if (count > (box.end - box.contentStart - 8) / 8) return null;
  const entries: Array<[number, number]> = [];
  for (let index = 0; index < count; index += 1) {
    entries.push([
      view.getUint32(box.contentStart + 8 + index * 8),
      view.getUint32(box.contentStart + 12 + index * 8),
    ]);
  }
  return entries;
}

function expandSttsEntries(entries: Array<[number, number]>): number[] {
  const durations: number[] = [];
  for (const [count, delta] of entries) {
    for (let index = 0; index < count; index += 1) durations.push(delta);
  }
  return durations;
}

/**
 * mp4-muxer 5.2.2 在 fastStart: 'in-memory' 时用相邻样本的时间戳差生成 stts，
 * 最后一帧的 sampleDelta 会被写成一个与倒数第二帧相同的值，传入的 duration 没有生效。
 * 例如 80/160/500ms 会播放成 80/160/160ms。这里按实际帧延迟重写 stts，
 * 并在 stts 大小变化时同步修正 stco / co64 中指向 mdat 的绝对偏移。
 */
export function repairMp4FrameDurations(buffer: ArrayBuffer, durationsUs: number[]): ArrayBuffer {
  if (durationsUs.length === 0) return buffer;
  const data = new Uint8Array(buffer);
  const view = new DataView(buffer);
  const path: Mp4Box[] = [];
  let start = 0;
  let end = data.byteLength;
  for (const type of ['moov', 'trak', 'mdia', 'minf', 'stbl', 'stts']) {
    const box = findMp4Box(data, start, end, type);
    if (!box) return buffer;
    path.push(box);
    start = box.contentStart;
    end = box.end;
  }
  const mdia = path[2];
  const mdhd = findMp4Box(data, mdia.contentStart, mdia.end, 'mdhd');
  if (!mdhd) return buffer;
  const timescale = view.getUint32(mdhd.contentStart + (data[mdhd.contentStart] === 1 ? 20 : 12));
  if (!timescale) return buffer;

  // 用累计边界取整，避免逐帧四舍五入的误差累积。
  const targetDurations: number[] = [];
  let boundary = 0;
  let previousBoundary = 0;
  for (const duration of durationsUs) {
    boundary += duration;
    const nextBoundary = Math.round((boundary * timescale) / 1e6);
    targetDurations.push(nextBoundary - previousBoundary);
    previousBoundary = nextBoundary;
  }
  const old = path[path.length - 1];
  const current = readSttsEntries(view, old);
  if (!current) return buffer;
  const currentDurations = expandSttsEntries(current);
  if (
    currentDurations.length === targetDurations.length &&
    currentDurations.every((value, index) => value === targetDurations[index])
  ) {
    return buffer;
  }

  const entries: Array<[number, number]> = [];
  for (const delta of targetDurations) {
    const last = entries[entries.length - 1];
    if (last && last[1] === delta) last[0] += 1;
    else entries.push([1, delta]);
  }
  const boxSize = 16 + entries.length * 8;
  const boxBytes = new Uint8Array(boxSize);
  const boxView = new DataView(boxBytes.buffer);
  boxView.setUint32(0, boxSize);
  boxBytes.set([0x73, 0x74, 0x74, 0x73], 4);
  boxView.setUint32(8, 0);
  boxView.setUint32(12, entries.length);
  entries.forEach(([count, delta], index) => {
    boxView.setUint32(16 + index * 8, count);
    boxView.setUint32(20 + index * 8, delta);
  });

  const sizeDelta = boxSize - (old.end - old.start);
  const out = new Uint8Array(data.length + sizeDelta);
  out.set(data.subarray(0, old.start), 0);
  out.set(boxBytes, old.start);
  out.set(data.subarray(old.end), old.end + sizeDelta);
  const outView = new DataView(out.buffer);
  for (let index = 0; index < path.length - 1; index += 1) {
    const ancestor = path[index];
    if (view.getUint32(ancestor.start) === 1) {
      outView.setBigUint64(ancestor.start + 8, view.getBigUint64(ancestor.start + 8) + BigInt(sizeDelta));
    } else {
      outView.setUint32(ancestor.start, view.getUint32(ancestor.start) + sizeDelta);
    }
  }
  if (sizeDelta !== 0) {
    const stblEnd = path[4].end + sizeDelta;
    let updated = false;
    for (const type of ['stco', 'co64'] as const) {
      for (const box of findMp4Boxes(out, path[4].contentStart, stblEnd, type)) {
        if (box.contentStart + 8 > box.end) continue;
        const count = outView.getUint32(box.contentStart + 4);
        if (count > (box.end - box.contentStart - 8) / (type === 'co64' ? 8 : 4)) continue;
        for (let index = 0; index < count; index += 1) {
          const at = box.contentStart + 8 + index * (type === 'co64' ? 8 : 4);
          if (type === 'co64') {
            outView.setBigUint64(at, outView.getBigUint64(at) + BigInt(sizeDelta));
          } else {
            outView.setUint32(at, outView.getUint32(at) + sizeDelta);
          }
        }
        updated = true;
      }
    }
    // 结构不符合预期时宁可保留原文件，不能交付一个偏移失效的文件。
    if (!updated) return buffer;
  }
  return out.buffer;
}

export interface UgoiraConvertTask {
  postId: string;
  zipBlob: Blob;
  settings: UgoiraConvertSettings;
  origin?: string;
  signal?: AbortSignal;
  onProgress?: ConvertProgress;
}

/** 把 ugoira ZIP 解码为帧并转换成设置指定的格式。 */
export async function convertUgoiraZip(task: UgoiraConvertTask): Promise<Blob> {
  const { postId, zipBlob, settings, signal, onProgress } = task;
  signal?.throwIfAborted();
  const origin = task.origin || (typeof location !== 'undefined' ? location.origin : '');
  // 部分 ZIP 自带帧清单，元数据请求失败时仍可转换。
  let metadataError: unknown;
  const meta = await fetchUgoiraFrameMeta(origin, postId, signal).catch((error) => {
    metadataError = error;
    return null;
  });
  signal?.throwIfAborted();
  const { frames, delays } = await readUgoiraAnimation(zipBlob, meta, metadataError, signal);
  signal?.throwIfAborted();
  return convertUgoiraFrames(frames, delays, settings, signal, onProgress);
}

/** 按设置的格式编码帧（不处理 ZIP / 元数据）。支持 GIF、MP4，ZIP 表示不转换。 */
export async function convertUgoiraFrames(
  frames: Blob[] | ImageBitmap[],
  delays: number[],
  settings: UgoiraConvertSettings,
  signal?: AbortSignal,
  onProgress?: ConvertProgress,
): Promise<Blob> {
  const format = settings.format;
  if (format === 'zip' || format === 'webm') throw new Error('未选择动图转换格式。');
  switch (format) {
    case 'gif':
      onProgress?.(0, 0, frames.length);
      return gif(frames, delays, settings.gifQuality, signal, onProgress);
    case 'mp4':
      if (!isVideoEncodingSupported())
        throw new Error('当前浏览器不支持 WebCodecs，无法转换 MP4。');
      onProgress?.(0, 0, frames.length);
      return mp4(frames, delays, settings.mp4Bitrate, signal, onProgress);
    default:
      throw new Error('不支持的动图格式。');
  }
}
