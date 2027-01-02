// 在独立的临时上下文中运行构建产物。所有请求由本地响应或拦截。
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';

const mirrors = ['safebooru', 'sonohara', 'hijiribe', 'shima'];
const cases = {
  historyStartup, queueRecovery, queueRecoveryEn: queueRecovery, singleRecovery, mixedRecovery,
  singleMetadata, unloadReset, storageIsolation, cancelButton, cancelButtonEn: cancelButton,
  postSort, postSortEn: postSort, postSortDesktop, viewerSwipe, tagSelection, templatesEn: templates,
  ...Object.fromEntries(mirrors.map(host => [host, mirror])),
  sharedHistory, settings, repeatDownloads, skipSaved, touchBadges, templates, directory, restore, batch, archiveFiles, archiveStream, archiveRetry, archiveRetryEn: archiveRetry, archive, archiveEn: archive, history: historyPages, historyEn: historyPages,
  historyReturn, historyBrowse, historyNavigation, historyUpdatesEn,
};
const args = process.argv.slice(2);
const usage = 'node scripts/browser-test.mjs [' + Object.keys(cases).join(' | ') + ' ...]';
if (args.includes('--help')) {
  console.log(usage);
  process.exit(0);
}
for (const name of args) assert(Object.hasOwn(cases, name), usage);
const require = createRequire(import.meta.url);
const { chromium } = require('playwright-core');
const source = readFileSync(process.env.DMH_BUILD || new URL('../dist/danbooru-masonry.user.js', import.meta.url), 'utf8');
const entry = 'if (adapter) boot(adapter);';
assert.equal(source.split(entry).length, 2, '请检查构建产物及脚本启动入口');
const instrumented = source.replace(entry, `
  initializeLanguage();
  const app = createState(adapter);
  window.fixture = { app, downloads, appendCards, notifyFile, notifyBatch, showViewer, mount() {
    installStyles();
    renderShell(app);
    bindDownloadPanel(app);
    bindShellEvents(app);
    app.started = true;
    bindViewerHistory(app);
    initializeMasonryHistory(app, true);
  }};
`);
const browser = await chromium.launch(process.env.DMH_CHROME
  ? { executablePath: process.env.DMH_CHROME } : { channel: 'chrome' });
try {
  for (const name of args.length ? args : Object.keys(cases)) {
    const context = await browser.newContext({ hasTouch: ['touchBadges', 'viewerSwipe', 'postSort', 'postSortEn'].includes(name), locale: 'zh-CN', serviceWorkers: 'block', acceptDownloads: false });
    const page = await context.newPage();
    const errors = [];
    try {
      page.on('pageerror', error => errors.push(error.message));
      page.setDefaultTimeout(5000);
      const url = `https://${mirrors.includes(name) ? name : 'danbooru'}.donmai.us/posts`;
      await page.route('**/*', route => route.request().url() === url
        ? route.fulfill({ contentType: 'text/html', body: '<!doctype html><body></body>' })
        : route.abort());
      await page.goto(url);
      await page.evaluate(installMocks);
      if (name.endsWith('En') || mirrors.includes(name)) await page.evaluate(() => window.GM_setValue('danbooru-masonry.language', 'en'));
      await page.evaluate(instrumented);
      await page.evaluate(mount, name);
      const el = id => page.locator('#dmh-' + id);
      const click = id => el(id).click();
      if (!name.startsWith('postSort')) await click('download-manager-open');
      await cases[name]({ page, el, click, name });
      assert.deepEqual(errors, []);
      console.log('PASS', name);
    } catch (error) {
      console.error('FAIL', name, error.message, errors);
      process.exitCode = 1;
    } finally {
      await context.close();
    }
  }
} finally {
  await browser.close();
}

function installMocks() {
  const values = new Map();
  window.GM_getValue = (key, fallback) => values.get(key) ?? fallback;
  window.GM_setValue = (key, value) => values.set(key, value);
  window.GM_listValues = () => [...values.keys()];
  window.GM_deleteValue = key => values.delete(key);
  window.GM_addValueChangeListener = (key, callback) => {
    window.receiveChange = (name, value) => {
      if (name === key) callback(name, undefined, value, true);
    };
  };
  window.requests = [];
  window.GM_download = options => {
    window.requests.push(options);
    return { abort: () => options.onerror({ error: 'user_canceled' }) };
  };
  window.permission = 'prompt';
  window.grants = 0;
  window.showDirectoryPicker = async () => ({
    name: 'Fixture',
    queryPermission: async () => window.permission,
    requestPermission: async () => { window.grants++; return window.permission; },
    getFileHandle: async () => { throw new Error('Unexpected file write'); },
  });
}

async function mount(name) {
  const { app, downloads, mount } = window.fixture;
  const store = downloads.getStore();
  store.saveDirectoryHandle = async () => {};
  if (name === 'restore') store.loadDirectoryHandle = async () => ({ name: 'broken' });
  app.posts = Array.from({ length: 3 }, (_, i) => ({
    id: String(i + 1), fileUrl: 'https://cdn.donmai.us/' + (i + 1) + '.jpg',
    fileExt: 'jpg', tags: [], tagGroups: { artist: [], character: [], copyright: [], general: [], meta: [] },
    width: 200, height: 250, available: true, source: '', viewerUrl: 'data:image/svg+xml,<svg xmlns="http://www.w3.org/2000/svg" width="32" height="32"/>',
  }));
  if (name === 'historyStartup') {
    const load = store.load.bind(store);
    await store.add({ id: '1', filename: 'one.jpg', url: app.posts[0].fileUrl, downloadedAt: 1, source: '' });
    store.load = () => new Promise(resolve => {
      window.finishRestore = () => { store.load = load; resolve(load()); };
    });
    mount();
    return;
  }
  mount();
  await downloads.ready();
}

async function postSortDesktop({ page, el }) {
  const toggle = el('sort-toggle');
  const panel = el('sort-panel');
  const current = panel.locator('[aria-current]');
  const other = panel.locator('button').first();
  const background = locator => locator.evaluate(node => getComputedStyle(node).backgroundColor);
  await toggle.hover();
  const hover = await background(toggle);
  await toggle.click();
  assert.equal((await current.boundingBox()).height, 36);
  assert.equal(await current.evaluate(node => getComputedStyle(node).outlineStyle), 'none');
  await other.hover();
  assert.equal(await background(other), hover);
  assert.notEqual(await background(current), hover);
  assert.equal(await background(toggle), await background(current));
  await page.keyboard.press('Escape');
  await toggle.press('Enter');
  assert(await current.evaluate(node => node.matches(':focus-visible') && getComputedStyle(node).outlineStyle === 'solid'));
}

async function postSort({ page, el, click, name }) {
  const input = el('tags');
  const toggle = el('sort-toggle');
  const panel = el('sort-panel');
  const sorted = () => toggle.evaluate(button => button.classList.contains('dmh-sorted'));
  assert.equal(await toggle.getAttribute('aria-label'), name.endsWith('En') ? 'Sort' : '排序');
  assert.equal(await el('hot-search').count(), 0);
  const history = () => page.evaluate(() => window.GM_getValue('danbooru-masonry.searchLibrary'));
  await page.evaluate(() => {
    window.fixture.app.adapter.getPosts = async ({ tags, page }) => {
      window.lastSearch = { tags, page };
      return { posts: [], hasSourcePosts: false };
    };
  });
  const check = async tags => {
    assert.equal(await input.inputValue(), tags);
    assert.equal(await el('page').inputValue(), '1');
    assert.equal(new URL(page.url()).searchParams.get('tags') || '', tags);
    assert.deepEqual(await page.evaluate(() => window.lastSearch), { tags, page: 1 });
    assert(await panel.isHidden());
  };
  for (const width of [1280, 800, 761, 375, 320]) {
    await page.setViewportSize({ width, height: 600 });
    await toggle.tap();
    assert.equal(await panel.locator('button').count(), 4);
    const rect = await panel.boundingBox();
    const button = await toggle.boundingBox();
    const longest = await panel.locator('button span').evaluateAll(labels =>
      Math.max(...labels.map(label => label.getBoundingClientRect().width)));
    // Panel border and padding, button padding, gap and checkmark.
    const expectedWidth = Math.max(120, longest + 10 + 20 + 10 + 16);
    assert(Math.abs(rect.width - expectedWidth) < 1, String(rect.width));
    assert(await panel.locator('button span').evaluateAll(labels => labels.every(label => {
      const range = document.createRange();
      range.selectNodeContents(label);
      return range.getClientRects().length === 1;
    })));
    assert.equal(rect.y - button.y - button.height, 8);
    assert.equal((await panel.locator('[aria-current]').boundingBox()).height, 44);
    assert.equal(await panel.locator('svg:visible').count(), 1);
    assert.equal((await panel.locator('[aria-current] svg').boundingBox()).width, 16);
    assert.equal(await panel.locator('[aria-current]').evaluate(node => getComputedStyle(node).outlineStyle), 'none');
    await page.keyboard.press('ArrowUp');
    assert.equal(await panel.locator('button:focus').evaluate(node => getComputedStyle(node).outlineStyle), 'solid');
    assert(Math.abs(rect.x + rect.width - button.x - button.width) < 1);
    assert(rect.x >= 0 && rect.x + rect.width <= width && rect.y + rect.height <= 600);
    assert((await input.boundingBox()).width >= 60, 'input width at ' + width);
    await page.keyboard.press('Escape');
    assert(await toggle.evaluate(node => node === document.activeElement));
  }
  await toggle.tap();
  const initialWidth = (await panel.boundingBox()).width;
  assert.equal(await panel.locator('[aria-current]').innerText(), name.endsWith('En') ? 'Newest' : '最新发布');
  await panel.locator('[data-order="order:score"]').tap();
  await check('order:score');
  assert(await sorted());
  assert.equal(await history(), undefined);
  const filters = 'sky -cloud rating:g';
  await input.fill('original order:score');
  await el('search').locator('[type=submit]').click();
  const saved = await history();
  assert(saved);
  await el('page').fill('3');
  await el('page').press('Enter');
  assert.equal(await page.evaluate(() => window.lastSearch.page), 3);
  const draft = filters + ' order:rank';
  await input.fill(draft);
  await toggle.tap();
  assert.equal(await panel.locator('button').count(), 4);
  assert.equal(await panel.locator('[aria-current]').getAttribute('data-order'), 'order:rank');
  assert(await el('search-panel').isHidden());
  await page.keyboard.press('Escape');
  assert.equal(await input.inputValue(), draft);
  await toggle.press('ArrowDown');
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('Enter');
  await check(filters + ' order:score');
  await toggle.tap();
  assert.equal(await panel.locator('[aria-current]').getAttribute('data-order'), 'order:score');
  assert.equal((await panel.boundingBox()).width, initialWidth);
  await panel.locator('[data-order="order:favcount"]').tap();
  await check(filters + ' order:favcount');
  await toggle.tap();
  await panel.locator('[data-order=""]').tap();
  await check(filters);
  assert.equal(await sorted(), false);
  await click('search-clear');
  await toggle.tap();
  await panel.locator('[data-order="order:rank"]').tap();
  await check('order:rank');
  await toggle.tap();
  assert.equal(await panel.locator('button').count(), 4);
  await page.goBack();
  await page.waitForFunction(value => document.getElementById('dmh-tags').value === value, filters);
  assert.equal(await sorted(), false);
  assert(await panel.isHidden());
  await toggle.tap();
  await input.tap();
  assert(await panel.isHidden());
  await input.fill('order:score');
  assert(await sorted());
  await toggle.tap();
  await panel.locator('[data-order=""]').tap();
  await check('');
  assert.deepEqual(await history(), saved);
}

