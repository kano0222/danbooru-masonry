import { ArrayBufferTarget, Muxer } from 'mp4-muxer';
import { describe, expect, it, vi } from 'vitest';
import { DEFAULT_UGOIRA_CONVERT_SETTINGS } from './ugoira';
import { convertUgoiraFrames, isVideoEncodingSupported, mp4, repairMp4FrameDurations } from './ugoiraConvert';

const MP4_TIMESCALE = 57600;

function makeMp4(durationsUs: number[]): ArrayBuffer {
  const target = new ArrayBufferTarget();
  const muxer = new Muxer({
    target,
    video: { codec: 'avc', width: 16, height: 16 },
    fastStart: 'in-memory',
  });
  const meta = {
    decoderConfig: {
      codec: 'avc1.420034',
      codedWidth: 16,
      codedHeight: 16,
      colorSpace: {},
      description: new Uint8Array([1, 66, 0, 52, 255, 225, 0, 8, 0, 0, 0, 0, 1, 0, 0, 0]),
    },
  };
  let timestamp = 0;
  for (const duration of durationsUs) {
    muxer.addVideoChunkRaw(
      new Uint8Array([1, 2, 3, 4]),
      timestamp === 0 ? 'key' : 'delta',
      timestamp,
      duration,
      timestamp === 0 ? (meta as never) : undefined,
    );
    timestamp += duration;
  }
  muxer.finalize();
  return target.buffer;
}

interface TestBox {
  type: string;
  start: number;
  contentStart: number;
  end: number;
}

function readBoxes(buffer: ArrayBuffer, start: number, end: number): TestBox[] {
  const view = new DataView(buffer);
  const boxes: TestBox[] = [];
  let offset = start;
  while (offset + 8 <= end) {
    let size = view.getUint32(offset);
    let headerSize = 8;
    if (size === 1) {
      size = Number(view.getBigUint64(offset + 8));
      headerSize = 16;
    } else if (size === 0) {
      size = end - offset;
    }
    if (size < headerSize || offset + size > end) break;
    const type = String.fromCharCode(
      new Uint8Array(buffer, offset + 4, 4)[0],
      new Uint8Array(buffer, offset + 4, 4)[1],
      new Uint8Array(buffer, offset + 4, 4)[2],
      new Uint8Array(buffer, offset + 4, 4)[3],
    );
    boxes.push({ type, start: offset, contentStart: offset + headerSize, end: offset + size });
    offset += size;
  }
  return boxes;
}

const CONTAINERS = new Set(['moov', 'trak', 'mdia', 'minf', 'stbl']);

function findBoxes(buffer: ArrayBuffer, type: string): TestBox[] {
  const result: TestBox[] = [];
  const visit = (start: number, end: number) => {
    for (const box of readBoxes(buffer, start, end)) {
      if (box.type === type) result.push(box);
      if (CONTAINERS.has(box.type)) visit(box.contentStart, box.end);
    }
  };
  visit(0, buffer.byteLength);
  return result;
}

function findBoxPath(buffer: ArrayBuffer, types: string[]): TestBox[] {
  const path: TestBox[] = [];
  let start = 0;
  let end = buffer.byteLength;
  for (const type of types) {
    const box = readBoxes(buffer, start, end).find((candidate) => candidate.type === type);
    if (!box) throw new Error(`missing box ${type}`);
    path.push(box);
    start = box.contentStart;
    end = box.end;
  }
  return path;
}

function upgradeStcoToCo64(buffer: ArrayBuffer): ArrayBuffer {
  const path = findBoxPath(buffer, ['moov', 'trak', 'mdia', 'minf', 'stbl', 'stco']);
  const box = path[5];
  const view = new DataView(buffer);
  const count = view.getUint32(box.contentStart + 4);
  const boxSize = 16 + count * 8;
  const delta = boxSize - (box.end - box.start);
  const boxBytes = new Uint8Array(boxSize);
  const boxView = new DataView(boxBytes.buffer);
  boxView.setUint32(0, boxSize);
  boxBytes.set([0x63, 0x6f, 0x36, 0x34], 4);
  boxView.setUint32(8, 0);
  boxView.setUint32(12, count);
  for (let index = 0; index < count; index += 1) {
    boxView.setBigUint64(16 + index * 8, BigInt(view.getUint32(box.contentStart + 8 + index * 4) + delta));
  }
  const out = new Uint8Array(buffer.byteLength + delta);
  out.set(new Uint8Array(buffer, 0, box.start), 0);
  out.set(boxBytes, box.start);
  out.set(new Uint8Array(buffer, box.end), box.end + delta);
  const outView = new DataView(out.buffer);
  for (const ancestor of path.slice(0, -1)) {
    outView.setUint32(ancestor.start, view.getUint32(ancestor.start) + delta);
  }
  return out.buffer;
}

