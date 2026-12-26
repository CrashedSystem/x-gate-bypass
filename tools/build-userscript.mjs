/*
 * Builds dist/x-gate-bypass.user.js from the shared core modules and the userscript adapter.
 * Usage: node tools/build-userscript.mjs
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');

const manifest = JSON.parse(fs.readFileSync(path.join(ROOT, 'manifest.json'), 'utf8'));

const metadata = `// ==UserScript==
// @name         X Gate Bypass
// @namespace    x-gate-bypass
// @version      ${manifest.version}
// @description  X 게시물 링크를 복사해 붙여넣어야 열리는 copy-link 게이트에 링크를 자동으로 채우고, 가짜 팔로우 단계를 무력화합니다.
// @author       local
// @match        http://*/*
// @match        https://*/*
// @updateURL    https://raw.githubusercontent.com/CrashedSystem/x-gate-bypass/main/dist/x-gate-bypass.user.js
// @downloadURL  https://raw.githubusercontent.com/CrashedSystem/x-gate-bypass/main/dist/x-gate-bypass.user.js
// @run-at       document-start
// @noframes
// @grant        GM_getValue
// @grant        GM_setValue
// @grant        GM_registerMenuCommand
// @grant        unsafeWindow
// @license      MIT
// ==/UserScript==
`;

const coreFiles = ['src/core/rules.js', 'src/core/detector.js', 'src/core/engine.js'];
const parts = [metadata];
for (const rel of coreFiles) {
  const file = path.join(ROOT, rel);
  parts.push(`\n/* ===== ${rel} ===== */\n` + fs.readFileSync(file, 'utf8').trim() + '\n');
}
const adapter = path.join(ROOT, 'src/userscript/main.js');
parts.push('\n/* ===== src/userscript/main.js ===== */\n' + fs.readFileSync(adapter, 'utf8').trim() + '\n');

const outDir = path.join(ROOT, 'dist');
fs.mkdirSync(outDir, { recursive: true });
const outFile = path.join(outDir, 'x-gate-bypass.user.js');
const output = parts.join('');
fs.writeFileSync(outFile, output, 'utf8');
console.log(`Built ${path.relative(ROOT, outFile)} (${Buffer.byteLength(output, 'utf8')} bytes, v${manifest.version})`);