async function historyStartup({ page, click }) {
  await click('download-tab-history');
  await click('history-actions');
  await page.evaluate(() => {
    const { app, appendCards } = window.fixture;
    appendCards(app, app.posts.slice(0, 1), 0, () => {});
    const create = URL.createObjectURL;
    URL.createObjectURL = blob => {
      if (blob.type === 'application/json') window.backup = blob;
      return create(blob);
    };
    HTMLAnchorElement.prototype.click = () => {};
  });
  await click('export-downloads');
  assert.equal(await page.evaluate(() => !!window.backup), false);
  await page.evaluate(() => {
    document.getElementById('dmh-download-manager').close();
    document.querySelector('.dmh-card-download-button').click();
    window.finishRestore();
  });
  await page.waitForFunction(() => window.backup && window.requests.length === 1);
  assert.deepEqual(await page.evaluate(async () => JSON.parse(await window.backup.text()).map(r => r.id)), ['1']);
  await page.evaluate(async () => {
    window.requests[0].onload();
    const { downloads, app } = window.fixture;
    await downloads.ready();
    app.openDownloadHistory();
  });
  await page.waitForFunction(() => !window.fixture.downloads.hasActiveDownloads);
  await page.evaluate(() => {
    const input = document.getElementById('dmh-import-download-file');
    const files = new DataTransfer();
    files.items.add(new File([window.backup], 'backup.json'));
    input.files = files.files;
    File.prototype.text = () => new Promise(resolve => {
      window.finishRead = () => resolve(window.backup.text());
    });
    input.dispatchEvent(new Event('change'));
    window.confirm = () => true;
    document.getElementById('dmh-clear-downloads').click();
  });
  await page.waitForFunction(() => window.fixture.downloads.records.length === 0);
  await page.evaluate(() => window.finishRead());
  await page.waitForFunction(() => document.getElementById('dmh-download-error').textContent.includes('已清空'));
  assert.deepEqual(await page.evaluate(() => window.fixture.downloads.getStore().load()), []);
}

async function sharedHistory({ page }) {
  // 模拟油猴把同一脚本的存储变更传到其他域名。每个页面仍有独立的浏览器数据库。
  const pages = [page];
  const sync = async (from, to) => {
    const data = await from.evaluate(() => window.GM_listValues().map(key => [key, window.GM_getValue(key)]));
    await to.evaluate(entries => {
      for (const [key, value] of entries) window.GM_setValue(key, value);
      for (const [key, value] of entries) window.receiveChange(key, value);
    }, data);
  };
  for (const host of mirrors) {
    const tab = await page.context().newPage();
    const url = 'https://' + host + '.donmai.us/posts';
    await tab.route('**/*', route => route.request().url() === url
      ? route.fulfill({ contentType: 'text/html', body: '<!doctype html><body></body>' }) : route.abort());
    await tab.goto(url);
    await tab.evaluate(installMocks);
    await tab.evaluate(instrumented);
    await tab.evaluate(mount, host);
    pages.push(tab);
  }
  await page.evaluate(() => window.fixture.downloads.importHistory(JSON.stringify([
    { id: '42', filename: 'saved.png', archive: 'batch.zip', downloadedAt: 1000, url: 'https://cdn.donmai.us/42.png' },
  ])));
  for (const tab of pages.slice(1)) {
    await sync(page, tab);
    await tab.waitForFunction(() => window.fixture.downloads.has('42'));
    assert.equal(await tab.evaluate(() => window.fixture.downloads.records[0].archive), 'batch.zip');
  }
  const shima = pages.find(tab => new URL(tab.url()).hostname === 'shima.donmai.us');
  assert(shima);
  await shima.evaluate(() => window.fixture.downloads.importHistory(JSON.stringify([
    { id: '43', filename: 'shima.png', downloadedAt: 2000, url: 'https://cdn.donmai.us/43.png' },
  ])));
  for (const tab of pages.filter(p => p !== shima)) {
    await sync(shima, tab);
    await tab.waitForFunction(() => window.fixture.downloads.has('43'));
    assert.deepEqual(await tab.evaluate(() => window.fixture.downloads.records.map(r => r.id)), ['43', '42']);
  }
  await pages[1].evaluate(() => window.fixture.downloads.clearHistory());
  for (const tab of pages.filter(p => p !== pages[1])) {
    await sync(pages[1], tab);
    await tab.waitForFunction(() => window.fixture.downloads.records.length === 0);
  }
}

async function mirror({ page, click, el, name }) {
  const origin = `https://${name}.donmai.us`;
  for (const path of ['/', '/posts*']) assert(source.includes('// @match        ' + origin + path + '\n'));
  assert(source.includes('// @connect      ' + name + '.donmai.us'));
  assert.equal(await page.evaluate(() => window.fixture.app.adapter.getPostUrl('123')), origin + '/posts/123');
  await click('download-manager-close');
  await page.evaluate(() => {
    const { app, downloads, appendCards } = window.fixture;
    downloads.upsertRecord({ id: '1', filename: 'one.jpg', downloadedAt: 1, url: app.posts[0].fileUrl });
    appendCards(app, app.posts.slice(0, 1), 0, () => {});
    document.getElementById('dmh-grid').style.height = '320px';
    document.querySelector('.dmh-card').style.height = '280px';
  });
  const mark = page.locator('.dmh-card-download-button');
  await mark.hover();
  assert.equal(await mark.getAttribute('data-dmh-tooltip'), 'Redownload');
  assert.deepEqual(await mark.evaluate(button => {
    const app = button.closest('#dmh-app');
    const original = app.dataset.cardSize;
    const sizes = ['small', 'medium', 'big'].map(size => {
      app.dataset.cardSize = size;
      return [button.offsetWidth, button.querySelector('svg').getBoundingClientRect().width];
    });
    if (original === undefined) delete app.dataset.cardSize;
    else app.dataset.cardSize = original;
    return sizes;
  }), [[30, 24], [35, 26], [40, 30]]);
  for (const theme of ['light', 'dark']) {
    await page.evaluate(value => { document.documentElement.dataset.dmhTheme = value; }, theme);
    assert.equal(await mark.evaluate(b => getComputedStyle(b).backgroundColor), 'rgba(0, 0, 0, 0)');
    assert.deepEqual(await mark.evaluate(b => {
      const icon = getComputedStyle(b.querySelector('svg'));
      return [icon.color, icon.strokeWidth, getComputedStyle(b.querySelector('circle')).fill];
    }), ['rgb(0, 179, 68)', '2.2px', 'rgb(255, 255, 255)']);
    assert(await el('download').evaluate(button => {
      const original = getComputedStyle(button).backgroundColor;
      button.classList.add('dmh-downloaded');
      const saved = getComputedStyle(button).backgroundColor;
      const matchesToolbar = getComputedStyle(button.querySelector('svg')).color === getComputedStyle(button).color;
      button.classList.remove('dmh-downloaded');
      return matchesToolbar && original === saved && saved !== 'rgba(0, 0, 0, 0)';
    }));
  }
  assert.equal(await el('download-manager-open').locator('.dmh-manager-icon path').count(), 1);
  for (const batch of [false, true]) {
    await page.evaluate(isBatch => {
      const { downloads, notifyFile, notifyBatch } = window.fixture;
      downloads.persistenceError = '文件已保存，但下载历史未能写入：历史写入超时';
      downloads.batch.completed = downloads.batch.total = 1;
      if (isBatch) notifyBatch();
      else notifyFile('1');
    }, batch);
    assert.equal(await el('download-notice').locator('small').textContent(), 'File saved. History update timed out.');
  }
}

async function settings({ page, click, el }) {
  await page.setViewportSize({ width: 360, height: 740 });
  await click('download-tab-settings');
  const format = el('ugoira-format');
  assert.deepEqual(await format.locator('input').evaluateAll(options => options.map(o => o.value).sort()),
    ['gif', 'mp4', 'webm', 'zip']);
  await format.locator('input[value="webm"]').check();
  assert.equal(await page.evaluate(() => window.fixture.downloads.ugoiraSettings.format), 'webm');
  assert(await el('download-manager').evaluate(d => d.scrollWidth <= d.clientWidth));
  await page.setViewportSize({ width: 412, height: 740 });
  assert(await format.evaluate(e => e.getBoundingClientRect().top - e.previousElementSibling.getBoundingClientRect().bottom < 20));
  await format.locator('input[value="webm"]').press('ArrowRight');
  await el('ugoira-mp4-bitrate').waitFor();
  await format.locator('input[value="gif"]').check();
  await el('ugoira-gif-quality').waitFor();
  assert.equal(await el('ugoira-mp4-bitrate').isVisible(), false);
  await el('download-tab-settings').press('ArrowLeft');
  await el('download-pane-history').waitFor();
  await el('download-manager-title').click();
  assert(await el('download-manager').isVisible());
  await page.mouse.click(2, 2);
  await el('download-manager').waitFor({ state: 'hidden' });
  assert(await el('download-manager-open').evaluate(b => b === document.activeElement));
  await click('download-manager-open');
  await page.keyboard.press('Escape');
  await el('download-manager').waitFor({ state: 'hidden' });
}

async function historyPages({ page, click, el, name }) {
  const english = name === 'historyEn';
  await click('download-tab-history');
  await click('history-actions');
  await el('export-downloads').waitFor();
  await page.keyboard.press('Escape');
  await el('history-menu').waitFor({ state: 'hidden' });
  const list = el('download-history');
  const links = list.locator('a');
  const jump = el('history-page');
  const search = el('download-history-search');
  assert.match(await list.textContent(), english ? /No download history/ : /暂无下载记录/);
  await page.evaluate(() => window.fixture.downloads.importHistory(JSON.stringify(
    Array.from({ length: 101 }, (_, i) => ({
      id: String(i + 1), filename: (i % 2 ? 'Photo' : 'Clip') + i + '.jpg',
      downloadedAt: 2000 - i, url: 'https://cdn.donmai.us/' + i + '.jpg',
    })))));
  await links.first().waitFor();
  assert.equal(await links.count(), 50);
  assert.equal(await el('download-history-count').textContent(), english ? '1–50 of 101 records' : '第 1–50 条，共 101 条');
  assert(await el('history-prev').isDisabled());
  for (const [width, height] of [[1280, 840], [320, 568], [390, 700], [760, 580]]) {
    await page.setViewportSize({ width, height });
    const layout = await el('download-content').evaluate(content => {
      const rows = document.getElementById('dmh-download-history');
      return [content.scrollWidth - content.clientWidth, content.scrollHeight - content.clientHeight, rows.clientHeight];
    });
    assert(layout[0] <= 1 && layout[1] <= 1 && layout[2] >= 96, width + 'px: ' + layout);
  }
  await click('history-last');
  assert.equal(await links.count(), 1);
  assert.equal(await links.first().textContent(), '#101');
  assert(await el('history-next').isDisabled());
  for (const [value, expected] of [['0', '1'], ['oops', '1'], ['999', '3']]) {
    await jump.fill(value);
    await jump.press('Enter');
    assert.equal(await jump.inputValue(), expected);
  }
  await jump.fill('2');
  await jump.press('Enter');
  assert.equal(await links.first().textContent(), '#51');
  await el('history-size').selectOption('20');
  assert.equal(await jump.inputValue(), '3');
  assert.equal(await page.evaluate(() => window.GM_getValue('danbooru-masonry.downloadHistoryPageSize')), 20);
  await search.fill('photo');
  assert.equal(await jump.inputValue(), '1');
  assert.equal(await links.count(), 20);
  await click('history-next');
  assert.equal(await links.first().textContent(), '#42');
  await search.fill('nothing');
  assert.match(await list.textContent(), english ? /No matching downloads/ : /没有匹配/);
  assert(await el('history-pager').isHidden());
  await search.fill('');
  await click('history-last');
  await page.evaluate(() => window.fixture.downloads.clearHistory());
  await links.first().waitFor({ state: 'detached' });
  assert.equal(await jump.inputValue(), '1');
  assert(await el('history-pager').isHidden());
}

