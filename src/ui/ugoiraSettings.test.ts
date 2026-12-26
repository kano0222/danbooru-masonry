import { describe, expect, it } from 'vitest';
import { DEFAULT_UGOIRA_CONVERT_SETTINGS } from '../core/ugoira';
import { renderUgoiraSettings } from './ugoiraSettings';

describe('ugoira settings', () => {
  it('only shows quality controls for local conversion', () => {
    for (const format of ['zip', 'webm', 'gif', 'mp4'] as const) {
      const html = renderUgoiraSettings({ ...DEFAULT_UGOIRA_CONVERT_SETTINGS, format });
      expect(html).toContain(`value="${format}" checked`);
      expect(html.match(/section class="dmh-setting-section" hidden/g)).toHaveLength(
        format === 'zip' || format === 'webm' ? 2 : 1,
      );
    }
  });

  it('offers ZIP, WebM, GIF and MP4 with the remaining quality options', () => {
    const html = renderUgoiraSettings(DEFAULT_UGOIRA_CONVERT_SETTINGS);

    expect(html.match(/type="radio"/g)).toHaveLength(4);
    for (const value of ['zip', 'webm', 'gif', 'mp4']) expect(html).toContain(`name="dmh-ugoira-format" value="${value}"`);
    for (const value of ['webp', 'png']) expect(html).not.toContain(`name="dmh-ugoira-format" value="${value}"`);
    expect(html).toContain('id="dmh-ugoira-mp4-bitrate"');
    expect(html).toContain('id="dmh-ugoira-gif-quality"');
    for (const id of [
      'dmh-ugoira-webm-bitrate',
      'dmh-ugoira-webp-quality',
      'dmh-ugoira-webp-method',
      'dmh-ugoira-webp-lossless',
      'dmh-ugoira-png-color',
    ]) expect(html).not.toContain(id);
  });
});
