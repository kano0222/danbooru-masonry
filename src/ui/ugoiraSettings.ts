import { downloads } from '../core/downloads';
import {
  UGOIRA_CONVERT_FORMATS,
  parseUgoiraConvertSettings,
  type UgoiraConvertFormat,
  type UgoiraConvertSettings,
} from '../core/ugoira';
import { saveUgoiraConvertSettings, type AppState } from '../core/state';
import { byId } from '../utils/dom';
import { t } from './i18n';

const FORMAT_LABELS: Record<UgoiraConvertFormat, string> = {
  zip: 'Zip（不转换）',
  gif: 'Gif',
  mp4: 'Mp4',
};

type NumericUgoiraSetting = 'mp4Bitrate' | 'gifQuality';

const NUMBER_INPUTS: Array<{ id: string; key: NumericUgoiraSetting; min: number; max: number }> = [
  { id: 'dmh-ugoira-mp4-bitrate', key: 'mp4Bitrate', min: 1, max: 99 },
  { id: 'dmh-ugoira-gif-quality', key: 'gifQuality', min: 1, max: 20 },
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
    ${numberRow(settings, 'dmh-ugoira-gif-quality', 'gifQuality', 'Gif 质量', '数值越低颜色越好，但处理速度显著减慢（1-20）', 1, 20)}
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
}
