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
  zip: 'ZIP（原始文件）',
  webm: 'WebM（站点视频，推荐）',
  gif: 'GIF',
  mp4: 'MP4',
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
  const visible = settings.format === (key === 'mp4Bitrate' ? 'mp4' : 'gif');
  return `<section class="dmh-setting-section"${visible ? '' : ' hidden'}>
    <label class="dmh-setting-row" for="${id}">
      <span class="dmh-setting-copy"><span class="dmh-setting-label" data-i18n="${label}">${t(label)}</span><span class="dmh-setting-help" data-i18n="${help}">${t(help)}</span></span>
      <input class="dmh-setting-number" id="${id}" type="number" inputmode="numeric" min="${min}" max="${max}" step="1" value="${settings[key]}">
    </label>
  </section>`;
}

export function renderUgoiraSettings(settings: UgoiraConvertSettings): string {
  const formatOptions = UGOIRA_CONVERT_FORMATS.map(
    (format) =>
      `<option value="${format}" data-i18n="${FORMAT_LABELS[format]}"${settings.format === format ? ' selected' : ''}>${t(FORMAT_LABELS[format])}</option>`,
  ).join('');
  return `<section class="dmh-setting-section">
      <label class="dmh-setting-row" for="dmh-ugoira-format">
        <span class="dmh-setting-copy"><span class="dmh-setting-label" data-i18n="动图格式">${t('动图格式')}</span><span class="dmh-setting-help" data-i18n="仅适用于 Ugoira 动图">${t('仅适用于 Ugoira 动图')}</span></span>
        <select class="dmh-setting-select" id="dmh-ugoira-format">${formatOptions}</select>
      </label>
    </section>
    ${numberRow(settings, 'dmh-ugoira-mp4-bitrate', 'mp4Bitrate', 'MP4 码率（Mbps）', '取值 1-99，默认 20', 1, 99)}
    ${numberRow(settings, 'dmh-ugoira-gif-quality', 'gifQuality', 'GIF 质量', '数值越低颜色越好，但处理速度显著减慢（1-20）', 1, 20)}
    <section class="dmh-setting-section"><p class="dmh-setting-help" data-i18n="ZIP 和 WebM 直接从站点下载。MP4 和 GIF 由浏览器在本地转换。">${t('ZIP 和 WebM 直接从站点下载。MP4 和 GIF 由浏览器在本地转换。')}</p></section>`;
}

export function bindUgoiraConvertSettings(state: AppState): void {
  const apply = (next: UgoiraConvertSettings) => {
    state.ugoiraConvert = next;
    for (const { id, key } of NUMBER_INPUTS) {
      const row = byId(id)?.closest<HTMLElement>('.dmh-setting-section');
      if (row) row.hidden = next.format !== (key === 'mp4Bitrate' ? 'mp4' : 'gif');
    }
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
