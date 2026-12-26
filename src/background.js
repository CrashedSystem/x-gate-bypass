/*
 * X Gate Bypass - background service worker.
 * Remembers which X post led a tab to an external page (per-tab state in chrome.storage.session).
 */
'use strict';

importScripts('/src/core/rules.js');
const XG = globalThis.XGate;

const TAB_PREFIX = 'tab:';
const RECENT_KEY = 'recentClicks';
const CLICK_TTL = 90 * 1000;        // recent click memory
const SOURCE_TTL = 10 * 60 * 1000;  // how long a tab keeps its "source X post"
const X_POST_TTL = 10 * 60 * 1000;  // how long a status URL seen on an X tab stays usable
const MAX_RECENT = 8;

function tabKey(tabId) {
  return TAB_PREFIX + tabId;
}

async function getTabState(tabId) {
  const key = tabKey(tabId);
  const data = await chrome.storage.session.get(key);
  return data[key] || {};
}

async function mergeTabState(tabId, patch) {
  const cur = await getTabState(tabId);
  const next = Object.assign({}, cur, patch);
  for (const k of Object.keys(next)) {
    if (next[k] === undefined) delete next[k];
  }
  await chrome.storage.session.set({ [tabKey(tabId)]: next });
  return next;
}

async function clearTabSource(tabId) {
  await mergeTabState(tabId, { sourceUrl: undefined, sourceAt: undefined });
}

async function getRecentClicks() {
  const data = await chrome.storage.session.get(RECENT_KEY);
  const arr = Array.isArray(data[RECENT_KEY]) ? data[RECENT_KEY] : [];
  const now = Date.now();
  return arr.filter((c) => c && typeof c.ts === 'number' && now - c.ts < CLICK_TTL);
}

async function addRecentClick(entry) {
  const arr = await getRecentClicks();
  arr.push(entry);
  while (arr.length > MAX_RECENT) arr.shift();
  await chrome.storage.session.set({ [RECENT_KEY]: arr });
}

/*
 * Figures out which X post link belongs to the tab that is asking.
 * Order: tab's own stored source -> recent click opened in this tab -> recent click from the opener X tab -> same destination.
 */
async function resolveSource(tabId, tabUrl) {
  const now = Date.now();
  const st = await getTabState(tabId);
  if (st.sourceUrl && now - (st.sourceAt || 0) < SOURCE_TTL) return st.sourceUrl;

  if (!tabUrl) {
    try {
      const t = await chrome.tabs.get(tabId);
      tabUrl = (t && t.url) || '';
    } catch (e) { tabUrl = ''; }
  }

  const clicks = await getRecentClicks();
  for (let i = clicks.length - 1; i >= 0; i--) {
    const c = clicks[i];
    const postUrl = XG.canonicalPostUrl(c.postUrl);
    if (!postUrl) continue;
    const byOpener = !!(st.openerTabId && c.sourceTabId === st.openerTabId);
    const bySelf = c.sourceTabId === tabId && now - c.ts < 15000;
    const byDest = !!(tabUrl && c.destUrl && XG.sameDestination(c.destUrl, tabUrl));
    if (byOpener || bySelf || byDest) {
      await mergeTabState(tabId, { sourceUrl: postUrl, sourceAt: c.ts });
      return postUrl;
    }
  }
  return null;
}

// --- navigation tracking ---------------------------------------------------

async function handleXNav(details) {
  if (details.frameId !== 0) return;
  const url = details.url || '';
  if (!XG.isXUrl(url)) return;
  const post = XG.canonicalPostUrl(url);
  if (post) {
    await mergeTabState(details.tabId, {
      xPostUrl: post,
      xPostAt: Date.now(),
      sourceUrl: undefined,
      sourceAt: undefined
    });
  } else {
    await mergeTabState(details.tabId, {
      xPostUrl: undefined,
      xPostAt: undefined,
      sourceUrl: undefined,
      sourceAt: undefined
    });
  }
}

async function handleBeforeNavigate(details) {
  if (details.frameId !== 0) return;
  const url = details.url || '';
  if (!/^https?:/i.test(url)) return;
  if (XG.isXUrl(url)) return;
  const now = Date.now();
  const st = await getTabState(details.tabId);
  if (st.xPostUrl && now - (st.xPostAt || 0) < X_POST_TTL) {
    // The X tab itself is navigating to an external page (same-tab click / redirect).
    await mergeTabState(details.tabId, {
      sourceUrl: st.xPostUrl,
      sourceAt: now,
      xPostUrl: undefined,
      xPostAt: undefined
    });
  }
}

async function handleCreatedNavigationTarget(details) {
  const tabId = details.tabId;
  const sourceTabId = details.sourceTabId;
  if (typeof tabId !== 'number') return;
  const patch = { openedAt: Date.now() };
  if (typeof sourceTabId === 'number') {
    patch.openerTabId = sourceTabId;
    const now = Date.now();
    const src = await getTabState(sourceTabId);
    let candidate = null;
    if (src.xPostUrl && now - (src.xPostAt || 0) < 15000) candidate = src.xPostUrl;
    if (!candidate) {
      const clicks = await getRecentClicks();
      for (let i = clicks.length - 1; i >= 0; i--) {
        if (clicks[i].sourceTabId === sourceTabId && now - clicks[i].ts < 5000) {
          candidate = XG.canonicalPostUrl(clicks[i].postUrl);
          break;
        }
      }
    }
    if (candidate) {
      patch.sourceUrl = candidate;
      patch.sourceAt = now;
    }
  }
  await mergeTabState(tabId, patch);
}

