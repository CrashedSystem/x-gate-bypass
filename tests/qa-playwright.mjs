/*
 * QA checklist automation with Playwright (desktop extension + mobile-sized userscript).
 * Covers the user-facing flows from docs/QA-CHECKLIST.md that do not need a physical device:
 *  - extension popup: status, manual post-link save, rerun, global On/Off toggle
 *  - extension options page: rule add -> redirect -> delete
 *  - userscript: menu toggle Off (gate untouched) -> On (unlocks live), settings panel rule add -> apply -> delete
 * Run: node tests/qa-playwright.mjs   (requires dist built: node tools/build-userscript.mjs)
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { loadPlaywright, findBrowser, createFixtureServer } from './lib.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const FIXTURES = path.join(__dirname, 'fixtures');
const ROOT = path.resolve(__dirname, '..');
const USERSCRIPT = path.join(ROOT, 'dist', 'x-gate-bypass.user.js');

const results = [];
async function step(name, fn) {
  const t0 = Date.now();
  try {
    const note = await fn();
    results.push({ name, ok: true });
    console.log(`PASS  ${name} (${Date.now() - t0} ms)${note ? ' - ' + note : ''}`);
  } catch (e) {
    results.push({ name, ok: false });
    console.log(`FAIL  ${name} (${Date.now() - t0} ms)`);
    console.log('      ' + String((e && e.message) || e).split('\n').join('\n      '));
  }
}

if (!fs.existsSync(USERSCRIPT)) {
  console.error('dist/x-gate-bypass.user.js not found. Run: node tools/build-userscript.mjs');
  process.exit(2);
}
const { chromium } = loadPlaywright();
const browserPath = findBrowser();
if (!browserPath) {
  console.error('Chromium executable not found. Set CHROME_PATH or install Playwright Chromium.');
  process.exit(2);
}

const { server, port } = await createFixtureServer(FIXTURES);
const base = `http://127.0.0.1:${port}`;

// ============================ Part 1: extension ============================
{
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'xgate-qa-ext-'));
  let context;
  try {
    context = await chromium.launchPersistentContext(dir, {
      executablePath: browserPath,
      headless: process.env.HEADED !== '1',
      args: [
        `--disable-extensions-except=${ROOT}`,
        `--load-extension=${ROOT}`,
        '--no-first-run',
        '--no-default-browser-check'
      ],
      viewport: { width: 1280, height: 900 }
    });
    context.setDefaultTimeout(15000);
    let sw = context.serviceWorkers()[0];
    if (!sw) sw = await context.waitForEvent('serviceworker', { timeout: 12000 }).catch(() => null);
    if (!sw) throw new Error('Extension service worker did not start');
    const extId = new URL(sw.url()).host;
    const tabIdFor = (page) => sw.evaluate(async (pathname) => {
      const tabs = await chrome.tabs.query({});
      const t = tabs.find((x) => (x.url || '').includes(pathname));
      return t ? t.id : null;
    }, new URL(page.url()).pathname);

    await step('QA-E1 popup manual link save unlocks a clue-less gate', async () => {
      await sw.evaluate(() => chrome.storage.session.clear());
      const gate = await context.newPage();
      await gate.goto(base + '/gate-opaque.html');
      await gate.waitForFunction(() => {
        const h = document.getElementById('xgate-bypass-host');
        return !!(h && h.style.display !== 'none');
      }, null, { timeout: 15000 });
      const tabId = await tabIdFor(gate);
      assert.ok(tabId, 'gate tab id');
      const popup = await context.newPage();
      await popup.goto(`chrome-extension://${extId}/src/popup/popup.html?tabId=${tabId}`);
      await popup.waitForFunction(() => /게이트 감지/.test(document.getElementById('pageState').textContent), null, { timeout: 5000 });
      assert.equal((await popup.textContent('#sourceUrl')).trim(), '없음');
      await popup.fill('#manual', 'https://x.com/tifeoxweb/status/4242424242424242424');
      await popup.click('#save');
      await gate.waitForSelector('#s3:not(.hidden)', { timeout: 10000 });
      assert.match(await popup.textContent('#msg'), /저장하고/);
      assert.equal((await popup.textContent('#sourceUrl')).trim(), 'https://x.com/tifeoxweb/status/4242424242424242424');
      await popup.close();
      await gate.close();
      return 'manual link persisted and page unlocked';
    });

    await step('QA-E2 popup shows done state and rerun keeps the page unlocked', async () => {
      await sw.evaluate(() => chrome.storage.session.clear());
      const gate = await context.newPage();
      await gate.goto(base + '/gate-3step.html');
      await gate.waitForSelector('#s3:not(.hidden)', { timeout: 12000 });
      // The unlocked section appears inside the click handler; the engine marks done after its post-click check (~1s).
      await gate.waitForTimeout(1300);
      const tabId = await tabIdFor(gate);
      const popup = await context.newPage();
      await popup.goto(`chrome-extension://${extId}/src/popup/popup.html?tabId=${tabId}`);
      await popup.waitForFunction(() => /게이트 통과 완료/.test(document.getElementById('pageState').textContent), null, { timeout: 5000 });
      assert.equal(await popup.isDisabled('#rerun'), false);
      await popup.click('#rerun');
      await popup.waitForFunction(() => /다시 실행/.test(document.getElementById('msg').textContent), null, { timeout: 5000 });
      await gate.bringToFront();
      await gate.waitForTimeout(1200);
      assert.equal(await gate.evaluate(() => !document.getElementById('s3').classList.contains('hidden')), true);
      await popup.close();
      await gate.close();
    });

    await step('QA-E3 popup toggle OFF disables bypass; ON restores it', async () => {
      const popup = await context.newPage();
      await popup.goto(`chrome-extension://${extId}/src/popup/popup.html`);
      await popup.waitForFunction(() => document.getElementById('pageState').textContent !== '확인 중…', null, { timeout: 5000 });
      assert.equal(await popup.isChecked('#enabled'), true);

      await popup.evaluate(() => {
        const cb = document.getElementById('enabled');
        cb.checked = false;
        cb.dispatchEvent(new Event('change', { bubbles: true }));
      });
      await popup.waitForFunction(() => /껐습니다/.test(document.getElementById('msg').textContent), null, { timeout: 5000 });

      const gateOff = await context.newPage();
      await gateOff.goto(base + '/gate-3step.html');
      await gateOff.waitForTimeout(3200);
      assert.equal(await gateOff.evaluate(() => document.getElementById('s3').classList.contains('hidden')), true, 'gate must stay locked while disabled');
      assert.equal(await gateOff.evaluate(() => !document.getElementById('xgate-bypass-host')), true, 'no panel while disabled');
      await gateOff.close();

      await popup.bringToFront();
      await popup.evaluate(() => {
        const cb = document.getElementById('enabled');
        cb.checked = true;
        cb.dispatchEvent(new Event('change', { bubbles: true }));
      });
      await popup.waitForFunction(() => /켰습니다/.test(document.getElementById('msg').textContent), null, { timeout: 5000 });
      const gateOn = await context.newPage();
      await gateOn.goto(base + '/gate-3step.html');
      await gateOn.waitForSelector('#s3:not(.hidden)', { timeout: 12000 });
      await gateOn.close();
      await popup.close();
    });

    await step('QA-E4 options page rule add -> redirect -> delete', async () => {
      const opt = await context.newPage();
      await opt.goto(`chrome-extension://${extId}/src/options/options.html`);
      await opt.fill('#domain', '127.0.0.1');
      await opt.fill('#target', base + '/unlocked.html');
      await opt.click('#addForm button[type="submit"]');
      await opt.waitForSelector('#ruleRows tr');
      const gate = await context.newPage();
      await gate.goto(base + '/gate-simple.html').catch(() => {});
      await gate.waitForURL('**/unlocked.html', { timeout: 10000 });
      assert.equal((await gate.textContent('#unlocked')).trim(), 'UNLOCKED OK');
      await gate.close();
      await opt.bringToFront();
      await opt.click('#ruleRows tr button.del');
      assert.equal(await opt.locator('#ruleRows tr').count(), 0);
      await opt.close();
      return 'rule applied from the UI and removed';
    });
  } catch (e) {
    console.log('FATAL (extension QA) ' + String((e && e.stack) || e));
    results.push({ name: 'fatal-extension-qa', ok: false });
  } finally {
    if (context) await context.close().catch(() => {});
    try { fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 300 }); } catch (e) { /* ignore */ }
  }
}