async function historyReturn({ page, click, el }) {
  await page.evaluate(async () => {
    const { downloads, app } = window.fixture;
    window.calls = [];
    app.adapter.getPost = async id => {
      window.calls.push(id);
      if (id === '78') return null;
      if (id === '79') await new Promise(resolve => { window.release = resolve; });
      return { ...app.posts[0], id };
    };
    await downloads.importHistory(JSON.stringify(Array.from({ length: 101 }, (_, i) => ({
      id: String(i + 1), filename: 'Photo_' + i + '.jpg', downloadedAt: 2000 - i,
      url: 'https://cdn.donmai.us/' + i + '.jpg',
    }))));
  });
  await click('download-tab-history');
  const link = id => page.locator('[data-dmh-open-post="' + id + '"]');
  const panel = el('download-manager');
  const list = el('download-history');
  const viewer = el('viewer');
  await link(1).click();
  await el('history-return').waitFor();
  assert.deepEqual(await page.evaluate(() => window.calls), []);
  await click('history-return');
  await panel.waitFor();
  await el('download-history-search').fill('Photo');
  await click('history-next');
  await link(77).evaluate(a => a.scrollIntoView({ block: 'center' }));
  const scroll = await list.evaluate(e => e.scrollTop);
  assert(scroll > 0);
  for (const close of [() => click('close'), () => page.keyboard.press('Escape'),
    () => viewer.click({ position: { x: 3, y: 3 } }), () => page.goBack()]) {
    await link(77).click();
    await el('history-return').waitFor();
    await close();
    await panel.waitFor();
    assert.equal(await el('download-history-search').inputValue(), 'Photo');
    assert.equal(await el('history-page').inputValue(), '2');
    assert.equal(await list.evaluate(e => e.scrollTop), scroll);
    assert(await link(77).evaluate(a => document.activeElement === a));
  }
  await page.goForward();
  await el('history-return').waitFor();
  await click('history-return');
  await panel.waitFor();
  await link(78).click();
  await page.waitForFunction(() => document.getElementById('dmh-history-message').textContent.includes('未找到'));
  assert(await panel.isVisible());
  await link(79).click();
  await link(77).click();
  await viewer.waitFor();
  await page.evaluate(() => window.release());
  assert.equal(await page.evaluate(() => window.fixture.app.viewerPost.id), '77');
  await click('close');
  await panel.waitFor();
  await link(79).click();
  await click('download-tab-settings');
  await page.evaluate(() => window.release());
  assert(await el('download-pane-settings').isVisible());
  assert(await viewer.isHidden());
}

async function historyBrowse({ page, click, el }) {
  await page.evaluate(async () => {
    const { downloads, app } = window.fixture;
    window.requestsById = [];
    app.adapter.getPost = async id => {
      window.requestsById.push(id);
      if (id === '105') return null;
      return { ...app.posts[0], id };
    };
    app.viewerWheelNavigation = true;
    window.record = n => ({
      id: String(n), filename: (n % 2 ? 'Photo' : 'Clip') + n + '.jpg',
      downloadedAt: 5000 - n, url: 'https://cdn.donmai.us/' + n + '.jpg',
    });
    await downloads.importHistory(JSON.stringify(Array.from({ length: 111 }, (_, i) => window.record(i + 1))));
  });
  const link = id => page.locator('[data-dmh-open-post="' + id + '"]');
  const position = el('history-position');
  const at = id => page.waitForFunction(n => window.fixture.app.viewerPost?.id === String(n), id);
  await click('download-tab-history');
  await el('download-history-search').fill('photo');
  await link(99).click();
  await at(99);
  assert.equal(await position.textContent(), '50 / 56');
  const length = await page.evaluate(() => history.length);
  await click('next');
  await at(101);
  await page.keyboard.press('ArrowLeft');
  await at(99);
  await el('viewer').dispatchEvent('wheel', { deltaY: 100 });
  await at(101);
  assert.deepEqual(await page.evaluate(() => window.requestsById), ['99', '101']);
  await page.evaluate(() => {
    const { downloads } = window.fixture;
    for (const n of [113, 114, 113]) downloads.upsertRecord({ ...window.record(n), downloadedAt: 6000 });
  });
  await page.keyboard.press('ArrowRight');
  await at(103);
  assert.equal(await position.textContent(), '52 / 56');
  await click('next');
  await page.waitForFunction(() => window.requestsById.includes('105'));
  await at(103);
  await click('next');
  await at(107);
  assert.equal(await page.evaluate(() => history.length), length);
  await page.goBack();
  await link(107).waitFor();
  assert(await link(107).evaluate(a => a === document.activeElement));
  assert.equal(await el('history-page').inputValue(), '2');
  assert.match(await el('history-new').textContent(), /有 1 条/);
  await page.goForward();
  await at(107);
  await click('history-return');
  await el('history-new').waitFor();
  await click('history-new');
  assert.equal(await el('history-page').inputValue(), '1');
  assert.equal(await el('download-history').locator('a').first().textContent(), '#113');
  await link(113).click();
  await at(113);
  assert(await el('prev').isDisabled());
  await page.evaluate(() => window.fixture.downloads.clearHistory());
  assert(await el('next').isDisabled());
  await click('close');
  await el('download-history').waitFor();
  assert.match(await el('download-history').textContent(), /暂无下载记录/);
}

async function historyNavigation({ page, click, el }) {
  await page.evaluate(() => {
    const { app, downloads } = window.fixture;
    window.record = id => ({ id: String(id), filename: 'photo.jpg', downloadedAt: 500 - id, url: 'https://cdn.donmai.us/' + id });
    downloads.applyHistory(Array.from({ length: 110 }, (_, i) => window.record(i + 1)));
    app.adapter.getPost = async id => Number(id) > 108 ? null : { ...app.posts[0], id };
  });
  await click('download-tab-history');
  const link = id => page.locator('[data-dmh-open-post="' + id + '"]');
  const panel = el('download-manager');
  const focused = node => node.evaluate(e => e === document.activeElement);
  const token = await page.evaluate(() => window.fixture.app.requestToken);
  await link(1).click();
  await click('history-return');
  await panel.waitFor();
  await el('download-history-search').fill('photo');
  await page.goForward();
  await page.waitForFunction(() => !history.state.dmh.downloadPostId);
  assert.equal(await page.evaluate(() => window.fixture.app.requestToken), token);
  assert(await el('download-pane-history').isVisible());

  // 初始记录的链接还在页面上，但历史已失效，下一帧才会重绘。
  await page.evaluate(() => {
    window.fixture.downloads.upsertRecord({ ...window.record(111), downloadedAt: 999 });
    document.querySelector('[data-dmh-open-post="1"]').click();
  });
  await el('history-return').waitFor();
  assert.equal(await el('history-position').textContent(), '2 / 111');
  await click('close');
  await panel.waitFor();
  await page.evaluate(() => {
    for (let i = 112; i <= 165; i++) window.fixture.downloads.upsertRecord({ ...window.record(i), downloadedAt: 1000 + i });
  });
  await link(165).waitFor();
  await page.goForward();
  await el('history-return').waitFor();
  assert.equal(await el('history-position').textContent(), '56 / 165');
  await click('next');
  assert.equal(await el('history-position').textContent(), '57 / 165');
  await click('close');
  await panel.waitFor();
  assert(await focused(link(2)));
  await el('history-last').press('Enter');
  assert(await focused(el('history-page')));
  await link(108).click();
  await click('next');
  await click('next');
  await page.waitForFunction(() => document.getElementById('dmh-next').disabled);
  assert(await focused(el('prev')));
  assert.equal(await page.evaluate(() => window.fixture.app.viewerPost.id), '108');
  await click('close');
  await panel.waitFor();
  await click('history-first');
  await page.evaluate(() => {
    const { downloads, app } = window.fixture;
    app.adapter.getPost = async () => { window.requestedRemovedPost = true; return null; };
    downloads.setRecords([]);
    downloads.notify({ history: true });
    document.querySelector('[data-dmh-open-post="165"]').click();
  });
  await el('history-message').waitFor();
  assert.match(await el('history-message').textContent(), /不在当前列表/);
  assert.equal(await page.evaluate(() => !!window.requestedRemovedPost), false);
  assert(await panel.isVisible());
}

async function historyUpdatesEn({ page, click, el }) {
  await page.evaluate(async () => {
    window.record = id => ({ id: String(id), filename: 'photo.jpg', downloadedAt: 30000 - id, url: 'https://cdn.donmai.us/' + id });
    await window.fixture.downloads.importHistory(JSON.stringify(Array.from({ length: 110 }, (_, i) => window.record(i + 1))));
  });
  await click('download-tab-history');
  const firstRow = el('download-history').locator('a').first();
  await firstRow.focus();
  await page.evaluate(() => window.fixture.downloads.importHistory(JSON.stringify([{ ...window.record(111), downloadedAt: 40000 }])));
  await page.waitForFunction(() => document.querySelector('#dmh-download-history a').textContent === '#111');
  assert.equal(await page.evaluate(() => document.activeElement.dataset.dmhOpenPost), '1');
  await el('download-history-search').fill('photo');
  await click('history-next');
  await page.evaluate(() => window.fixture.downloads.importHistory(JSON.stringify([{ ...window.record(112), filename: 'other.png' }])));
  assert(await el('history-new').isHidden());
  const add = id => page.evaluate(n => window.fixture.downloads.upsertRecord({
    ...window.record(n), downloadedAt: 40000 + n,
  }), id);
  await add(113);
  await click('history-first');
  assert.equal(await firstRow.textContent(), '#113');
  await click('history-next');
  await add(114);
  await click('download-manager-close');
  await click('download-manager-open');
  assert.equal(await firstRow.textContent(), '#114');
  assert(await el('history-new').isHidden());
  await page.setViewportSize({ width: 320, height: 510 });
  await page.evaluate(() => {
    const { downloads } = window.fixture;
    downloads.applyHistory(Array.from({ length: 18000 }, (_, i) => window.record(i + 1)));
    downloads.notify({ history: true });
  });
  await page.waitForFunction(() => document.getElementById('dmh-history-pages').textContent === '360');
  await click('history-last');
  await add(18001);
  await el('history-new').waitFor();
  assert(await el('download-content').evaluate(e => e.scrollHeight <= e.clientHeight + 1 && e.scrollWidth <= e.clientWidth + 1));
  assert(await el('history-pager').evaluate(e => e.getBoundingClientRect().bottom <= innerHeight));
}

