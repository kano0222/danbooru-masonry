import { downloads } from '../core/downloads';
import {
  UGOIRA_CONVERT_FORMATS,
  parseUgoiraConvertSettings,
  type UgoiraConvertFormat,
  type UgoiraConvertSettings,
} from '../core/ugoira';
import { saveUgoiraConvertSettings, type AppState } from '../core/state';
import { byId } from '../utils/dom';
import { localizeText, t, textMarkup } from './i18n';

const FORMAT_HELP: Record<UgoiraConvertFormat, string> = {
  zip: 'Ugoira 原始压缩包',
  webm: '站点视频（推荐）',
  gif: '本地转换为 GIF',
  mp4: '本地转换为 MP4',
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
      `<label><input type="radio" name="dmh-ugoira-format" value="${format}"${settings.format === format ? ' checked' : ''}>
        <span>${format === 'webm' ? 'WebM' : format.toUpperCase()}</span></label>`,
  ).join('');
  return `<section class="dmh-setting-section">
      <div class="dmh-setting-row">
        <span class="dmh-setting-copy">
          <span class="dmh-setting-label" id="dmh-ugoira-label">${textMarkup('动图格式')}</span>
          <span class="dmh-setting-help" id="dmh-ugoira-help" aria-live="polite" data-i18n="${FORMAT_HELP[settings.format]}">${t(FORMAT_HELP[settings.format])}</span>
        </span>
        <div class="dmh-download-choices" id="dmh-ugoira-format" role="radiogroup" aria-labelledby="dmh-ugoira-label" aria-describedby="dmh-ugoira-help">${formatOptions}</div>
      </div>
    </section>
    ${numberRow(settings, 'dmh-ugoira-mp4-bitrate', 'mp4Bitrate', 'MP4 码率（Mbps）', '取值 1-99，默认 20', 1, 99)}
    ${numberRow(settings, 'dmh-ugoira-gif-quality', 'gifQuality', 'GIF 质量', '数值越低颜色越好，但处理速度显著减慢（1-20）', 1, 20)}
`;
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
  byId('dmh-ugoira-format')?.addEventListener('change', event => {
    const format = (event.target as HTMLInputElement).value;
    apply(parseUgoiraConvertSettings({ ...state.ugoiraConvert, format }));
    const help = byId('dmh-ugoira-help');
    if (help) localizeText(help, FORMAT_HELP[state.ugoiraConvert.format]);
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