function sttsDurations(buffer: ArrayBuffer): number[] {
  const box = findBoxes(buffer, 'stts')[0];
  if (!box) return [];
  const view = new DataView(buffer);
  const count = view.getUint32(box.contentStart + 4);
  const result: number[] = [];
  for (let index = 0; index < count; index += 1) {
    const sampleCount = view.getUint32(box.contentStart + 8 + index * 8);
    const sampleDelta = view.getUint32(box.contentStart + 12 + index * 8);
    for (let sample = 0; sample < sampleCount; sample += 1) result.push(sampleDelta);
  }
  return result;
}

function stcoOffsets(buffer: ArrayBuffer): number[] {
  const box = findBoxes(buffer, 'stco')[0];
  if (!box) return [];
  const view = new DataView(buffer);
  const count = view.getUint32(box.contentStart + 4);
  return Array.from({ length: count }, (_, index) =>
    view.getUint32(box.contentStart + 8 + index * 4),
  );
}

function co64Offsets(buffer: ArrayBuffer): number[] {
  const box = findBoxes(buffer, 'co64')[0];
  if (!box) return [];
  const view = new DataView(buffer);
  const count = view.getUint32(box.contentStart + 4);
  return Array.from({ length: count }, (_, index) =>
    Number(view.getBigUint64(box.contentStart + 8 + index * 8)),
  );
}

function mdatContentStart(buffer: ArrayBuffer): number {
  return findBoxes(buffer, 'mdat')[0]?.contentStart ?? -1;
}

function expectedFrameUnits(durationsUs: number[]): number[] {
  const result: number[] = [];
  let boundary = 0;
  let previous = 0;
  for (const duration of durationsUs) {
    boundary += duration;
    const next = Math.round((boundary * MP4_TIMESCALE) / 1e6);
    result.push(next - previous);
    previous = next;
  }
  return result;
}

function expectValidTopLevelBoxes(buffer: ArrayBuffer): void {
  let offset = 0;
  while (offset < buffer.byteLength) {
    expect(offset + 8).toBeLessThanOrEqual(buffer.byteLength);
    const size = new DataView(buffer).getUint32(offset);
    expect(size).toBeGreaterThanOrEqual(8);
    offset += size;
  }
  expect(offset).toBe(buffer.byteLength);
}

