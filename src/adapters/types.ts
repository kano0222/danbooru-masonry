export interface GetPostsParams {
  tags: string;
  page: number;
  pageUrlSearch?: string;
}

export interface GetPostsResult {
  posts: Post[];
  hasSourcePosts: boolean;
}

export interface AutocompleteItem {
  value: string;
  count: string;
  category: string;
}

export interface TagDetails {
  kind: 'wiki' | 'artist';
  url: string;
  name: string;
  summary: string;
  aliases: string[];
  related: { label: string; url: string }[];
  links: { label: string; url: string }[];
  accounts: { url: string; active: boolean }[];
}

export interface TagGroups {
  artist: string[];
  copyright: string[];
  character: string[];
  general: string[];
  meta: string[];
}

export interface Post {
  id: string;
  raw: unknown;
  fileUrl: string;
  largeUrl: string;
  sampleUrl: string;
  previewUrl: string;
  thumbnailUrl: string;
  playbackUrl: string;
  listUrl: string;
  viewerUrl: string;
  width: number;
  height: number;
  aspectRatio: number;
  tags: string[];
  tagGroups: TagGroups;
  rating: string;
  score: number;
  source: string;
  fileExt: string;
  isVideo: boolean;
  isUgoira: boolean;
  favorited: boolean;
  available: boolean;
}

export interface BooruAdapter {
  siteName: string;
  origin: string;
  isMatch(location: Location): boolean;
  getPosts(params: GetPostsParams): Promise<GetPostsResult>;
  getPost?(postId: string, signal?: AbortSignal): Promise<Post | null>;
  getPostCount(tags: string): Promise<number>;
  getAutocomplete(query: string): Promise<AutocompleteItem[]>;
  readTagDetails?(source: Document, pageUrl: string): TagDetails | null | undefined;
  getTagDetails?(tags: string, signal: AbortSignal): Promise<TagDetails | null>;
  createFavorite(postId: string): Promise<void>;
  deleteFavorite(postId: string): Promise<void>;
  isFavorited?(postId: string): Promise<boolean>;
  getPostUrl(postId: string, currentTags?: string): string;
  getPostsPageUrl(tags?: string, page?: number): string;
  normalizePost(raw: unknown): Post;
}