async function templates({ page, click, el }) {
  await click('download-tab-settings');
  await click('download-settings-templates');
  const input = el('download-template-pixiv');
  const original = await input.inputValue();
  const tools = el('template-tools');
  await page.waitForTimeout(200);
  assert.match(await el('template-target').textContent(), /Pixiv/);
  const fanbox = el('download-template-fanbox');
  assert.equal(await tools.locator('button').count(), 6);
  const editor = el('download-editor');
  const preview = el('download-preview');
  assert.equal(await tools.locator('.dmh-download-preview').count(), 1);
  const initialPreview = await preview.textContent();
  assert.match(initialPreview, /^pixiv.*\.png$/);
  const checkResetLayout = async key => {
    const field = await el('download-template-' + key).boundingBox();
    const reset = await el('reset-' + key).boundingBox();
    const save = await el('download-save').boundingBox();
    assert(Math.abs(field.x + field.width - save.x - save.width) < 1);
    const inset = field.x + field.width - reset.x;
    assert(inset >= reset.width && inset <= 34);
    assert(reset.y >= field.y && reset.y + reset.height <= field.y + field.height);
    assert(await el('download-template-' + key).evaluate((e, inset) =>
      parseFloat(getComputedStyle(e).paddingRight) >= inset, inset));
    assert(await el('reset-' + key).getAttribute('aria-label'));
    assert(await preview.evaluate(e => e.scrollWidth <= e.clientWidth));
  };
  const field = await input.boundingBox();
  const dialog = await editor.boundingBox();
  const bubble = await tools.boundingBox();
  assert(dialog.width <= 640 && bubble.x > dialog.x + dialog.width);
  assert(bubble.x + bubble.width <= page.viewportSize().width);
  assert(await el('download-editor-title').isVisible());
  assert(await el('download-editor-close').isVisible());
  assert(await el('template-target').isHidden());
  assert(await el('reset-pixiv').isHidden());
  assert(await el('download-save').isEnabled());
  assert(await tools.locator('[data-token=username]').getAttribute('title'));
  assert(await tools.locator('[data-token=id]').getAttribute('title'));
  await fanbox.hover();
  await page.waitForFunction(() => document.getElementById('dmh-template-target').textContent.includes('Fanbox'));
  assert.match(await preview.textContent(), /^fanbox.*\.png$/);
  await input.fill('helloWORLD');
  assert.equal(await preview.textContent(), 'helloWORLD.png');
  assert(await el('reset-pixiv').isVisible());
  assert.deepEqual(await input.boundingBox(), field);
  await checkResetLayout('pixiv');
  await fanbox.hover();
  await page.waitForTimeout(200);
  assert.match(await el('template-target').textContent(), /Pixiv/);
  await input.evaluate(e => e.setSelectionRange(5, 10));
  await page.locator('[data-token=id]').click();
  assert.equal(await input.inputValue(), 'hello{id}');
  assert.equal(await preview.textContent(), 'hello12345.png');
  await input.press('Control+z');
  assert.equal(await input.inputValue(), 'helloWORLD');
  assert.deepEqual(await input.evaluate(e => [e.selectionStart, e.selectionEnd]), [5, 10]);
  await input.press('Tab');
  assert(await el('reset-pixiv').evaluate(e => e === document.activeElement));
  await page.keyboard.press('Enter');
  assert.equal(await preview.textContent(), initialPreview);
  assert(await el('reset-pixiv').isHidden());
  assert.equal(await input.inputValue(), original);
  await input.press('Control+z');
  assert(await el('reset-pixiv').isVisible());
  assert.equal(await input.inputValue(), 'helloWORLD');
  assert.equal(await preview.textContent(), 'helloWORLD.png');
  await input.fill('');
  await fanbox.focus();
  await click('download-save');
  assert(await input.evaluate(e => document.activeElement === e && !e.validity.valid));
  assert.equal(await preview.textContent(), await input.evaluate(e => e.validationMessage));
  await click('download-cancel');
  await click('download-settings-templates');
  assert.equal(await input.inputValue(), original);
  await page.setViewportSize({ width: 940, height: 400 });
  const last = el('download-template-danbooru');
  await last.focus();
  await page.waitForFunction(() => {
    const panel = document.getElementById('dmh-template-tools');
    const rect = panel.getBoundingClientRect();
    const field = panel.parentElement.querySelector('input').getBoundingClientRect();
    const arrow = parseFloat(getComputedStyle(panel, '::before').top);
    return rect.right <= innerWidth && rect.bottom <= innerHeight &&
      Math.abs(rect.top + arrow - field.top - field.height / 2) < 3;
  });
  await last.press('Tab');
  assert(await tools.evaluate(p => p.contains(document.activeElement)));
  await page.setViewportSize({ width: 360, height: 600 });
  await fanbox.fill('long_filename_'.repeat(10));
  await checkResetLayout('fanbox');
  assert.match(await preview.textContent(), /^long_filename_.*\.png$/);
  await fanbox.fill('demo');
  assert(await tools.evaluate(p => p.offsetWidth <= p.parentElement.clientWidth &&
    p.getBoundingClientRect().top >= p.parentElement.querySelector('input').getBoundingClientRect().bottom));
  await tools.locator('[data-token=artist]').click();
  assert.equal(await fanbox.inputValue(), 'demo{artist}');
  await fanbox.press('Control+Enter');
  await el('download-editor').waitFor({ state: 'hidden' });
  await click('download-settings-templates');
  assert.equal(await fanbox.inputValue(), 'demo{artist}');
  assert(await el('reset-fanbox').isVisible());
  await fanbox.focus();
  await click('download-template-reset');
  assert.match(await preview.textContent(), /^fanbox.*\.png$/);
  assert(await el('reset-fanbox').isHidden());
  await click('download-editor-close');
  await click('download-settings-templates');
  assert.equal(await fanbox.inputValue(), 'demo{artist}');
}

async function directory({ page, click, el }) {
  await click('edit-directory');
  await el('choose-directory').press('Enter');
  await page.waitForFunction(() => document.activeElement.id === 'dmh-choose-directory' &&
    document.getElementById('dmh-download-directory').textContent === 'Fixture');
  assert.equal(await page.evaluate(() => window.grants), 0);
  await page.evaluate(() => { window.permission = 'denied'; });
  await click('download-tab-manager');
  await click('select-downloads');
  await click('selection-all');
  await click('selection-download');
  await page.waitForFunction(() => window.grants === 1);
  await click('download-manager-open');
  await click('edit-directory');
  await page.waitForFunction(() => document.getElementById('dmh-directory-status').textContent.includes('拒绝'));
  assert.equal(await page.evaluate(() => window.requests.length), 0);
  await page.evaluate(() => { window.permission = 'granted'; });
  await el('grant-directory').press('Enter');
  await el('grant-directory').waitFor({ state: 'hidden' });
  assert.equal(await el('download-error').textContent(), '');
  assert.equal(await page.evaluate(() => document.activeElement.id), 'dmh-choose-directory');
  await page.evaluate(() => { window.permission = 'prompt'; window.dispatchEvent(new Event('focus')); });
  await el('grant-directory').waitFor();
}

async function restore({ page, click, el }) {
  await click('edit-directory');
  assert.match(await el('directory-status').textContent(), /无法恢复/);
  await click('download-tab-manager');
  await click('select-downloads');
  await click('selection-all');
  await click('selection-download');
  await page.waitForFunction(() => !document.getElementById('dmh-selection-download').disabled);
  assert.equal(await page.evaluate(() => window.requests.length), 0);
  await click('download-manager-open');
  await click('edit-directory');
  await click('browser-directory');
  await click('download-manager-close');
  await click('selection-download');
  await page.waitForFunction(() => window.requests.length === 1);
  await click('download-manager-open');
  await click('batch-stop');
  await page.waitForFunction(() => !window.fixture.downloads.batch.running);
}

async function archiveRetry({ page, click, el, name }) {
  await page.evaluate(() => {
    window.transfers = [];
    window.GM_xmlhttpRequest = options => {
      window.transfers.push(options);
      return { abort: () => options.onabort() };
    };
    for (const id of ['1', '2', '3']) {
      const button = document.createElement('button');
      button.id = 'dmh-test-card-' + id;
      button.dataset.downloadPostId = id;
      document.body.append(button);
    }
  });
  await click('select-downloads');
  await click('selection-all');

  await el('selection-bar').waitFor();
  await el('selection-options').press('Enter');
  await el('archive').press('Enter');
  await el('zip-name').press('Escape');
  await page.waitForFunction(() => document.activeElement?.id === 'dmh-selection-options');
  await el('selection-options').press('Enter');
  await el('archive').press('Enter');
  await el('confirm-start').press('Enter');
  await page.waitForFunction(() => window.transfers.length === 1);
  assert(await el('download-manager-open').evaluate(button => document.activeElement === button));
  assert.equal(await el('test-card-2').getAttribute('data-download-phase'), 'waitingZip');
  assert.equal(await el('test-card-1').getAttribute('aria-busy'), 'true');
  await page.evaluate(() => window.transfers[0].onload({ status: 200, response: new Blob(['image']) }));
  await page.waitForFunction(() => window.transfers.length === 2);
  assert.equal(await el('test-card-1').getAttribute('data-download-phase'), 'packed');
  await page.evaluate(() => window.transfers[1].onprogress({ loaded: 256 * 1024 * 1024 }));
  await el('selection-bar').waitFor();
  assert.equal(await el('test-card-1').getAttribute('aria-busy'), 'false');
  assert.equal(await page.evaluate(() => window.fixture.app.downloadSelection.scope.size), 3);
  await click('download-manager-open');
  await el('archive-retry').waitFor();
  assert.equal(await el('download-failure-badge').textContent(), '1');
  assert.equal(await el('archive-retry').textContent(), name.endsWith('En') ? 'Retry ZIP' : '重新打包');
  await page.evaluate(() => {
    window.GM_xmlhttpRequest = options => {
      queueMicrotask(() => options.onload({ status: 200, response: new Blob(['image']) }));
      return {};
    };
  });
  await click('archive-retry');
  await page.waitForFunction(() => window.requests.length === 1);
  await page.evaluate(() => window.requests[0].onload());
  await page.waitForFunction(() => !window.fixture.downloads.batch.running);
  assert.equal(await el('test-card-1').getAttribute('data-download-icon-state'), 'downloaded');
  await el('archive-failure').waitFor({ state: 'hidden' });
  assert.equal(await el('download-failure-badge').isVisible(), false);
}

async function archiveFiles({ page }) {
  const result = await page.evaluate(async () => {
    // The context is disposable. Exercise native FileSystemWritableFileStream without a picker.
    const root = await navigator.storage.getDirectory();
    const dir = await root.getDirectoryHandle('archive-test', { create: true });
    window.showDirectoryPicker = async () => dir;
    window.GM_xmlhttpRequest = options => {
      queueMicrotask(() => options.onload({ status: 200, response: new Blob([options.url]) }));
      return {};
    };
    const { app, downloads } = window.fixture;
    const second = new downloads.constructor({ broadcastChannel: null });
    await Promise.all([downloads.ready(), second.ready()]);
    await downloads.chooseDirectory();
    await second.chooseDirectory();
    const run = (manager, index) => manager.downloadArchive([
      { post: app.posts[index], filename: '图.jpg' },
    ], 'test');
    await Promise.all([run(downloads, 0), run(second, 1)]);
    const contents = [];
    for (const name of ['test.zip', 'test (1).zip']) {
      const file = await (await dir.getFileHandle(name)).getFile();
      const data = new DataView(await file.arrayBuffer());
      const end = data.byteLength - 22;
      const central = data.getUint32(end + 16, true);
      const size = data.getUint32(central + 24, true);
      const start = 30 + data.getUint16(26, true) + data.getUint16(28, true);
      contents.push(new TextDecoder().decode(new Uint8Array(data.buffer, start, size)));
    }
    await Promise.all([downloads.redownload(app.posts[0], 'same.jpg'), second.redownload(app.posts[1], 'same.jpg')]);
    const singles = await Promise.all(['same.jpg', 'same (1).jpg'].map(async name =>
      (await (await dir.getFileHandle(name)).getFile()).text()));
    return [contents.sort(), singles.sort()];
  });
  const expected = ['https://cdn.donmai.us/1.jpg', 'https://cdn.donmai.us/2.jpg'];
  assert.deepEqual(result, [expected, expected]);
}

