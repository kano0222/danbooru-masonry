import { afterEach, describe, expect, it, vi } from 'vitest';
import { DanbooruAdapter } from '../adapters/danbooru';
import { createState } from '../core/state';
import { installLaunchButton, renderBlacklistRuleRows, renderShell } from './shell';

afterEach(() => vi.unstubAllGlobals());

function renderWithUser(
  dataset: Record<string, string>,
  settings = new Map<string, unknown>(),
): string {
  const body = { dataset, innerHTML: '' };
  vi.stubGlobal('location', { search: '' });
  vi.stubGlobal('GM_getValue', (key: string, fallback: unknown) =>
    settings.has(key) ? settings.get(key) : fallback,
  );
  vi.stubGlobal('document', { body, title: '' });
  renderShell(createState(new DanbooruAdapter()));
  return body.innerHTML;
}

describe('launch button', () => {
  it('prepends one entry before host controls and reuses its styles on retry', () => {
    const nodes = new Map<string, unknown>();
    const mount = vi.fn((node: { id: string }) => nodes.set(node.id, node));
    vi.stubGlobal('document', {
      getElementById: (id: string) => nodes.get(id),
      createElement: () => ({ addEventListener: vi.fn(), dataset: {} }),
      head: { appendChild: mount },
      body: { prepend: mount },
    });
    const start = vi.fn();
    installLaunchButton(start);
    const button = nodes.get('dmh-launch') as HTMLButtonElement;
    expect(button.type).toBe('button');
    expect(button.addEventListener).toHaveBeenCalledWith('click', start);
    expect(mount).toHaveBeenLastCalledWith(button);
    installLaunchButton(start);
    expect(mount).toHaveBeenCalledTimes(2);

    nodes.delete('dmh-launch');
    installLaunchButton(start);
    expect(mount).toHaveBeenCalledTimes(3);
    expect(nodes.get('dmh-launch')).not.toBe(button);
  });
});

describe('theme settings', () => {
  it('keeps all top-level settings in labeled groups and complex editors outside the panel', () => {
    const html = renderWithUser({});
    const panel = html.slice(html.indexOf('<aside class="dmh-settings-panel"'), html.indexOf('</aside>'));
    expect(panel).toContain('aria-hidden="true" inert');
    for (const group of ['masonry', 'search', 'viewer', 'other']) {
      expect(panel).toContain(`aria-labelledby="dmh-settings-${group}-title"`);
      expect(panel).toContain(`id="dmh-settings-${group}-title"`);
    }
    expect(panel.match(/type="checkbox"/g)).toHaveLength(8);
    expect(panel.match(/<select /g)).toHaveLength(6);
    expect(panel).toContain('id="dmh-card-action-size"');
    expect(panel).not.toContain('dmh-ugoira-format');
    const downloadStart = html.indexOf('id="dmh-download-manager"');
    const downloadPanel = html.slice(downloadStart, html.indexOf('</dialog>', downloadStart));
    expect(downloadPanel).toContain('id="dmh-download-ugoira"');
    expect(downloadPanel).toContain('id="dmh-ugoira-format"');
    expect(downloadPanel).toContain('id="dmh-download-settings-templates"');
    expect(html.match(/id="dmh-download-editor"/g)).toHaveLength(1);
    expect(html.match(/aria-controls="dmh-download-editor"/g)).toHaveLength(1);
    expect(html.match(/data-token="\w+"/g)).toHaveLength(6);
    for (const editor of ['blacklist', 'download']) {
      expect(panel.includes(`id="dmh-${editor}-editor-open"`)).toBe(editor === 'blacklist');
      expect(panel).not.toContain(`id="dmh-${editor}-editor"`);
    }
  });
  it('renders the saved hide-popular-searches switch in Settings', () => {
    const html = renderWithUser({}, new Map([['danbooru-masonry.hidePopularSearches', true]]));
    expect(html).toMatch(/id="dmh-hide-popular-searches"[^>]*checked/);
    expect(html).toContain('aria-label="隐藏热门搜索"');
    expect(html).toContain('隐藏后搜索历史默认显示 16 条');
  });
  it('renders the saved list layout in a labeled native select', () => {
    const html = renderWithUser({}, new Map([['danbooru-masonry.listLayout', 'justified']]));
    expect(html).toContain('for="dmh-list-layout"');
    expect(html).toContain('<option data-i18n="等高排列" value="justified" selected>等高排列</option>');
    for (const layout of ['masonry', 'grid']) expect(html).toContain(`value="${layout}"`);
    expect(html).not.toContain('value="virtual"');
  });
  it('renders a toolbar action for the saved theme', () => {
    const html = renderWithUser(
      {},
      new Map([['danbooru-masonry.themeMode', 'dark']]),
    );
    expect(html).toMatch(/id="dmh-theme-toggle"[^>]*data-dmh-tooltip="切换到浅色模式"/);
    expect(html).not.toContain('id="dmh-theme-mode"');
  });
});

