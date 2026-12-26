import type { BooruAdapter } from './adapters/types';
import { DanbooruAdapter } from './adapters/danbooru';
import hosts from './adapters/danbooru-hosts.json';

const origins = new Set([
  ...hosts.map(host => `https://${host}`),
  'http://localhost:3000',
  'http://127.0.0.1:3000',
]);

export function resolveAdapter(currentLocation: Location): BooruAdapter | null {
  if (!origins.has(currentLocation.origin)) return null;
  const adapter = new DanbooruAdapter(currentLocation.origin);
  return adapter.isMatch(currentLocation) ? adapter : null;
}