async function archiveStream({ page }) {
  const result = await page.evaluate(async () => {
    const { downloads, app } = window.fixture;
    const media = new Blob([new Uint8Array(8 * 1024 * 1024)]);
    let bytes = 0, maxWrite = 0, closed = false, aborted = false;
    window.GM_xmlhttpRequest = options => {
      queueMicrotask(() => options.onload({ status: 200, response: media }));
      return {};
    };
    window.showDirectoryPicker = async () => ({
      name: 'Stream',
      queryPermission: async () => 'granted',
      getFileHandle: async (_, options) => {
        if (!options?.create) throw new DOMException('missing', 'NotFoundError');
        return { getFile: async () => ({ size: 0 }), createWritable: async () => ({
          write: async chunk => {
            bytes += chunk.byteLength;
            maxWrite = Math.max(maxWrite, chunk.byteLength);
            if (closed) downloads.stopBatch();
          },
          close: async () => { closed = true; },
          abort: async () => { aborted = true; },
        }) };
      },
    });
    await downloads.chooseDirectory();
    const items = Array.from({ length: 8 }, (_, i) => ({
      post: { ...app.posts[0], id: String(i + 10) }, filename: 'test.jpg',
    }));
    const start = performance.now();
    await downloads.downloadArchive(items, 'test');
    const elapsed = Math.round(performance.now() - start);
    const size = bytes;
    await downloads.downloadArchive([{ post: app.posts[0], filename: 'cancel.jpg' }], 'cancel');
    return { elapsed, size, maxWrite, aborted, closed, saved: downloads.records.length, canceled: downloads.batch.canceled };
  });
  assert(result.size > 64 * 1024 * 1024 && result.maxWrite <= 524288);
  assert(result.closed && result.aborted && result.saved === 8 && result.canceled === 1);
  console.log('64 MiB ZIP (mock directory), ms:', result.elapsed, 'largest write:', result.maxWrite);
}

async function archive({ page, click, el, name }) {
  await page.setViewportSize({ width: 360, height: 700 });
  await page.evaluate(() => {
    window.GM_xmlhttpRequest = options => {
      queueMicrotask(() => options.onload({ status: 200, response: new Blob([options.url]) }));
      return { abort: () => options.onabort() };
    };
  });
  assert.equal(await el('batch-progress').isVisible(), false);
  await click('download-tab-settings');
  await el('batch-mode').locator('input[value="zip"]').check();
  assert.equal(await page.evaluate(() => window.GM_getValue('danbooru-masonry.batchZip')), true);
  await click('download-tab-manager');
  await click('select-downloads');
  await click('selection-all');
  await click('selection-download');

  assert.equal(await el('confirm-pending').textContent(), '3');
  assert.equal(await el('confirm-title').textContent(), name === 'archiveEn' ? 'Download as ZIP' : '打包为 ZIP');
  assert(await el('batch-confirm').evaluate(d => d.scrollWidth <= d.clientWidth));
  await el('zip-name').fill('Fixture.zip');
  await click('confirm-start');
  await page.waitForFunction(() => window.requests.length || !window.fixture.downloads.batch.running);
  assert.deepEqual(await page.evaluate(async () => {
    const req = window.requests[0];
    if (!req) return window.fixture.downloads.failures.size;
    const signature = new Uint8Array(await (await fetch(req.url)).arrayBuffer()).slice(0, 4);
    const result = [req.name, ...signature, window.fixture.downloads.records.length];
    req.onload();
    return result;
  }), ['Fixture.zip', 80, 75, 3, 4, 0]);
  await page.waitForFunction(() => window.fixture.downloads.records.length === 3);
  await page.waitForFunction(() => document.querySelector('#dmh-download-notice small').textContent.includes('Fixture.zip'));
  await click('selection-toggle');
  await click('selection-all');

  await click('selection-options');
  await click('archive');
  assert(await el('zip-saved').isChecked());
  assert(await el('confirm-start').isEnabled());
  await el('zip-saved').uncheck();
  assert(await el('confirm-start').isDisabled());
  await el('zip-saved').check();
  assert.equal(await el('confirm-pending').textContent(), '3');
  await el('zip-name').press('Escape');
  assert.equal(await el('batch-confirm').isVisible(), false);
  await click('download-manager-open');
  await click('download-tab-history');
  await el('download-history-search').fill('Fixture.zip');
  await page.waitForFunction(() => document.querySelectorAll('#dmh-download-history li small').length === 3);
}

async function skipSaved({ page, click, el }) {
  await page.evaluate(async () => {
    const { downloads, app } = window.fixture;
    await downloads.chooseDirectory();
    app.posts = app.posts.slice(0, 2);
    downloads.upsertRecord({ id: '1', filename: 'one.jpg', downloadedAt: 1, url: app.posts[0].fileUrl });
  });
  await click('download-tab-settings');
  await el('skip-downloaded').evaluate(b => b.click());
  await click('download-tab-manager');
  await click('select-downloads');
  await page.evaluate(() => {
    const { app } = window.fixture;
    app.downloadSelection.restore(app.posts.slice(0, 1));
  });
  await click('selection-download');
  assert.match(await el('download-notice').textContent(), /已跳过 1/);
  assert.deepEqual(await page.evaluate(() => [window.grants, window.fixture.app.downloadSelection.scope.size]), [0, 1]);
  await click('selection-all');
  await click('selection-options');
  await click('archive');
  assert.equal(await el('confirm-pending').textContent(), '1');
  await page.evaluate(() => {
    const { downloads } = window.fixture;
    // 模拟另一个标签页在授权期间清空历史，确认范围不能扩大。
    downloads.prepareDirectory = () => downloads.clearHistory();
    downloads.downloadArchive = async items => { window.sent = items.map(item => item.post.id); };
  });
  await click('confirm-start');
  await page.waitForFunction(() => window.sent);
  assert.deepEqual(await page.evaluate(() => window.sent), ['2']);
}

async function tagSelection({ page, click, el }) {
  await click('download-manager-close');
  await page.evaluate(() => {
    const { app, showViewer } = window.fixture;
    app.done = true;
    app.viewerUseOriginal = false;
    app.viewerTagsOpen = true;
    app.posts[0].tagGroups.general = ['blue_eyes', 'long_hair'];
    app.posts[0].tagGroups.artist = ['example_artist'];
    app.translations.translate = () => '译文';
    showViewer(app, 0);
  });
  for (const [tag, text] of [['blue_eyes', 'blue_eyes'], ['blue_eyes', '译文'], ['example_artist', 'example_artist']]) {
    const link = page.locator('[data-viewer-tag="' + tag + '"]');
    await link.waitFor();
    await page.keyboard.down('Alt');
    const box = await link.evaluate((a, name) => {
      const range = document.createRange();
      const start = a.textContent.indexOf(name);
      range.setStart(a.firstChild, start);
      range.setEnd(a.firstChild, start + name.length);
      const { left, right, top, height } = range.getBoundingClientRect();
      return [left, right, top + height / 2];
    }, text);
    await page.mouse.move(box[0] + 1, box[2]);
    await page.mouse.down();
    await page.mouse.move(box[1] - 1, box[2], { steps: 8 });
    await page.mouse.up();
    await page.keyboard.up('Alt');
    assert.equal(await page.evaluate(() => getSelection().toString()), text);
    assert(await el('viewer').isVisible());
    assert.equal(page.context().pages().length, 1);
  }
}

async function viewerSwipe({ page, click, el }) {
  await click('download-manager-close');
  await page.setViewportSize({ width: 400, height: 720 });
  await page.evaluate(() => {
    const { app, showViewer } = window.fixture;
    app.done = true;
    app.viewerUseOriginal = false;
    app.posts.forEach((post, i) => {
      post.thumbnailUrl = post.viewerUrl = 'data:image/svg+xml,' + encodeURIComponent(
        `<svg xmlns="http://www.w3.org/2000/svg" width="600" height="600"><rect width="100%" height="100%" fill="rgb(${i * 100},0,0)"/></svg>`);
    });
    showViewer(app, 0);
  });
  const img = el('viewer-img');
  await img.waitFor();
  const session = await page.context().newCDPSession(page);
  const touch = (type, ...touchPoints) => session.send('Input.dispatchTouchEvent', { type, touchPoints });
  const start = (y = 360) => touch('touchStart', { x: 200, y });
  const move = (x, y = 360) => touch('touchMove', { x, y });
  const finish = async index => {
    await touch('touchEnd');
    await page.evaluate(() => Promise.all(document.getAnimations().filter(a =>
      a.effect.target?.id === 'dmh-viewer-img').map(a => a.finished)));
    await page.waitForFunction(i => window.fixture.app.viewerIndex === i &&
      !document.querySelector('.dmh-swipe-preview') && !document.querySelector('#dmh-viewer-img').style.translate, index);
    assert(await el('viewer').isVisible());
  };
  await start();
  await move(340);
  await finish(0);
  await start();
  await move(180, 220);
  await finish(0);
  await start();
  await move(145);
  await page.waitForTimeout(180);
  await finish(0);
  await start();
  await move(60);
  const preview = page.locator('.dmh-swipe-preview');
  await preview.waitFor();
  assert.equal((await img.boundingBox()).x, -140);
  assert.equal((await preview.boundingBox()).x, 260);
  await finish(1);
  assert.equal(await page.evaluate(() => window.fixture.app.viewerChromeHidden), false);
  await start();
  await move(265);
  await finish(0);
  await start();
  await move(60);
  await touch('touchCancel');
  assert.equal(await preview.count(), 0);
  await start();
  await move(75);
  await touch('touchStart', { x: 75, y: 360 }, { x: 220, y: 350 });
  await finish(0);
  await page.touchscreen.tap(200, 360);
  assert(await page.evaluate(() => window.fixture.app.viewerChromeHidden));
  await page.touchscreen.tap(200, 360);
  await start();
  await move(60);
  await touch('touchEnd');
  await page.keyboard.press('Escape');
  await el('viewer').waitFor({ state: 'hidden' });
  await page.waitForTimeout(220);
  assert(await el('viewer').isHidden());
  await page.evaluate(() => window.fixture.showViewer(window.fixture.app, 0));
  await click('zoom-toggle');
  await start();
  await move(60);
  await finish(0);
  assert(await page.evaluate(() => window.fixture.app.zoomX < 0));
  await click('zoom-toggle');
  await page.mouse.move(200, 360);
  await page.mouse.down();
  await page.mouse.move(40, 360, { steps: 5 });
  await page.mouse.up();
  assert(await img.evaluate(node => node.draggable && !node.style.translate));
  assert.equal(await page.evaluate(() => window.fixture.app.viewerIndex), 0);
  await page.evaluate(() => {
    const { app, showViewer } = window.fixture;
    app.posts[0].playbackUrl = 'data:video/mp4,';
    showViewer(app, 0);
  });
  const box = await el('viewer-video').boundingBox();
  const controls = box.y + box.height - 24;
  await start(controls);
  await move(50, controls);
  await finish(0);
  await start();
  await move(50);
  await finish(1);
}

