/*
 * X Gate Bypass - userscript adapter (Tampermonkey / Violentmonkey).
 * Handles X click capture, GM storage, menu commands and the settings panel.
 * The gate-walking engine itself lives in src/core/engine.js (shared with the extension).
 * Built together with src/core/rules.js, src/core/detector.js and src/core/engine.js
 * into dist/x-gate-bypass.user.js by tools/build-userscript.mjs.
 */
(function () {
  'use strict';
  const XG = globalThis.XGate;
  if (!XG || !XG.createEngine) return;
  if (typeof GM_getValue !== 'function' || typeof GM_setValue !== 'function') return;

  const SETTINGS_ID = 'xgate-bypass-settings';
  const STORE_CLICK = 'xgb:lastClick';
  const STORE_ENABLED = 'xgb:enabled';
  const STORE_RULES = 'xgb:rules';
  const CLICK_TTL = 10 * 60 * 1000;

  // --- GM storage helpers ---------------------------------------------------

  function gmGet(key, def) {
    try {
      const v = GM_getValue(key, undefined);
      return v === undefined ? def : v;
    } catch (e) { return def; }
  }

  function gmSet(key, val) {
    try { GM_setValue(key, val); } catch (e) { /* ignore */ }
  }

  function loadEnabled() { return gmGet(STORE_ENABLED, true) !== false; }
  function loadRules() { return XG.normalizeRules(gmGet(STORE_RULES, [])); }

  function rememberClick(postUrl, destUrl) {
    gmSet(STORE_CLICK, { postUrl: postUrl, destUrl: destUrl || '', ts: Date.now() });
  }

  function loadRememberedSource() {
    const c = gmGet(STORE_CLICK, null);
    if (!c || typeof c.ts !== 'number') return null;
    if (Date.now() - c.ts > CLICK_TTL) return null;
    return XG.canonicalPostUrl(c.postUrl);
  }

  // --- X click capture (x.com / twitter.com) --------------------------------

  if (XG.isXUrl(location.href)) {
    const TWEET_SEL = 'article[data-testid="tweet"], [data-testid="tweet"]';

    function findTweetScope(el) {
      let node = el;
      while (node && node.nodeType === 1) {
        if (node.matches && node.matches(TWEET_SEL)) return node;
        node = node.parentElement;
      }
      return null;
    }

    function postUrlFromScope(scope) {
      if (!scope) return null;
      const timeLink = scope.querySelector('a[href*="/status/"] time');
      if (timeLink) {
        const a = timeLink.closest('a[href]');
        const c = a && XG.canonicalPostUrl(a.href);
        if (c) return c;
      }
      const anchors = scope.querySelectorAll('a[href*="/status/"]');
      for (let i = 0; i < anchors.length; i++) {
        const c = XG.canonicalPostUrl(anchors[i].href);
        if (c) return c;
      }
      return null;
    }

    function onXClick(ev) {
      if (ev.type === 'auxclick' && ev.button !== 1) return;
      if (ev.type === 'click' && ev.button !== 0) return;
      const rawTarget = ev.target;
      const target = rawTarget && rawTarget.nodeType === 1 ? rawTarget : (rawTarget && rawTarget.parentElement);
      if (!target || !target.closest) return;
      const anchor = target.closest('a[href]');
      if (!anchor) return;
      const href = anchor.href || '';
      let u;
      try { u = new URL(href); } catch (e) { return; }
      if (!/^https?:$/i.test(u.protocol)) return;
      if (XG.isXHost(u.hostname)) return;
      const postUrl = postUrlFromScope(findTweetScope(anchor)) || XG.canonicalPostUrl(location.href);
      if (postUrl) rememberClick(postUrl, href);
    }

    document.addEventListener('click', onXClick, true);
    document.addEventListener('auxclick', onXClick, true);
    return;
  }

  // --- external pages (top frame only) --------------------------------------

  if (window.top !== window) return;
  if (!/^https?:$/.test(location.protocol)) return;

  let engine = null;
  const uiState = { enabled: loadEnabled(), rules: loadRules() };
  let settings = null;

  // Page-world window.open stub: during a synthetic follow/signup click the page's own handler may call
  // window.open('https://x.com/...') directly. We make it return a harmless fake window instead of a real tab.
  function createPretendOpen() {
    try {
      const target = (typeof unsafeWindow !== 'undefined' && unsafeWindow) ? unsafeWindow : window;
      const origOpen = target.open;
      let stubUntil = 0;
      target.open = function () {
        if (Date.now() < stubUntil) {
          const fake = {
            closed: false,
            close() { fake.closed = true; },
            focus() {},
            blur() {},
            postMessage() {},
            document: { write() {}, writeln() {}, close() {}, open() {}, title: '', body: null, documentElement: null },
            location: { href: 'about:blank', assign() {}, replace() {}, reload() {}, toString() { return 'about:blank'; } }
          };
          fake.self = fake;
          fake.window = fake;
          fake.top = fake;
          fake.parent = fake;
          fake.opener = null;
          return fake;
        }
        return origOpen.apply(target, arguments);
      };
      return function pretendOpen(ms) {
        stubUntil = Math.max(stubUntil, Date.now() + Math.max(0, Math.min(3000, Number(ms) || 900)));
      };
    } catch (e) { return null; }
  }

  // --- settings panel (menu command) ---------------------------------------

  function ensureSettings() {
    if (settings) return settings;
    const host = document.createElement('div');
    host.id = SETTINGS_ID;
    host.style.cssText = 'all: initial; position: fixed; right: 12px; bottom: 12px; z-index: 2147483647; display: none; max-width: calc(100vw - 24px);';
    const root = host.attachShadow({ mode: 'open' });

    const style = document.createElement('style');
    style.textContent = [
      '.card{width:340px;max-width:calc(100vw - 24px);max-height:min(78vh,560px);overflow:auto;box-sizing:border-box;background:#fff;color:#111827;border:1px solid #d1d5db;border-radius:12px;padding:14px;box-shadow:0 12px 34px rgba(0,0,0,.22);font:13px/1.45 ui-sans-serif,system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;text-align:left}',
      '.head{display:flex;align-items:center;justify-content:space-between;margin-bottom:8px}',
      '.head strong{font-size:14px}',
      '.x{all:unset;cursor:pointer;font-size:18px;line-height:1;padding:2px 6px;color:#6b7280;border-radius:6px}',
      'h3{margin:12px 0 4px;font-size:13px;color:#111827}',
      'p{margin:4px 0;color:#4b5563;overflow-wrap:anywhere}',
      'label.chk{display:flex;align-items:center;gap:8px;font-weight:600;margin:4px 0 8px}',
      'label.chk input{width:16px;height:16px}',
      'input[type=text],input[type=url]{width:100%;box-sizing:border-box;padding:8px 9px;border:1px solid #9ca3af;border-radius:8px;font:inherit;margin-top:6px}',
      'button{font:inherit;cursor:pointer;border-radius:8px;border:1px solid #cbd5e1;background:#fff;color:#111827;padding:7px 10px}',
      'button.primary{background:#2563eb;border-color:#2563eb;color:#fff;font-weight:600}',
      'button.link{border:0;background:none;color:#2563eb;padding:2px 0;text-decoration:underline}',
      '.row{display:flex;gap:8px;align-items:center;justify-content:space-between;padding:6px 0;border-bottom:1px solid #e5e7eb}',
      '.row .txt{min-width:0;overflow-wrap:anywhere}',
      '.row small{color:#6b7280}',
      '.del{color:#b91c1c;border-color:#fecaca;padding:4px 8px;font-size:12px}',
      '.error{color:#b91c1c;min-height:16px;font-size:12px;margin:4px 0 0}',
      '.foot{margin-top:10px;font-size:12px;color:#6b7280}'
    ].join('\n');
    root.appendChild(style);

    const card = document.createElement('div');
    card.className = 'card';

    const head = document.createElement('div');
    head.className = 'head';
    const title = document.createElement('strong');
    title.textContent = 'X Gate Bypass 설정';
    const closeBtn = document.createElement('button');
    closeBtn.type = 'button';
    closeBtn.className = 'x';
    closeBtn.setAttribute('aria-label', '닫기');
    closeBtn.textContent = '×';
    head.appendChild(title);
    head.appendChild(closeBtn);
    card.appendChild(head);

    const chkLabel = document.createElement('label');
    chkLabel.className = 'chk';
    const enabledBox = document.createElement('input');
    enabledBox.type = 'checkbox';
    const enabledText = document.createElement('span');
    enabledText.textContent = '자동 우회 사용';
    chkLabel.appendChild(enabledBox);
    chkLabel.appendChild(enabledText);
    card.appendChild(chkLabel);

    const rememberedP = document.createElement('p');
    const rememberedClear = document.createElement('button');
    rememberedClear.type = 'button';
    rememberedClear.className = 'link';
    rememberedClear.textContent = '기억 지우기';
    card.appendChild(rememberedP);

    const rulesTitle = document.createElement('h3');
    rulesTitle.textContent = '사이트별 직행 규칙';
    card.appendChild(rulesTitle);

    const rulesHint = document.createElement('p');
    rulesHint.textContent = '게이트 도메인에 들어가면 지정한 주소로 바로 이동합니다. 예: whatshouldipost.net → https://endless.app/radar';
    card.appendChild(rulesHint);

    const domainInput = document.createElement('input');
    domainInput.type = 'text';
    domainInput.placeholder = '게이트 도메인 (예: whatshouldipost.net)';
    domainInput.setAttribute('aria-label', '게이트 도메인');
    const targetInput = document.createElement('input');
    targetInput.type = 'url';
    targetInput.placeholder = '바로 열 주소 (https://...)';
    targetInput.setAttribute('aria-label', '바로 열 주소');
    const addBtn = document.createElement('button');
    addBtn.type = 'button';
    addBtn.className = 'primary';
    addBtn.textContent = '규칙 추가';
    addBtn.style.marginTop = '8px';
    const rulesError = document.createElement('p');
    rulesError.className = 'error';
    const ruleList = document.createElement('div');
    card.appendChild(domainInput);
    card.appendChild(targetInput);
    card.appendChild(addBtn);
    card.appendChild(rulesError);
    card.appendChild(ruleList);

    const foot = document.createElement('p');
    foot.className = 'foot';
    foot.textContent = 'X에서 외부 링크를 클릭하면 그 게시물 주소를 기억합니다. 이 데이터는 브라우저의 유저스크립트 저장소에만 보관됩니다.';
    card.appendChild(foot);

    root.appendChild(card);
    (document.body || document.documentElement).appendChild(host);

    function renderRules() {
      ruleList.textContent = '';
      if (!uiState.rules.length) {
        const empty = document.createElement('p');
        empty.textContent = '등록된 규칙이 없습니다.';
        ruleList.appendChild(empty);
        return;
      }
      uiState.rules.forEach((rule, idx) => {
        const row = document.createElement('div');
        row.className = 'row';
        const txt = document.createElement('div');
        txt.className = 'txt';
        const strong = document.createElement('strong');
        strong.textContent = rule.domain;
        const arrow = document.createElement('small');
        arrow.textContent = ' → ' + rule.target;
        txt.appendChild(strong);
        txt.appendChild(arrow);
        const del = document.createElement('button');
        del.type = 'button';
        del.className = 'del';
        del.textContent = '삭제';
        del.addEventListener('click', () => {
          uiState.rules.splice(idx, 1);
          gmSet(STORE_RULES, uiState.rules);
          if (engine) engine.setRules(uiState.rules);
          renderRules();
        });
        row.appendChild(txt);
        row.appendChild(del);
        ruleList.appendChild(row);
      });
    }

    function renderRemembered() {
      const src = loadRememberedSource();
      rememberedP.textContent = '기억된 X 게시물: ' + (src || '없음') + ' ';
      rememberedP.appendChild(rememberedClear);
    }

    enabledBox.addEventListener('change', () => {
      uiState.enabled = enabledBox.checked;
      gmSet(STORE_ENABLED, uiState.enabled);
      if (engine) engine.setEnabled(uiState.enabled);
    });

    rememberedClear.addEventListener('click', () => {
      gmSet(STORE_CLICK, null);
      if (engine) { engine.clearSource(); engine.notify('X Gate Bypass: 기억된 게시물을 지웠습니다.'); }
      renderRemembered();
    });

    addBtn.addEventListener('click', () => {
      rulesError.textContent = '';
      const rule = XG.normalizeRule({ domain: domainInput.value, target: targetInput.value, enabled: true });
      if (!rule) {
        rulesError.textContent = '도메인(예: whatshouldipost.net)과 http(s) 주소를 올바르게 입력해 주세요.';
        return;
      }
      const existing = uiState.rules.findIndex((r) => r.domain === rule.domain && r.target === rule.target);
      if (existing >= 0) uiState.rules[existing] = rule;
      else uiState.rules.push(rule);
      gmSet(STORE_RULES, uiState.rules);
      if (engine) engine.setRules(uiState.rules);
      domainInput.value = '';
      targetInput.value = '';
      renderRules();
      const match = XG.findRuleForUrl(uiState.rules, location.href);
      if (match) location.replace(match.target);
    });

    closeBtn.addEventListener('click', () => { host.style.display = 'none'; });

    settings = {
      host, enabledBox, rememberedP, rememberedClear, domainInput, targetInput, addBtn,
      rulesError, renderRules, renderRemembered
    };
    return settings;
  }

  function openSettings() {
    const s = ensureSettings();
    s.enabledBox.checked = uiState.enabled;
    s.rulesError.textContent = '';
    s.host.style.display = 'block';
    s.renderRules();
    s.renderRemembered();
    return s;
  }

  function toggleEnabled() {
    uiState.enabled = !uiState.enabled;
    gmSet(STORE_ENABLED, uiState.enabled);
    if (engine) engine.setEnabled(uiState.enabled);
    if (settings) settings.enabledBox.checked = uiState.enabled;
    if (engine) engine.notify('X Gate Bypass: ' + (uiState.enabled ? '자동 우회 켜짐' : '자동 우회 꺼짐'));
  }

  // --- init -----------------------------------------------------------------

  function init() {
    engine = XG.createEngine({
      enabled: uiState.enabled,
      rules: uiState.rules,
      refreshSource: () => loadRememberedSource(),
      saveSource: (url) => rememberClick(url, location.href),
      pretendOpen: createPretendOpen() || undefined
    });

    try {
      if (typeof GM_registerMenuCommand === 'function') {
        GM_registerMenuCommand('X Gate Bypass 설정', () => { openSettings(); });
        GM_registerMenuCommand('자동 우회 켜기/끄기', () => { toggleEnabled(); });
      }
    } catch (e) { /* ignore */ }

    if (uiState.enabled) engine.start().catch(() => {});
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init, { once: true });
  else init();
})();
