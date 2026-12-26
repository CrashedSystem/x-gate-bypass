/*
 * X Gate Bypass - content script on external pages (Chrome extension adapter).
 * Loads settings, creates the shared gate engine (src/core/engine.js) with extension-backed source lookup,
 * and wires popup messages + storage changes. Gate-walking logic lives in engine.js.
 */
(function () {
  'use strict';
  if (window.top !== window) return;
  const XG = globalThis.XGate;
  if (!XG || !XG.createEngine) return;

  function sendMessage(msg) {
    return new Promise((resolve) => {
      try {
        chrome.runtime.sendMessage(msg, (res) => {
          if (chrome.runtime.lastError) { resolve(null); return; }
          resolve(res || null);
        });
      } catch (e) { resolve(null); }
    });
  }

  async function boot() {
    let stored = { enabled: true, rules: [] };
    try {
      stored = await chrome.storage.local.get({ enabled: true, rules: [] });
    } catch (e) { /* ignore */ }

    const engine = XG.createEngine({
      enabled: stored.enabled !== false,
      rules: XG.normalizeRules(stored.rules),
      refreshSource: async () => {
        const res = await sendMessage({ type: 'get-source' });
        return res && res.sourceUrl ? res.sourceUrl : null;
      },
      saveSource: async (url) => {
        await sendMessage({ type: 'set-source', postUrl: url });
      },
      pretendOpen: (ms) => {
        // MAIN-world page-shim.js stubs window.open() for a moment so follow/signup "opens" stay local.
        // A CustomEvent is dispatched synchronously (before the synthetic click) and crosses into the MAIN world.
        try { document.dispatchEvent(new CustomEvent('xgb-pretend-open', { detail: String(ms || 900) })); } catch (e) { /* ignore */ }
      }
    });

    chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
      if (!msg || typeof msg !== 'object') return;
      if (msg.type === 'xgate-status') {
        const st = engine.getStatus();
        sendResponse({
          ok: true,
          gate: st.gate,
          done: st.done,
          attempts: st.attempts,
          sourceUrl: st.sourceUrl,
          panelOpen: st.panelOpen,
          panelMode: st.panelMode
        });
      } else if (msg.type === 'xgate-rerun') {
        engine.rerun();
        sendResponse({ ok: true });
      }
    });

    chrome.storage.onChanged.addListener((changes, area) => {
      if (area !== 'local') return;
      if (changes.enabled) engine.setEnabled(changes.enabled.newValue !== false);
      if (changes.rules) engine.setRules(changes.rules.newValue);
    });

    engine.start().catch(() => {});
  }

  boot();
})();