async function touchBadges({ page, click, el }) {
  await page.evaluate(() => {
    const { app, downloads, appendCards } = window.fixture;
    downloads.upsertRecord({ id: '1', filename: 'one.jpg', downloadedAt: 1, url: app.posts[0].fileUrl });
    appendCards(app, app.posts.slice(0, 1), 0, () => {});
    document.getElementById('dmh-grid').style.height = '320px';
    document.querySelector('.dmh-card').style.height = '280px';
  });
  await click('download-manager-close');
  const card = page.locator('.dmh-card').first();
  const badge = card.locator('.dmh-downloaded svg:first-child');
  const arrow = card.locator('.lucide-download-icon');
  const source = card.locator('.dmh-card-source-button');
  assert(await badge.isVisible());
  assert(await source.isVisible());
  await click('settings-toggle');
  const size = el('card-action-size');
  assert.equal(await size.inputValue(), 'auto');
  for (const [value, width, icon] of [
    ['tiny', 26, 20], ['small', 30, 24], ['medium', 35, 26],
    ['big', 40, 30], ['huge', 48, 36], ['auto', 40, 30],
  ]) {
    await size.selectOption(value);
    assert.equal(await source.evaluate(b => b.offsetWidth), width);
    assert.equal(await badge.evaluate(b => b.getBoundingClientRect().width), icon);
    assert.equal(await page.evaluate(() => window.GM_getValue('danbooru-masonry.cardActionSize')), value);
  }
  await el('show-thumbnail-buttons').evaluate(b => b.click());
  assert(await badge.isVisible());
  assert.equal(await source.isVisible(), false);
  assert(await card.locator('.dmh-card-actions').evaluate(e => e.inert));
  await click('settings-close');
  await click('download-manager-open');
  await click('download-tab-settings');
  await el('show-downloaded').evaluate(b => b.click());
  assert.equal(await badge.isVisible(), false);
  assert.equal(await arrow.isVisible(), false);
  await click('download-manager-close');
  await click('settings-toggle');
  await el('show-thumbnail-buttons').evaluate(b => b.click());
  await click('settings-close');
  assert(await arrow.isVisible());
  assert.equal(await badge.isVisible(), false);
  await arrow.tap();
  await page.waitForFunction(() => window.requests.length === 1);
  await page.evaluate(() => window.requests[0].onerror({ error: 'network' }));
  await card.locator('.dmh-download-failed').waitFor();
  assert(await page.evaluate(() => window.fixture.downloads.has('1')));
  await click('notice-tasks');
  await page.locator('[data-dmh-dismiss-failed="1"]').click();
  assert(await arrow.isVisible());
}

async function singleRecovery({ page, click, el }) {
  const storageKey = 'danbooru-masonry.queue.v1.single';
  const saved = () => page.evaluate(key => {
    const value = JSON.parse(sessionStorage.getItem(key) || '[]');
    return Array.isArray(value) ? value : [value];
  }, storageKey);
  const reload = async () => {
    await page.reload();
    await page.evaluate(installMocks);
    await page.evaluate(instrumented);
    await page.evaluate(mount, 'singleRecovery');
    assert.equal(await el('download-manager').isVisible(), false);
    await click('download-manager-open');
  };
  const cards = async () => {
    await click('download-manager-close');
    await page.evaluate(() => {
      const { app, appendCards } = window.fixture;
      appendCards(app, app.posts, 0, () => {});
      document.getElementById('dmh-grid').style.height = '320px';
      document.querySelectorAll('.dmh-card').forEach(card => { card.style.height = '280px'; });
    });
  };
  const tap = id => page.evaluate(cardId => {
    const button = document.querySelector(`.dmh-card[data-id="${cardId}"] .dmh-card-download-button`);
    if (!button) throw new Error('missing card ' + cardId);
    button.click();
  }, id);

  await cards();
  await tap('1');
  await page.waitForFunction(() => window.requests.length === 1);
  await reload();
  assert(await el('recovery').isVisible());
  // 不点「继续下载」或「忽略」，直接下载 B。
  await cards();
  await tap('2');
  await page.waitForFunction(() => window.requests.length === 1);
  assert.deepEqual((await saved()).map(queue => queue.ids), [['1'], ['2']]);
  await page.evaluate(() => window.requests[0].onload());
  await page.waitForFunction(() => window.fixture.downloads.has('2'));
  await page.waitForFunction(key => JSON.parse(sessionStorage.getItem(key) || '[]').length === 1, storageKey);
  assert.deepEqual((await saved()).map(queue => queue.ids), [['1']]);
  // B 已完成，再次刷新仍应提示恢复 A。
  await reload();
  assert(await el('recovery').isVisible());
  assert.equal(await page.evaluate(() => window.requests.length), 0);

  // 再次直接下载 B，并在 B 下载中忽略旧任务 A。
  await cards();
  await tap('2');
  await page.waitForFunction(() => window.requests.length === 1);
  assert.deepEqual((await saved()).map(queue => queue.ids), [['1'], ['2']]);
  await click('download-manager-open');
  assert(await el('recovery').isVisible());
  await click('recovery-dismiss');
  assert(!(await el('recovery').isVisible()));
  assert.deepEqual((await saved()).map(queue => queue.ids), [['2']]);
  // 忽略 A 后刷新，正在下载的 B 仍可恢复，继续后只下载 B。
  await reload();
  assert(await el('recovery').isVisible());
  assert.deepEqual((await saved()).map(queue => queue.ids), [['2']]);
  await click('recovery-start');
  await page.waitForFunction(() => window.requests.length === 1);
  assert.match(await page.evaluate(() => window.requests[0].url), /\/2\.jpg$/);
  assert(!(await el('recovery').isVisible()));
  await page.evaluate(() => window.requests[0].onload());
  await page.waitForFunction(() => window.fixture.downloads.has('2'));
  await page.waitForFunction(key => !sessionStorage.getItem(key), storageKey);

  // A、B 都未完成时刷新，继续下载应同时恢复两者。
  await reload();
  assert(!(await el('recovery').isVisible()));
  await cards();
  await tap('1');
  await page.waitForFunction(() => window.requests.length === 1);
  await reload();
  assert(await el('recovery').isVisible());
  await cards();
  await tap('2');
  await page.waitForFunction(() => window.requests.length === 1);
  assert.deepEqual((await saved()).map(queue => queue.ids), [['1'], ['2']]);
  await reload();
  assert(await el('recovery').isVisible());
  assert.deepEqual((await saved()).map(queue => queue.ids), [['1'], ['2']]);
  await click('recovery-start');
  await page.waitForFunction(() => window.requests.length === 2);
  assert.deepEqual(await page.evaluate(() => window.requests.map(request => request.url).sort()), [
    'https://cdn.donmai.us/1.jpg', 'https://cdn.donmai.us/2.jpg',
  ]);
  assert(!(await el('recovery').isVisible()));
  await page.evaluate(() => { for (const request of window.requests) request.onload(); });
  await page.waitForFunction(() => window.fixture.downloads.has('1') && window.fixture.downloads.has('2'));
  await page.waitForFunction(key => !sessionStorage.getItem(key), storageKey);
  assert.deepEqual(await saved(), []);
}

async function mixedRecovery({ page, click, el }) {
  const singleKey = 'danbooru-masonry.queue.v1.single';
  const batchKey = 'danbooru-masonry.queue.v1';
  const reload = async () => {
    await page.reload();
    await page.evaluate(installMocks);
    await page.evaluate(instrumented);
    await page.evaluate(mount, 'mixedRecovery');
    assert.equal(await el('download-manager').isVisible(), false);
    await click('download-manager-open');
  };
  // 先启动包含帖子 1-3 的批量队列，请求保持挂起。
  await click('select-downloads');
  await click('selection-all');
  await click('selection-download');
  await page.waitForFunction(key => !!sessionStorage.getItem(key), batchKey);
  await page.waitForFunction(() => window.requests.length === 1);
  // 再手动下载不在批量队列中的帖子 4，留下同时待恢复的单张和批量记录。
  await page.evaluate(() => {
    const { app, appendCards } = window.fixture;
    app.posts.push({ ...app.posts[0], id: '4', fileUrl: 'https://cdn.donmai.us/4.jpg' });
    appendCards(app, app.posts, 0, () => {});
    document.querySelector('.dmh-card[data-id="4"] .dmh-card-download-button').click();
  });
  await page.waitForFunction(() => window.requests.length === 2);
  assert.deepEqual(await page.evaluate(key => JSON.parse(sessionStorage.getItem(key)).map(queue => queue.ids),
    singleKey), [['4']]);

  await reload();
  assert(await el('recovery').isVisible());
  assert.deepEqual(await page.evaluate(key => JSON.parse(sessionStorage.getItem(key)).map(queue => queue.ids),
    singleKey), [['4']]);
  await page.evaluate(() => {
    const { app, downloads } = window.fixture;
    window.getPostCalls = [];
    app.adapter.getPost = async id => {
      window.getPostCalls.push(id);
      throw new Error('offline');
    };
    downloads.upsertRecord({
      id: '4', filename: 'new-4.jpg', downloadedAt: Date.now(), url: 'https://cdn.donmai.us/4.jpg',
    });
  });
  // 单张已有新下载记录且帖子接口不可用，仍应跳过并清除它，让后面的批量队列继续启动。
  await click('recovery-start');
  await page.waitForFunction(() => window.requests.length === 1);
  assert.match(await page.evaluate(() => window.requests[0].url), /\/1\.jpg$/);
  assert.deepEqual(await page.evaluate(() => window.getPostCalls), []);
  assert.equal(await page.evaluate(key => sessionStorage.getItem(key), singleKey), null);
  assert.deepEqual(await page.evaluate(key => JSON.parse(sessionStorage.getItem(key)).ids, batchKey), ['1', '2', '3']);
  await page.evaluate(() => window.requests[0].onload());
  await page.waitForFunction(() => window.requests.length === 2);
  assert.match(await page.evaluate(() => window.requests[1].url), /\/2\.jpg$/);
  await page.evaluate(() => window.requests[1].onload());
  await page.waitForFunction(() => window.requests.length === 3);
  assert.match(await page.evaluate(() => window.requests[2].url), /\/3\.jpg$/);
  await page.evaluate(() => window.requests[2].onload());
  await page.waitForFunction(() => !window.fixture.downloads.batch.running);
  assert.equal(await page.evaluate(() => window.fixture.downloads.batch.skipped), 0);
  assert.equal(await page.evaluate(() => window.fixture.downloads.batch.completed), 3);
  assert.equal(await page.evaluate(key => sessionStorage.getItem(key), singleKey), null);
  assert.equal(await page.evaluate(key => sessionStorage.getItem(key), batchKey), null);

  await reload();
  assert(!(await el('recovery').isVisible()));
  assert.equal(await page.evaluate(() => window.requests.length), 0);
}

