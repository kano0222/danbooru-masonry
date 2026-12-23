import { getDetailsTag } from '../core/search';
import type { BooruAdapter, TagDetails } from '../adapters/types';
import { byId } from '../utils/dom';
import { localizeText } from './i18n';

export function bindTagDetails(
  adapter: BooruAdapter,
  initialTags: string,
  initial: TagDetails | null | undefined,
  closeSearchPanel: () => void,
  translate: (tag: string) => string,
) {
  const button = byId<HTMLButtonElement>('dmh-tag-details-toggle');
  const panel = byId('dmh-tag-details-panel');
  const load = adapter.getTagDetails?.bind(adapter);
  if (!button || !panel || !load) return;

  let currentTags = initialTags;
  let tag = initial === null ? '' : getDetailsTag(initialTags);
  let details = initial;
  let pending: AbortController | undefined;
  button.disabled = !tag;

  const setOpen = (open: boolean) => {
    panel.hidden = !open;
    button.setAttribute('aria-expanded', String(open));
  };
  // A draft may no longer describe the displayed results.
  byId('dmh-tags')?.addEventListener('input', () => {
    setOpen(false);
    button.disabled = true;
  });
  const update = (tags: string) => {
    setOpen(false);
    if (tags === currentTags) {
      button.disabled = !tag;
      return;
    }
    pending?.abort();
    pending = undefined;
    currentTags = tags;
    tag = getDetailsTag(tags);
    details = undefined;
    button.disabled = !tag;
    panel.replaceChildren();
  };

  const message = (text: string) => {
    const status = document.createElement('div');
    status.setAttribute('role', 'status');
    localizeText(status, text);
    panel.replaceChildren(status);
  };

  button.addEventListener('click', async () => {
    if (panel.hidden) closeSearchPanel();
    setOpen(panel.hidden);
    if (panel.hidden || pending) return;
    if (details === undefined) {
      const request = new AbortController();
      pending = request;
      message('加载中...');
      try {
        const result = await load(currentTags, request.signal);
        if (request.signal.aborted) return;
        details = result;
      } catch {
        if (!request.signal.aborted) message('资料加载失败，重新打开可重试');
        return;
      } finally {
        if (pending === request) pending = undefined;
      }
      panel.replaceChildren();
    }
    if (details) renderDetails(panel, details, tag, translate(tag));
    else message('暂无标签资料');
  });
  const closeOutside = (event: Event) => {
    if (!panel.hidden && event.target instanceof Node &&
      !button.contains(event.target) && !panel.contains(event.target)) setOpen(false);
  };
  document.addEventListener('pointerdown', closeOutside);
  document.addEventListener('focusin', closeOutside);
  const dismiss = (event: KeyboardEvent) => {
    if (event.key !== 'Escape' || panel.hidden) return;
    event.preventDefault();
    event.stopPropagation();
    setOpen(false);
    button.focus();
  };
  button.addEventListener('keydown', dismiss);
  panel.addEventListener('keydown', dismiss);

  const refreshTranslation = () => {
    if (panel.hidden || !details) return;
    const scroll = panel.scrollTop;
    renderDetails(panel, details, tag, translate(tag));
    panel.scrollTop = scroll;
  };
  return { update, refreshTranslation };
}

function renderDetails(panel: HTMLElement, details: TagDetails, tag: string, translated: string): void {
  const heading = document.createElement('h3');
  const title = document.createElement('span');
  title.textContent = translated || details.name || tag;
  if (translated && translated !== tag) {
    const source = document.createElement('small');
    source.textContent = tag;
    title.append(' ', source);
  }
  const original = externalLink(details.url);
  localizeText(original, details.kind === 'wiki' ? '查看完整 Wiki' : '查看作者条目');
  heading.append(title, original);
  panel.replaceChildren();
  panel.append(heading);

  if (details.summary) {
    const summary = document.createElement('p');
    summary.textContent = details.summary;
    panel.append(summary);
  }
  const section = (label: string) => {
    const group = document.createElement('section');
    const caption = document.createElement('h4');
    localizeText(caption, label);
    group.append(caption);
    panel.append(group);
    return group;
  };
  const aliases = details.aliases.filter(alias => alias !== translated && alias !== tag);
  if (aliases.length) section('别名').append(aliases.slice(0, 6).join(' · ') + (aliases.length > 6 ? ' …' : ''));
  if (details.accounts.length) {
    const accounts = section('作者账号');
    const groups = new Map<string, HTMLElement>();
    for (const account of details.accounts) {
      const { platform, name } = accountName(account.url);
      let row = groups.get(platform);
      if (!row) {
        const group = document.createElement('div');
        group.className = 'dmh-account-group';
        row = document.createElement('div');
        const site = document.createElement('span');
        site.textContent = platform;
        group.append(site, row);
        groups.set(platform, row);
        accounts.append(group);
      }
      const link = externalLink(account.url);
      link.textContent = name;
      if (!account.active) {
        const status = document.createElement('small');
        localizeText(status, '已停用');
        link.append(' ', status);
      }
      row.append(link);
    }
  }
  for (const [label, items] of [['关联标签', details.related], ['外部链接', details.links]] as const) {
    if (!items.length) continue;
    const group = section(label);
    for (const item of items) {
      const link = externalLink(item.url);
      link.textContent = item.label;
      group.append(link);
    }
  }
}

const platforms: Record<string, string> = {
  'lofter.com': 'LOFTER', 'gumroad.com': 'Gumroad', 'space.bilibili.com': 'Bilibili',
  'twitter.com': 'X', 'x.com': 'X', 'pixiv.net': 'Pixiv', 'fanbox.cc': 'FANBOX',
  'booth.pm': 'BOOTH', 'instagram.com': 'Instagram', 'bsky.app': 'Bluesky',
  'patreon.com': 'Patreon', 'tumblr.com': 'Tumblr', 'artstation.com': 'ArtStation',
};

export function accountName(href: string) {
  const url = new URL(href);
  const host = url.hostname.replace(/^www\./, '');
  const domain = Object.keys(platforms).find(key => host === key || host.endsWith('.' + key));
  const platform = domain ? platforms[domain] : host;
  const path = url.pathname.split('/').filter(Boolean);
  const params = url.searchParams;
  let name = params.get('name') || params.get('searchActorName') || params.get('id') || params.get('blogId') || params.get('u');
  if (!name) {
    name = path.at(-1) || (domain && domain !== host ? host.split('.')[0] : host);
    try {
      name = decodeURIComponent(name);
    } catch { /* Keep malformed paths readable. */ }
  }
  if (platform === 'Pixiv' && path[0] === 'fanbox') name = 'FANBOX ' + name;
  else if (/^\d+$/.test(name)) name = 'ID ' + name;
  else if (platform === 'X' && !name.startsWith('@')) name = '@' + name;
  return { platform, name };
}

function externalLink(url: string): HTMLAnchorElement {
  const link = document.createElement('a');
  link.href = url;
  link.title = url;
  link.target = '_blank';
  link.rel = 'noopener noreferrer';
  return link;
}
