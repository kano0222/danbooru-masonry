import { fetchAutocompleteJson } from '../api/autocomplete';
import { createFavorite, deleteFavorite, isPostFavorited } from '../api/favorites';
import { fetchPostCount, fetchPostJson, fetchPostsJson } from '../api/posts';
import { fetchTagDetails, readTagDetails } from '../api/tagDetails';
import { normalizePost as normalizeDanbooruPost } from '../core/normalizePost';
import { mergePostsUrl } from '../utils/url';
import type {
  AutocompleteItem,
  BooruAdapter,
  GetPostsParams,
  GetPostsResult,
  Post,
} from './types';

export class DanbooruAdapter implements BooruAdapter {
  siteName = 'Danbooru';

  constructor(public origin = 'https://danbooru.donmai.us') {}

  isMatch(location: Location): boolean {
    return (
      location.origin === this.origin &&
      (location.pathname === '/' || location.pathname.startsWith('/posts'))
    );
  }

  getPosts(params: GetPostsParams): Promise<GetPostsResult> {
    return fetchPostsJson(this.origin, params, (raw) => this.normalizePost(raw));
  }

  getPost(postId: string, signal?: AbortSignal): Promise<Post | null> {
    return fetchPostJson(this.origin, postId, (raw) => this.normalizePost(raw), signal);
  }

  getPostCount(tags: string): Promise<number> {
    return fetchPostCount(this.origin, tags);
  }

  getAutocomplete(query: string): Promise<AutocompleteItem[]> {
    return fetchAutocompleteJson(this.origin, query);
  }

  readTagDetails(source: Document, pageUrl: string) {
    if (source.querySelector('#post-sections')) return readTagDetails(source, pageUrl);
  }

  getTagDetails(tags: string, signal: AbortSignal) {
    return fetchTagDetails(this.getPostsPageUrl(tags), signal);
  }

  createFavorite(postId: string): Promise<void> {
    return createFavorite(this.origin, postId);
  }

  deleteFavorite(postId: string): Promise<void> {
    return deleteFavorite(this.origin, postId);
  }

  isFavorited(postId: string): Promise<boolean> {
    return isPostFavorited(this.origin, postId);
  }

  getPostUrl(postId: string, currentTags = ''): string {
    const url = new URL(`/posts/${encodeURIComponent(postId)}`, this.origin);
    if (currentTags) url.searchParams.set('q', currentTags);
    return url.toString();
  }

  getPostsPageUrl(tags?: string, page?: number): string {
    return mergePostsUrl(this.origin, tags, page);
  }

  normalizePost(raw: unknown): Post {
    return normalizeDanbooruPost(raw, this.origin);
  }
}