describe('GIF on pages without blob workers', () => {
  it('reuses encoded bytes for repeated images without changing per-frame delays', async () => {
    const bitmap = vi.fn(async () => ({ width: 1, height: 1, close: vi.fn() }));
    const context = {
      clearRect: vi.fn(),
      drawImage: vi.fn(),
      getImageData: () => ({ data: new Uint8ClampedArray([30, 65, 255, 255]) }),
    };
    vi.stubGlobal('createImageBitmap', bitmap);
    vi.stubGlobal('document', { createElement: () => ({ getContext: () => context }) });
    try {
      const frame = new Blob(['a']);
      const settings = { ...DEFAULT_UGOIRA_CONVERT_SETTINGS, format: 'gif' as const };
      const delays = [125, 80, 500];
      const cached = await convertUgoiraFrames([frame, frame, frame], delays, settings);
      expect(bitmap).toHaveBeenCalledTimes(1);
      const baseline = await convertUgoiraFrames(delays.map(() => new Blob(['a'])), delays, settings);
      expect(await cached.arrayBuffer()).toEqual(await baseline.arrayBuffer());
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('encodes and releases bitmaps without creating a Worker or leaking globals', async () => {
    const worker = vi.fn(() => { throw new Error('blocked by CSP'); });
    vi.stubGlobal('Worker', worker);
    const context = {
      clearRect: vi.fn(),
      drawImage: vi.fn(),
      getImageData: () => ({ data: new Uint8ClampedArray([0, 64, 255, 255]) }),
    };
    vi.stubGlobal('document', { createElement: () => ({ getContext: () => context }) });
    const frames = [0, 1].map(() => ({ width: 1, height: 1, close: vi.fn() }));
    try {
      const result = await convertUgoiraFrames(frames as unknown as ImageBitmap[], [80, 125], {
        ...DEFAULT_UGOIRA_CONVERT_SETTINGS,
        format: 'gif',
      });
      expect(result.type).toBe('image/gif');
      expect(await result.slice(0, 6).text()).toBe('GIF89a');
      expect(await result.slice(-1).text()).toBe(';');
      expect(worker).not.toHaveBeenCalled();
      for (const frame of frames) expect(frame.close).toHaveBeenCalledOnce();
      for (const key of ['remaining', 'curPixel', 'n_bits']) expect(globalThis).not.toHaveProperty(key);
    } finally {
      vi.unstubAllGlobals();
    }
  });
});

describe('ugoira format adapter selection', () => {
  it('rejects zip when a conversion format is required', async () => {
    await expect(convertUgoiraFrames([], [], DEFAULT_UGOIRA_CONVERT_SETTINGS)).rejects.toThrow(
      '未选择动图转换格式',
    );
  });

  it('reports when WebCodecs is unavailable for video formats', async () => {
    expect(isVideoEncodingSupported()).toBe(false);
    await expect(
      convertUgoiraFrames([], [100], { ...DEFAULT_UGOIRA_CONVERT_SETTINGS, format: 'mp4' }),
    ).rejects.toThrow('WebCodecs');
  });

  it.each(['webp', 'png', 'bogus'])('rejects removed or unknown formats: %s', async (format) => {
    await expect(
      convertUgoiraFrames([], [100], {
        ...DEFAULT_UGOIRA_CONVERT_SETTINGS,
        format: format as never,
      }),
    ).rejects.toThrow('不支持的动图格式');
  });
});

describe('MP4 frame lifetime', () => {
  it.each(['missing event', 'stalled queue', 'stalled flush'])('handles %s without leaking timers or frames', async mode => {
    vi.useFakeTimers({ toFake: ['performance', 'setTimeout', 'clearTimeout'] });
    const frames = Array.from({ length: 5 }, () => ({ width: 320, height: 240, close: vi.fn() }));
    const close = vi.fn();
    let encoded = 0;
    class Encoder {
      encodeQueueSize = 0;
      configure() {}
      encode() {
        encoded++;
        if (mode !== 'stalled flush') this.encodeQueueSize++;
        if (mode === 'missing event') setTimeout(() => this.encodeQueueSize--, 5);
      }
      flush() {
        if (mode === 'missing event') return Promise.reject(new Error('reached flush'));
        return new Promise(() => {});
      }
      close = close;
    }
    vi.stubGlobal('VideoFrame', class { close() {} });
    vi.stubGlobal('VideoEncoder', Encoder);
    try {
      const progress = vi.fn();
      const task = mp4(frames as unknown as ImageBitmap[], frames.map(() => 80), 10, undefined, progress);
      const check = expect(task).rejects.toThrow(mode === 'missing event' ? 'reached flush' : '无进展');
      await vi.advanceTimersByTimeAsync(30100);
      await check;
      expect(encoded).toBe(mode === 'stalled queue' ? 3 : 5);
      expect(progress).toHaveBeenCalledTimes(encoded);
      expect(progress).toHaveBeenLastCalledWith(encoded * 20, encoded, 5);
      expect(close).toHaveBeenCalledOnce();
      expect(vi.getTimerCount()).toBe(0);
      for (const frame of frames) expect(frame.close).toHaveBeenCalledOnce();
    } finally {
      vi.useRealTimers();
      vi.unstubAllGlobals();
    }
  });

  it.each(['abort', 'error'])('releases submitted and pending frames on %s while the queue is full', async mode => {
    const frames = Array.from({ length: 8 }, () => ({ width: 320, height: 240, close: vi.fn() }));
    const controller = new AbortController();
    const closeFrame = vi.fn();
    const closeEncoder = vi.fn();
    let fail!: (error: DOMException) => void;
    class Encoder {
      encodeQueueSize = 0;
      state = 'unconfigured';
      constructor(options: VideoEncoderInit) { fail = options.error; }
      configure() { this.state = 'configured'; }
      encode() { this.encodeQueueSize++; }
      close() { this.state = 'closed'; closeEncoder(); }
    }
    vi.stubGlobal('VideoEncoder', Encoder);
    vi.stubGlobal('VideoFrame', class { close = closeFrame; });
    try {
      const task = mp4(frames as unknown as ImageBitmap[], frames.map(() => 80), 10, controller.signal);
      expect(closeFrame).toHaveBeenCalledTimes(3);
      expect(frames[3].close).not.toHaveBeenCalled();
      if (mode === 'abort') controller.abort();
      else fail(new DOMException('encoder failed', 'EncodingError'));
      await expect(task).rejects.toMatchObject({ name: mode === 'abort' ? 'AbortError' : 'EncodingError' });
      for (const frame of frames) expect(frame.close).toHaveBeenCalledOnce();
      expect(closeEncoder).toHaveBeenCalledOnce();
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('closes a bitmap if canceled during decode and never decodes the next frame', async () => {
    const controller = new AbortController();
    const close = vi.fn();
    const decode = vi.fn(async () => {
      controller.abort();
      return { width: 320, height: 240, close };
    });
    const closeEncoder = vi.fn();
    vi.stubGlobal('createImageBitmap', decode);
    vi.stubGlobal('VideoFrame', class {});
    vi.stubGlobal('VideoEncoder', class {
      state = 'unconfigured';
      close() { this.state = 'closed'; closeEncoder(); }
    });
    try {
      await expect(mp4([new Blob(), new Blob()], [100, 100], 10, controller.signal))
        .rejects.toMatchObject({ name: 'AbortError' });
      expect(decode).toHaveBeenCalledOnce();
      expect(close).toHaveBeenCalledOnce();
      expect(closeEncoder).toHaveBeenCalledOnce();
    } finally {
      vi.unstubAllGlobals();
    }
  });
});

describe('mp4 frame durations', () => {
  it('repairs the mp4-muxer last-sample bug and keeps stco pointing at the mdat payload', () => {
    const durations = [80000, 160000, 500000];
    const original = makeMp4(durations);
    expect(sttsDurations(original)).toEqual([4608, 9216, 9216]);
    expect(stcoOffsets(original)).toEqual([mdatContentStart(original)]);

    const repaired = repairMp4FrameDurations(original, durations);

    expect(sttsDurations(repaired)).toEqual([4608, 9216, 28800]);
    expect(sttsDurations(repaired)).toEqual(expectedFrameUnits(durations));
    expect(stcoOffsets(repaired)).toEqual([mdatContentStart(repaired)]);
    expect(stcoOffsets(repaired)).toEqual([stcoOffsets(original)[0] + 8]);
    expect(repaired.byteLength).toBe(original.byteLength + 8);
    expectValidTopLevelBoxes(repaired);
  });

  it('updates every stco entry when the table grows and the file has multiple chunks', () => {
    const durations = [...Array(3)].flatMap(() => [80000, 160000, 500000]);
    const original = makeMp4(durations);
    const before = stcoOffsets(original);
    expect(before.length).toBeGreaterThan(1);
    expect(before[0]).toBe(mdatContentStart(original));
    expect(sttsDurations(original)).not.toEqual(expectedFrameUnits(durations));

    const repaired = repairMp4FrameDurations(original, durations);

    expect(sttsDurations(repaired)).toEqual(expectedFrameUnits(durations));
    const after = stcoOffsets(repaired);
    expect(after).toHaveLength(before.length);
    expect(after).toEqual(before.map((offset) => offset + 8));
    expect(after[0]).toBe(mdatContentStart(repaired));
    expect(after.at(-1)).toBeLessThan(repaired.byteLength);
    expectValidTopLevelBoxes(repaired);
  });

  it('updates co64 chunk offsets when the file uses 64-bit offsets', () => {
    const durations = [80000, 160000, 500000];
    const co64 = upgradeStcoToCo64(makeMp4(durations));
    expect(findBoxes(co64, 'stco')).toHaveLength(0);
    expect(findBoxes(co64, 'co64')).toHaveLength(1);
    const before = co64Offsets(co64);

    const repaired = repairMp4FrameDurations(co64, durations);

    expect(sttsDurations(repaired)).toEqual(expectedFrameUnits(durations));
    expect(co64Offsets(repaired)).toEqual(before.map((offset) => offset + 8));
    expect(co64Offsets(repaired)).toEqual([mdatContentStart(repaired)]);
    expectValidTopLevelBoxes(repaired);
  });

  it('handles a shrinking time-to-sample table without leaving offsets stale', () => {
    // 用 80/160/500ms 的不规则表作为待修文件，再以 100/100/100ms 的目标表验证缩表路径。
    const original = makeMp4([80000, 160000, 500000]);
    const before = stcoOffsets(original);
    const repaired = repairMp4FrameDurations(original, [100000, 100000, 100000]);

    expect(sttsDurations(repaired)).toEqual([5760, 5760, 5760]);
    expect(repaired.byteLength).toBe(original.byteLength - 8);
    expect(stcoOffsets(repaired)).toEqual(before.map((offset) => offset - 8));
    expect(stcoOffsets(repaired)).toEqual([mdatContentStart(repaired)]);
    expectValidTopLevelBoxes(repaired);
  });

  it('returns the original buffer when the time table is already correct', () => {
    const uniform = makeMp4([100000, 100000, 100000]);
    expect(repairMp4FrameDurations(uniform, [100000, 100000, 100000])).toBe(uniform);

    // 33ms 等间隔帧经边界取整后与 mp4-muxer 原表一致，不应误改导致累计误差或缩表。
    const rounded = makeMp4(Array(50).fill(33000));
    expect(sttsDurations(rounded)).toEqual(expectedFrameUnits(Array(50).fill(33000)));
    expect(repairMp4FrameDurations(rounded, Array(50).fill(33000))).toBe(rounded);
  });
});