chrome.webNavigation.onCommitted.addListener((d) => { handleXNav(d).catch(() => {}); });
chrome.webNavigation.onHistoryStateUpdated.addListener((d) => { handleXNav(d).catch(() => {}); });
chrome.webNavigation.onBeforeNavigate.addListener((d) => { handleBeforeNavigate(d).catch(() => {}); });
chrome.webNavigation.onCreatedNavigationTarget.addListener((d) => { handleCreatedNavigationTarget(d).catch(() => {}); });

chrome.tabs.onRemoved.addListener((tabId) => {
  chrome.storage.session.remove(tabKey(tabId)).catch(() => {});
});

// --- messages --------------------------------------------------------------

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  if (!msg || typeof msg !== 'object') return undefined;

  if (msg.type === 'x-click') {
    (async () => {
      const postUrl = XG.canonicalPostUrl(msg.postUrl);
      if (!postUrl || !sender.tab || typeof sender.tab.id !== 'number') return { ok: false, error: 'bad-request' };
      const now = Date.now();
      const sourceTabId = sender.tab.id;
      const destUrl = typeof msg.destUrl === 'string' ? msg.destUrl : '';

      await mergeTabState(sourceTabId, { xPostUrl: postUrl, xPostAt: now });
      await addRecentClick({ postUrl, destUrl, sourceTabId, ts: now });

      // A child tab may have been created before this message was processed: give it the source now.
      const all = await chrome.storage.session.get(null);
      for (const key of Object.keys(all)) {
        if (!key.startsWith(TAB_PREFIX)) continue;
        const st = all[key];
        if (!st || st.openerTabId !== sourceTabId || st.sourceUrl) continue;
        if (st.openedAt && now - st.openedAt > 60000) continue;
        const childId = Number(key.slice(TAB_PREFIX.length));
        if (!Number.isFinite(childId)) continue;
        await mergeTabState(childId, { sourceUrl: postUrl, sourceAt: now });
      }
      return { ok: true, postUrl };
    })().then(sendResponse, (e) => sendResponse({ ok: false, error: String(e) }));
    return true;
  }

  if (msg.type === 'get-source') {
    // Extension pages (popup / QA tabs) pass an explicit tabId; content scripts omit it and use sender.tab.
    const tabId = typeof msg.tabId === 'number'
      ? msg.tabId
      : (sender.tab && typeof sender.tab.id === 'number' ? sender.tab.id : null);
    const tabUrl = sender.tab && sender.tab.url
      ? sender.tab.url
      : (typeof msg.tabUrl === 'string' ? msg.tabUrl : '');
    (async () => {
      if (tabId == null) return { ok: false, sourceUrl: null };
      const sourceUrl = await resolveSource(tabId, tabUrl);
      const st = await getTabState(tabId);
      return { ok: true, sourceUrl: sourceUrl || null, xPostUrl: st.xPostUrl || null };
    })().then(sendResponse, (e) => sendResponse({ ok: false, error: String(e), sourceUrl: null }));
    return true;
  }

  if (msg.type === 'set-source') {
    const tabId = typeof msg.tabId === 'number'
      ? msg.tabId
      : (sender.tab && typeof sender.tab.id === 'number' ? sender.tab.id : null);
    (async () => {
      if (tabId == null) return { ok: false, error: 'no-tab' };
      const postUrl = XG.canonicalPostUrl(msg.postUrl);
      if (!postUrl) return { ok: false, error: 'invalid-post-url' };
      await mergeTabState(tabId, { sourceUrl: postUrl, sourceAt: Date.now() });
      return { ok: true, sourceUrl: postUrl };
    })().then(sendResponse, (e) => sendResponse({ ok: false, error: String(e) }));
    return true;
  }

  if (msg.type === 'get-tab-info') {
    (async () => {
      const tabId = typeof msg.tabId === 'number' ? msg.tabId : (sender.tab ? sender.tab.id : null);
      if (tabId == null) return { ok: false };
      let tabUrl = '';
      try {
        const t = await chrome.tabs.get(tabId);
        tabUrl = (t && t.url) || '';
      } catch (e) { /* tab may be gone */ }
      const st = await getTabState(tabId);
      const now = Date.now();
      const storedFresh = st.sourceUrl && now - (st.sourceAt || 0) < SOURCE_TTL;
      const sourceUrl = storedFresh ? st.sourceUrl : await resolveSource(tabId, tabUrl);
      return {
        ok: true,
        tabId,
        tabUrl,
        sourceUrl: sourceUrl || null,
        xPostUrl: st.xPostUrl || null,
        storedFresh: !!storedFresh
      };
    })().then(sendResponse, (e) => sendResponse({ ok: false, error: String(e) }));
    return true;
  }

  if (msg.type === 'clear-source') {
    const tabId = typeof msg.tabId === 'number'
      ? msg.tabId
      : (sender.tab && typeof sender.tab.id === 'number' ? sender.tab.id : null);
    (async () => {
      if (tabId == null) return { ok: false };
      await clearTabSource(tabId);
      return { ok: true };
    })().then(sendResponse, (e) => sendResponse({ ok: false, error: String(e) }));
    return true;
  }

  return undefined;
});

// --- defaults --------------------------------------------------------------

chrome.runtime.onInstalled.addListener(() => {
  (async () => {
    const cur = await chrome.storage.local.get({ enabled: true, rules: [] });
    await chrome.storage.local.set({
      enabled: cur.enabled !== false,
      rules: XG.normalizeRules(cur.rules)
    });
  })().catch(() => {});
});