// ============================ Part 2: userscript (mobile) ============================
{
  const gmStore = new Map();
  const gmShim = `
(function () {
  var BASE = 'https://gm.xgate.test';
  window.unsafeWindow = window;
  window.__xgbMenus = [];
  window.GM_getValue = function (key, def) {
    try {
      var x = new XMLHttpRequest();
      x.open('GET', BASE + '/get?key=' + encodeURIComponent(key), false);
      x.send();
      var r = JSON.parse(x.responseText);
      return (r && r.value !== null && r.value !== undefined) ? r.value : def;
    } catch (e) { return def; }
  };
  window.GM_setValue = function (key, val) {
    try {
      var x = new XMLHttpRequest();
      x.open('POST', BASE + '/set', false);
      x.setRequestHeader('Content-Type', 'text/plain');
      x.send(JSON.stringify({ key: key, value: val }));
    } catch (e) {}
  };
  window.GM_registerMenuCommand = function (name, fn) { window.__xgbMenus.push({ name: name, fn: fn }); };
})();
`;
  const source = gmShim + '\n' + fs.readFileSync(USERSCRIPT, 'utf8');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'xgate-qa-us-'));
  let context;
  try {
    context = await chromium.launchPersistentContext(dir, {
      executablePath: browserPath,
      headless: process.env.HEADED !== '1',
      args: ['--no-first-run', '--no-default-browser-check'],
      viewport: { width: 390, height: 844 },
      deviceScaleFactor: 2,
      isMobile: true,
      hasTouch: true
    });
    context.setDefaultTimeout(15000);
    await context.route('https://gm.xgate.test/**', async (route) => {
      const req = route.request();
      const url = new URL(req.url());
      const headers = {
        'access-control-allow-origin': '*',
        'access-control-allow-methods': 'GET, POST, OPTIONS',
        'access-control-allow-headers': '*',
        'content-type': 'application/json'
      };
      if (req.method() === 'OPTIONS') { await route.fulfill({ status: 204, headers, body: '' }); return; }
      try {
        if (url.pathname === '/get') {
          const key = url.searchParams.get('key');
          const value = gmStore.has(key) ? gmStore.get(key) : null;
          await route.fulfill({ status: 200, headers, body: JSON.stringify({ value }) });
        } else if (url.pathname === '/set') {
          const body = JSON.parse(req.postData() || '{}');
          gmStore.set(body.key, body.value);
          await route.fulfill({ status: 200, headers, body: JSON.stringify({ ok: true }) });
        } else {
          await route.fulfill({ status: 404, headers, body: '{}' });
        }
      } catch (e) {
        await route.fulfill({ status: 500, headers, body: JSON.stringify({ error: String(e) }) });
      }
    });
    await context.addInitScript({ content: source });

    const menu = (page, pattern) => page.evaluate((src) => {
      const re = new RegExp(src);
      const m = (window.__xgbMenus || []).find((x) => re.test(x.name));
      if (m) m.fn();
      return !!m;
    }, pattern);

    await step('QA-U1 menu toggle OFF leaves gates untouched; ON unlocks the current page', async () => {
      gmStore.clear();
      const gate = await context.newPage();
      await gate.goto(base + '/gate-3step.html');
      // Initially enabled: a quick toggle OFF must persist and stop the engine.
      await gate.waitForFunction(() => (window.__xgbMenus || []).length >= 2, null, { timeout: 5000 });
      assert.equal(await menu(gate, '켜기/끄기'), true);
      await gate.waitForFunction(() => document.getElementById('xgate-bypass-toast') && /꺼짐/.test(document.getElementById('xgate-bypass-toast').textContent), null, { timeout: 5000 });
      assert.equal(gmStore.get('xgb:enabled'), false);
      await gate.close();

      const gate2 = await context.newPage();
      await gate2.goto(base + '/gate-3step.html');
      await gate2.waitForTimeout(3200);
      assert.equal(await gate2.evaluate(() => document.getElementById('s3').classList.contains('hidden')), true, 'gate must stay locked while disabled');
      assert.equal(await gate2.evaluate(() => !document.getElementById('xgate-bypass-host')), true, 'no panel while disabled');

      // Turning it back ON from the menu must unlock the already-open page without a reload.
      assert.equal(await menu(gate2, '켜기/끄기'), true);
      await gate2.waitForSelector('#s3:not(.hidden)', { timeout: 12000 });
      assert.equal(gmStore.get('xgb:enabled'), true);
      await gate2.close();
      return 'menu toggle works both ways';
    });

    await step('QA-U2 settings panel rule add applies immediately; delete removes it', async () => {
      gmStore.clear();
      const page = await context.newPage();
      await page.goto(base + '/normal-form.html');
      await page.waitForFunction(() => (window.__xgbMenus || []).length >= 2, null, { timeout: 5000 });
      assert.equal(await menu(page, '설정'), true);
      await page.waitForFunction(() => {
        const h = document.getElementById('xgate-bypass-settings');
        return !!(h && h.style.display !== 'none');
      }, null, { timeout: 5000 });
      const rect = await page.evaluate(() => {
        const h = document.getElementById('xgate-bypass-settings');
        const r = h.getBoundingClientRect();
        return { left: r.left, right: r.right, width: window.innerWidth };
      });
      assert.ok(rect.left >= 0 && rect.right <= rect.width + 1, JSON.stringify(rect));
      await page.locator('#xgate-bypass-settings input[type="text"]').fill('127.0.0.1');
      await page.locator('#xgate-bypass-settings input[type="url"]').fill(base + '/unlocked.html');
      await page.locator('#xgate-bypass-settings button.primary').click();
      await page.waitForURL('**/unlocked.html', { timeout: 10000 });
      assert.equal((await page.textContent('#unlocked')).trim(), 'UNLOCKED OK');
      assert.equal(Array.isArray(gmStore.get('xgb:rules')) && gmStore.get('xgb:rules').length, 1);

      // The rule is still listed on the new page: open settings again and delete it.
      await page.waitForFunction(() => (window.__xgbMenus || []).length >= 2, null, { timeout: 5000 });
      assert.equal(await menu(page, '설정'), true);
      await page.waitForFunction(() => {
        const h = document.getElementById('xgate-bypass-settings');
        return !!(h && h.style.display !== 'none');
      }, null, { timeout: 5000 });
      await page.locator('#xgate-bypass-settings .row .del').first().click();
      assert.equal(await page.locator('#xgate-bypass-settings .row').count(), 0);
      assert.equal(gmStore.get('xgb:rules').length, 0);
      await page.close();
      return 'rule applied from the mobile settings panel and removed';
    });
  } catch (e) {
    console.log('FATAL (userscript QA) ' + String((e && e.stack) || e));
    results.push({ name: 'fatal-userscript-qa', ok: false });
  } finally {
    if (context) await context.close().catch(() => {});
    try { fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 300 }); } catch (e) { /* ignore */ }
  }
}

server.close();
const failed = results.filter((r) => !r.ok).length;
console.log(`\n${results.length - failed}/${results.length} QA steps passed`);
process.exit(failed ? 1 : 0);
