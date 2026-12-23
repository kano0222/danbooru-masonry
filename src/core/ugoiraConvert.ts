import GIF from 'gif.js';
import gifWorkerSource from 'gif.js/dist/gif.worker?raw';
import { ArrayBufferTarget as Mp4ArrayBufferTarget, Muxer as Mp4Muxer } from 'mp4-muxer';
import { fetchUgoiraFrameMeta, readUgoiraFrames, type UgoiraConvertSettings } from './ugoira';

type FrameSource = Blob[] | ImageBitmap[];
type ConvertProgress = (progress: number) => void;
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

function abortReason(signal?: AbortSignal): Error {
  const reason: unknown = signal?.reason;
  if (reason instanceof Error) return reason;
  const error = new Error('动图转换已取消。');
  error.name = 'AbortError';
  return error;
}

let gifWorkerUrl = '';
function getGifWorkerUrl(): string {
  gifWorkerUrl ||= URL.createObjectURL(new Blob([gifWorkerSource], { type: 'text/javascript' }));
  return gifWorkerUrl;
}

export async function gif(
  frames: FrameSource,
  delays: number[],
  quality: number,
  signal?: AbortSignal,
  onProgress?: ConvertProgress,
): Promise<Blob> {
  signal?.throwIfAborted();
  if (isBlobArray(frames))
    frames = await Promise.all(frames.map((frame) => createImageBitmap(frame)));
  signal?.throwIfAborted();

  const canvas = document.createElement('canvas');
  const width = (canvas.width = frames[0].width);
  const height = (canvas.height = frames[0].height);
  const context = canvas.getContext('2d', { willReadFrequently: true })!;

  let resolveConvert!: (blob: Blob) => void;
  let rejectConvert!: (reason?: unknown) => void;
  const convertPromise = new Promise<Blob>((resolve, reject) => {
    resolveConvert = resolve;
    rejectConvert = reject;
  });

  const encoder = new GIF({
    workers: 2,
    quality,
    width,
    height,
    workerScript: getGifWorkerUrl(),
  });
  encoder.on('progress', (progress: number) => onProgress?.(progress * 100));
  encoder.on('abort', () => rejectConvert(abortReason(signal)));
  encoder.on('finished', (blob: Blob) => resolveConvert(blob));
  signal?.addEventListener(
    'abort',
    () => {
      encoder.abort();
    },
    { once: true },
  );

  frames.forEach((bitmap, index) => {
    context.drawImage(bitmap, 0, 0);
    encoder.addFrame(context, { copy: true, delay: delays[index] });
    bitmap.close();
  });
  encoder.render();
  return convertPromise;
}

export async function mp4(
  frames: FrameSource,
  delays: number[],
  bitrate: number,
  signal?: AbortSignal,
): Promise<Blob> {
  signal?.throwIfAborted();
  if (isBlobArray(frames))
    frames = await Promise.all(frames.map((frame) => createImageBitmap(frame)));
  signal?.throwIfAborted();

  let width = frames[0].width;
  let height = frames[0].height;
  // H264 only supports even sized frames.
  if (width % 2 !== 0) width += 1;
  if (height % 2 !== 0) height += 1;

  const muxer = new Mp4Muxer({
    target: new Mp4ArrayBufferTarget(),
    video: { codec: 'avc', width, height },
    fastStart: 'in-memory',
  });
  const scope = getVideoScope();
  const VideoEncoderCtor = scope.VideoEncoder ?? VideoEncoder;
  const VideoFrameCtor = scope.VideoFrame ?? VideoFrame;
  const videoEncoder = new VideoEncoderCtor({
    output: (chunk, meta) => muxer.addVideoChunk(chunk, meta),
    error: (error) => console.error('[Danbooru Masonry] ugoira mp4 encoder error:', error),
  });
  videoEncoder.configure({ codec: 'avc1.420034', width, height, bitrate: bitrate * 1e6 });

  let timestamp = 0;
  const durations = delays.map((delay) => delay * 1000);
  const videoFrames: VideoFrame[] = [];
  signal?.addEventListener(
    'abort',
    () => {
      videoFrames.forEach((frame) => frame.close());
    },
    { once: true },
  );
  for (const [index, frame] of frames.entries()) {
    const videoFrame = new VideoFrameCtor(frame, { duration: durations[index], timestamp });
    videoEncoder.encode(videoFrame);
    videoFrames.push(videoFrame);
    frame.close();
    timestamp += durations[index];
  }
  await videoEncoder.flush();
  videoEncoder.close();
  videoFrames.forEach((frame) => frame.close());
  signal?.throwIfAborted();

  muxer.finalize();
  return new Blob([repairMp4FrameDurations(muxer.target.buffer, durations)], { type: 'video/mp4' });
}

