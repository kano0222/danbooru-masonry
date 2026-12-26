// 在独立的临时上下文中运行构建产物。所有请求由本地响应或拦截。
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const cases = {
  settings, templates, directory, restore, batch, archiveFiles, archiveStream, archiveRetry, archiveRetryEn: archiveRetry, archive, archiveEn: archive, history: historyPages, historyEn: historyPages,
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
const playwright = require.resolve('playwright-core', {
  paths: [fileURLToPath(new URL('../', import.meta.url)), fileURLToPath(new URL('../../test-tools/', import.meta.url))],
});
const { chromium } = require(playwright);
const source = readFileSync(process.env.DMH_BUILD || new URL('../dist/danbooru-masonry.user.js', import.meta.url), 'utf8');
const entry = 'if (adapter) boot(adapter);';
assert.equal(source.split(entry).length, 2, '请检查构建产物及脚本启动入口');
const instrumented = source.replace(entry, `
  initializeLanguage();
  const app = createState(adapter);
  window.fixture = { app, downloads, mount() {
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
    const page = await browser.newPage({ locale: 'zh-CN', serviceWorkers: 'block', acceptDownloads: false });
    const errors = [];
    try {
      page.on('pageerror', error => errors.push(error.message));
      page.setDefaultTimeout(5000);
      const url = 'https://danbooru.donmai.us/posts';
      await page.route('**/*', route => route.request().url() === url
        ? route.fulfill({ contentType: 'text/html', body: '<!doctype html><body></body>' })
        : route.abort());
      await page.goto(url);
      await page.evaluate(installMocks);
      if (name.endsWith('En')) await page.evaluate(() => window.GM_setValue('danbooru-masonry.language', 'en'));
      await page.evaluate(instrumented);
      await page.evaluate(mount, name);
      const el = id => page.locator('#dmh-' + id);
      const click = id => el(id).click();
      await click('download-manager-open');
      await cases[name]({ page, el, click, name });
      assert.deepEqual(errors, []);
      console.log('PASS', name);
    } catch (error) {
      console.error('FAIL', name, error.message, errors);
      process.exitCode = 1;
    } finally {
      await page.close();
    }
  }
} finally {
  await browser.close();
}

function installMocks() {
  const values = new Map();
  window.GM_getValue = (key, fallback) => values.get(key) ?? fallback;
  window.GM_setValue = (key, value) => values.set(key, value);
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
  mount();
  await downloads.ready();
}

async function settings({ page, click, el }) {
  await page.setViewportSize({ width: 360, height: 740 });
  await click('download-tab-settings');
  const format = el('ugoira-format');
  assert.deepEqual(await format.locator('option').evaluateAll(options => options.map(o => o.value).sort()),
    ['gif', 'mp4', 'webm', 'zip']);
  await format.selectOption('webm');
  assert.equal(await page.evaluate(() => window.fixture.downloads.ugoiraSettings.format), 'webm');
  assert(await el('download-manager').evaluate(d => d.scrollWidth <= d.clientWidth));
  await el('download-tab-settings').press('ArrowLeft');
  await el('download-pane-history').waitFor();
}

async function historyPages({ page, click, el, name }) {
  const english = name === 'historyEn';
  await click('download-tab-history');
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
  await input.fill('helloWORLD');
  await input.evaluate(e => e.setSelectionRange(5, 10));
  await page.locator('[data-token=id]').click();
  assert.equal(await input.inputValue(), 'hello{id}');
  await input.press('Control+z');
  assert.equal(await input.inputValue(), 'helloWORLD');
  assert.deepEqual(await input.evaluate(e => [e.selectionStart, e.selectionEnd]), [5, 10]);
  await click('reset-pixiv');
  await input.press('Control+z');
  assert.equal(await input.inputValue(), 'helloWORLD');
  await click('download-cancel');
  await click('download-settings-templates');
  assert.equal(await input.inputValue(), original);
}

async function directory({ page, click, el }) {
  await click('edit-directory');
  await el('choose-directory').press('Enter');
  await page.waitForFunction(() => document.activeElement.id === 'dmh-choose-directory' &&
    document.getElementById('dmh-download-directory').textContent === 'Fixture');
  assert.equal(await page.evaluate(() => window.grants), 0);
  await page.evaluate(() => { window.permission = 'denied'; });
  await click('download-tab-manager');
  await click('select-all-downloads');
  await click('batch-selected');
  await page.waitForFunction(() => window.grants === 1);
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
  await click('select-all-downloads');
  await click('batch-selected');
  await page.waitForFunction(() => !document.getElementById('dmh-batch-selected').disabled);
  assert.equal(await page.evaluate(() => window.requests.length), 0);
  await click('edit-directory');
  await click('browser-directory');
  await click('download-tab-manager');
  await click('batch-selected');
  await page.waitForFunction(() => window.requests.length === 1);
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
  await click('select-all-downloads');
  await click('download-manager-close');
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
    return contents.sort();
  });
  assert.deepEqual(result, ['https://cdn.donmai.us/1.jpg', 'https://cdn.donmai.us/2.jpg']);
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
  await click('loaded-options');
  await click('archive');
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
  await click('select-all-downloads');
  await click('download-manager-close');
  await click('selection-options');
  await click('archive');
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

async function batch({ page, click, el }) {
  await click('select-all-downloads');
  await click('batch-selected');
  await page.waitForFunction(() => window.requests.length === 1);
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
