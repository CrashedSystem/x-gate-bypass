/*
 * End-to-end check for the userscript build (dist/x-gate-bypass.user.js).
 * No extension is loaded; the browser is launched plain, mobile-sized (390x844), with a GM_* shim
 * backed by a routed https://gm.xgate.test store so GM_getValue/GM_setValue behave across origins.
 * Run: node tools/build-userscript.mjs ; node tests/e2e-userscript.mjs   (LIVE=1 for real sites)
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
const LIVE = process.env.LIVE === '1';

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

const { server, port } = await createFixtureServer(FIXTURES);
const base = `http://127.0.0.1:${port}`;
const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'xgate-us-e2e-'));
const { chromium } = loadPlaywright();
const browserPath = findBrowser();
if (!browserPath) {
  console.error('Chromium/Chrome executable not found. Set CHROME_PATH.');
  process.exit(2);
}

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
const userscriptSource = gmShim + '\n' + fs.readFileSync(USERSCRIPT, 'utf8');

let context;
try {
  context = await chromium.launchPersistentContext(userDataDir, {
    executablePath: browserPath,
    headless: true,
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

  const mockHtml = fs.readFileSync(path.join(FIXTURES, 'mock-x-post.html'), 'utf8').replaceAll('{{BASE}}', base);
  await context.route('https://x.com/**', (route) => route.fulfill({
    status: 200,
    contentType: 'text/html; charset=utf-8',
    body: mockHtml
  }));

  await context.addInitScript({ content: userscriptSource });

  const clearStore = () => { gmStore.clear(); };
  const visibleHost = (page, id) => page.evaluate((hid) => {
    const h = document.getElementById(hid);
    return !!(h && h.style.display !== 'none');
  }, id);

  console.log(`Browser: ${browserPath} (mobile viewport 390x844, no extension, GM shim)`);
  console.log(`Userscript: ${path.relative(ROOT, USERSCRIPT)}`);

  await step('mock X click (new tab) -> handle-hidden gate unlocks with remembered GM URL', async () => {
    clearStore();
    const page = await context.newPage();
    await page.goto('https://x.com/tifeoxweb/status/1111111111111111111');
    const [gate] = await Promise.all([context.waitForEvent('page'), page.click('#ext-handle-hidden')]);
    await gate.waitForURL('**/gate-handle-hidden.html');
    await gate.waitForSelector('#s3:not(.hidden)', { timeout: 10000 });
    assert.equal(await gate.inputValue('#link'), 'https://x.com/tifeoxweb/status/1111111111111111111');
    await gate.close();
    await page.close();
  });

  await step('mock X click (same tab) -> 3-step gate unlocks', async () => {
    clearStore();
    const page = await context.newPage();
    await page.goto('https://x.com/tifeoxweb/status/1111111111111111111');
    await page.click('#ext-same');
    await page.waitForURL(base + '/gate-3step.html');
    await page.waitForSelector('#s3:not(.hidden)', { timeout: 10000 });
    assert.equal(await page.inputValue('#link'), 'https://x.com/tifeoxweb/status/1111111111111111111');
    await page.close();
  });

  await step('gate opened directly (no X click) -> handle derived from page unlocks', async () => {
    clearStore();
    const page = await context.newPage();
    await page.goto(base + '/gate-3step.html');
    await page.waitForSelector('#s3:not(.hidden)', { timeout: 10000 });
    assert.equal(await page.inputValue('#link'), 'https://x.com/tifeoxweb/status/1000000000000000000');
    assert.equal(await visibleHost(page, 'xgate-bypass-host'), false);
    await page.close();
  });

  await step('follow-gated multi-step gate: follow step neutralized without opening X', async () => {
    clearStore();
    const pagesBefore = context.pages().length;
    const page = await context.newPage();
    await page.goto(base + '/gate-follow.html');
    await page.waitForSelector('#s3:not(.hidden)', { timeout: 12000 });
    assert.equal(context.pages().length, pagesBefore + 1);
    assert.equal(await page.inputValue('#link'), 'https://x.com/fxtrader/status/1000000000000000000');
    await page.close();
  });

  await step('window.open-only follow button: popup is faked (no X tab) and gate still unlocks', async () => {
    clearStore();
    const popups = [];
    const onPage = (p) => popups.push(p);
    context.on('page', onPage);
    const page = await context.newPage();
    const baseline = context.pages().length;
    try {
      await page.goto(base + '/gate-follow-windowopen.html');
      await page.waitForSelector('#s3:not(.hidden)', { timeout: 12000 });
      assert.equal(await page.inputValue('#link'), 'https://x.com/tifeoxweb/status/1000000000000000000');
      assert.match(await page.textContent('#note'), /follow page opened in a new tab|now paste a post link/);
      const popupUrls = popups.map((p) => p.url());
      assert.ok(!popupUrls.some((u) => /x\.com|intent\/follow/i.test(u)), 'follow tab opened: ' + popupUrls.join(', '));
      assert.equal(context.pages().length, baseline, 'a real popup tab was created');
    } finally {
      context.off('page', onPage);
      for (const p of popups) await p.close().catch(() => {});
      await page.close();
    }
  });

  await step('omimi-style fixture: follow timer -> continue -> Enter-submitted post link', async () => {
    clearStore();
    const page = await context.newPage();
    await page.goto(base + '/gate-omimi.html');
    await page.waitForSelector('#step3:not(.hidden)', { timeout: 15000 });
    assert.equal(await page.inputValue('#postLink'), 'https://x.com/Decentralpapi/status/1000000000000000000');
    assert.equal(await page.getAttribute('#mainBtn', 'href'), 'https://gemini.google/students/');
    await page.close();
  });

  await step('wizard fixture: link -> local register -> dummy UID -> follow -> main link', async () => {
    clearStore();
    const page = await context.newPage();
    const popups = [];
    const onPage = (p) => popups.push(p);
    context.on('page', onPage);
    try {
      await page.goto(base + '/gate-freedom.html?reset=1');
      await page.waitForFunction(() => {
        const go = document.getElementById('go');
        return !!(go && go.getAttribute('href') === 'https://example.com/reward' && !go.classList.contains('off'));
      }, null, { timeout: 15000 });
      assert.match(await page.textContent('#n4'), /Unlocked/);
      assert.equal(await page.inputValue('#url'), 'https://x.com/Extin_69/status/1000000000000000000');
      assert.equal(await page.inputValue('#uid'), '123456789');
      const popupUrls = popups.map((p) => p.url());
      assert.ok(!popupUrls.some((u) => /r1iqpj|casino|x\.com/i.test(u)), 'unexpected popup: ' + popupUrls.join(', '));
    } finally {
      context.off('page', onPage);
      for (const p of popups) await p.close().catch(() => {});
      await page.close();
    }
  });

  await step('simple gate auto unlocks and redirects', async () => {
    clearStore();
    const page = await context.newPage();
    await page.goto(base + '/gate-simple.html');
    await page.waitForURL('**/unlocked.html', { timeout: 10000 });
    assert.equal((await page.textContent('#unlocked')).trim(), 'UNLOCKED OK');
    await page.close();
  });

  await step('ordinary page (login / newsletter / search) is left untouched', async () => {
    clearStore();
    const page = await context.newPage();
    await page.goto(base + '/normal-form.html');
    await page.waitForTimeout(1300);
    assert.equal(await page.inputValue('#email'), '');
    assert.equal(await page.inputValue('#password'), '');
    assert.equal(await page.evaluate(() => document.querySelectorAll('#xgate-bypass-host').length), 0);
    await page.close();
  });

  await step('opaque gate -> mobile manual panel fits viewport -> user link unlocks', async () => {
    clearStore();
    const page = await context.newPage();
    await page.goto(base + '/gate-opaque.html');
    await page.waitForFunction(() => {
      const h = document.getElementById('xgate-bypass-host');
      return !!(h && h.style.display !== 'none');
    }, null, { timeout: 15000 });
    const rect = await page.evaluate(() => {
      const h = document.getElementById('xgate-bypass-host');
      const r = h.getBoundingClientRect();
      return { left: r.left, right: r.right, width: window.innerWidth };
    });
    assert.ok(rect.left >= 0 && rect.right <= rect.width + 1, JSON.stringify(rect));
    await page.locator('#xgate-bypass-host input').fill('https://x.com/tifeoxweb/status/4242424242424242424');
    await page.locator('#xgate-bypass-host button.primary').click();
    await page.waitForSelector('#s3:not(.hidden)', { timeout: 10000 });
    assert.equal(await visibleHost(page, 'xgate-bypass-host'), false);
    await page.close();
  });

  await step('site rule stored in GM storage redirects the gate domain', async () => {
    clearStore();
    gmStore.set('xgb:rules', [{ domain: '127.0.0.1', target: base + '/unlocked.html', enabled: true }]);
    const page = await context.newPage();
    await page.goto(base + '/gate-simple.html').catch(() => {});
    await page.waitForURL('**/unlocked.html', { timeout: 10000 });
    assert.equal((await page.textContent('#unlocked')).trim(), 'UNLOCKED OK');
    await page.close();
    clearStore();
  });

  await step('menu command opens mobile settings panel; rule add/delete works', async () => {
    clearStore();
    const page = await context.newPage();
    await page.goto(base + '/normal-form.html');
    await page.evaluate(() => {
      const m = (window.__xgbMenus || []).find((x) => /설정/.test(x.name));
      if (m) m.fn();
    });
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
    await page.locator('#xgate-bypass-settings input[type="text"]').fill('whatshouldipost.net');
    await page.locator('#xgate-bypass-settings input[type="url"]').fill('https://endless.app/radar');
    await page.locator('#xgate-bypass-settings button.primary').click();
    const rowText = await page.locator('#xgate-bypass-settings .row').first().innerText();
    assert.ok(rowText.includes('whatshouldipost.net') && rowText.includes('https://endless.app/radar'), rowText);
    assert.equal(Array.isArray(gmStore.get('xgb:rules')) && gmStore.get('xgb:rules').length, 1);
    await page.locator('#xgate-bypass-settings .row .del').first().click();
    assert.equal(await page.locator('#xgate-bypass-settings .row').count(), 0);
    await page.close();
  });

  if (LIVE) {
    await step('LIVE whatshouldipost.net directly (userscript)', async () => {
      clearStore();
      const page = await context.newPage();
      try {
        await page.goto('https://whatshouldipost.net/', { waitUntil: 'domcontentloaded' }).catch(() => {});
        await page.waitForURL(/endless\.app\/radar/, { timeout: 25000 });
        return page.url();
      } finally { await page.close().catch(() => {}); }
    });

    await step('LIVE willow-ember-vk7ub.deed.page directly (userscript)', async () => {
      clearStore();
      const page = await context.newPage();
      try {
        await page.goto('https://willow-ember-vk7ub.deed.page/', { waitUntil: 'domcontentloaded' });
        // 2026-12-26: the page grew to 4 steps (two follow steps, then post link, then unlocked #s4).
        await page.waitForSelector('#s4:not(.hidden)', { timeout: 25000 });
        assert.equal(await page.getAttribute('#go', 'href'), 'https://venice.ai');
        assert.equal(await page.inputValue('#link'), 'https://x.com/tifeoxweb/status/1000000000000000000');
        return 'unlocked';
      } finally { await page.close().catch(() => {}); }
    });

    await step('LIVE genius-remote-jobs.surge.sh directly (userscript, follow neutralized)', async () => {
      clearStore();
      const page = await context.newPage();
      try {
        await page.goto('https://genius-remote-jobs.surge.sh/', { waitUntil: 'domcontentloaded' });
        await page.waitForSelector('#s3:not(.hidden)', { timeout: 25000 });
        assert.equal(await page.inputValue('#link'), 'https://x.com/geniusDZN/status/1000000000000000000');
        assert.equal(await page.getAttribute('#open', 'href'), 'https://remotejobsrightnow.com/');
        return 'unlocked';
      } finally { await page.close().catch(() => {}); }
    });

    await step('LIVE free-remote-jobs-right-now.deed.page directly (userscript, follow neutralized)', async () => {
      clearStore();
      const page = await context.newPage();
      try {
        await page.goto('https://free-remote-jobs-right-now.deed.page/', { waitUntil: 'domcontentloaded' });
        await page.waitForFunction(() => {
          const t3 = document.getElementById('t3');
          return !!(t3 && /unlocked/i.test(t3.textContent));
        }, null, { timeout: 25000 });
        assert.equal(await page.getAttribute('#go', 'href'), 'https://remotejobsrightnow.com/');
        assert.equal(await page.locator('.step.locked').count(), 0);
        return 'unlocked';
      } finally { await page.close().catch(() => {}); }
    });

    await step('LIVE job-sites-drop.deed.page directly (userscript, follow neutralized -> list)', async () => {
      clearStore();
      const page = await context.newPage();
      try {
        await page.goto('https://job-sites-drop.deed.page/', { waitUntil: 'domcontentloaded' });
        await page.waitForSelector('#list:not(.hidden)', { timeout: 25000 });
        assert.equal(await page.locator('#list a.open').count(), 5);
        return 'list with 5 links';
      } finally { await page.close().catch(() => {}); }
    });

    await step('LIVE genius-remote-jobs.surge.sh from X click (wrong handle -> derived fallback)', async () => {
      clearStore();
      const page = await context.newPage();
      await page.goto('https://x.com/tifeoxweb/status/1111111111111111111');
      const [gate] = await Promise.all([context.waitForEvent('page'), page.click('#ext-live-genius')]);
      try {
        await gate.waitForSelector('#s3:not(.hidden)', { timeout: 30000 });
        assert.equal(await gate.inputValue('#link'), 'https://x.com/geniusDZN/status/1000000000000000000');
        return 'unlocked via derived handle';
      } finally {
        await gate.close().catch(() => {});
        await page.close().catch(() => {});
      }
    });
    await step('LIVE omimi-stash.web.app/gemini-students/ directly (userscript, follow wait -> continue -> post link)', async () => {
      clearStore();
      const page = await context.newPage();
      try {
        await page.goto('https://omimi-stash.web.app/gemini-students/', { waitUntil: 'domcontentloaded' });
        await page.waitForSelector('#step3:not(.hidden)', { timeout: 30000 });
        assert.equal(await page.inputValue('#postLink'), 'https://x.com/Decentralpapi/status/1000000000000000000');
        assert.equal(await page.getAttribute('#mainBtn', 'href'), 'https://gemini.google/students/');
        return 'step 3 unlocked';
      } finally { await page.close().catch(() => {}); }
    });

    await step('LIVE freedom-from-porn.vercel.app directly (userscript, 5-step wizard)', async () => {
      clearStore();
      const page = await context.newPage();
      const popups = [];
      const onPage = (p) => popups.push(p);
      context.on('page', onPage);
      try {
        await page.goto('https://freedom-from-porn.vercel.app/', { waitUntil: 'domcontentloaded' });
        await page.waitForFunction(() => {
          const go = document.getElementById('go');
          return !!(go && go.getAttribute('href') === 'https://rebootnation.org' && !go.classList.contains('off'));
        }, null, { timeout: 30000 });
        assert.match(await page.textContent('#n4'), /Unlocked/);
        assert.equal(await page.inputValue('#url'), 'https://x.com/Extin_69/status/1000000000000000000');
        const popupUrls = popups.map((p) => p.url());
        assert.ok(!popupUrls.some((u) => /r1iqpj|casino|x\.com/i.test(u)), 'unexpected popup: ' + popupUrls.join(', '));
        return 'unlocked';
      } finally {
        context.off('page', onPage);
        for (const p of popups) await p.close().catch(() => {});
        await page.close().catch(() => {});
      }
    });
  } else {
    console.log('SKIP  live-site checks (set LIVE=1 to run the real sites)');
  }
} catch (e) {
  console.log('FATAL ' + String((e && e.stack) || e));
  results.push({ name: 'fatal', ok: false });
} finally {
  if (context) await context.close().catch(() => {});
  server.close();
  try { fs.rmSync(userDataDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }); } catch (e) { /* ignore */ }
}

const failed = results.filter((r) => !r.ok).length;
console.log(`\n${results.length - failed}/${results.length} steps passed`);
process.exit(failed ? 1 : 0);
