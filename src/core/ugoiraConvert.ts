import GIF from 'gif.js';
import gifWorkerSource from 'gif.js/dist/gif.worker?raw';
import { ArrayBufferTarget as Mp4ArrayBufferTarget, Muxer as Mp4Muxer } from 'mp4-muxer';
import { ArrayBufferTarget as WebmArrayBufferTarget, Muxer as WebmMuxer } from 'webm-muxer';
import pakoSource from 'pako/dist/pako.js?raw';
import upngSource from 'upng-js/UPNG.js?raw';
import webpWorkerSource from './ugoiraWorker/toWebpWorker.js?raw';
import webpWorkerFragment from './ugoiraWorker/webpWorkerFragment.js?raw';
import pngWorkerFragment from './ugoiraWorker/pngWorkerFragment.js?raw';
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
    if (typeof unsafeWindow !== 'undefined' && unsafeWindow) return unsafeWindow;
  } catch {
    // 某些脚本管理器访问 unsafeWindow 时会抛错，退回页面全局。
  }
  return globalThis as unknown as VideoScope;
}

/** 当前浏览器是否支持 WebCodecs 视频编码（Webm / MP4）。 */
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
  return new Blob([muxer.target.buffer], { type: 'video/mp4' });
}

export async function webm(
  frames: FrameSource,
  delays: number[],
  bitrate: number,
  signal?: AbortSignal,
): Promise<Blob> {
  signal?.throwIfAborted();
  if (isBlobArray(frames))
    frames = await Promise.all(frames.map((frame) => createImageBitmap(frame)));
  signal?.throwIfAborted();

  const width = frames[0].width;
  const height = frames[0].height;
  const muxer = new WebmMuxer({
    target: new WebmArrayBufferTarget(),
    video: { codec: 'V_VP9', width, height },
  });
  const scope = getVideoScope();
  const VideoEncoderCtor = scope.VideoEncoder ?? VideoEncoder;
  const VideoFrameCtor = scope.VideoFrame ?? VideoFrame;
  const videoEncoder = new VideoEncoderCtor({
    output: (chunk, meta) => muxer.addVideoChunk(chunk, meta),
    error: (error) => console.error('[Danbooru Masonry] ugoira webm encoder error:', error),
  });
  videoEncoder.configure({
    codec: 'vp09.00.51.08.01.01.01.01.00',
    width,
    height,
    bitrate: bitrate * 1e6,
  });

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
  return new Blob([muxer.target.buffer], { type: 'video/webm' });
}

let webpWorkerUrl = '';
function getWebpWorkerUrl(): string {
  webpWorkerUrl ||= URL.createObjectURL(
    new Blob([webpWorkerSource + webpWorkerFragment], { type: 'text/javascript' }),
  );
  return webpWorkerUrl;
}

const freeWebpWorkers: Worker[] = [];

export async function webp(
  frames: FrameSource,
  delays: number[],
  lossless: boolean,
  quality: number,
  method: number,
  signal?: AbortSignal,
  onProgress?: ConvertProgress,
): Promise<Blob> {
  signal?.throwIfAborted();
  const worker = freeWebpWorkers.shift() ?? new Worker(getWebpWorkerUrl());
  let resolveConvert!: (blob: Blob) => void;
  let rejectConvert!: (reason?: unknown) => void;
  const convertPromise = new Promise<Blob>((resolve, reject) => {
    resolveConvert = resolve;
    rejectConvert = reject;
  });
  signal?.addEventListener(
    'abort',
    () => {
      worker.terminate();
      rejectConvert(abortReason(signal));
    },
    { once: true },
  );
  worker.onerror = (event) =>
    rejectConvert(new Error(`WebP 动图编码失败：${event.message || 'worker error'}`));
  worker.onmessage = (event: MessageEvent) => {
    if (signal?.aborted) return;
    const data = event.data as number | Uint8Array;
    if (typeof data === 'object') {
      freeWebpWorkers.push(worker);
      resolveConvert(new Blob([data as unknown as BlobPart], { type: 'image/webp' }));
    } else {
      onProgress?.(data);
    }
  };
  worker.postMessage(
    { frames, delays, lossless: Number(lossless), quality, method },
    frames[0] instanceof ImageBitmap ? (frames as ImageBitmap[]) : [],
  );
  return convertPromise;
}

let pngWorkerUrl = '';
function getPngWorkerUrl(): string {
  if (!pngWorkerUrl) {
    const upng = upngSource.replace('window.UPNG', 'self.UPNG').replace('window.pako', 'self.pako');
    pngWorkerUrl = URL.createObjectURL(
      new Blob([pngWorkerFragment + pakoSource + upng], { type: 'text/javascript' }),
    );
  }
  return pngWorkerUrl;
}

const freeApngWorkers: Worker[] = [];

export async function png(
  frames: FrameSource,
  delays: number[],
  cnum: number,
  signal?: AbortSignal,
): Promise<Blob> {
  signal?.throwIfAborted();
  const worker = freeApngWorkers.shift() ?? new Worker(getPngWorkerUrl());
  let resolveConvert!: (blob: Blob) => void;
  let rejectConvert!: (reason?: unknown) => void;
  const convertPromise = new Promise<Blob>((resolve, reject) => {
    resolveConvert = resolve;
    rejectConvert = reject;
  });
  signal?.addEventListener(
    'abort',
    () => {
      worker.terminate();
      rejectConvert(abortReason(signal));
    },
    { once: true },
  );
  worker.onerror = (event) =>
    rejectConvert(new Error(`APNG 动图编码失败：${event.message || 'worker error'}`));
  worker.onmessage = (event: MessageEvent) => {
    freeApngWorkers.push(worker);
    if (signal?.aborted) return;
    if (!event.data) {
      rejectConvert(new TypeError('Failed to get png data.'));
      return;
    }
    resolveConvert(new Blob([event.data], { type: 'image/png' }));
  };
  const config = { frames, delays, cnum };
  worker.postMessage(
    config,
    config.frames[0] instanceof ImageBitmap ? (config.frames as ImageBitmap[]) : [],
  );
  return convertPromise;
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

/** 按设置的格式编码帧（不处理 ZIP / 元数据）。 */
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
    case 'webp':
      return webp(
        frames,
        delays,
        settings.losslessWebp,
        settings.webpQuality,
        settings.webpMethod,
        signal,
        onProgress,
      );
    case 'png':
      return png(frames, delays, settings.pngColor, signal);
    case 'webm':
      if (!isVideoEncodingSupported())
        throw new Error('当前浏览器不支持 WebCodecs，无法转换 WebM。');
      return webm(frames, delays, settings.webmBitrate, signal);
    case 'mp4':
      if (!isVideoEncodingSupported())
        throw new Error('当前浏览器不支持 WebCodecs，无法转换 MP4。');
      return mp4(frames, delays, settings.mp4Bitrate, signal);
    default:
      throw new Error('不支持的动图格式。');
  }
}
