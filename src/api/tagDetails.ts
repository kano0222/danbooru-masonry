import type { TagDetails } from '../adapters/types';

function linkUrl(element: Element, base: string): URL | null {
  const href = element.getAttribute('href')?.trim();
  if (!href) return null;
  try {
    const url = new URL(href, base);
    return ['http:', 'https:'].includes(url.protocol) && !url.username && !url.password ? url : null;
  } catch {
    return null;
  }
}

export function readTagDetails(source: ParentNode, pageUrl: string): TagDetails | null {
  const entry = source.querySelector('#post-sections a#show-excerpt-link');
  const excerpt = source.querySelector('#excerpt');
  if (!entry || !excerpt) return null;
  const url = linkUrl(entry, pageUrl);
  if (!url || url.origin !== new URL(pageUrl).origin) return null;

  // Danbooru also renders links for creating and viewing deleted records.
  const artist = entry.classList.contains('artist-excerpt-link') && /^\/artists\/\d+$/.test(url.pathname);
  const wiki = entry.classList.contains('wiki-excerpt-link') &&
    url.pathname.startsWith('/wiki_pages/') && url.pathname !== '/wiki_pages/new';
  if (!artist && !wiki) return null;

  const body = excerpt.querySelector(artist ? '.artist-wiki.prose' : ':scope > .prose');
  const name = artist ? excerpt.querySelector(':scope > div > a.heading')?.textContent.trim() : '';
  // A deleted artist excerpt has no summary heading. A deleted Wiki has no prose.
  if (artist ? !name || excerpt.querySelector('.deleted-artist-label') : !body) return null;

  const accounts: TagDetails['accounts'] = [];
  if (artist) {
    const seen = new Set<string>();
    for (const link of excerpt.querySelectorAll(':scope > div:not(.prose) > ul > li > a[href]')) {
      const label = link.textContent.trim();
      const accountUrl = linkUrl(link, pageUrl)?.href;
      if (!label || !accountUrl || seen.has(accountUrl)) continue;
      seen.add(accountUrl);
      accounts.push({ url: accountUrl, active: !link.classList.contains('inactive-artist-url') });
    }
  }

  const aliases = new Set<string>();
  for (const node of excerpt.querySelectorAll('.artist-other-name, .wiki-other-name')) {
    const alias = node.textContent.trim();
    if (alias) aliases.add(alias);
  }

  const related = new Map<string, string>();
  const links = new Map<string, string>();
  const intro: string[] = [];
  if (body) {
    // Only the lead paragraphs belong in the preview. Galleries and long lists stay on Danbooru.
    for (const node of body.children) {
      if (node.matches('h1,h2,h3,h4,h5,h6')) break;
      if (!node.matches('p:not(.fineprint)') || node.querySelector('#view-wiki-link')) continue;
      const paragraph = node.cloneNode(true) as Element;
      paragraph.querySelectorAll('.spoiler, script, style, [hidden]').forEach(el => el.remove());
      paragraph.querySelectorAll('br').forEach(el => el.replaceWith('\n'));
      const text = paragraph.textContent.split('\n').map(line => line.trim()).filter(Boolean).join('\n');
      if (intro.length && intro[0].length + text.length > 320) break;
      if (text) intro.push(text);
      if (intro.length === 2) break;
    }
    for (const anchor of body.querySelectorAll('a[href]')) {
      if (anchor.closest('.spoiler, [hidden], media-gallery, #view-wiki-link')) continue;
      const link = linkUrl(anchor, url.href);
      const label = anchor.textContent.trim();
      if (!link || !label) continue;
      if (link.origin !== url.origin) {
        if (links.size < 6) links.set(link.href, /^https?:\/\//i.test(label) ? link.hostname : label);
      } else if (link.pathname.startsWith('/wiki_pages/') && link.pathname !== url.pathname &&
        anchor.matches('[class*="tag-type-"]')) {
        if (anchor.closest('.fineprint')?.querySelector('a[href*="help:tag_aliases"]')) aliases.add(label);
        else if (related.size < 8) related.set(link.href, label);
      }
    }
  }

  const summary = intro.join('\n');
  return {
    kind: artist ? 'artist' : 'wiki', url: url.href, name: name || '',
    summary: summary.length > 320 ? summary.slice(0, 320).replace(/\s+\S{0,24}$/, '') + '…' : summary,
    aliases: [...aliases],
    related: [...related].map(([url, label]) => ({ url, label })),
    links: [...links].map(([url, label]) => ({ url, label })),
    accounts,
  };
}

export async function fetchTagDetails(pageUrl: string, signal: AbortSignal): Promise<TagDetails | null> {
  const url = new URL(pageUrl);
  url.searchParams.set('limit', '1');
  const response = await fetch(url, {
    credentials: 'same-origin', headers: { Accept: 'text/html' }, signal,
  });
  if (!response.ok || !response.headers.get('content-type')?.includes('text/html')) {
    throw new Error(`Unexpected Danbooru search response (HTTP ${response.status})`);
  }
  // Parse into an inert template so the response cannot start loading embedded resources.
  const html = await response.text();
  signal.throwIfAborted();
  const template = document.createElement('template');
  template.innerHTML = html;
  if (!template.content.querySelector('#post-sections')) throw new Error('Missing Danbooru search markup');
  return readTagDetails(template.content, response.url || pageUrl);
}
