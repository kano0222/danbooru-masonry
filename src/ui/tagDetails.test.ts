import { expect, it } from 'vitest';
import { accountName } from './tagDetails';

it.each([
  ['https://twitter.com/HitenKei', 'X', '@HitenKei'],
  ['https://x.com/i/user/170732960', 'X', 'ID 170732960'],
  ['https://www.pixiv.net/users/490219', 'Pixiv', 'ID 490219'],
  ['https://hiten.fanbox.cc/', 'FANBOX', 'hiten'],
  ['https://www.melonbooks.co.jp/search/search.php?name=Hiten&text_type=author', 'melonbooks.co.jp', 'Hiten'],
  ['https://example.org/%E9%A3%9B%E5%A4%A9/', 'example.org', '飛天'],
])('identifies the artist account at %s', (url, platform, name) => {
  expect(accountName(url)).toEqual({ platform, name });
});
