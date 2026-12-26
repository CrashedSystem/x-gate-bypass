(function () {
  'use strict';
  const XG = globalThis.XGate;

  function byId(id) { return document.getElementById(id); }
  const ui = {
    enabled: byId('enabled'),
    pageState: byId('pageState'),
    sourceUrl: byId('sourceUrl'),
    rerun: byId('rerun'),
    manual: byId('manual'),
    save: byId('save'),
    msg: byId('msg'),
    options: byId('options')
  };

  function setMsg(text, isError) {
    ui.msg.textContent = text || '';
    ui.msg.classList.toggle('error', !!isError);
  }

  function sendBg(msg) {
    return new Promise((resolve) => {
      try {
        chrome.runtime.sendMessage(msg, (res) => {
          if (chrome.runtime.lastError) { resolve(null); return; }
          resolve(res || null);
        });
      } catch (e) { resolve(null); }
    });
  }

  function sendTab(tabId, msg) {
    return new Promise((resolve) => {
      try {
        chrome.tabs.sendMessage(tabId, msg, (res) => {
          if (chrome.runtime.lastError) { resolve(null); return; }
          resolve(res || null);
        });
      } catch (e) { resolve(null); }
    });
  }

  async function main() {
    // Optional ?tabId=<id> lets automated QA (tests/qa-playwright.mjs) drive the popup for a specific tab.
    // The real toolbar popup URL carries no query string, so normal behavior is unchanged.
    const override = new URLSearchParams(location.search).get('tabId');
    let tab = null;
    if (override && /^\d+$/.test(override)) {
      tab = { id: Number(override), url: '' };
    } else {
      const tabs = await chrome.tabs.query({ active: true, currentWindow: true });
      tab = tabs && tabs[0];
    }
    const tabId = tab && typeof tab.id === 'number' ? tab.id : null;

    const stored = await chrome.storage.local.get({ enabled: true });
    ui.enabled.checked = stored.enabled !== false;

    let info = null;
    let status = null;
    if (tabId != null) {
      const results = await Promise.all([
        sendBg({ type: 'get-tab-info', tabId }),
        sendTab(tabId, { type: 'xgate-status' })
      ]);
      info = results[0];
      status = results[1];
    }

    const source = (status && status.sourceUrl) || (info && info.sourceUrl) || null;
    ui.sourceUrl.textContent = source || '없음';
    if (source) ui.sourceUrl.title = source;

    const tabUrl = (info && info.tabUrl) || (tab && tab.url) || '';
    const isXPage = XG.isXUrl(tabUrl);
    let pageText;
    if (!/^https?:/i.test(tabUrl)) pageText = '이 페이지에서는 실행할 수 없습니다.';
    else if (isXPage) pageText = 'X 페이지 — 외부 링크를 클릭하면 원본 게시물을 기억합니다.';
    else if (!status) pageText = '스크립트가 없는 페이지입니다. 새로고침 해보세요.';
    else if (status.done) pageText = '게이트 통과 완료';
    else if (status.panelOpen && status.panelMode === 'no-source') pageText = '게이트 감지 — 원본 링크 필요';
    else if (status.panelOpen) pageText = '게이트 감지 — 자동 통과 확인 실패';
    else if (status.gate) pageText = '게이트 감지됨';
    else pageText = '게이트 아님';
    ui.pageState.textContent = pageText;

    const canRerun = !!(tabId != null && !isXPage && /^https?:/i.test(tabUrl) && status);
    ui.rerun.disabled = !canRerun;

    ui.enabled.addEventListener('change', async () => {
      await chrome.storage.local.set({ enabled: ui.enabled.checked });
      setMsg(ui.enabled.checked ? '자동 우회를 켰습니다.' : '자동 우회를 껐습니다.', false);
    });

    ui.rerun.addEventListener('click', async () => {
      if (tabId == null) return;
      await sendTab(tabId, { type: 'xgate-rerun' });
      setMsg('이 페이지에서 다시 실행했습니다.', false);
    });

    ui.save.addEventListener('click', async () => {
      const parsed = XG.parseXPostUrl(ui.manual.value);
      if (!parsed.ok) {
        setMsg('x.com/<계정>/status/<숫자> 형식의 X 게시물 링크를 넣어 주세요.', true);
        return;
      }
      if (tabId == null) return;
      const res = await sendBg({ type: 'set-source', tabId: tabId, postUrl: parsed.url });
      if (!res || !res.ok) {
        setMsg('링크를 저장하지 못했습니다.', true);
        return;
      }
      ui.sourceUrl.textContent = parsed.url;
      ui.sourceUrl.title = parsed.url;
      ui.manual.value = '';
      await sendTab(tabId, { type: 'xgate-rerun' });
      setMsg('저장하고 이 페이지에서 다시 실행했습니다.', false);
    });

    ui.options.addEventListener('click', () => {
      chrome.runtime.openOptionsPage();
    });
  }

  main().catch((e) => {
    ui.pageState.textContent = '오류: ' + String(e && e.message ? e.message : e);
  });
})();
