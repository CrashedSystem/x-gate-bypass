/*
 * Shared helpers for the E2E scripts: resolve playwright-core and a Chromium build that accepts
 * --load-extension (Playwright's bundled Chromium; branded Chrome 137+ ignores the flag).
 * Works on Windows, Linux and macOS (local runs + GitHub Actions ubuntu-latest).
 */
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);

// Minimal static server for tests/fixtures (no directory traversal; '/' serves unlocked.html).
export function createFixtureServer(fixturesDir) {
  const root = path.resolve(fixturesDir);
  return new Promise((resolve) => {
    const server = http.createServer((req, res) => {
      let pathname;
      try { pathname = decodeURIComponent(new URL(req.url, 'http://x').pathname); }
      catch (e) { res.writeHead(400); res.end('bad request'); return; }
      const rel = pathname === '/' ? 'unlocked.html' : pathname.replace(/^\/+/, '');
      const file = path.resolve(root, rel);
      if (!file.startsWith(root + path.sep) || !fs.existsSync(file) || !fs.statSync(file).isFile()) {
        res.writeHead(404, { 'content-type': 'text/plain; charset=utf-8' });
        res.end('not found');
        return;
      }
      res.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' });
      fs.createReadStream(file).pipe(res);
    });
    server.listen(0, () => resolve({ server, port: server.address().port }));
  });
}

export function loadPlaywright() {
  const appData = process.env.APPDATA || path.join(os.homedir(), 'AppData', 'Roaming');
  const candidates = [
    process.env.PLAYWRIGHT_CORE_PATH,
    'playwright-core',
    path.join(appData, 'npm', 'node_modules', '@playwright', 'mcp', 'node_modules', 'playwright-core'),
    path.join(appData, 'npm', 'node_modules', 'openclaw', 'node_modules', 'playwright-core'),
    path.join(appData, 'npm', 'node_modules', 'rea-agents', 'node_modules', 'playwright-core')
  ].filter(Boolean);
  for (const c of candidates) {
    try { return require(c); } catch (e) { /* try next */ }
  }
  throw new Error('playwright-core not found. Run "npm install --no-save playwright-core" or set PLAYWRIGHT_CORE_PATH.');
}

export function findBrowser() {
  const home = os.homedir();
  const candidates = [process.env.CHROME_PATH, process.env.CHROMIUM_PATH].filter(Boolean);
  const roots = [
    process.env.PLAYWRIGHT_BROWSERS_PATH,
    process.env.LOCALAPPDATA ? path.join(process.env.LOCALAPPDATA, 'ms-playwright') : '',
    path.join(home, '.cache', 'ms-playwright'),
    path.join(home, 'Library', 'Caches', 'ms-playwright')
  ].filter(Boolean);
  const layouts = [
    ['chrome-win64', 'chrome.exe'], ['chrome-win', 'chrome.exe'], ['chrome-win64', 'headless_shell.exe'],
    ['chrome-linux', 'chrome'], ['chrome-linux64', 'chrome'], ['chrome-linux', 'headless_shell'],
    ['chrome-mac', 'Chromium.app/Contents/MacOS/Chromium'], ['chrome-mac-arm64', 'Chromium.app/Contents/MacOS/Chromium']
  ];
  for (const root of roots) {
    let builds = [];
    try {
      builds = fs.readdirSync(root)
        .filter((n) => /^chromium-\d+$/.test(n))
        .sort((a, b) => Number(b.split('-')[1]) - Number(a.split('-')[1]));
    } catch (e) { continue; }
    for (const b of builds) {
      for (const [dir, exe] of layouts) candidates.push(path.join(root, b, dir, exe));
    }
  }
  candidates.push(
    'C:/Program Files/Google/Chrome/Application/chrome.exe',
    'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe',
    'C:/Program Files/Microsoft/Edge/Application/msedge.exe',
    'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
    '/usr/bin/chromium', '/usr/bin/chromium-browser', '/usr/bin/google-chrome', '/usr/bin/google-chrome-stable',
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'
  );
  for (const c of candidates) {
    if (c && fs.existsSync(c)) return c;
  }
  return undefined;
}
