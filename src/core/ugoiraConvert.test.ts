import { describe, expect, it } from 'vitest';
import { DEFAULT_UGOIRA_CONVERT_SETTINGS } from './ugoira';
import { convertUgoiraFrames, isVideoEncodingSupported } from './ugoiraConvert';

describe('ugoira format adapter selection', () => {
  it('rejects zip when a conversion format is required', async () => {
    await expect(convertUgoiraFrames([], [], DEFAULT_UGOIRA_CONVERT_SETTINGS)).rejects.toThrow(
      '未选择动图转换格式',
    );
  });

  it('reports when WebCodecs is unavailable for video formats', async () => {
    expect(isVideoEncodingSupported()).toBe(false);
    for (const format of ['webm', 'mp4'] as const) {
      await expect(
        convertUgoiraFrames([], [100], { ...DEFAULT_UGOIRA_CONVERT_SETTINGS, format }),
      ).rejects.toThrow('WebCodecs');
    }
  });

  it('rejects unknown formats', async () => {
    await expect(
      convertUgoiraFrames([], [100], {
        ...DEFAULT_UGOIRA_CONVERT_SETTINGS,
        format: 'bogus' as never,
      }),
    ).rejects.toThrow('不支持的动图格式');
  });
});
