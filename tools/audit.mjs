/*
 * Static quality gate for runtime sources and the built userscript.
 * Usage: node tools/audit.mjs
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');

const runtimeFiles = [
  'src/core/rules.js',
  'src/core/detector.js',
  'src/core/engine.js',
  'src/content/x-capture.js',
  'src/content/gate-bypass.js',
  'src/userscript/main.js',
  'src/background.js',
  'src/popup/popup.js',
  'src/options/options.js',
  'src/popup/popup.html',
  'src/options/options.html',
  'manifest.json',
  'dist/x-gate-bypass.user.js'
];

// The extension/userscript must stay fully local: no network calls, no dynamic code, no raw HTML sinks.
const forbidden = [
  { name: 'network fetch', re: /\bfetch\s*\(/ },
  { name: 'XMLHttpRequest', re: /\bXMLHttpRequest\b/ },
  { name: 'sendBeacon', re: /\bsendBeacon\b/ },
  { name: 'WebSocket', re: /\bWebSocket\b/ },
  { name: 'eval', re: /(?:^|[^.\w])eval\s*\(/ },
  { name: 'new Function', re: /\bnew\s+Function\s*\(/ },
  { name: 'document.write', re: /document\.write\s*\(/ },
  { name: 'innerHTML assignment', re: /\.innerHTML\s*=/ },
  { name: 'remote script tag', re: /<script[^>]+src\s*=\s*["']https?:/i }
];

const problems = [];
for (const rel of runtimeFiles) {
  const file = path.join(ROOT, rel);
  if (!fs.existsSync(file)) { problems.push(`${rel}: missing`); continue; }
  const text = fs.readFileSync(file, 'utf8');
  for (const { name, re } of forbidden) {
    if (re.test(text)) problems.push(`${rel}: forbidden pattern (${name})`);
  }
}

const distPath = path.join(ROOT, 'dist/x-gate-bypass.user.js');
const dist = fs.existsSync(distPath) ? fs.readFileSync(distPath, 'utf8') : '';
for (const need of ['@name', '@version', '@match', '@run-at       document-start', '@noframes', '@grant        GM_getValue', '@grant        GM_setValue', '@grant        GM_registerMenuCommand', '@updateURL', '@downloadURL']) {
  if (!dist.includes(need)) problems.push(`dist/x-gate-bypass.user.js: missing metadata ${need}`);
}
for (const banned of ['@require', '@resource']) {
  if (dist.includes(banned)) problems.push(`dist/x-gate-bypass.user.js: must not use ${banned}`);
}
if (/@grant\s+unsafeWindow/.test(dist)) problems.push('dist/x-gate-bypass.user.js: must not request unsafeWindow');

let manifest = null;
let pkg = null;
try { manifest = JSON.parse(fs.readFileSync(path.join(ROOT, 'manifest.json'), 'utf8')); } catch (e) { problems.push('manifest.json: invalid JSON'); }
try { pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8')); } catch (e) { problems.push('package.json: invalid JSON'); }
if (manifest && pkg) {
  if (manifest.version !== pkg.version) problems.push(`version mismatch: manifest ${manifest.version} vs package ${pkg.version}`);
  if (!dist.includes(`// @version      ${manifest.version}`)) problems.push('dist userscript @version does not match manifest.json (run node tools/build-userscript.mjs)');
  const perms = Array.isArray(manifest.permissions) ? manifest.permissions.slice().sort().join(',') : '';
  if (perms !== 'storage,webNavigation') problems.push(`manifest permissions changed unexpectedly: ${perms}`);
}
if (!dist.includes('src/core/engine.js') && !dist.includes('===== src/core/engine.js =====')) problems.push('dist userscript was not built from src/core/engine.js (run node tools/build-userscript.mjs)');

for (const rel of ['docs/HANDOVER.md', 'CHANGELOG.md', 'LICENSE', 'CONTRIBUTING.md', 'tests/fixtures/gate-omimi.html', 'tests/fixtures/gate-freedom.html']) {
  if (!fs.existsSync(path.join(ROOT, rel))) problems.push(`${rel}: missing`);
}

if (problems.length) {
  console.error('AUDIT FAILED');
  for (const p of problems) console.error(' - ' + p);
  process.exit(1);
}
console.log(`AUDIT OK (${runtimeFiles.length} runtime files, userscript v${manifest.version})`);
