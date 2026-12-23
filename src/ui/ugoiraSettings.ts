import { downloads } from '../core/downloads';
import {
  UGOIRA_CONVERT_FORMATS,
  parseUgoiraConvertSettings,
  type UgoiraConvertFormat,
  type UgoiraConvertSettings,
} from '../core/ugoira';
import { saveUgoiraConvertSettings, type AppState } from '../core/state';
import { byId } from '../utils/dom';
import { attributeMarkup, t } from './i18n';

const FORMAT_LABELS: Record<UgoiraConvertFormat, string> = {
  zip: 'Zip（不转换）',
  gif: 'Gif',
  webp: 'Webp',
  png: 'Png（APNG）',
  webm: 'Webm',
  mp4: 'Mp4',
};

type NumericUgoiraSetting =
  'mp4Bitrate' | 'webmBitrate' | 'gifQuality' | 'pngColor' | 'webpQuality' | 'webpMethod';

const NUMBER_INPUTS: Array<{ id: string; key: NumericUgoiraSetting; min: number; max: number }> = [
  { id: 'dmh-ugoira-mp4-bitrate', key: 'mp4Bitrate', min: 1, max: 99 },
  { id: 'dmh-ugoira-webm-bitrate', key: 'webmBitrate', min: 1, max: 120 },
  { id: 'dmh-ugoira-gif-quality', key: 'gifQuality', min: 1, max: 20 },
  { id: 'dmh-ugoira-webp-quality', key: 'webpQuality', min: 0, max: 100 },
  { id: 'dmh-ugoira-webp-method', key: 'webpMethod', min: 0, max: 6 },
  { id: 'dmh-ugoira-png-color', key: 'pngColor', min: 0, max: 256 },
];

function numberRow(
  settings: UgoiraConvertSettings,
  id: string,
  key: NumericUgoiraSetting,
  label: string,
  help: string,
  min: number,
  max: number,
): string {
  return `<section class="dmh-setting-section">
    <label class="dmh-setting-row" for="${id}">
      <span class="dmh-setting-copy"><span class="dmh-setting-label" data-i18n="${label}">${t(label)}</span><span class="dmh-setting-help" data-i18n="${help}">${t(help)}</span></span>
      <input class="dmh-setting-number" id="${id}" type="number" inputmode="numeric" min="${min}" max="${max}" step="1" value="${settings[key]}">
    </label>
  </section>`;
}

export function renderUgoiraSettings(settings: UgoiraConvertSettings): string {
  const formatOptions = UGOIRA_CONVERT_FORMATS.map(
    (format) =>
      `<option value="${format}"${settings.format === format ? ' selected' : ''}>${t(FORMAT_LABELS[format])}</option>`,
  ).join('');
  return `<section class="dmh-setting-section">
      <label class="dmh-setting-row" for="dmh-ugoira-format">
        <span class="dmh-setting-copy"><span class="dmh-setting-label" data-i18n="动图格式">${t('动图格式')}</span><span class="dmh-setting-help" data-i18n="将动图（ugoira）转换为所选格式">${t('将动图（ugoira）转换为所选格式')}</span></span>
        <select class="dmh-setting-select" id="dmh-ugoira-format">${formatOptions}</select>
      </label>
    </section>
    ${numberRow(settings, 'dmh-ugoira-mp4-bitrate', 'mp4Bitrate', 'Mp4 码率（Mbps）', '取值 1-99，默认 20', 1, 99)}
    ${numberRow(settings, 'dmh-ugoira-webm-bitrate', 'webmBitrate', 'Webm 码率（Mbps）', '取值 1-120，默认 20', 1, 120)}
    ${numberRow(settings, 'dmh-ugoira-gif-quality', 'gifQuality', 'Gif 质量', '数值越低颜色越好，但处理速度显著减慢（1-20）', 1, 20)}
    ${numberRow(settings, 'dmh-ugoira-webp-quality', 'webpQuality', 'Webp 图片质量', '有损：0 最小，100 最大；无损：0 最快，100 最慢但效果最好', 0, 100)}
    ${numberRow(settings, 'dmh-ugoira-webp-method', 'webpMethod', 'Webp 压缩方法', '0=快，6=慢但效果更好', 0, 6)}
    <section class="dmh-setting-section">
      <div class="dmh-setting-row">
        <span class="dmh-setting-copy"><span class="dmh-setting-label" data-i18n="Webp 无损转换">${t('Webp 无损转换')}</span><span class="dmh-setting-help" data-i18n="启用后 Webp 压缩方法改为无损模式">${t('启用后 Webp 压缩方法改为无损模式')}</span></span>
        <label class="dmh-setting-switch" ${attributeMarkup('aria-label', 'Webp 无损转换')}>
          <input id="dmh-ugoira-webp-lossless" type="checkbox" ${settings.losslessWebp ? 'checked' : ''}>
          <span class="dmh-setting-switch-track" aria-hidden="true"></span>
        </label>
      </div>
    </section>
    ${numberRow(settings, 'dmh-ugoira-png-color', 'pngColor', 'Png 颜色数量', '0：所有颜色（无损 PNG）', 0, 256)}
    <section class="dmh-setting-section"><p class="dmh-setting-help" data-i18n="仅对 Danbooru 的 ugoira（ZIP 动图）生效，转换在浏览器本地完成。">${t('仅对 Danbooru 的 ugoira（ZIP 动图）生效，转换在浏览器本地完成。')}</p></section>`;
}

export function bindUgoiraConvertSettings(state: AppState): void {
  const apply = (next: UgoiraConvertSettings) => {
    state.ugoiraConvert = next;
    saveUgoiraConvertSettings(next);
    downloads.ugoiraSettings = next;
  };
  const format = byId<HTMLSelectElement>('dmh-ugoira-format');
  format?.addEventListener('change', () => {
    apply(parseUgoiraConvertSettings({ ...state.ugoiraConvert, format: format.value }));
  });
  for (const { id, key } of NUMBER_INPUTS) {
    const input = byId<HTMLInputElement>(id);
    input?.addEventListener('change', () => {
      const next = parseUgoiraConvertSettings({
        ...state.ugoiraConvert,
        [key]: Number(input.value),
      });
      apply(next);
      input.value = String(next[key]);
    });
  }
  const lossless = byId<HTMLInputElement>('dmh-ugoira-webp-lossless');
  lossless?.addEventListener('change', () => {
    apply({ ...state.ugoiraConvert, losslessWebp: lossless.checked });
  });
}
