import type GIFEncoder from 'gif.js/src/GIFEncoder.js';
import NeuQuant from 'gif.js/src/TypedNeuQuant.js';
import LZWEncoder from 'gif.js/src/LZWEncoder.js';

// Promise 微任务本身不让出主线程。以约半帧为预算，在编码循环内切换到新任务。
export function gifCheckpoint(signal?: AbortSignal) {
  let deadline = performance.now() + 8;
  return async () => {
    signal?.throwIfAborted();
    if (performance.now() < deadline) return;
    // 用普通消息任务让出主线程，避免后台标签页嵌套计时器的节流。
    await new Promise<void>((resolve) => {
      const { port1, port2 } = new MessageChannel();
      port1.onmessage = () => {
        port1.close();
        port2.close();
        resolve();
      };
      port2.postMessage(null);
    });
    signal?.throwIfAborted();
    deadline = performance.now() + 8;
  };
}

// 只限制调色板训练的样本量，不缩放输出。分层采样避免固定步长漏掉整列颜色。
function paletteSamples(rgba: Uint8ClampedArray, quality: number) {
  const pixels = rgba.length / 4;
  const count = Math.min(pixels, Math.ceil(131072 / quality));
  const samples = new Uint8Array(count * 3);
  // 油猴的全局属性访问可能经由代理，避免在每个采样点反复查找 Math。
  const { imul, floor } = Math;
  let seed = 123;
  for (let i = 0; i < count; i++) {
    seed = (imul(seed, 1664525) + 1013904223) >>> 0;
    const src = floor(((i + seed / 4294967296) * pixels) / count) * 4;
    samples[i * 3] = rgba[src];
    samples[i * 3 + 1] = rgba[src + 1];
    samples[i * 3 + 2] = rgba[src + 2];
  }
  return samples;
}

export interface GifTimings {
  paletteMs: number;
  mappingMs: number;
  compressionMs: number;
}

export interface GifFrameData {
  palette: number[];
  blocks: Uint8Array[];
}

export async function repeatGifFrame(encoder: GIFEncoder, frame: GifFrameData, checkpoint: () => Promise<void>) {
  encoder.colorTab = frame.palette;
  encoder.writeGraphicCtrlExt();
  encoder.writeImageDesc();
  encoder.writePalette();
  const stream = encoder.stream();
  for (const block of frame.blocks) {
    stream.writeBytes(block);
    await checkpoint();
  }
}

export async function encodeGifFrame(
  encoder: GIFEncoder,
  rgba: Uint8ClampedArray,
  width: number,
  height: number,
  quality: number,
  timings: GifTimings,
  checkpoint: () => Promise<void>,
) {
  const paletteStart = performance.now();
  const quantizer = new NeuQuant(paletteSamples(rgba, quality), 1);
  await quantizer.buildColormap(checkpoint);
  encoder.colorTab = quantizer.getColormap();
  const mappedAt = performance.now();
  timings.paletteMs += mappedAt - paletteStart;
  // 每帧独立缓存颜色索引，避免重复查找相近颜色。最高质量保留完整 RGB 精度。
  const indices = new Uint8Array(width * height);
  const cache = new Int16Array(1 << 18).fill(-1);
  for (let i = 0; i < indices.length; i++) {
    if ((i & 8191) === 0) await checkpoint();
    const r = rgba[4 * i];
    const g = rgba[4 * i + 1];
    const b = rgba[4 * i + 2];
    const key = ((r >> 2) << 12) | ((g >> 2) << 6) | (b >> 2);
    if (quality === 1 || cache[key] < 0) cache[key] = quantizer.lookupRGB(r, g, b);
    indices[i] = cache[key];
  }
  const indexedAt = performance.now();
  timings.mappingMs += indexedAt - mappedAt;
  if (encoder.firstFrame) {
    encoder.writeLSD();
    encoder.writePalette();
    encoder.writeNetscapeExt();
  }
  encoder.writeGraphicCtrlExt();
  encoder.writeImageDesc();
  if (!encoder.firstFrame) encoder.writePalette();
  const stream = encoder.stream();
  const start = stream.pages.length - 1;
  const offset = stream.cursor;
  await new LZWEncoder(width, height, indices, 8).encode(stream, checkpoint);
  encoder.firstFrame = false;
  timings.compressionMs += performance.now() - indexedAt;
  // 保留输出页的只读视图，不复制图像数据，也不缓存本帧的延迟。
  const blocks = stream.pages.slice(start).map((page, i) =>
    page.subarray(i === 0 ? offset : 0, start + i === stream.pages.length - 1 ? stream.cursor : page.length),
  );
  return { palette: encoder.colorTab, blocks };
}
