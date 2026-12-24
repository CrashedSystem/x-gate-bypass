/*
 * X Gate Bypass - userscript adapter (Tampermonkey / Violentmonkey).
 * Built together with src/core/rules.js and src/core/detector.js into dist/x-gate-bypass.user.js.
 */
(function () {
  'use strict';
  const XG = globalThis.XGate;
  if (!XG || !XG.detectGate) return;
  if (typeof GM_getValue !== 'function' || typeof GM_setValue !== 'function') return;

  const HOST_ID = 'xgate-bypass-host';
  const SETTINGS_ID = 'xgate-bypass-settings';
  const TOAST_ID = 'xgate-bypass-toast';
  const BTN_SEL = 'button, input[type="submit"], input[type="button"], [role="button"], a[class*="btn"], a[class*="button"]';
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

  // --- gate engine (external pages, top frame only) -------------------------

  if (window.top !== window) return;
  if (!/^https?:$/.test(location.protocol)) return;

  let leaving = false;
  window.addEventListener('beforeunload', () => { leaving = true; });
  window.addEventListener('pagehide', () => { leaving = true; });

  const state = {
    started: false,
    enabled: true,
    rules: [],
    sourceUrl: null,
    candidates: [],
    candidateIndex: 0,
    lastGate: false,
    done: false,
    paused: false,
    scanning: false,
    attempts: 0,
    maxAttempts: 2,
    followTries: 0,
    wizardDummy: 0,
    wizardTries: 0,
    panelOpen: false,
    panelMode: '',
    observer: null,
    scanTimer: null,
    toastTimer: null,
    panel: null,
    settings: null
  };

  function sleep(ms) {
    return new Promise((resolve) => setTimeout(resolve, ms));
  }

  function isVisible(el) {
    if (!el || !el.isConnected) return false;
    let style;
    try { style = getComputedStyle(el); } catch (e) { return false; }
    if (style.display === 'none' || style.visibility === 'hidden' || style.opacity === '0') return false;
    if (el.closest && el.closest('[aria-hidden="true"], [inert]')) return false;
    return el.getClientRects().length > 0;
  }

  function isControlDisabled(el) {
    if (!el) return true;
    if (el.disabled) return true;
    if (el.getAttribute('aria-disabled') === 'true') return true;
    const cls = typeof el.className === 'string' ? el.className : '';
    if (/\b(?:off|disabled|is-disabled|dim)\b/i.test(cls)) return true;
    try { if (getComputedStyle(el).pointerEvents === 'none') return true; } catch (e) { /* ignore */ }
    return false;
  }

  function textOf(el) {
    return String((el && (el.innerText || el.textContent || el.value)) || '').replace(/\s+/g, ' ').trim();
  }

  function isInOurUi(el) {
    return !!(el && el.closest && el.closest('#' + HOST_ID + ', #' + TOAST_ID + ', #' + SETTINGS_ID));
  }

  function collectButtonElements() {
    const set = new Set();
    for (const el of document.querySelectorAll(BTN_SEL)) {
      if (!isInOurUi(el)) set.add(el);
    }
    for (const a of document.querySelectorAll('a[href]')) {
      if (isInOurUi(a) || set.has(a)) continue;
      const href = a.getAttribute('href') || '';
      const text = textOf(a);
      if (/intent\/follow/i.test(href) || (text.length > 0 && text.length <= 80 && /^follow\b/i.test(text))) set.add(a);
    }
    return Array.from(set);
  }

  function labelTextFor(input) {
    const parts = [];
    if (input.labels) {
      for (const l of input.labels) parts.push(textOf(l));
    }
    const id = input.id;
    if (id) {
      try {
        document.querySelectorAll('label[for="' + CSS.escape(id) + '"]').forEach((l) => parts.push(textOf(l)));
      } catch (e) { /* ignore */ }
    }
    const labelledBy = input.getAttribute('aria-labelledby');
    if (labelledBy) {
      for (const ref of labelledBy.split(/\s+/)) {
        const el = document.getElementById(ref);
        if (el) parts.push(textOf(el));
      }
    }
    return parts.join(' ').replace(/\s+/g, ' ').trim();
  }

  function collectSnapshot() {
    const buttonEls = collectButtonElements();
    const buttonIndex = new Map();
    buttonEls.forEach((el, i) => buttonIndex.set(el, i));
    const buttons = buttonEls.map((el, i) => ({
      index: i,
      tag: el.tagName.toLowerCase(),
      type: String(el.getAttribute('type') || '').toLowerCase(),
      id: el.id || '',
      name: el.getAttribute('name') || '',
      href: el.getAttribute('href') || '',
      text: (textOf(el) || el.getAttribute('aria-label') || el.getAttribute('title') || '').slice(0, 120),
      ariaLabel: el.getAttribute('aria-label') || '',
      disabled: isControlDisabled(el),
      visible: isVisible(el)
    }));

    const inputEls = Array.from(document.querySelectorAll('input, textarea')).filter((el) => {
      if (isInOurUi(el)) return false;
      if (el.tagName === 'INPUT') {
        const t = String(el.getAttribute('type') || 'text').toLowerCase();
        if (['text', 'url', 'search', ''].indexOf(t) === -1) return false;
      }
      if (el.disabled || el.readOnly) return false;
      return true;
    });
    const inputSet = new Set(inputEls);

    const inputs = inputEls.map((el, i) => {
      const related = [];
      const seen = new Set();
      const addButton = (b) => {
        const idx = buttonIndex.get(b);
        if (idx != null && !seen.has(idx)) { seen.add(idx); related.push(idx); }
      };
      let node = el.parentElement;
      while (node && node !== document.body && node !== document.documentElement) {
        const textInputsInside = Array.from(node.querySelectorAll('input, textarea')).filter((x) => inputSet.has(x));
        if (textInputsInside.length !== 1) break;
        for (const b of node.querySelectorAll(BTN_SEL)) addButton(b);
        node = node.parentElement;
      }
      if (related.length === 0 && el.form) {
        for (const b of el.form.querySelectorAll(BTN_SEL)) addButton(b);
      }
      if (related.length === 0) buttonEls.forEach((b, idx) => related.push(idx));
      let type = 'textarea';
      if (el.tagName === 'INPUT') type = String(el.getAttribute('type') || 'text').toLowerCase() || 'text';
      return {
        index: i,
        tag: el.tagName.toLowerCase(),
        type: type,
        id: el.id || '',
        name: el.getAttribute('name') || '',
        title: el.getAttribute('title') || '',
        placeholder: el.getAttribute('placeholder') || '',
        ariaLabel: el.getAttribute('aria-label') || '',
        inputMode: el.getAttribute('inputmode') || '',
        label: labelTextFor(el),
        value: el.value || '',
        visible: isVisible(el),
        relatedButtons: related
      };
    });

    return {
      url: location.href,
      title: document.title || '',
      text: (document.body ? document.body.innerText || '' : '').slice(0, 40000),
      inputs: inputs,
      buttons: buttons,
      els: { inputs: inputEls, buttons: buttonEls }
    };
  }

  function setNativeValue(el, value) {
    const proto = el.tagName === 'TEXTAREA' ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
    const desc = Object.getOwnPropertyDescriptor(proto, 'value');
    if (desc && desc.set) desc.set.call(el, value);
    else el.value = value;
  }

  function fireInput(el, url) {
    let ev;
    try { ev = new InputEvent('input', { bubbles: true, cancelable: false, inputType: 'insertText', data: url }); }
    catch (e) { ev = new Event('input', { bubbles: true }); }
    el.dispatchEvent(ev);
    el.dispatchEvent(new Event('change', { bubbles: true }));
  }

  function fillInput(el, url) {
    setNativeValue(el, url);
    fireInput(el, url);
  }

  function dispatchPaste(el, url) {
    try {
      const dt = new DataTransfer();
      dt.setData('text/plain', url);
      el.dispatchEvent(new ClipboardEvent('paste', { bubbles: true, cancelable: true, clipboardData: dt }));
    } catch (e) {
      try {
        const ev = new Event('paste', { bubbles: true, cancelable: true });
        Object.defineProperty(ev, 'clipboardData', { value: { getData: () => url, types: ['text/plain'] } });
        el.dispatchEvent(ev);
      } catch (e2) { /* ignore */ }
    }
  }

  function pressEnter(inputEl) {
    for (const type of ['keydown', 'keypress', 'keyup']) {
      inputEl.dispatchEvent(new KeyboardEvent(type, {
        key: 'Enter', code: 'Enter', keyCode: 13, which: 13, bubbles: true, cancelable: true
      }));
    }
  }

  function clickSubmit(inputEl, submitEl) {
    if (submitEl) {
      try { submitEl.click(); return; } catch (e) { /* fall through */ }
    }
    if (inputEl.form) {
      try {
        if (typeof inputEl.form.requestSubmit === 'function') { inputEl.form.requestSubmit(); return; }
      } catch (e) { /* fall through */ }
      try { inputEl.form.submit(); return; } catch (e) { /* fall through */ }
    }
    pressEnter(inputEl);
  }

  function isGateStillActive() {
    return XG.detectGate(collectSnapshot()).isGate;
  }

  function clickWithoutNavigation(el) {
    const isAnchor = !!(el && el.tagName && el.tagName.toLowerCase() === 'a' && el.hasAttribute('href'));
    let blocker = null;
    if (isAnchor) {
      blocker = (ev) => { ev.preventDefault(); };
      window.addEventListener('click', blocker, true);
    }
    try {
      try { el.scrollIntoView({ block: 'center' }); } catch (e) { /* ignore */ }
      el.click();
    } catch (e) {
      try {
        el.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, view: window }));
      } catch (e2) { /* ignore */ }
    } finally {
      if (blocker) setTimeout(() => { try { window.removeEventListener('click', blocker, true); } catch (e) { /* ignore */ } }, 0);
    }
  }

  function buildCandidates(snap) {
    const list = [];
    const add = (u) => { if (u && list.indexOf(u) === -1) list.push(u); };
    if (state.sourceUrl) add(state.sourceUrl);
    const derived = XG.deriveCandidateUrls ? XG.deriveCandidateUrls(snap) : [];
    for (const u of derived) add(u);
    return list;
  }

  function resetCandidates(snap) {
    state.candidates = buildCandidates(snap);
    state.candidateIndex = 0;
    state.attempts = 0;
  }

  function markUnlocked() {
    state.done = true;
    stopObserver();
    closePanel();
    showToast('X Gate Bypass: 링크를 자동으로 채워 잠금을 해제했습니다.');
  }

  async function tryLinkAttempt() {
    if (state.attempts >= state.maxAttempts) return false;
    const url = state.candidates[state.candidateIndex];
    if (!url) return false;

    const snap = collectSnapshot();
    const gate = XG.detectGate(snap);
    if (!gate.isGate) return true;
    if (gate.step !== 'link' || !gate.input) return false;

    const inputEl = snap.els.inputs[gate.input.index];
    const submitEl = gate.submit ? snap.els.buttons[gate.submit.index] : null;
    if (!inputEl) return false;

    const beforeUrl = location.href;
    state.attempts += 1;

    try { inputEl.scrollIntoView({ block: 'center' }); } catch (e) { /* ignore */ }
    try { inputEl.focus({ preventScroll: true }); } catch (e) { /* ignore */ }

    fillInput(inputEl, url);
    await sleep(40);

    // Confident submit button -> click it. Ambiguous controls (e.g. only a clipboard "paste" helper next to the
    // input, while the real action is an Enter handler) -> press Enter first, then click.
    const submitScore = gate.submit ? gate.submit.score : 0;
    if (submitEl && submitScore >= 2) {
      clickSubmit(inputEl, submitEl);
    } else {
      pressEnter(inputEl);
      await sleep(130);
      if (!leaving && location.href === beforeUrl && isGateStillActive() && (submitEl || inputEl.form)) {
        clickSubmit(inputEl, submitEl);
      }
    }
    await sleep(160);

    if (!leaving && location.href === beforeUrl && isGateStillActive()) {
      dispatchPaste(inputEl, url);
      if (inputEl.value !== url) fillInput(inputEl, url);
      await sleep(70);
      if (!leaving && location.href === beforeUrl && inputEl.value === url && isGateStillActive()) {
        clickSubmit(inputEl, submitEl);
      }
    }

    await sleep(750);
    const afterGate = XG.detectGate(collectSnapshot());
    return !afterGate.isGate || location.href !== beforeUrl;
  }

  async function tryFollowUnlock(snap, gate) {
    const unlockEl0 = gate.unlock ? snap.els.buttons[gate.unlock.index] : null;
    if (unlockEl0 && !isControlDisabled(unlockEl0)) {
      try { unlockEl0.click(); } catch (e) { /* ignore */ }
      await sleep(550);
      return true;
    }
    if (!gate.follow) return false;

    const followEl = snap.els.buttons[gate.follow.index];
    if (!followEl || isControlDisabled(followEl)) return false;
    const start = Date.now();
    let deadline = start + 3400;
    let extended = false;
    clickWithoutNavigation(followEl);

    while (Date.now() < deadline) {
      await sleep(180);
      if (leaving) return true;
      const s = collectSnapshot();
      const g = XG.detectGate(s);
      if (!g.isGate) return true;
      if (g.step !== 'follow') return true;
      if (g.unlock) {
        const el = s.els.buttons[g.unlock.index];
        if (el && !isControlDisabled(el)) {
          try { el.click(); } catch (e) { return false; }
          await sleep(550);
          return true;
        }
      }
      if (!extended) {
        // "waiting..." progress state of tap-follow-then-wait gates (default 8 s, owners can set up to 30 s).
        const btnBlob = (s.buttons || []).map((b) => `${b.text || ''} ${b.ariaLabel || ''}`).join('\n');
        if (/\bwaiting\b/i.test(`${s.text || ''}\n${btnBlob}`)) {
          extended = true;
          deadline = start + 32000;
        }
      }
    }
    return false;
  }

  // --- generic wizard step walker (register -> UID -> follow -> next...) ------------------------

  function visibleTextSample() {
    return ((document.body && document.body.innerText) || '').slice(0, 3000);
  }

  function findVisibleNonXInput(snap) {
    const inputs = snap.inputs || [];
    for (let i = 0; i < inputs.length; i++) {
      const inp = inputs[i];
      if (!inp.visible) continue;
      const blob = [inp.placeholder, inp.ariaLabel, inp.name, inp.id, inp.title].join(' ');
      if (/x\.com|twitter\.com|status\//i.test(blob)) continue;
      return { desc: inp, el: snap.els.inputs[inp.index] };
    }
    return null;
  }

  function findAdvanceControl(snap) {
    const buttons = snap.buttons || [];
    let best = null;
    let bestScore = -1;
    for (let i = 0; i < buttons.length; i++) {
      const b = buttons[i];
      if (!b.visible) continue;
      const text = [b.text, b.ariaLabel].filter(Boolean).join(' ');
      let s = 0;
      if (/^(?:next|continue|proceed)\b|^(?:다음|계속)/i.test(text)) s = 3;
      else if (/\b(?:unlock|open|check|reveal)\b|열기|풀기|확인/i.test(text)) s = 2;
      if (/\b(?:back|previous|close|cancel|copy|paste|follow)\b|이전|뒤로|닫기|취소|복사|붙여|팔로우/i.test(text)) s = 0;
      if (s <= 0) continue;
      if (s > bestScore) { bestScore = s; best = { desc: b, el: snap.els.buttons[b.index] }; }
    }
    return best;
  }

  /*
   * Advances wizard-style gates that keep adding local-only steps (open a registration page, type any UID,
   * follow, ...). It only performs actions the page itself verifies locally; it never submits anything to a server.
   */
  async function tryWizardStep(snap) {
    const beforeText = visibleTextSample();
    const beforeUrl = location.href;
    const dummyValues = ['123456789', '12345678'];
    let acted = false;

    const inp = findVisibleNonXInput(snap);
    if (inp) {
      const blob = [inp.desc.placeholder, inp.desc.ariaLabel, inp.desc.name, inp.desc.id].join(' ');
      const dummy = /email|e-mail|메일/i.test(blob) || inp.desc.type === 'email'
        ? 'test@example.com'
        : dummyValues[state.wizardDummy % 2];
      state.wizardDummy += 1;
      try { inp.el.scrollIntoView({ block: 'center' }); } catch (e) { /* ignore */ }
      try { inp.el.focus({ preventScroll: true }); } catch (e) { /* ignore */ }
      fillInput(inp.el, dummy);
      await sleep(90);
      const buttons = snap.buttons || [];
      let sub = null;
      let subScore = 0;
      for (const b of buttons) {
        if (!b.visible || b.disabled) continue;
        const text = [b.text, b.ariaLabel].filter(Boolean).join(' ');
        let s = 0;
        if (/\b(?:submit|confirm|verify|save|apply|check)\b|제출|인증|확인/i.test(text)) s = 2;
        else if (/\bcontinue\b|계속/i.test(text)) s = 1;
        if (/\b(?:next|back|previous|cancel|close|open|register|follow)\b|다음|이전|뒤로|취소|닫기|열기|가입|팔로우/i.test(text)) s = 0;
        if (s > subScore) { subScore = s; sub = b; }
      }
      if (sub) {
        try { snap.els.buttons[sub.index].click(); } catch (e) { /* ignore */ }
        await sleep(200);
      }
      acted = true;
    } else {
      const buttons = snap.buttons || [];
      for (const b of buttons) {
        if (!b.visible) continue;
        const text = [b.text, b.ariaLabel].filter(Boolean).join(' ');
        if (!/\b(?:register|sign\s?up|create|verify|join|connect|activate|start|confirm)\b|가입|인증|확인|시작/i.test(text)) continue;
        if (/\b(?:back|next|continue|claim|unlock|follow|copy|paste)\b|다음|이전|뒤로|팔로우|복사|붙여/i.test(text)) continue;
        const el = snap.els.buttons[b.index];
        if (!el || isControlDisabled(el)) continue;
        clickWithoutNavigation(el);
        await sleep(220);
        acted = true;
        break;
      }
    }

    if (leaving || location.href !== beforeUrl) return true;

    const s2 = collectSnapshot();
    const adv = findAdvanceControl(s2);
    if (adv && adv.el) {
      if (acted) {
        // Even a visually "dim" Next button may work now that the local condition is satisfied.
        try { adv.el.click(); } catch (e) { /* ignore */ }
        await sleep(450);
        return true;
      }
      // No local action on this step: the advance control itself may be the final unlock (e.g. "Main link" step).
      const beforeAdvText = visibleTextSample();
      clickWithoutNavigation(adv.el);
      await sleep(600);
      if (leaving || location.href !== beforeUrl) return true;
      if (!XG.detectGate(collectSnapshot()).isGate) return true;
      return visibleTextSample() !== beforeAdvText;
    }

    const afterText = visibleTextSample();
    return acted && afterText !== beforeText;
  }

  async function scan() {
    if (!state.started || !state.enabled || state.done || state.scanning || state.paused) return;
    state.scanning = true;
    try {
      let snap = collectSnapshot();
      let gate = XG.detectGate(snap);
      state.lastGate = gate.isGate;
      if (!gate.isGate) return;

      if (state.candidates.length === 0) {
        if (!state.sourceUrl) {
          const remembered = loadRememberedSource();
          if (remembered) state.sourceUrl = remembered;
        }
        resetCandidates(snap);
      }

      let guard = 0;
      while (!state.done && !state.paused && guard < 16) {
        guard += 1;
        snap = collectSnapshot();
        gate = XG.detectGate(snap);
        state.lastGate = gate.isGate;
        if (!gate.isGate) { markUnlocked(); return; }

        if (gate.step === 'wizard') {
          const moved = await tryWizardStep(snap);
          if (moved) { state.wizardTries = 0; await sleep(250); continue; }
          state.wizardTries += 1;
          if (state.wizardTries >= 3) break;
          await sleep(300);
          continue;
        }

        if (gate.step === 'follow') {
          state.followTries += 1;
          const ok = await tryFollowUnlock(snap, gate);
          if (ok) { await sleep(400); continue; }
          if (state.followTries >= 2) break;
          await sleep(300);
          continue;
        }

        if (state.candidateIndex >= state.candidates.length) break;
        const ok = await tryLinkAttempt();
        if (ok) { markUnlocked(); return; }
        if (state.done || state.paused) return;
        if (state.attempts >= state.maxAttempts) {
          state.candidateIndex += 1;
          state.attempts = 0;
          if (state.candidateIndex < state.candidates.length) await sleep(250);
        } else {
          await sleep(320);
        }
      }
      if (!state.done && !state.paused) openPanel(state.sourceUrl ? 'failed' : 'no-source');
    } finally {
      state.scanning = false;
    }
  }

  function scheduleScan(delay) {
    if (!state.started || state.done || state.paused || !state.enabled) return;
    clearTimeout(state.scanTimer);
    state.scanTimer = setTimeout(() => { scan().catch(() => {}); }, delay == null ? 400 : delay);
  }

  function startObserver() {
    if (state.observer || !document.documentElement) return;
    state.observer = new MutationObserver(() => { scheduleScan(450); });
    state.observer.observe(document.documentElement, { childList: true, subtree: true });
  }

  function stopObserver() {
    if (state.observer) {
      try { state.observer.disconnect(); } catch (e) { /* ignore */ }
      state.observer = null;
    }
  }

  // --- toast ---------------------------------------------------------------

  function showToast(message) {
    let el = document.getElementById(TOAST_ID);
    if (!el) {
      el = document.createElement('div');
      el.id = TOAST_ID;
      el.setAttribute('role', 'status');
      el.style.cssText = 'all: initial; position: fixed; left: 12px; bottom: 12px; z-index: 2147483647; max-width: min(340px, calc(100vw - 24px)); box-sizing: border-box; padding: 10px 14px; border-radius: 10px; background: #111827; color: #f9fafb; font: 500 13px/1.45 ui-sans-serif, system-ui, -apple-system, "Segoe UI", Roboto, sans-serif; box-shadow: 0 10px 30px rgba(0,0,0,.28); opacity: 0; transition: opacity .2s ease; pointer-events: none;';
      (document.body || document.documentElement).appendChild(el);
    }
    el.textContent = message;
    el.style.display = 'block';
    requestAnimationFrame(() => { el.style.opacity = '1'; });
    clearTimeout(state.toastTimer);
    state.toastTimer = setTimeout(() => {
      el.style.opacity = '0';
      setTimeout(() => { if (el.style.opacity === '0') el.style.display = 'none'; }, 300);
    }, 3500);
  }

  // --- manual panel (shadow DOM) -------------------------------------------

  function ensurePanel() {
    if (state.panel) return state.panel;
    const host = document.createElement('div');
    host.id = HOST_ID;
    host.style.cssText = 'all: initial; position: fixed; left: 12px; bottom: 12px; z-index: 2147483647; display: none; max-width: calc(100vw - 24px);';
    const root = host.attachShadow({ mode: 'open' });

    const style = document.createElement('style');
    style.textContent = [
      '.card{width:310px;max-width:calc(100vw - 24px);box-sizing:border-box;background:#fff;color:#111827;border:1px solid #d1d5db;border-radius:12px;padding:14px;box-shadow:0 12px 34px rgba(0,0,0,.22);font:13px/1.45 ui-sans-serif,system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;text-align:left}',
      '.head{display:flex;align-items:center;justify-content:space-between;margin-bottom:6px}',
      '.head strong{font-size:13.5px;font-weight:700}',
      '.x{all:unset;cursor:pointer;font-size:18px;line-height:1;padding:2px 6px;color:#6b7280;border-radius:6px}',
      '.x:hover{background:#f3f4f6}',
      '.status{margin:0 0 8px;color:#374151;overflow-wrap:anywhere}',
      'input{width:100%;box-sizing:border-box;padding:9px 10px;border:1px solid #9ca3af;border-radius:8px;font:inherit;color:#111827;background:#fff}',
      'input:focus{outline:2px solid #2563eb;outline-offset:1px}',
      '.error{margin:6px 0 0;color:#b91c1c;font-size:12px}',
      '.error:empty{display:none}',
      '.actions{display:flex;gap:8px;margin-top:10px}',
      '.actions button{flex:1;border-radius:8px;padding:9px 10px;font:600 13px/1.2 ui-sans-serif,system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;cursor:pointer}',
      '.primary{background:#2563eb;color:#fff;border:1px solid #2563eb}',
      '.primary:hover{background:#1d4ed8}',
      '.ghost{background:#fff;color:#374151;border:1px solid #d1d5db}',
      '.ghost:hover{background:#f9fafb}'
    ].join('\n');
    root.appendChild(style);

    const card = document.createElement('div');
    card.className = 'card';

    const head = document.createElement('div');
    head.className = 'head';
    const title = document.createElement('strong');
    title.textContent = 'X Gate Bypass';
    const closeBtn = document.createElement('button');
    closeBtn.type = 'button';
    closeBtn.className = 'x';
    closeBtn.setAttribute('aria-label', '닫기');
    closeBtn.textContent = '×';
    head.appendChild(title);
    head.appendChild(closeBtn);

    const status = document.createElement('p');
    status.className = 'status';

    const input = document.createElement('input');
    input.type = 'url';
    input.placeholder = 'https://x.com/user/status/123';
    input.autocomplete = 'off';
    input.spellcheck = false;
    input.setAttribute('aria-label', 'X 게시물 링크');

    const error = document.createElement('p');
    error.className = 'error';
    error.setAttribute('role', 'alert');

    const actions = document.createElement('div');
    actions.className = 'actions';
    const retryBtn = document.createElement('button');
    retryBtn.type = 'button';
    retryBtn.className = 'primary';
    retryBtn.textContent = '다시 시도';
    const dismissBtn = document.createElement('button');
    dismissBtn.type = 'button';
    dismissBtn.className = 'ghost';
    dismissBtn.textContent = '닫기';
    actions.appendChild(retryBtn);
    actions.appendChild(dismissBtn);

    card.appendChild(head);
    card.appendChild(status);
    card.appendChild(input);
    card.appendChild(error);
    card.appendChild(actions);
    root.appendChild(card);
    (document.body || document.documentElement).appendChild(host);

    closeBtn.addEventListener('click', () => { closePanel(); state.paused = true; });
    dismissBtn.addEventListener('click', () => { closePanel(); state.paused = true; });
    retryBtn.addEventListener('click', () => { manualRetry().catch(() => {}); });
    input.addEventListener('keydown', (ev) => {
      if (ev.key === 'Enter') { ev.preventDefault(); manualRetry().catch(() => {}); }
    });
    input.addEventListener('input', () => { error.textContent = ''; });

    state.panel = { host, root, status, input, error, retryBtn };
    return state.panel;
  }

  function openPanel(mode) {
    const p = ensurePanel();
    state.panelOpen = true;
    state.panelMode = mode;
    state.paused = true;
    stopObserver();
    p.host.style.display = 'block';
    if (mode === 'no-source') {
      p.status.textContent = '자동으로 만든 링크가 통하지 않았습니다. 원본 X 게시물 링크를 붙여넣어 주세요.';
    } else {
      p.status.textContent = '링크를 자동으로 넣었지만 페이지가 열렸는지 확인하지 못했습니다. 다른 링크를 붙여넣고 다시 시도해 보세요.';
    }
    const prefill = state.sourceUrl || state.candidates[0] || '';
    if (!p.input.value && prefill) p.input.value = prefill;
    try { p.input.focus({ preventScroll: true }); } catch (e) { /* ignore */ }
  }

  function closePanel() {
    state.panelOpen = false;
    if (state.panel) state.panel.host.style.display = 'none';
  }

  async function manualRetry() {
    const p = state.panel;
    if (!p) return;
    const parsed = XG.parseXPostUrl(p.input.value.trim());
    if (!parsed.ok) {
      p.error.textContent = 'x.com/<계정>/status/<숫자> 형식의 X 게시물 링크가 아닙니다.';
      return;
    }
    p.error.textContent = '';
    state.sourceUrl = parsed.url;
    rememberClick(parsed.url, location.href);
    state.paused = false;
    state.done = false;
    state.candidates = [];
    state.candidateIndex = 0;
    state.attempts = 0;
    state.followTries = 0;
    state.wizardTries = 0;
    state.wizardDummy = 0;
    closePanel();
    startObserver();
    await scan();
  }

  // --- settings panel (menu command) ---------------------------------------

  function ensureSettings() {
    if (state.settings) return state.settings;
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
      'p{margin:4px 0;color:#4b5563}',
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
    rememberedP.appendChild(rememberedClear);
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
      if (!state.rules.length) {
        const empty = document.createElement('p');
        empty.textContent = '등록된 규칙이 없습니다.';
        ruleList.appendChild(empty);
        return;
      }
      state.rules.forEach((rule, idx) => {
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
          state.rules.splice(idx, 1);
          gmSet(STORE_RULES, state.rules);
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
      state.enabled = enabledBox.checked;
      gmSet(STORE_ENABLED, state.enabled);
      if (!state.enabled) {
        stopObserver();
        closePanel();
      } else {
        state.done = false;
        state.paused = false;
        state.candidates = [];
        state.candidateIndex = 0;
        state.attempts = 0;
        state.followTries = 0;
        state.wizardTries = 0;
        state.wizardDummy = 0;
        if (!state.started) start();
        else { startObserver(); scheduleScan(0); }
      }
    });

    rememberedClear.addEventListener('click', () => {
      gmSet(STORE_CLICK, null);
      state.sourceUrl = null;
      renderRemembered();
      showToast('X Gate Bypass: 기억된 게시물을 지웠습니다.');
    });

    addBtn.addEventListener('click', () => {
      rulesError.textContent = '';
      const rule = XG.normalizeRule({ domain: domainInput.value, target: targetInput.value, enabled: true });
      if (!rule) {
        rulesError.textContent = '도메인(예: whatshouldipost.net)과 http(s) 주소를 올바르게 입력해 주세요.';
        return;
      }
      const existing = state.rules.findIndex((r) => r.domain === rule.domain && r.target === rule.target);
      if (existing >= 0) state.rules[existing] = rule;
      else state.rules.push(rule);
      gmSet(STORE_RULES, state.rules);
      domainInput.value = '';
      targetInput.value = '';
      renderRules();
      const match = XG.findRuleForUrl(state.rules, location.href);
      if (match) location.replace(match.target);
    });

    closeBtn.addEventListener('click', () => { host.style.display = 'none'; });

    state.settings = {
      host, enabledBox, rememberedP, rememberedClear, domainInput, targetInput, addBtn,
      rulesError, renderRules, renderRemembered
    };
    return state.settings;
  }

  function openSettings() {
    const s = ensureSettings();
    s.enabledBox.checked = state.enabled;
    s.rulesError.textContent = '';
    s.host.style.display = 'block';
    s.renderRules();
    s.renderRemembered();
    return s;
  }

  function toggleEnabled() {
    state.enabled = !state.enabled;
    gmSet(STORE_ENABLED, state.enabled);
    if (!state.enabled) {
      stopObserver();
      closePanel();
    } else {
      state.done = false;
      state.paused = false;
      state.candidates = [];
      state.candidateIndex = 0;
      state.attempts = 0;
      state.followTries = 0;
      state.wizardTries = 0;
      state.wizardDummy = 0;
      if (!state.started) start();
      else { startObserver(); scheduleScan(0); }
    }
    showToast('X Gate Bypass: ' + (state.enabled ? '자동 우회 켜짐' : '자동 우회 꺼짐'));
  }

  // --- lifecycle -----------------------------------------------------------

  function onReturn() {
    if (!state.started || state.done || state.paused || !state.enabled) return;
    scheduleScan(150);
  }

  function start() {
    if (state.started) return;
    const rule = XG.findRuleForUrl(state.rules, location.href);
    if (rule) {
      location.replace(rule.target);
      return;
    }
    state.started = true;
    if (!state.sourceUrl) {
      const remembered = loadRememberedSource();
      if (remembered) state.sourceUrl = remembered;
    }
    scheduleScan(0);
    startObserver();
  }

  function init() {
    state.enabled = loadEnabled();
    state.rules = loadRules();

    try {
      if (typeof GM_registerMenuCommand === 'function') {
        GM_registerMenuCommand('X Gate Bypass 설정', () => { openSettings(); });
        GM_registerMenuCommand('자동 우회 켜기/끄기', () => { toggleEnabled(); });
      }
    } catch (e) { /* ignore */ }

    document.addEventListener('visibilitychange', () => { if (!document.hidden) onReturn(); });
    window.addEventListener('focus', onReturn);
    window.addEventListener('pageshow', onReturn);

    if (state.enabled) start();
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init, { once: true });
  else init();
})();