interface Mp4Box {
  start: number;
  contentStart: number;
  end: number;
}

function findMp4Box(data: Uint8Array, start: number, end: number, type: string): Mp4Box | null {
  const view = new DataView(data.buffer, data.byteOffset, data.byteLength);
  let offset = start;
  while (offset + 8 <= end) {
    let size = view.getUint32(offset);
    let headerSize = 8;
    if (size === 1) {
      if (offset + 16 > end) return null;
      size = Number(view.getBigUint64(offset + 8));
      headerSize = 16;
    } else if (size === 0) {
      size = end - offset;
    }
    if (size < headerSize || offset + size > end) return null;
    let matches = true;
    for (let index = 0; index < 4; index += 1) {
      if (data[offset + 4 + index] !== type.charCodeAt(index)) {
        matches = false;
        break;
      }
    }
    if (matches) return { start: offset, contentStart: offset + headerSize, end: offset + size };
    offset += size;
  }
  return null;
}

/**
 * mp4-muxer 5.2.2 在 fastStart: 'in-memory' 时用相邻样本的时间戳差生成 stts，
 * 最后一帧的 sampleDelta 会被写成一个与倒数第二帧相同的值，传入的 duration 没有生效。
 * 例如 80/160/500ms 会播放成 80/160/160ms。这里按实际帧延迟重写 stts。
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

  const entries: Array<[number, number]> = [];
  for (const duration of durationsUs) {
    const delta = Math.round((duration * timescale) / 1e6);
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

  const old = path[path.length - 1];
  const sizeDelta = boxSize - (old.end - old.start);
  const out = new Uint8Array(data.length + sizeDelta);
  out.set(data.subarray(0, old.start), 0);
  out.set(boxBytes, old.start);
  out.set(data.subarray(old.end), old.end + sizeDelta);
  const outView = new DataView(out.buffer);
  for (let index = 0; index < path.length - 1; index += 1) {
    outView.setUint32(path[index].start, view.getUint32(path[index].start) + sizeDelta);
  }
  return out.buffer;
}

export interface UgoiraConvertTask {
  postId: string;
  zipBlob: Blob;
  settings: UgoiraConvertSettings;
  origin?: string;
  signal?: AbortSignal;
  onProgress?: (progress: number) => void;
}

/** 把 ugoira ZIP 解码为帧并转换成设置指定的格式。 */
export async function convertUgoiraZip(task: UgoiraConvertTask): Promise<Blob> {
  const { postId, zipBlob, settings, signal, onProgress } = task;
  signal?.throwIfAborted();
  const origin = task.origin || (typeof location !== 'undefined' ? location.origin : '');
  const meta = await fetchUgoiraFrameMeta(origin, postId);
  signal?.throwIfAborted();
  const frames = await readUgoiraFrames(zipBlob, meta);
  return convertUgoiraFrames(frames, meta.delays, settings, signal, onProgress);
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
  if (format === 'zip') throw new Error('未选择动图转换格式。');
  switch (format) {
    case 'gif':
      return gif(frames, delays, settings.gifQuality, signal, onProgress);
    case 'mp4':
      if (!isVideoEncodingSupported())
        throw new Error('当前浏览器不支持 WebCodecs，无法转换 MP4。');
      return mp4(frames, delays, settings.mp4Bitrate, signal);
    default:
      throw new Error('不支持的动图格式。');
  }
}
