import { ArrayBufferTarget, Muxer } from 'mp4-muxer';
import { describe, expect, it } from 'vitest';
import { DEFAULT_UGOIRA_CONVERT_SETTINGS } from './ugoira';
import { convertUgoiraFrames, isVideoEncodingSupported, repairMp4FrameDurations } from './ugoiraConvert';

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

function sttsDurations(buffer: ArrayBuffer): number[] {
  const bytes = new Uint8Array(buffer);
  const view = new DataView(buffer);
  let at = -1;
  for (let index = 0; index + 4 <= bytes.length; index += 1) {
    if (bytes[index] === 0x73 && bytes[index + 1] === 0x74 && bytes[index + 2] === 0x74 && bytes[index + 3] === 0x73) {
      at = index;
      break;
    }
  }
  if (at < 0) return [];
  const count = view.getUint32(at + 8);
  const result: number[] = [];
  for (let index = 0; index < count; index += 1) {
    const sampleCount = view.getUint32(at + 12 + index * 8);
    const sampleDelta = view.getUint32(at + 16 + index * 8);
    for (let sample = 0; sample < sampleCount; sample += 1) result.push(sampleDelta);
  }
  return result;
}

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

  it.each(['webp', 'png', 'webm', 'bogus'])('rejects removed or unknown formats: %s', async (format) => {
    await expect(
      convertUgoiraFrames([], [100], {
        ...DEFAULT_UGOIRA_CONVERT_SETTINGS,
        format: format as never,
      }),
    ).rejects.toThrow('不支持的动图格式');
  });
});

describe('mp4 frame durations', () => {
  it('documents the mp4-muxer last-sample bug and repairs it', () => {
    const durations = [80000, 160000, 500000];
    const original = makeMp4(durations);
    expect(sttsDurations(original)).toEqual([4608, 9216, 9216]);

    const repaired = repairMp4FrameDurations(original, durations);
    expect(sttsDurations(repaired)).toEqual([4608, 9216, 28800]);
    expect(sttsDurations(repaired).reduce((sum, value) => sum + value, 0)).toBe(42624);
  });

  it('leaves uniform frame durations unchanged', () => {
    const durations = [100000, 100000, 100000];
    const original = makeMp4(durations);
    expect(sttsDurations(repairMp4FrameDurations(original, durations))).toEqual(
      sttsDurations(original),
    );
  });
});