async function singleMetadata({ page, click, el }) {
  const singleKey = 'danbooru-masonry.queue.v1.single';
  const reload = async () => {
    await page.reload();
    await page.evaluate(installMocks);
    await page.evaluate(instrumented);
    await page.evaluate(mount, 'singleMetadata');
    assert.equal(await el('download-manager').isVisible(), false);
    await click('download-manager-open');
  };
  await click('download-manager-close');
  await page.evaluate(() => {
    const { app, downloads, appendCards } = window.fixture;
    app.downloadFilenameTemplates.danbooru = 'first-{postid}';
    downloads.ugoiraSettings.format = 'gif';
    appendCards(app, app.posts, 0, () => {});
    document.querySelector('.dmh-card[data-id="1"] .dmh-card-download-button').click();
  });
  await page.waitForFunction(() => window.requests.length === 1);
  // A 还在下载时，B 已有成功记录（模拟时间戳晚于本次重下开始），随后切换模板和动图设置手动重下 B。
  const oldSavedAt = await page.evaluate(() => {
    const { app, downloads } = window.fixture;
    const downloadedAt = Date.now() + 60000;
    downloads.upsertRecord({ id: '2', filename: 'old-2.jpg', downloadedAt, url: app.posts[1].fileUrl });
    app.downloadFilenameTemplates.danbooru = 'second-{postid}';
    downloads.ugoiraSettings.format = 'webm';
    document.querySelector('.dmh-card[data-id="2"] .dmh-card-download-button').click();
    return downloadedAt;
  });
  await page.waitForFunction(() => window.requests.length === 2);
  const saved = await page.evaluate(key => JSON.parse(sessionStorage.getItem(key)), singleKey);
  assert.equal(saved.length, 2);
  assert.deepEqual(saved.map(queue => queue.ids), [['1'], ['2']]);
  assert.deepEqual(saved.map(queue => queue.templates.danbooru), ['first-{postid}', 'second-{postid}']);
  assert.deepEqual(saved.map(queue => queue.settings.format), ['gif', 'webm']);
  assert(saved[1].created >= saved[0].created);
  assert(oldSavedAt > saved[1].created);
  assert.deepEqual(saved[1].known, { '2': { downloadedAt: oldSavedAt, filename: 'old-2.jpg' } });

  await reload();
  assert(await el('recovery').isVisible());
  assert.equal(await page.evaluate(() => window.requests.length), 0);
  // 刷新后 B 旧成功记录仍在历史中，时间戳晚于本次重下开始；快照未变化，不能算这次已完成。
  await page.evaluate(savedAt => {
    const { app, downloads } = window.fixture;
    downloads.upsertRecord({ id: '2', filename: 'old-2.jpg', downloadedAt: savedAt, url: app.posts[1].fileUrl });
  }, oldSavedAt);
  await click('recovery-start');
  await page.waitForFunction(() => window.requests.length === 2);
  const resumed = await page.evaluate(() => window.requests.map(request => ({ name: request.name, url: request.url })));
  const byUrl = Object.fromEntries(resumed.map(item => [item.url, item.name]));
  assert.equal(byUrl['https://cdn.donmai.us/1.jpg'], 'first-1.jpg');
  assert.equal(byUrl['https://cdn.donmai.us/2.jpg'], 'second-2.jpg');
  await page.evaluate(() => { for (const request of window.requests) request.onload(); });
  await page.waitForFunction(key => !sessionStorage.getItem(key), singleKey);
  await page.waitForFunction(() => window.fixture.downloads.has('1') && window.fixture.downloads.has('2'));
  assert(!(await el('recovery').isVisible()));
}

async function unloadReset({ page, click, el }) {
  const singleKey = 'danbooru-masonry.queue.v1.single';
  const tap = id => page.evaluate(cardId => {
    document.querySelector(`.dmh-card[data-id="${cardId}"] .dmh-card-download-button`).click();
  }, id);
  await click('download-manager-close');
  await page.evaluate(() => {
    const { app, appendCards } = window.fixture;
    appendCards(app, app.posts, 0, () => {});
  });
  await tap('1');
  await page.waitForFunction(() => window.requests.length === 1);
  assert(await page.evaluate(key => !!sessionStorage.getItem(key), singleKey));
  // 模拟进入前进后退缓存后返回，再主动取消。
  await page.evaluate(() => {
    window.dispatchEvent(new Event('pagehide'));
    window.dispatchEvent(new Event('pageshow'));
  });
  await tap('1');
  await page.waitForFunction(() => !window.fixture.downloads.isDownloading('1'));
  await page.waitForFunction(key => !sessionStorage.getItem(key), singleKey);

  // 取消刷新：Chrome 原生确认框选择留在此页时只触发 beforeunload，没有 focus/pageshow/visibilitychange。
  await tap('2');
  await page.waitForFunction(() => window.requests.length === 2);
  assert(await page.evaluate(key => !!sessionStorage.getItem(key), singleKey));
  await page.evaluate(() => { window.dispatchEvent(new Event('beforeunload')); });
  await page.evaluate(() => new Promise(resolve => setTimeout(resolve, 20)));
  await tap('2');
  await page.waitForFunction(() => !window.fixture.downloads.isDownloading('2'));
  await page.waitForFunction(key => !sessionStorage.getItem(key), singleKey);

  // 真正离开：pagehide 后请求被中断，记录应保留给下一页面恢复。
  await tap('3');
  await page.waitForFunction(() => window.requests.length === 3);
  await page.evaluate(() => {
    window.dispatchEvent(new Event('pagehide'));
    window.requests[2].onerror({ error: 'USER_CANCELED' });
  });
  await page.waitForFunction(() => !window.fixture.downloads.isDownloading('3'));
  assert.deepEqual(await page.evaluate(key => JSON.parse(sessionStorage.getItem(key)).map(queue => queue.ids),
    singleKey), [['3']]);

  await page.reload();
  await page.evaluate(installMocks);
  await page.evaluate(instrumented);
  await page.evaluate(mount, 'unloadReset');
  await click('download-manager-open');
  assert(await el('recovery').isVisible());
  assert.equal(await page.evaluate(() => window.requests.length), 0);
  await click('recovery-dismiss');
  assert(!(await el('recovery').isVisible()));
  assert.equal(await page.evaluate(key => sessionStorage.getItem(key), singleKey), null);
}

async function storageIsolation({ page, click, el }) {
  const singleKey = 'danbooru-masonry.queue.v1.single';
  const batchKey = 'danbooru-masonry.queue.v1';
  const reload = async () => {
    await page.reload();
    await page.evaluate(installMocks);
    await page.evaluate(instrumented);
    await page.evaluate(mount, 'storageIsolation');
    assert.equal(await el('download-manager').isVisible(), false);
    await click('download-manager-open');
  };
  const cards = async () => {
    await click('download-manager-close');
    await page.evaluate(() => {
      const { app, appendCards } = window.fixture;
      appendCards(app, app.posts, 0, () => {});
    });
  };

  // 批量记录有效、单张记录 JSON 损坏：仍提示并恢复批量队列。
  await click('select-downloads');
  await click('selection-all');
  await click('selection-download');
  await page.waitForFunction(key => !!sessionStorage.getItem(key), batchKey);
  await page.waitForFunction(() => window.requests.length === 1);
  await page.evaluate(key => sessionStorage.setItem(key, '{broken'), singleKey);
  await reload();
  assert(await el('recovery').isVisible());
  await click('recovery-start');
  for (let i = 0; i < 3; i++) {
    await page.waitForFunction(count => window.requests.length > count, i);
    assert.match(await page.evaluate(index => window.requests[index].url, i), new RegExp('\\/' + (i + 1) + '\\.jpg$'));
    await page.evaluate(index => window.requests[index].onload(), i);
  }
  await page.waitForFunction(() => !window.fixture.downloads.batch.running);
  assert.equal(await page.evaluate(key => sessionStorage.getItem(key), batchKey), null);
  await reload();
  assert(!(await el('recovery').isVisible()));

  // 单张记录有效、批量记录 JSON 损坏：仍提示并恢复单张任务。
  await page.evaluate(() => sessionStorage.clear());
  await cards();
  await page.evaluate(() => document.querySelector('.dmh-card[data-id="1"] .dmh-card-download-button').click());
  await page.waitForFunction(() => window.requests.length === 1);
  assert(await page.evaluate(key => !!sessionStorage.getItem(key), singleKey));
  await page.evaluate(key => sessionStorage.setItem(key, 'not json'), batchKey);
  await reload();
  assert(await el('recovery').isVisible());
  await click('recovery-start');
  await page.waitForFunction(() => window.requests.length === 1);
  assert.match(await page.evaluate(() => window.requests[0].url), /\/1\.jpg$/);
  await page.evaluate(() => window.requests[0].onload());
  await page.waitForFunction(key => !sessionStorage.getItem(key), singleKey);
  assert(!(await el('recovery').isVisible()));
  await reload();
  assert(!(await el('recovery').isVisible()));

  // 首条单张记录写入失败后，下一条新任务仍应正常记录并可恢复。
  await page.evaluate(() => sessionStorage.clear());
  await cards();
  await page.evaluate(() => {
    const original = Storage.prototype.setItem;
    let failSingle = true;
    Storage.prototype.setItem = function setItem(key, value) {
      if (failSingle && String(key).endsWith('.single')) {
        failSingle = false;
        throw new DOMException('QuotaExceededError', 'QuotaExceededError');
      }
      return original.call(this, key, value);
    };
    document.querySelector('.dmh-card[data-id="1"] .dmh-card-download-button').click();
  });
  await page.waitForFunction(() => window.requests.length === 1);
  await page.waitForFunction(key => !sessionStorage.getItem(key), singleKey);
  await page.evaluate(() => document.querySelector('.dmh-card[data-id="2"] .dmh-card-download-button').click());
  await page.waitForFunction(() => window.requests.length === 2);
  assert.deepEqual(await page.evaluate(key => JSON.parse(sessionStorage.getItem(key)).map(queue => queue.ids),
    singleKey), [['2']]);
  await reload();
  assert(await el('recovery').isVisible());
  await click('recovery-start');
  await page.waitForFunction(() => window.requests.length === 1);
  assert.match(await page.evaluate(() => window.requests[0].url), /\/2\.jpg$/);
  await page.evaluate(() => window.requests[0].onload());
  await page.waitForFunction(key => !sessionStorage.getItem(key), singleKey);
  assert(!(await el('recovery').isVisible()));
}

