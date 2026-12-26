// 在独立的临时上下文中运行构建产物。所有请求由本地响应或拦截。
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const cases = { settings, templates, directory, restore, batch };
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
  }};
`);
const browser = await chromium.launch(process.env.DMH_CHROME
  ? { executablePath: process.env.DMH_CHROME } : { channel: 'chrome' });
try {
  for (const name of args.length ? args : Object.keys(cases)) {
    const page = await browser.newPage({ locale: 'zh-CN', serviceWorkers: 'block', acceptDownloads: false });
    try {
      const errors = [];
      page.on('pageerror', error => errors.push(error.message));
      page.setDefaultTimeout(5000);
      const url = 'https://danbooru.donmai.us/posts';
      await page.route('**/*', route => route.request().url() === url
        ? route.fulfill({ contentType: 'text/html', body: '<!doctype html><body></body>' })
        : route.abort());
      await page.goto(url);
      await page.evaluate(installMocks);
      await page.evaluate(instrumented);
      await page.evaluate(mount, name);
      const el = id => page.locator('#dmh-' + id);
      const click = id => el(id).click();
      await click('download-manager-open');
      await cases[name]({ page, el, click });
      assert.deepEqual(errors, []);
      console.log('PASS', name);
    } catch (error) {
      console.error('FAIL', name, error.message);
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
    fileExt: 'jpg', tags: [], tagGroups: { artist: [] }, width: 200, height: 250,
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
