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