async function queueRecovery({ page, click, el, name }) {
  const english = name.endsWith('En');
  const reload = async () => {
    await page.reload();
    await page.evaluate(installMocks);
    if (english) await page.evaluate(() => window.GM_setValue('danbooru-masonry.language', 'en'));
    await page.evaluate(instrumented);
    await page.evaluate(mount, name);
    assert.equal(await el('download-manager').isVisible(), false);
    assert.equal(await page.evaluate(() => window.requests.length), 0);
    await click('download-manager-open');
  };
  const begin = async () => {
    await click('select-downloads');
    await click('selection-all');
    await click('selection-download');
    await page.waitForFunction(() => window.requests.length === 1);
  };
  await page.evaluate(() => {
    const { app } = window.fixture;
    app.downloadFilenameTemplates.danbooru = 'saved-{postid}';
    app.posts.push(...['4', '5'].map(id => ({ ...app.posts[0], id, fileUrl: 'https://cdn.donmai.us/' + id + '.jpg' })));
  });
  await begin();
  await page.evaluate(() => {
    window.fixture.downloads.cancelQueued('3');
    window.requests[0].onload();
  });
  await page.waitForFunction(() => window.requests.length === 2);
  if (!english) {
    // 同源新窗口可继承一份会话存储，不能接管原标签页的队列。
    await page.context().route('**/*', route => route.request().url() === page.url()
      ? route.fulfill({ contentType: 'text/html', body: '<!doctype html><body></body>' }) : route.abort());
    const opened = page.waitForEvent('popup');
    await page.evaluate(() => { window.open(location.href, '_blank'); });
    const copy = await opened;
    await copy.waitForLoadState();
    assert(await copy.evaluate(() => !!sessionStorage.getItem('danbooru-masonry.queue.v1')));
    await copy.evaluate(installMocks);
    await copy.evaluate(instrumented);
    await copy.evaluate(mount, name);
    assert.equal(await copy.evaluate(() => sessionStorage.getItem('danbooru-masonry.queue.v1')), null);
    await copy.close();
  }
  await reload();
  assert(await el('recovery').isVisible());
  const dot = () => el('download-manager-open').evaluate(button => {
    const style = getComputedStyle(button, '::before');
    return style.content !== 'none' && parseFloat(style.right) < parseFloat(style.left);
  });
  assert(await dot());
  await page.evaluate(async () => {
    const { downloads, app } = window.fixture;
    const task = downloads.download(app.posts[0], '1.jpg');
    await downloads.ready();
    window.requests.pop().onerror({ error: 'network' });
    await task.catch(() => {});
  });
  assert.equal(await el('download-failure-badge').textContent(), '1');
  const opener = el('download-manager-open');
  assert.match(await opener.getAttribute('aria-label'), english ? /1 failed, queue ready to resume/ : /1 张下载失败，有待恢复的队列/);
  assert(await opener.evaluate(button => {
    const style = getComputedStyle(button, '::before');
    return style.content !== 'none' && parseFloat(style.left) < parseFloat(style.right);
  }));
  await page.evaluate(() => window.fixture.downloads.dismissFailure('1'));
  assert(await dot());
  assert.equal(await el('recovery-title').textContent(), english ? 'Resume your previous downloads?' : '是否继续上次的下载？');
  assert.equal(await el('recovery').locator('input').count(), 0);
  assert.equal(await el('recovery-dismiss').textContent(), english ? 'Dismiss' : '忽略');
  assert.doesNotMatch(await el('recovery').innerText(), /\d/);
  if (!english) {
    await click('edit-directory');
    await click('choose-directory');
    await page.waitForFunction(() => window.fixture.downloads.directoryName === 'Fixture');
    await page.evaluate(() => { window.permission = 'denied'; });
    await click('download-tab-manager');
    await click('recovery-start');
    await page.waitForFunction(() => window.grants === 1);
    assert.equal(await page.evaluate(() => window.requests.length), 0);
    assert(await el('recovery').isVisible());
    await click('edit-directory');
    await click('browser-directory');
    await click('download-tab-manager');
  }
  await page.evaluate(() => {
    const { app } = window.fixture;
    window.offlineCalls = [];
    app.adapter.getPost = async id => { window.offlineCalls.push(id); throw new Error('offline'); };
  });
  await click('recovery-start');
  await page.waitForFunction(() => !document.getElementById('dmh-recovery-start').disabled);
  assert(await el('recovery').isVisible());
  assert.deepEqual(await page.evaluate(() => window.offlineCalls), ['4']);
  assert.equal(await el('recovery-status').innerText(), english
    ? 'Unable to restore the queue. Please try again.' : '无法恢复队列，请重试。');
  assert.equal(await page.evaluate(() => window.requests.length), 0);
  await page.evaluate(() => {
    const { app } = window.fixture;
    app.adapter.getPost = async id => ({ ...app.posts[0], id, fileUrl: 'https://cdn.donmai.us/' + id + '.jpg' });
  });
  await click('recovery-start');
  const expected = ['2', '4', '5'];
  for (const [i, id] of expected.entries()) {
    await page.waitForFunction(n => window.requests.length > n, i);
    assert.equal(await page.evaluate(n => window.requests[n].name, i), 'saved-' + id + '.jpg');
    await page.evaluate(n => window.requests[n].onload(), i);
  }
  await page.waitForFunction(() => !window.fixture.downloads.batch.running);
  await reload();
  assert(!(await el('recovery').isVisible()));
  await begin();
  if (english) {
    await click('download-manager-open');
    await click('batch-stop');
  } else {
    await page.evaluate(() => window.requests[0].onload());
    await page.waitForFunction(() => window.requests.length === 2);
    await reload();
    await page.evaluate(() => window.fixture.downloads.upsertRecord({
      id: '2', filename: 'already.jpg', downloadedAt: Date.now(), url: window.fixture.app.posts[1].fileUrl,
    }));
    await click('recovery-start');
    await page.waitForFunction(() => window.requests.length === 1);
    assert.match(await page.evaluate(() => window.requests[0].url), /\/3\.jpg$/);
    await reload();
    assert(await el('recovery-start').isEnabled());
    await click('recovery-dismiss');
    assert.equal(await opener.getAttribute('data-recovery'), null);
    assert.equal(await opener.getAttribute('aria-label'), '下载管理');
  }
  await reload();
  assert(!(await el('recovery').isVisible()));
}

async function cancelButton({ page, click, el, name }) {
  await click('download-manager-close');
  await page.evaluate(() => {
    const { app, appendCards } = window.fixture;
    appendCards(app, app.posts.slice(0, 1), 0, () => {});
    document.getElementById('dmh-grid').style.height = '320px';
    document.querySelector('.dmh-card').style.height = '280px';
  });
  const card = page.locator('.dmh-card-download-button').first();
  await page.evaluate(() => {
    const { app, downloads } = window.fixture;
    void downloads.downloadBatch(app.posts.map(post => ({ post, filename: post.id + '.jpg' })), true);
  });
  await card.hover();
  await page.waitForFunction(() => window.requests.length === 1);
  await page.evaluate(() => window.requests[0].onprogress({ loaded: 46, total: 100 }));
  await page.locator('.dmh-card-download-button[data-download-caption="46%"]').waitFor();
  const check = async (button, cancel) => {
    assert(await button.locator('.dmh-progress-arc').isVisible());
    assert.equal(await button.locator('.dmh-progress-cancel').isVisible(), cancel);
    assert.equal(await button.locator('.dmh-progress-arrow').isVisible(), !cancel);
    const label = name.endsWith('En') ? 'Cancel download · 46%' : '取消下载 · 46%';
    assert.equal(await button.getAttribute('data-dmh-tooltip'), label);
    assert.equal(await button.getAttribute('aria-label'), label);
  };
  await check(card, true);
  await page.mouse.move(1, 1);
  await check(card, false);
  await page.evaluate(() => window.fixture.showViewer(window.fixture.app, 0));
  const viewer = el('download');
  await check(viewer, false);
  await viewer.hover();
  await check(viewer, true);
  await page.mouse.move(1, 1);
  await page.keyboard.press('Tab');
  await viewer.focus();
  assert(await viewer.evaluate(b => b.matches(':focus-visible')));
  await check(viewer, true);
  await viewer.press('Enter');
  await page.waitForFunction(() => !window.fixture.downloads.isDownloading('1'));
  assert.equal(await viewer.getAttribute('data-download-icon-state'), 'idle');

  // 第二项模拟传输完成后取消保存，脚本管理器未转发具体中断原因。
  await page.waitForFunction(() => window.requests.length === 2);
  await page.evaluate(() => {
    window.fixture.showViewer(window.fixture.app, 1);
    window.requests[1].onprogress({ loaded: 1024, total: 1024 });
    window.requests[1].onerror({ error: 'not_succeeded' });
  });
  await page.waitForFunction(() => window.requests.length === 3);
  assert.equal(await viewer.getAttribute('data-download-post-id'), '2');
  assert.equal(await viewer.getAttribute('data-download-icon-state'), 'idle');
  assert.deepEqual(await page.evaluate(() => {
    const { downloads } = window.fixture;
    return [downloads.batch.canceled, downloads.failures.size, downloads.records.length];
  }), [2, 0, 0]);
}

async function repeatDownloads({ page, click, el }) {
  await page.evaluate(() => {
    const { app, downloads, appendCards } = window.fixture;
    downloads.upsertRecord({ id: '1', filename: 'one.jpg', downloadedAt: 1, url: app.posts[0].fileUrl });
    appendCards(app, app.posts.slice(0, 1), 0, () => {});
    document.getElementById('dmh-grid').style.height = '320px';
    document.querySelector('.dmh-card').style.height = '280px';
  });
  await click('select-downloads');
  const first = page.locator('.dmh-card[data-id="1"]').first();
  const mark = first.locator('.dmh-card-download-button');
  assert.deepEqual(await mark.evaluate(b => [getComputedStyle(b).opacity, getComputedStyle(b).visibility,
    b.parentElement.inert, getComputedStyle(b.querySelector('svg')).color]), ['1', 'visible', true, 'rgb(0, 179, 68)']);
  // 多选时点右下角的状态图标也只切换选择。
  const box = await mark.boundingBox();
  await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
  assert(await first.locator('.dmh-download-select').isChecked());
  assert(await el('selection-download').isEnabled());
  await click('selection-download');
  await page.waitForFunction(() => window.requests.length === 1);
  assert.match(await el('download-notice').textContent(), /曾下载过/);
  await page.locator('#dmh-download-manager-open.dmh-transferring').waitFor();
  await click('download-manager-open');
  assert.equal(await el('batch-progress').evaluate(p => [p.closest('#dmh-download-tasks')?.id, getComputedStyle(p).height].join('/')), 'dmh-download-tasks/6px');
  assert.doesNotMatch(await el('batch-status').textContent(), /跳过 0|失败 0/);
  await page.evaluate(() => window.requests[0].onload());
  await page.waitForFunction(() => document.querySelector('#dmh-download-notice strong').textContent.includes('已保存'));
  await click('download-tab-settings');
  assert.equal(await el('skip-downloaded').isChecked(), false);
  assert.equal(await el('show-downloaded').isChecked(), true);
  await el('skip-downloaded').evaluate(input => input.click());
  await el('show-downloaded').evaluate(input => input.click());
  assert.deepEqual(await page.evaluate(() => ['skipDownloaded', 'showDownloaded'].map(k => window.GM_getValue('danbooru-masonry.' + k))), [true, false]);
  await click('download-manager-close');
  await click('selection-toggle');
  assert.equal(await mark.evaluate(b => getComputedStyle(b).visibility), 'hidden');
  await first.locator('.dmh-download-select').click();
  await click('selection-download');
  await page.waitForFunction(() => document.querySelector('#dmh-download-notice strong').textContent.includes('已跳过'));
  assert.equal(await page.evaluate(() => window.requests.length), 1);
  await click('selection-exit');
  await first.hover();
  await mark.click();
  await page.waitForFunction(() => window.requests.length === 2);
  assert.match(await el('download-notice').textContent(), /正在重新下载/);
  await page.evaluate(() => window.requests[1].onload());
  await page.waitForFunction(() => document.querySelector('#dmh-download-notice strong').textContent.includes('下载完成'));
  await page.evaluate(async () => {
    const root = await navigator.storage.getDirectory();
    window.showDirectoryPicker = () => root.getDirectoryHandle('自定义目录', { create: true });
    await window.fixture.downloads.chooseDirectory();
    window.GM_xmlhttpRequest = options => {
      queueMicrotask(() => options.onload({ status: 200, response: new Blob(['test']) }));
      return {};
    };
  });
  await mark.click();
  await page.waitForFunction(() => document.querySelector('#dmh-download-notice strong').textContent.includes('自定义目录'));
  assert.match(await el('download-notice').locator('small').textContent(), /\.jpg$/);
  await el('download-notice').locator('button:last-child').click();
  assert.equal(await el('download-notice').isVisible(), false);
}

async function batch({ page, click, el }) {
  await click('download-tab-settings');
  await el('batch-mode').locator('input[value="zip"]').check();
  await click('download-tab-manager');
  await click('select-downloads');
  assert.equal(await el('selection-submit').isVisible(), false);
  await click('selection-all');
  await click('selection-options');
  await click('individual');
  assert.equal(await page.evaluate(() => window.GM_getValue('danbooru-masonry.batchZip')), true);
  await page.waitForFunction(() => window.requests.length === 1);
  await click('download-manager-open');
  const row = el('download-task-list').locator('li').filter({ hasText: '#2' });
  await row.locator('button').click();
  await row.waitFor({ state: 'detached' });
  await page.evaluate(() => window.requests[0].onload());
  await page.waitForFunction(() => window.requests.length === 2);
  assert.match(await page.evaluate(() => window.requests[1].url), /\/3\.jpg$/);
  await click('batch-stop');
  await page.waitForFunction(() => !window.fixture.downloads.batch.running);
  assert.deepEqual(await page.evaluate(() => {
    const { downloads } = window.fixture;
    return [downloads.records.map(r => r.id), downloads.failures.size, window.requests.length];
  }), [['1'], 0, 2]);
}
