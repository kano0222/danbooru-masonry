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
    if (typeof unsafeWindow !== 'undefined' && unsafeWindow) return unsafeWindow;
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
  return new Blob([muxer.target.buffer], { type: 'video/mp4' });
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