describe('viewer position settings', () => {
  it('renders one saved toolbar position control for swapping the two groups', () => {
    const html = renderWithUser({}, new Map([['danbooru-masonry.viewerLayout', 'bottom']]));
    expect(html).toContain('for="dmh-viewer-toolbar-position"');
    expect(html).toContain('<option value="bottom" selected data-i18n="底部">底部</option>');
    expect(html).toContain('选择底部时，上下翻转详情布局');
    expect(html).not.toContain('dmh-viewer-tags-position');
    expect(html).not.toContain('dmh-viewer-info-position');
    expect(html).not.toContain('dmh-viewer-layout-reset');
  });
});

describe('search shortcuts', () => {
  it('renders the total page count to the right of the page input', () => {
    const html = renderWithUser({});
    expect(html.indexOf('id="dmh-page"')).toBeLessThan(html.indexOf('id="dmh-total-pages"'));
    expect(html).toContain('aria-label="总页数">/ <span id="dmh-total-pages">…</span>');
  });

  it('places the disabled details shortcut before the search form and keeps clear and submit inside', () => {
    const html = renderWithUser({ currentUserId: '42', currentUserName: 'My_Name' });
    expect(html).toMatch(/id="dmh-tag-details-toggle"[^>]*disabled>[\s\S]*id="dmh-tag-details-panel"[\s\S]*id="dmh-search"/);
    const beforePanel = html.slice(html.indexOf('id="dmh-search"'), html.indexOf('id="dmh-search-panel"'));
    expect(beforePanel).toMatch(/id="dmh-tags"[\s\S]*id="dmh-search-clear" type="button"[\s\S]*type="submit"/);
    expect(beforePanel.match(/<button /g)).toHaveLength(2);
    expect(html).not.toContain('dmh-search-library-toggle');
    expect(html.indexOf('</form>')).toBeLessThan(html.indexOf('id="dmh-sort-toggle"'));
    expect(html).toMatch(/id="dmh-favorites-search"[^>]*aria-label="我的收藏"[^>]*><svg/);
    expect(html).toContain('aria-controls="dmh-search-panel"');
    expect(html).not.toContain('dmh-search-undo');
    expect(html).not.toContain('dmh-search-save');
  });
  it('disables favorites without a signed-in username', () => {
    const html = renderWithUser({ currentUserIsAnonymous: 'true' });
    expect(html).toMatch(/id="dmh-favorites-search"[^>]*disabled/);
  });
});

describe('blacklist editor', () => {
  it('distinguishes unreadable rules from an empty saved blacklist and disables editing', () => {
    const body = { dataset: { currentUserId: '42' }, innerHTML: '' };
    vi.stubGlobal('location', { search: '' });
    vi.stubGlobal('document', { body, title: '' });
    const state = createState(new DanbooruAdapter());
    renderShell(state);
    expect(body.innerHTML).toContain('未能读取黑名单规则');
    expect(body.innerHTML).not.toContain('尚无规则');
    expect(body.innerHTML).toMatch(/id="dmh-blacklist-rules"[^>]*disabled/);
    expect(body.innerHTML).toMatch(/id="dmh-blacklist-new-rule"[^>]*disabled/);
    state.blacklistAvailable = true;
    renderShell(state);
    expect(body.innerHTML).toContain('尚无规则');
    expect(body.innerHTML).not.toMatch(/id="dmh-blacklist-rules"[^>]*disabled/);
  });
  it('renders structured controls with batch editing as a secondary option', () => {
    const html = renderWithUser({ currentUserId: '42' });
    expect(html).toContain('id="dmh-blacklist-composer"');
    expect(html).toContain('id="dmh-blacklist-ac"');
    expect(html).toContain('id="dmh-blacklist-rule-list"');
    expect(html).not.toContain('id="dmh-blacklist-remove-confirm"');
    expect(html).toContain('<summary data-i18n="批量编辑">批量编辑</summary>');
  });
  it('renders one viewer blacklist entry with an explicit confirmation dialog', () => {
    const html = renderWithUser({ currentUserId: '42' });
    expect(html.match(/id="dmh-viewer-blacklist"/g)).toHaveLength(1);
    expect(html).toContain('id="dmh-viewer-blacklist-dialog"');
    expect(html).toContain('id="dmh-viewer-blacklist-confirm"');
  });


  it('escapes rules and gives each row a remove action', () => {
    const html = renderBlacklistRuleRows('cat\n<script>');
    expect(html).toContain('data-blacklist-remove="1"');
    expect(html).toContain('&lt;script&gt;');
  });
});
