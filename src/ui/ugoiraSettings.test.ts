import { describe, expect, it } from 'vitest';
import { DEFAULT_UGOIRA_CONVERT_SETTINGS } from '../core/ugoira';
import { renderUgoiraSettings } from './ugoiraSettings';

describe('ugoira settings', () => {
  it('only offers ZIP, GIF and MP4 with the remaining quality options', () => {
    const html = renderUgoiraSettings(DEFAULT_UGOIRA_CONVERT_SETTINGS);

    expect(html.match(/<option /g)).toHaveLength(3);
    for (const value of ['zip', 'gif', 'mp4']) expect(html).toContain(`<option value="${value}"`);
    for (const value of ['webp', 'png', 'webm']) expect(html).not.toContain(`<option value="${value}"`);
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
