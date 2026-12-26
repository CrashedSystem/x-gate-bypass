/*
 * End-to-end check for X Gate Bypass.
 * Loads the unpacked extension into Chrome, serves local gate fixtures, mocks an X post page with
 * request routing, and walks the real user flows. Run: node tests/e2e.mjs   (add LIVE=1 for live sites)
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

const { server, port } = await createFixtureServer(FIXTURES);
const base = `http://127.0.0.1:${port}`;
const baseLocal = `http://localhost:${port}`;
const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'xgate-e2e-'));
const { chromium } = loadPlaywright();
const chromePath = findBrowser();
if (!chromePath) {
  console.error('Chromium/Chrome executable not found. Set CHROME_PATH (needs a build that accepts --load-extension).');
  process.exit(2);
}

let context;
try {
  context = await chromium.launchPersistentContext(userDataDir, {
    executablePath: chromePath,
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
  if (!sw) throw new Error('Extension service worker did not start. Retry with HEADED=1.');
  const extId = new URL(sw.url()).host;
  console.log(`Chrome: ${chromePath}`);
  console.log(`Extension id: ${extId}`);

  const mockHtml = fs.readFileSync(path.join(FIXTURES, 'mock-x-post.html'), 'utf8').replaceAll('{{BASE}}', base);
  await context.route('https://x.com/**', (route) => route.fulfill({
    status: 200,
    contentType: 'text/html; charset=utf-8',
    body: mockHtml
  }));

  await step('same-tab click on X -> 3-step gate unlocked automatically', async () => {
    const page = await context.newPage();
    await page.goto('https://x.com/tifeoxweb/status/1111111111111111111');
    await page.click('#ext-same');
    await page.waitForURL(base + '/gate-3step.html');
    await page.waitForSelector('#s3:not(.hidden)', { timeout: 10000 });
    assert.equal(await page.inputValue('#link'), 'https://x.com/tifeoxweb/status/1111111111111111111');
    assert.equal(await page.getAttribute('#go', 'href'), 'https://venice.ai');
    const panelShown = await page.evaluate(() => {
      const h = document.getElementById('xgate-bypass-host');
      return !!(h && h.style.display !== 'none');
    });
    assert.equal(panelShown, false);
    await page.close();
  });

  await step('new-tab click on X -> simple gate auto unlocks and redirects', async () => {
    const page = await context.newPage();
    await page.goto('https://x.com/tifeoxweb/status/1111111111111111111');
    const [gate] = await Promise.all([
      context.waitForEvent('page'),
      page.click('#ext-new')
    ]);
    await gate.waitForURL('**/unlocked.html', { timeout: 10000 });
    assert.equal((await gate.textContent('#unlocked')).trim(), 'UNLOCKED OK');
    await gate.close();
    await page.close();
  });

  await step('new-tab click on X -> 3-step gate unlocked automatically', async () => {
    const page = await context.newPage();
    await page.goto('https://x.com/tifeoxweb/status/1111111111111111111');
    const [gate] = await Promise.all([
      context.waitForEvent('page'),
      page.click('#ext-3step-new')
    ]);
    await gate.waitForURL('**/gate-3step.html');
    await gate.waitForSelector('#s3:not(.hidden)', { timeout: 10000 });
    assert.equal(await gate.inputValue('#link'), 'https://x.com/tifeoxweb/status/1111111111111111111');
    await gate.close();
    await page.close();
  });

  await step('ordinary page (login / newsletter / search) is left untouched', async () => {
    const page = await context.newPage();
    await page.goto(base + '/normal-form.html');
    await page.waitForTimeout(1300);
    assert.equal(await page.inputValue('#email'), '');
    assert.equal(await page.inputValue('#password'), '');
    const hostCount = await page.evaluate(() => document.querySelectorAll('#xgate-bypass-host').length);
    assert.equal(hostCount, 0);
    await page.close();
  });

  await step('gate opened directly (no X click) -> link derived from page text unlocks', async () => {
    await sw.evaluate(() => chrome.storage.session.clear());
    const page = await context.newPage();
    await page.goto(base + '/gate-3step.html');
    await page.waitForSelector('#s3:not(.hidden)', { timeout: 10000 });
    assert.equal(await page.inputValue('#link'), 'https://x.com/tifeoxweb/status/1000000000000000000');
    assert.equal(await page.getAttribute('#go', 'href'), 'https://venice.ai');
    const panelShown = await page.evaluate(() => {
      const h = document.getElementById('xgate-bypass-host');
      return !!(h && h.style.display !== 'none');
    });
    assert.equal(panelShown, false);
    await page.close();
  });

  await step('follow-gated multi-step gate: follow step neutralized without opening X', async () => {
    await sw.evaluate(() => chrome.storage.session.clear());
    const pagesBefore = context.pages().length;
    const page = await context.newPage();
    await page.goto(base + '/gate-follow.html');
    await page.waitForSelector('#s3:not(.hidden)', { timeout: 12000 });
    assert.equal(context.pages().length, pagesBefore + 1); // no follow tab was opened
    assert.equal(await page.inputValue('#link'), 'https://x.com/fxtrader/status/1000000000000000000');
    assert.equal(await page.getAttribute('#open', 'href'), 'https://example.com/reward');
    const panelShown = await page.evaluate(() => {
      const h = document.getElementById('xgate-bypass-host');
      return !!(h && h.style.display !== 'none');
    });
    assert.equal(panelShown, false);
    await page.close();
  });

  await step('window.open-only follow button: popup is faked (no X tab) and gate still unlocks', async () => {
    await sw.evaluate(() => chrome.storage.session.clear());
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
    await sw.evaluate(() => chrome.storage.session.clear());
    const page = await context.newPage();
    await page.goto(base + '/gate-omimi.html');
    await page.waitForSelector('#step3:not(.hidden)', { timeout: 15000 });
    assert.equal(await page.inputValue('#postLink'), 'https://x.com/Decentralpapi/status/1000000000000000000');
    assert.equal(await page.getAttribute('#mainBtn', 'href'), 'https://gemini.google/students/');
    const panelShown = await page.evaluate(() => {
      const h = document.getElementById('xgate-bypass-host');
      return !!(h && h.style.display !== 'none');
    });
    assert.equal(panelShown, false);
    await page.close();
  });

  await step('wizard fixture: link -> local register -> dummy UID -> follow -> main link', async () => {
    await sw.evaluate(() => chrome.storage.session.clear());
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

  await step('gate that never mentions its handle -> remembered X post URL unlocks it', async () => {
    const page = await context.newPage();
    await page.goto('https://x.com/tifeoxweb/status/1111111111111111111');
    const [gate] = await Promise.all([
      context.waitForEvent('page'),
      page.click('#ext-handle-hidden')
    ]);
    await gate.waitForURL('**/gate-handle-hidden.html');
    await gate.waitForSelector('#s3:not(.hidden)', { timeout: 10000 });
    assert.equal(await gate.inputValue('#link'), 'https://x.com/tifeoxweb/status/1111111111111111111');
    await gate.close();
    await page.close();
  });

  await step('opaque gate with no clues -> manual panel -> user link unlocks', async () => {
    await sw.evaluate(() => chrome.storage.session.clear());
    const page = await context.newPage();
    await page.goto(base + '/gate-opaque.html');
    await page.waitForFunction(() => {
      const h = document.getElementById('xgate-bypass-host');
      return !!(h && h.style.display !== 'none');
    }, null, { timeout: 15000 });
    const shadowInput = page.locator('#xgate-bypass-host input');
    await shadowInput.fill('https://x.com/tifeoxweb/status/4242424242424242424');
    await page.locator('#xgate-bypass-host button.primary').click();
    await page.waitForSelector('#s3:not(.hidden)', { timeout: 10000 });
    assert.equal(await page.inputValue('#link'), 'https://x.com/tifeoxweb/status/4242424242424242424');
    const panelShown = await page.evaluate(() => {
      const h = document.getElementById('xgate-bypass-host');
      return !!(h && h.style.display !== 'none');
    });
    assert.equal(panelShown, false);
    await page.close();
  });

  await step('site rule redirects the gate domain straight to the destination', async () => {
    await sw.evaluate(() => chrome.storage.session.clear());
    const target = base + '/unlocked.html';
    await sw.evaluate((t) => chrome.storage.local.set({ rules: [{ domain: '127.0.0.1', target: t, enabled: true }] }), target);
    try {
      const page = await context.newPage();
      await page.goto(base + '/gate-simple.html').catch(() => {});
      await page.waitForURL('**/unlocked.html', { timeout: 10000 });
      assert.equal((await page.textContent('#unlocked')).trim(), 'UNLOCKED OK');
      await page.close();
    } finally {
      await sw.evaluate(() => chrome.storage.local.set({ rules: [] }));
    }
  });

  await step('popup and options pages render without script errors', async () => {
    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', (e) => errors.push(String(e)));
    await page.goto(`chrome-extension://${extId}/src/options/options.html`);
    assert.equal((await page.textContent('h1')).trim(), 'X Gate Bypass 설정');
    await page.fill('#domain', 'whatshouldipost.net');
    await page.fill('#target', 'https://endless.app/radar');
    await page.click('#addForm button[type="submit"]');
    await page.waitForSelector('#ruleRows tr');
    assert.equal((await page.textContent('#ruleRows tr td:nth-child(2)')).trim(), 'whatshouldipost.net');
    await page.click('#ruleRows tr button.del');
    assert.equal(await page.locator('#ruleRows tr').count(), 0);
    await page.goto(`chrome-extension://${extId}/src/popup/popup.html`);
    assert.equal((await page.textContent('h1')).trim(), 'X Gate Bypass');
    await page.waitForTimeout(400);
    assert.deepEqual(errors, []);
    await page.close();
  });

  if (LIVE) {
    await step('LIVE whatshouldipost.net: auto paste -> endless.app/radar', async () => {
      const page = await context.newPage();
      await page.goto('https://x.com/tifeoxweb/status/1111111111111111111');
      const [gate] = await Promise.all([
        context.waitForEvent('page'),
        page.click('#ext-live-what')
      ]);
      try {
        await gate.waitForURL(/endless\.app\/radar/, { timeout: 25000 });
        return gate.url();
      } finally {
        await gate.close().catch(() => {});
        await page.close().catch(() => {});
      }
    });

    await step('LIVE willow-ember-vk7ub.deed.page: auto unlock without follow click', async () => {
      const page = await context.newPage();
      await page.goto('https://x.com/tifeoxweb/status/1111111111111111111');
      const [gate] = await Promise.all([
        context.waitForEvent('page'),
        page.click('#ext-live-willow')
      ]);
      try {
        // 2026-12-26: the page grew to 4 steps (follow @tifeoxweb -> follow @trextxxy -> post link -> unlocked #s4).
        await gate.waitForSelector('#s4:not(.hidden)', { timeout: 25000 });
        assert.equal(await gate.getAttribute('#go', 'href'), 'https://venice.ai');
        return 'unlocked step 3';
      } finally {
        await gate.close().catch(() => {});
        await page.close().catch(() => {});
      }
    });

    await step('LIVE whatshouldipost.net opened directly (no X source, no remembered URL)', async () => {
      await sw.evaluate(() => chrome.storage.session.clear());
      const page = await context.newPage();
      try {
        await page.goto('https://whatshouldipost.net/', { waitUntil: 'domcontentloaded' }).catch(() => {});
        await page.waitForURL(/endless\.app\/radar/, { timeout: 25000 });
        return page.url();
      } finally {
        await page.close().catch(() => {});
      }
    });

    await step('LIVE willow deed.page opened directly (no X source, handle derived from page)', async () => {
      await sw.evaluate(() => chrome.storage.session.clear());
      const page = await context.newPage();
      try {
        await page.goto('https://willow-ember-vk7ub.deed.page/', { waitUntil: 'domcontentloaded' });
        await page.waitForSelector('#s4:not(.hidden)', { timeout: 25000 });
        assert.equal(await page.getAttribute('#go', 'href'), 'https://venice.ai');
        assert.equal(await page.inputValue('#link'), 'https://x.com/tifeoxweb/status/1000000000000000000');
        return 'unlocked without remembered URL';
      } finally {
        await page.close().catch(() => {});
      }
    });

    await step('LIVE genius-remote-jobs.surge.sh opened directly (3-step, follow neutralized)', async () => {
      await sw.evaluate(() => chrome.storage.session.clear());
      const page = await context.newPage();
      try {
        await page.goto('https://genius-remote-jobs.surge.sh/', { waitUntil: 'domcontentloaded' });
        await page.waitForSelector('#s3:not(.hidden)', { timeout: 25000 });
        assert.equal(await page.inputValue('#link'), 'https://x.com/geniusDZN/status/1000000000000000000');
        assert.equal(await page.getAttribute('#open', 'href'), 'https://remotejobsrightnow.com/');
        const shown = await page.evaluate(() => {
          const h = document.getElementById('xgate-bypass-host');
          return !!(h && h.style.display !== 'none');
        });
        assert.equal(shown, false);
        return 'step 3 visible, follow tab not opened';
      } finally {
        await page.close().catch(() => {});
      }
    });

    await step('LIVE genius-remote-jobs.surge.sh from X click (wrong handle -> derived handle fallback)', async () => {
      const page = await context.newPage();
      await page.goto('https://x.com/tifeoxweb/status/1111111111111111111');
      const [gate] = await Promise.all([
        context.waitForEvent('page'),
        page.click('#ext-live-genius')
      ]);
      try {
        await gate.waitForSelector('#s3:not(.hidden)', { timeout: 30000 });
        assert.equal(await gate.inputValue('#link'), 'https://x.com/geniusDZN/status/1000000000000000000');
        assert.equal(await gate.getAttribute('#open', 'href'), 'https://remotejobsrightnow.com/');
        return 'unlocked via derived candidate after remembered @tifeoxweb link was rejected';
      } finally {
        await gate.close().catch(() => {});
        await page.close().catch(() => {});
      }
    });

    await step('LIVE free-remote-jobs-right-now.deed.page opened directly (follow neutralized)', async () => {
      await sw.evaluate(() => chrome.storage.session.clear());
      const page = await context.newPage();
      try {
        await page.goto('https://free-remote-jobs-right-now.deed.page/', { waitUntil: 'domcontentloaded' });
        await page.waitForFunction(() => {
          const t3 = document.getElementById('t3');
          return !!(t3 && /unlocked/i.test(t3.textContent));
        }, null, { timeout: 25000 });
        assert.equal(await page.getAttribute('#go', 'href'), 'https://remotejobsrightnow.com/');
        assert.equal(await page.locator('.step.locked').count(), 0);
        assert.equal(await page.inputValue('#postlink'), 'https://x.com/jayseeonsol/status/1000000000000000000');
        const shown = await page.evaluate(() => {
          const h = document.getElementById('xgate-bypass-host');
          return !!(h && h.style.display !== 'none');
        });
        assert.equal(shown, false);
        return 'all steps unlocked, #go visible';
      } finally {
        await page.close().catch(() => {});
      }
    });

    await step('LIVE free-remote-jobs-right-now.deed.page from X click (remembered link passes step 1)', async () => {
      const page = await context.newPage();
      await page.goto('https://x.com/tifeoxweb/status/1111111111111111111');
      const [gate] = await Promise.all([
        context.waitForEvent('page'),
        page.click('#ext-live-freeremote')
      ]);
      try {
        await gate.waitForFunction(() => {
          const t3 = document.getElementById('t3');
          return !!(t3 && /unlocked/i.test(t3.textContent));
        }, null, { timeout: 25000 });
        assert.equal(await gate.inputValue('#postlink'), 'https://x.com/tifeoxweb/status/1111111111111111111');
        assert.equal(await gate.locator('.step.locked').count(), 0);
        return 'unlocked with remembered link';
      } finally {
        await gate.close().catch(() => {});
        await page.close().catch(() => {});
      }
    });

    await step('LIVE job-sites-drop.deed.page opened directly (follow neutralized -> 5-site list)', async () => {
      await sw.evaluate(() => chrome.storage.session.clear());
      const page = await context.newPage();
      try {
        await page.goto('https://job-sites-drop.deed.page/', { waitUntil: 'domcontentloaded' });
        await page.waitForSelector('#list:not(.hidden)', { timeout: 25000 });
        assert.equal(await page.evaluate(() => document.getElementById('gate').classList.contains('hidden')), true);
        assert.equal(await page.locator('#list a.open').count(), 5);
        assert.equal(await page.inputValue('#gin'), 'https://x.com/maidaboii/status/1000000000000000000');
        const shown = await page.evaluate(() => {
          const h = document.getElementById('xgate-bypass-host');
          return !!(h && h.style.display !== 'none');
        });
        assert.equal(shown, false);
        return 'list with 5 visible links';
      } finally {
        await page.close().catch(() => {});
      }
    });

    await step('LIVE job-sites-drop.deed.page from X click (remembered link passes step 1)', async () => {
      const page = await context.newPage();
      // The site remembers "unlocked" in localStorage; clear it so the gate is actually shown again.
      const cdp = await context.newCDPSession(page);
      await cdp.send('Storage.clearDataForOrigin', {
        origin: 'https://job-sites-drop.deed.page',
        storageTypes: 'local_storage'
      });
      await page.goto('https://x.com/tifeoxweb/status/1111111111111111111');
      const [gate] = await Promise.all([
        context.waitForEvent('page'),
        page.click('#ext-live-jobdrop')
      ]);
      try {
        await gate.waitForSelector('#list:not(.hidden)', { timeout: 25000 });
        assert.equal(await gate.locator('#list a.open').count(), 5);
        assert.equal(await gate.inputValue('#gin'), 'https://x.com/tifeoxweb/status/1111111111111111111');
        return 'list shown with remembered link';
      } finally {
        await gate.close().catch(() => {});
        await page.close().catch(() => {});
      }
    });
    await step('LIVE omimi-stash.web.app/gemini-students/ opened directly (follow wait -> continue -> post link)', async () => {
      await sw.evaluate(() => chrome.storage.session.clear());
      const page = await context.newPage();
      try {
        await page.goto('https://omimi-stash.web.app/gemini-students/', { waitUntil: 'domcontentloaded' });
        await page.waitForSelector('#step3:not(.hidden)', { timeout: 30000 });
        assert.equal(await page.inputValue('#postLink'), 'https://x.com/Decentralpapi/status/1000000000000000000');
        assert.equal(await page.getAttribute('#mainBtn', 'href'), 'https://gemini.google/students/');
        const shown = await page.evaluate(() => {
          const h = document.getElementById('xgate-bypass-host');
          return !!(h && h.style.display !== 'none');
        });
        assert.equal(shown, false);
        return 'step 3 unlocked';
      } finally {
        await page.close().catch(() => {});
      }
    });

    await step('LIVE omimi-stash.web.app from X click (wrong handle -> derived Decentralpapi link)', async () => {
      const page = await context.newPage();
      await page.goto('https://x.com/tifeoxweb/status/1111111111111111111');
      const [gate] = await Promise.all([
        context.waitForEvent('page'),
        page.click('#ext-live-omimi')
      ]);
      try {
        await gate.waitForSelector('#step3:not(.hidden)', { timeout: 40000 });
        assert.equal(await gate.inputValue('#postLink'), 'https://x.com/Decentralpapi/status/1000000000000000000');
        return 'unlocked via derived handle';
      } finally {
        await gate.close().catch(() => {});
        await page.close().catch(() => {});
      }
    });

    await step('LIVE freedom-from-porn.vercel.app opened directly (5-step wizard)', async () => {
      await sw.evaluate(() => chrome.storage.session.clear());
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
        return 'unlocked in ' + (popupUrls.length ? popups.length + ' destination tab' : 'no tab');
      } finally {
        context.off('page', onPage);
        for (const p of popups) await p.close().catch(() => {});
        await page.close().catch(() => {});
      }
    });
  } else {
    console.log('SKIP  live-site checks (set LIVE=1 to run whatshouldipost.net / deed.page)');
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
