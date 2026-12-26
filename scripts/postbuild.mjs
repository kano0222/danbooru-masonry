import { existsSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const output = join(process.cwd(), 'dist', 'danbooru-masonry.user.js');
if (!existsSync(output)) {
  throw new Error(`Missing userscript build output: ${output}`);
}

const pkg = JSON.parse(readFileSync(join(process.cwd(), 'package.json'), 'utf8'));
const source = readFileSync(output, 'utf8');
const headerEnd = source.indexOf('// ==/UserScript==');
if (headerEnd === -1) {
  throw new Error(`Missing userscript metadata block: ${output}`);
}

const body = source.slice(headerEnd + '// ==/UserScript=='.length).replace(/^\r?\n/, '');
const hosts = JSON.parse(readFileSync(new URL('../src/adapters/danbooru-hosts.json', import.meta.url), 'utf8'));
const sites = [
  ...hosts.flatMap(host => [`// @match        https://${host}/`, `// @match        https://${host}/posts*`]),
  ...hosts.map(host => `// @connect      ${host}`),
].join('\n');
const header = `// ==UserScript==\n\
// @name         Danbooru Masonry — 浏览增强与标签翻译\n\
// @name:zh      Danbooru Masonry — 浏览增强与标签翻译\n\
// @name:en      Danbooru Masonry — Enhanced Browsing and Tag Translation\n\
// @namespace    https://github.com/kano0222\n\
// @version      ${pkg.version}\n\
// @description  为 Danbooru 提供多种图片布局、中文标签翻译、搜索历史和沉浸式图片与视频查看。\n\
// @description:zh  为 Danbooru 提供多种图片布局、中文标签翻译、搜索历史和沉浸式图片与视频查看。\n\
// @description:en  Browse Danbooru with multiple image layouts, Chinese tag translations, search history, and an immersive image and video viewer.\n\
// @author       kano0222\n\
// @license      MIT\n\
// @icon         https://danbooru.donmai.us/favicon.ico\n\
// @source       https://github.com/kano0222/danbooru-masonry\n\
// @downloadURL  https://update.greasyfork.org/scripts/585986/Danbooru%20%E7%80%91%E5%B8%83%E6%B5%81%E6%B5%8F%E8%A7%88.user.js\n\
// @updateURL    https://update.greasyfork.org/scripts/585986/Danbooru%20%E7%80%91%E5%B8%83%E6%B5%81%E6%B5%8F%E8%A7%88.user.js\n\
${sites}\n\
// @connect      cdn.jsdelivr.net\n\
// @connect      cdn.donmai.us\n\
// @connect      pbs.twimg.com\n\
// @connect      i.pximg.net\n\
// @grant        GM_openInTab\n\
// @grant        GM_download\n\
// @grant        GM_getValue\n\
// @grant        GM_setValue\n\
// @grant        GM_listValues\n\
// @grant        GM_deleteValue\n\
// @grant        GM_getValues\n\
// @grant        GM_setValues\n\
// @grant        GM_deleteValues\n\
// @grant        GM_addValueChangeListener\n\
// @grant        unsafeWindow\n\
// @grant        GM_xmlhttpRequest\n\
// @run-at       document-end\n\
// ==/UserScript==\n\n`;
writeFileSync(output, header + body, 'utf8');
console.log(`Built ${output}`);

// Only sync this workspace when its local Tampermonkey loader is present.
const localDir = join(process.cwd(), '..', 'build');
const loader = join(localDir, 'danbooru-masonry-local.user.js');
if (existsSync(loader)) {
  const metadata = readFileSync(loader, 'utf8');
  const directives = (text) => text.match(/^\/\/ @(?:grant|connect|match|run-at)\s+.+$/gm) ?? [];
  const missing = directives(header).filter((line) => !directives(metadata).includes(line));
  if (missing.length) throw new Error(`Update local loader metadata before testing: ${missing.join(', ')}`);
  const target = join(localDir, 'danbooru-masonry.js');
  const stamp = new Date().toISOString();
  writeFileSync(target + '.tmp', `console.info('[Danbooru Masonry] 本地构建 ${stamp}');\n${body}`, 'utf8');
  renameSync(target + '.tmp', target);
  console.log(`Updated ${target} (${stamp})`);
}
