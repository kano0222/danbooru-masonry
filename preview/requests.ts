import { TAG_TRANSLATION_URL } from '../src/data/tagTranslation';

interface PreviewFileRequest {
  url: string;
  responseType: 'blob';
  onload: (response: { status: number; response: Blob }) => void;
  onerror: () => void;
}

// Installing the download mock also makes the translation store prefer GM over fetch.
export function createPreviewXmlHttpRequest(
  translations: Record<string, string>,
  download: (details: PreviewFileRequest) => void,
) {
  return (details: Parameters<typeof GM_xmlhttpRequest>[0] | PreviewFileRequest) => {
    if ('responseType' in details) {
      if (details.responseType === 'blob') download(details);
      else details.onerror();
    } else if (details.method === 'GET' && details.url === TAG_TRANSLATION_URL) {
      details.onload({ status: 200, responseText: JSON.stringify(translations) });
    } else {
      details.onerror();
    }
  };
}

interface PreviewRequests {
  origin: string;
  translations: Record<string, string>;
  popular: [string, number][];
  readBlacklist: () => string;
  saveBlacklist: (text: string) => void;
  mediaMetadata?: Record<string, unknown>;
}

/** Replace API requests in the demo without forwarding anything to a real account. */
export function createPreviewFetch(options: PreviewRequests): typeof fetch {
  return async (input, init) => {
    const url = new URL(input instanceof Request ? input.url : String(input), options.origin);
    const method = (init?.method ?? (input instanceof Request ? input.method : 'GET')).toUpperCase();
    if (url.href === TAG_TRANSLATION_URL && method === 'GET') {
      return Response.json(options.translations);
    }
    if (url.origin === options.origin) {
      if (url.pathname === '/explore/posts/searches.json' && method === 'GET') {
        return Response.json(options.popular);
      }
      if (url.pathname === '/users/1.json' && method === 'GET') {
        return Response.json({ id: 1, blacklisted_tags: options.readBlacklist() });
      }
      const mediaMetadataPost = /^\/posts\/(\d+)\.json$/.exec(url.pathname)?.[1];
      if (mediaMetadataPost && method === 'GET' && url.searchParams.get('only') === 'media_metadata') {
        const metadata = options.mediaMetadata?.[mediaMetadataPost];
        if (metadata) return Response.json(metadata);
      }
      if (url.pathname === '/users/1.json' && method === 'PATCH') {
        const body = input instanceof Request && init?.body === undefined
          ? await input.text() : String(init?.body ?? '');
        options.saveBlacklist(new URLSearchParams(body).get('user[blacklisted_tags]') ?? '');
        return Response.json({});
      }
    }
    throw new TypeError(`Unsupported preview request: ${method} ${url.pathname}`);
  };
}
