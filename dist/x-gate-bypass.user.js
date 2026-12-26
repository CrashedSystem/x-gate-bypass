// ==UserScript==
// @name         X Gate Bypass
// @namespace    x-gate-bypass
// @version      1.3.0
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

/* ===== src/core/rules.js ===== */
/*
 * X Gate Bypass - shared helpers (no DOM, no chrome.* API).
 * Loaded as a classic script in content scripts / service worker and via require() in Node tests.
 */
(function (root, factory) {
  var api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.XGate = Object.assign(root.XGate || {}, api);
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  var X_HOST_RE = /^(?:(?:www|mobile|m)\.)?(?:x|twitter)\.com$/i;
  var HANDLE_RE = /^[A-Za-z0-9_]{1,30}$/;
  var TRACKING_PARAM_RE = /^(?:s|t|a|ref_src|ref_url|refsrc|cn|twclid|utm_.*)$/i;

  function isXHost(hostname) {
    return X_HOST_RE.test(String(hostname || '').toLowerCase());
  }

  function isXUrl(url) {
    try { return isXHost(new URL(url).hostname); } catch (e) { return false; }
  }

  /*
   * Mirrors the client-side checks copy-link gates usually apply to a pasted X post link.
   * Returns { ok, url, handle, id, reason }.
   */
  function parseXPostUrl(raw) {
    var v = String(raw == null ? '' : raw).trim().replace(/^[<"'(\s]+|[>"'.,)\s]+$/g, '');
    if (!v) return { ok: false, reason: 'empty' };
    if (!/^https?:\/\//i.test(v)) v = 'https://' + v;
    var u;
    try { u = new URL(v); } catch (e) { return { ok: false, reason: 'invalid-url' }; }
    if (!/^https?:$/.test(u.protocol)) return { ok: false, reason: 'invalid-url' };
    if (u.username || u.password || u.port) return { ok: false, reason: 'invalid-url' };
    if (!isXHost(u.hostname)) return { ok: false, reason: 'not-x-host' };

    var parts = u.pathname.split('/').filter(Boolean);
    if (parts.length < 3 || parts[1].toLowerCase() !== 'status' || !/^\d+$/.test(parts[2] || '')) {
      return { ok: false, reason: 'not-status-url' };
    }
    var handle = parts[0];
    if (handle.toLowerCase() === 'i') return { ok: false, reason: 'no-handle' };
    if (!HANDLE_RE.test(handle)) return { ok: false, reason: 'bad-handle' };

    return {
      ok: true,
      handle: handle,
      id: parts[2],
      url: 'https://x.com/' + handle + '/status/' + parts[2]
    };
  }

  function canonicalPostUrl(raw) {
    var r = parseXPostUrl(raw);
    return r.ok ? r.url : null;
  }

  function normalizeRule(rule) {
    if (!rule || typeof rule !== 'object') return null;
    var domain = String(rule.domain || '').trim().toLowerCase();
    domain = domain.replace(/^[a-z]+:\/\//, '').replace(/^www\./, '').split(/[/?#]/)[0];
    if (!domain || !/^[a-z0-9.-]+$/.test(domain) || domain.indexOf('.') === -1) return null;
    var target = String(rule.target || '').trim();
    if (!/^https?:\/\//i.test(target)) return null;
    try { target = new URL(target).href; } catch (e) { return null; }
    return { domain: domain, target: target, enabled: rule.enabled !== false };
  }

  function normalizeRules(rules) {
    if (!Array.isArray(rules)) return [];
    var out = [];
    for (var i = 0; i < rules.length; i++) {
      var n = normalizeRule(rules[i]);
      if (n) out.push(n);
    }
    return out;
  }

  function hostMatchesDomain(hostname, domain) {
    var h = String(hostname || '').toLowerCase();
    var d = String(domain || '').toLowerCase();
    return h === d || h.slice(-(d.length + 1)) === '.' + d;
  }

  // Comparable form of a URL: no hash, no trailing slash, X tracking params removed.
  function comparableUrl(raw) {
    var u;
    try { u = new URL(raw); } catch (e) { return null; }
    u.hash = '';
    if (isXHost(u.hostname)) {
      Array.from(u.searchParams.keys()).forEach(function (k) {
        if (TRACKING_PARAM_RE.test(k)) u.searchParams.delete(k);
      });
    }
    if (u.pathname.length > 1) u.pathname = u.pathname.replace(/\/+$/, '');
    return u.href;
  }

  function findRuleForUrl(rules, url) {
    var host;
    try { host = new URL(url).hostname; } catch (e) { return null; }
    var cur = comparableUrl(url);
    var list = normalizeRules(rules);
    for (var i = 0; i < list.length; i++) {
      var r = list[i];
      if (!r.enabled) continue;
      if (!hostMatchesDomain(host, r.domain)) continue;
      if (cur && comparableUrl(r.target) === cur) continue; // never redirect a page to itself
      return r;
    }
    return null;
  }

  // Loose comparison used to relate a recorded click destination to the tab's final URL (t.co redirects aside).
  function sameDestination(a, b) {
    var ua, ub;
    try { ua = new URL(a); ub = new URL(b); } catch (e) { return false; }
    var ha = ua.hostname.replace(/^www\./, '').toLowerCase();
    var hb = ub.hostname.replace(/^www\./, '').toLowerCase();
    if (ha !== hb) return false;
    var pa = ua.pathname.replace(/\/+$/, '') || '/';
    var pb = ub.pathname.replace(/\/+$/, '') || '/';
    return pa === pb;
  }

  return {
    isXHost: isXHost,
    isXUrl: isXUrl,
    parseXPostUrl: parseXPostUrl,
    canonicalPostUrl: canonicalPostUrl,
    normalizeRule: normalizeRule,
    normalizeRules: normalizeRules,
    hostMatchesDomain: hostMatchesDomain,
    findRuleForUrl: findRuleForUrl,
    sameDestination: sameDestination
  };
});

/* ===== src/core/detector.js ===== */
/*
 * X Gate Bypass - pure copy-link gate detector.
 * Takes a plain snapshot of the page (built by the content script or by tests) and decides
 * whether the page looks like an "paste the X post link to unlock" gate.
 */
(function (root, factory) {
  var api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.XGate = Object.assign(root.XGate || {}, api);
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  // Phrases that almost only appear on copy-link gates.
  var STRONG_TEXT_RES = [
    /\bpaste\b[^.!?\n]{0,40}\b(?:post|tweet|status)\s*(?:link|url)\b/i,
    /\b(?:post|tweet)\s*(?:link|url)\b[^.!?\n]{0,40}\b(?:paste|copy|drop|enter|submit)\b/i,
    /\b(?:copy|paste)\b[^.!?\n]{0,30}\b(?:post|tweet)?\s*link\b[^.!?\n]{0,40}\b(?:x|twitter|post|tweet)\b/i,
    /\blink\s+(?:to|of|from)\s+(?:the\s+|a\s+|this\s+|that\s+|your\s+)?(?:x|twitter)\s+(?:post|tweet)\b/i,
    /\b(?:x|twitter)\s+(?:post|tweet)\s+(?:that\s+)?(?:brought|led|sent|got)\s+you\b/i,
    /(?:게시물|트윗|글)\s*(?:의\s*)?링크[^.\n]{0,30}(?:붙여|복사|입력)/,
    /(?:붙여\s*넣|복사)[^.\n]{0,30}(?:게시물|트윗|글)\s*링크/,
    /(?:게시물|트윗|글)\s*링크를?\s*(?:아래|여기)/
  ];

  var PASTE_RE = /\b(?:paste|copy|drop|enter|submit|put)\b|붙여\s*넣|복사|입력/i;
  var POST_LINK_RE = /\b(?:x|twitter)\s+(?:post|tweet)\b|\b(?:post|tweet|status)\s+(?:link|url)\b|\b(?:link|url)\s+(?:to|of|from)\s+(?:the\s+|a\s+|this\s+|your\s+)?(?:x|twitter)?\s*(?:post|tweet)\b|(?:게시물|트윗|글|포스트)\s*링크/i;
  var X_DOMAIN_RE = /(?:x\.com|twitter\.com)/i;
  var UNLOCK_WORD_RE = /\bunlock\b|\bopen the (?:page|link)\b/i;

  // Input field hints
  var X_SPECIFIC_INPUT_RE = /(?:x\.com|twitter\.com|\bx\s*(?:or|또는|\/)\s*twitter(?:\s*link)?\b|\bx\s+(?:post|tweet)\s*(?:link|url)\b|(?:post|tweet)[ _-]?(?:link|url)\b|status\/)/i;
  var GENERIC_INPUT_RE = /\b(?:link|url|paste)\b|붙여\s*넣|링크/i;
  var NEGATIVE_INPUT_RE = /\b(?:search|email|e-mail|newsletter|subscribe|comment|reply|password|username|phone|otp|code|login|signin)\b|검색|이메일|댓글|답장|비밀번호|이름|전화/i;

  // Submit button hints
  var POSITIVE_BUTTON_RE = /\b(?:unlock|paste|open|continue|verify|submit|reveal|get|next|go|check)\b|열기|풀기|인증|확인|다음|계속/i;
  var STRONG_BUTTON_RE = /\b(?:unlock|continue|next|verify|submit|reveal)\b|열기|풀기|인증|다음/i;
  var ADVANCE_BUTTON_RE = /^\s*(?:next|continue|proceed)\b|^\s*(?:다음|계속)/i;
  var NEGATIVE_BUTTON_RE = /\b(?:follow|log\s?in|sign\s?in|sign\s?up|register|share|repost|like|tweet|post|cancel|close|copy)\b|팔로우|로그인|가입|공유|복사/i;

  function scoreText(snapshot) {
    var blob = String(snapshot.title || '') + '\n' + String(snapshot.text || '');
    if (blob.length > 30000) blob = blob.slice(0, 30000);
    var score = 0;
    var reasons = [];
    for (var i = 0; i < STRONG_TEXT_RES.length; i++) {
      if (STRONG_TEXT_RES[i].test(blob)) { score += 3; reasons.push('strong-text'); break; }
    }
    var paste = PASTE_RE.test(blob);
    var postLink = POST_LINK_RE.test(blob);
    if (paste && postLink) { score += 2; reasons.push('paste+post-link'); }
    if (X_DOMAIN_RE.test(blob)) { score += 1; reasons.push('mentions-x-domain'); }
    if (UNLOCK_WORD_RE.test(blob)) { score += 1; reasons.push('unlock-word'); }
    return { score: score, reasons: reasons };
  }

  function scoreInputs(snapshot) {
    var inputs = Array.isArray(snapshot.inputs) ? snapshot.inputs : [];
    var out = [];
    for (var i = 0; i < inputs.length; i++) {
      var inp = inputs[i] || {};
      var base = [inp.placeholder, inp.ariaLabel, inp.name, inp.id, inp.title, inp.inputMode].filter(Boolean).join(' | ');
      var label = inp.label || '';
      var xSpecific = X_SPECIFIC_INPUT_RE.test(base) || X_SPECIFIC_INPUT_RE.test(label);
      var generic = GENERIC_INPUT_RE.test(base) || GENERIC_INPUT_RE.test(label);
      if (!xSpecific && !generic) continue;
      if (NEGATIVE_INPUT_RE.test(base + ' | ' + label) && !xSpecific) continue;

      var score = xSpecific ? 4 : 2;
      var reason = xSpecific ? 'x-post-hint' : 'link-hint';
      if (String(inp.type || '').toLowerCase() === 'url') score += 1;
      if (String(inp.inputMode || '').toLowerCase() === 'url') score += 1;
      if (inp.label && (X_SPECIFIC_INPUT_RE.test(inp.label) || GENERIC_INPUT_RE.test(inp.label))) score += 1;
      out.push({
        index: inp.index != null ? inp.index : i,
        score: score,
        xSpecific: xSpecific,
        visible: inp.visible !== false,
        type: inp.type || 'text',
        reason: reason
      });
    }
    out.sort(function (a, b) {
      if (b.score !== a.score) return b.score - a.score;
      if (a.visible !== b.visible) return a.visible ? -1 : 1;
      return a.index - b.index;
    });
    return out;
  }

  function scoreButtons(snapshot, input) {
    var buttons = Array.isArray(snapshot.buttons) ? snapshot.buttons : [];
    var related = input && Array.isArray(input.relatedButtons) && input.relatedButtons.length ? input.relatedButtons : null;
    var pool = [];
    var poolIdx = {};
    function addToPool(b, idx) {
      if (poolIdx[idx]) return;
      poolIdx[idx] = 1;
      pool.push(b);
    }
    for (var i = 0; i < buttons.length; i++) {
      var b = buttons[i] || {};
      var idx = b.index != null ? b.index : i;
      if (related && related.indexOf(idx) === -1) {
        // Wizard-style gates put the real "Next" control outside the input's form/container.
        var t = [b.text, b.ariaLabel].filter(Boolean).join(' ');
        if (b.visible === false || !ADVANCE_BUTTON_RE.test(t)) continue;
      }
      addToPool(b, idx);
    }
    var best = null;
    for (var j = 0; j < pool.length; j++) {
      var btn = pool[j];
      var text = [btn.text, btn.ariaLabel, btn.id, btn.name].filter(Boolean).join(' ');
      var score = 0;
      if (POSITIVE_BUTTON_RE.test(text)) score += 1;
      if (STRONG_BUTTON_RE.test(text)) score += 2;
      if (String(btn.type || '').toLowerCase() === 'submit') score += 1;
      if (NEGATIVE_BUTTON_RE.test(text)) score -= 3;
      if (btn.disabled) score -= 2;
      if (score <= 0) continue;
      var cand = {
        index: btn.index != null ? btn.index : j,
        score: score,
        text: btn.text || '',
        visible: btn.visible !== false,
        disabled: !!btn.disabled
      };
      if (!best || cand.score > best.score || (cand.score === best.score && cand.visible && !best.visible)) best = cand;
    }
    return best;
  }

  // Handles that are X system routes, not real accounts.
  var RESERVED_HANDLES = {
    i: 1, intent: 1, share: 1, home: 1, explore: 1, search: 1, login: 1, logout: 1, signup: 1,
    settings: 1, messages: 1, notifications: 1, compose: 1, hashtag: 1, x: 1, twitter: 1,
    www: 1, mobile: 1, m: 1, status: 1, account: 1, privacy: 1, tos: 1, help: 1, about: 1
  };

  // Real X status IDs are 19-digit numbers; some gates require 5+ digits, so never use "1".
  var PLACEHOLDER_STATUS_ID = '1000000000000000000';

  /*
   * Derives X post-link candidates straight from the gate page itself.
   * Static gates check the pasted link on the client, so the "right answer" is visible somewhere on the page:
   * the mentioned @handle (text, hidden input placeholder, button aria-label), or any X link at all.
   * The plain x.com/i/status/<id> link comes last as a generic fallback for gates that accept any X URL.
   */
  function deriveCandidateUrls(snapshot) {
    snapshot = snapshot || {};
    var parts = [snapshot.title || '', snapshot.text || ''];
    var inputs = Array.isArray(snapshot.inputs) ? snapshot.inputs : [];
    for (var i = 0; i < inputs.length; i++) {
      parts.push(inputs[i].placeholder || '', inputs[i].ariaLabel || '', inputs[i].label || '');
    }
    var buttons = Array.isArray(snapshot.buttons) ? snapshot.buttons : [];
    for (var b = 0; b < buttons.length && b < 60; b++) {
      parts.push(buttons[b].text || '', buttons[b].ariaLabel || '', buttons[b].href || '');
    }
    var blob = parts.join('\n');
    var handles = [];
    function add(h) {
      if (!h) return;
      if (RESERVED_HANDLES[h.toLowerCase()]) return;
      if (handles.indexOf(h) === -1 && handles.length < 4) handles.push(h);
    }
    var m;
    var atRe = /(?:^|[^A-Za-z0-9_])@([A-Za-z0-9_]{1,30})\b/g;
    while ((m = atRe.exec(blob))) add(m[1]);
    var urlRe = /(?:x|twitter)\.com\/([A-Za-z0-9_]{1,30})(?=[\/?#\s"'<>)]|$)/g;
    while ((m = urlRe.exec(blob))) add(m[1]);

    var out = [];
    for (var j = 0; j < handles.length; j++) out.push('https://x.com/' + handles[j] + '/status/' + PLACEHOLDER_STATUS_ID);
    out.push('https://x.com/i/status/' + PLACEHOLDER_STATUS_ID);
    return out;
  }

  var UNLOCKED_CUE_RE = /\bunlocked\b|\bure in\b|잠금\s*해제|잠금이\s*풀/i;
  var FOLLOW_TEXT_RE = /\bfollow\b|팔로우/i;
  var FOLLOW_INTENT_RE = /intent\/follow|[?&]screen_name=|[?&]follow=1/i;
  var UNLOCK_STRONG_RE = /\b(?:unlock|i followed|followed)\b|풀기|인증/i;
  var UNLOCK_WEAK_RE = /\b(?:continue|next|reveal|open|check)\b|열기|다음|계속/i;
  // Weak advance controls ("next: paste a post link", "continue") are fine even if they mention "post";
  // only navigation/account/copy controls are rejected.
  var WEAK_UNLOCK_NEGATIVE_RE = /\b(?:back|previous|cancel|close|copy|share|login|sign\s?in|sign\s?up|register|follow|repost|like)\b|이전|뒤로|취소|닫기|복사|팔로우/i;
  // Timer / continue wording used by "tap follow, wait N seconds, then hit continue" gates.
  var TIMER_CUE_RE = /\bwaiting\b|\bhit continue\b|\bure good\b|\bfollow to unlock\b|\bcontinue\b/i;
  // Any cue that the page is a multi-step gate even while its X-post input sits in a hidden step.
  var STEP_CUE_RE = /\b(?:waiting|continue|hit continue|ure good|check(?:\s+link)?|paste|copy|follow to unlock|unlock)\b|계속|다음|붙여\s*넣|확인/i;
  // Step counters used by multi-step wizard gates (e.g. "2 / 5", "1 of 5 steps done", "Step 2 of 3").
  var WIZARD_CUE_RE = /\b\d+\s*\/\s*\d+\b|\b\d+\s+of\s+\d+\b|\bstep\s+\d+\s+of\s+\d+\b|\b\d+\s*단계\b/i;

  /*
   * Follow / continue steps of engagement-bait gates:
   *  - "follow @someone on X, come back, then unlock" (static pages cannot verify the follow)
   *  - "tap follow, wait N seconds, then hit continue" (omimi-style drop pages)
   *  - the already-waiting / already-followed state where only a "continue" / "check link" control is enabled
   */
  function findFollowStep(snapshot, hasHiddenXInput) {
    var buttons = Array.isArray(snapshot.buttons) ? snapshot.buttons : [];
    var follow = null;
    var followScore = -Infinity;
    var unlock = null;
    var unlockScore = -Infinity;
    for (var i = 0; i < buttons.length; i++) {
      var b = buttons[i] || {};
      if (b.visible === false) continue;
      var text = [b.text, b.ariaLabel].filter(Boolean).join(' ');
      var href = String(b.href || '');
      // "next: follow @someone" is an advance button for the next step, not a follow control itself.
      var isAdvanceLabel = /^\s*(?:next|continue|proceed)\b|^\s*(?:다음|계속)/i.test(text);
      var isFollow = !isAdvanceLabel && FOLLOW_TEXT_RE.test(text) && (/@/.test(text) || /\bon\s+(?:x|twitter)\b/i.test(text) || FOLLOW_INTENT_RE.test(href) || /x\.com|twitter\.com/i.test(href));
      if (isFollow) {
        // Prefer a real anchor pointing at the follow intent over a JS button that calls window.open().
        var fscore = 0;
        if (FOLLOW_INTENT_RE.test(href)) fscore += 2;
        if (String(b.tag || '') === 'a') fscore += 1;
        if (fscore > followScore) { followScore = fscore; follow = b; }
        continue;
      }
      // Prefer an explicit "unlock" control over leftover "continue/next" buttons from finished steps.
      var score = 0;
      if (UNLOCK_STRONG_RE.test(text)) score += 4;
      else if (UNLOCK_WEAK_RE.test(text) && (isAdvanceLabel || !WEAK_UNLOCK_NEGATIVE_RE.test(text))) score += 1;
      if (score <= 0) continue;
      if (b.disabled) score -= 2;
      if (score > unlockScore) { unlockScore = score; unlock = b; }
    }
    if (unlock && unlockScore <= 0) unlock = null;
    if (!follow && !unlock) return null;

    var body = String(snapshot.text || '');
    var timerCue = TIMER_CUE_RE.test(body);
    var followBlob = follow ? [follow.text, follow.ariaLabel, follow.href].filter(Boolean).join(' ') : '';
    var strongFollow = !!follow && (/@/.test(followBlob) || FOLLOW_INTENT_RE.test(followBlob) || /(?:x|twitter)\.com/i.test(followBlob));

    if (follow) {
      if (!unlock) {
        // Follow-only step: allowed when a timer/continue wording exists, or this is a multi-step gate
        // with its X-post input sitting in a hidden step and a strong follow control.
        if (!timerCue && !(hasHiddenXInput && (strongFollow || UNLOCK_WORD_RE.test(body) || STEP_CUE_RE.test(body)))) return null;
      } else if (!hasHiddenXInput && !(strongFollow && UNLOCK_WORD_RE.test(body))) {
        // Without a hidden X-post input, require a follow control naming an account and gate wording.
        return null;
      }
    } else {
      // No follow control left: only the waiting / follow-finished "continue" state of a timer gate.
      if (!timerCue) return null;
      if (!FOLLOW_TEXT_RE.test(body) && !STEP_CUE_RE.test(body)) return null;
    }

    return {
      follow: follow ? {
        index: follow.index != null ? follow.index : buttons.indexOf(follow),
        text: follow.text || '',
        disabled: !!follow.disabled
      } : null,
      unlock: unlock ? {
        index: unlock.index != null ? unlock.index : buttons.indexOf(unlock),
        text: unlock.text || '',
        disabled: !!unlock.disabled
      } : null
    };
  }

  // Wizard navigation has both an advance control (Next/Continue) and a Back control visible at the same time.
  function hasWizardButtons(snapshot) {
    var buttons = Array.isArray(snapshot.buttons) ? snapshot.buttons : [];
    var adv = false;
    var back = false;
    for (var i = 0; i < buttons.length; i++) {
      var b = buttons[i] || {};
      if (b.visible === false) continue;
      var text = [b.text, b.ariaLabel].filter(Boolean).join(' ');
      if (/^(?:next|continue|proceed)\b|^(?:다음|계속)/i.test(text)) adv = true;
      else if (/\b(?:back|previous)\b|이전|뒤로/i.test(text)) back = true;
    }
    return adv && back;
  }

  function detectGate(snapshot) {
    snapshot = snapshot || {};
    var body = String(snapshot.text || '');
    var text = scoreText(snapshot);
    var inputs = scoreInputs(snapshot);
    var bestInput = inputs[0] || null;
    var unlockedCue = UNLOCKED_CUE_RE.test(body);

    var isGate = false;
    var step = 'none';
    var reasons = text.reasons.slice();
    var submit = null;
    var followStep = null;

    // 1) Visible link input.
    if (bestInput && bestInput.visible) {
      reasons.push('input:' + bestInput.reason);
      if (bestInput.score >= 4 && text.score >= 1) isGate = true;
      else if (bestInput.score >= 3 && text.score >= 2) isGate = true;
      else if (bestInput.score >= 6) isGate = true;
      if (isGate) step = 'link';
    }

    if (!isGate && !unlockedCue) {
      var hiddenXInput = !!(bestInput && !bestInput.visible && bestInput.xSpecific && bestInput.score >= 4);
      followStep = findFollowStep(snapshot, hiddenXInput);
      if (followStep) {
        isGate = true;
        step = 'follow';
        reasons.push('follow-step');
        if (bestInput) reasons.push('input:' + bestInput.reason);
      } else if (hiddenXInput) {
        var wizardCue = WIZARD_CUE_RE.test(body) && hasWizardButtons(snapshot);
        if (wizardCue) {
          // Multi-step wizard (register / UID / follow / next...) whose X-post input stays in a hidden step.
          isGate = true;
          step = 'wizard';
          reasons.push('wizard-cue');
          reasons.push('input:' + bestInput.reason);
        } else if (text.score >= 2) {
          // Hidden input in an earlier step of a multi-step gate with solid textual cues.
          isGate = true;
          step = 'link';
          reasons.push('input:' + bestInput.reason);
        } else if (STEP_CUE_RE.test(body)) {
          // e.g. "waiting..." while the follow timer runs, or "ure good. hit continue.".
          isGate = true;
          step = 'follow';
          reasons.push('step-cue');
          reasons.push('input:' + bestInput.reason);
        }
      }
    }

    if (bestInput && step === 'link') {
      var rawInput = (snapshot.inputs || [])[bestInput.index] || {};
      submit = scoreButtons(snapshot, rawInput);
      if (submit) reasons.push('button:' + submit.text.slice(0, 40));
    }

    return {
      isGate: isGate,
      step: step,
      score: text.score + (bestInput ? bestInput.score : 0),
      reasons: reasons,
      input: bestInput ? { index: bestInput.index, score: bestInput.score, xSpecific: bestInput.xSpecific, visible: bestInput.visible } : null,
      submit: submit ? { index: submit.index, score: submit.score, text: submit.text, visible: submit.visible, disabled: submit.disabled } : null,
      follow: followStep ? followStep.follow : null,
      unlock: followStep ? followStep.unlock : null
    };
  }

  return { detectGate: detectGate, deriveCandidateUrls: deriveCandidateUrls };
});

/* ===== src/core/engine.js ===== */
/*
 * X Gate Bypass - shared gate engine (DOM side).
 * Used by both the Chrome extension content script (src/content/gate-bypass.js) and the
 * userscript adapter (src/userscript/main.js), so the gate-walking logic lives in one place.
 *
 * createEngine(platform) with platform = {
 *   enabled?: boolean,             // initial enabled state (default true)
 *   rules?: Array,                 // initial site rules ([{domain, target, enabled}])
 *   refreshSource?: () => (string|null|Promise<string|null>),  // remembered X post URL for this tab/page
 *   saveSource?: (url) => void|Promise<void>                   // persist a manually supplied X post URL
 * }
 * Returns: { start, setEnabled, setRules, getStatus, rerun, clearSource, notify }
 */
(function (root, factory) {
  var api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.XGate = Object.assign(root.XGate || {}, api);
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  const HOST_ID = 'xgate-bypass-host';
  const SETTINGS_ID = 'xgate-bypass-settings';
  const TOAST_ID = 'xgate-bypass-toast';
  const BTN_SEL = 'button, input[type="submit"], input[type="button"], [role="button"], a[class*="btn"], a[class*="button"]';

  function createEngine(platform) {
    platform = platform || {};
    const XG = globalThis.XGate;
    if (!XG || !XG.detectGate) throw new Error('XGate core (rules.js, detector.js) must be loaded before engine.js');

    const state = {
      started: false,
      enabled: platform.enabled !== false,
      rules: XG.normalizeRules(platform.rules || []),
      sourceUrl: null,
      candidates: [],
      candidateIndex: 0,
      sourceCheckedOnce: false,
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
      panel: null
    };

    let leaving = false;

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
      // Follow links/buttons that are not styled as .btn (e.g. "Follow @user on X" with an intent/follow href).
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
        // Climb while the ancestor wraps only this one text input; collect its buttons (e.g. a "paste"
        // helper right next to the input AND the "continue" submit button a level higher).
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

    function fingerprint() {
      let visibleAnchors = 0;
      const anchors = document.querySelectorAll('a[href]');
      for (const a of anchors) {
        if (!isInOurUi(a) && isVisible(a)) visibleAnchors += 1;
      }
      return {
        url: location.href,
        visibleAnchors: visibleAnchors,
        visibleTextLen: document.body ? (document.body.innerText || '').length : 0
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

    function dispatchPaste(inputEl, url) {
      try {
        const dt = new DataTransfer();
        dt.setData('text/plain', url);
        inputEl.dispatchEvent(new ClipboardEvent('paste', { bubbles: true, cancelable: true, clipboardData: dt }));
      } catch (e) {
        try {
          const ev = new Event('paste', { bubbles: true, cancelable: true });
          Object.defineProperty(ev, 'clipboardData', { value: { getData: () => url, types: ['text/plain'] } });
          inputEl.dispatchEvent(ev);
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

    async function refreshSource() {
      if (typeof platform.refreshSource !== 'function') return state.sourceUrl;
      try {
        const s = await platform.refreshSource();
        if (s) state.sourceUrl = XG.canonicalPostUrl(s) || s;
      } catch (e) { /* ignore */ }
      return state.sourceUrl;
    }

    // Order: remembered X post (if the user came from X) -> links derived from the page itself -> generic X link.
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

    // Clicks a control while cancelling its default navigation, so no X follow tab (or external signup page)
    // is opened by our click. The page's own click handlers still run and update their local state.
    function clickWithoutNavigation(el) {
      const isAnchor = !!(el && el.tagName && el.tagName.toLowerCase() === 'a' && el.hasAttribute('href'));
      let blocker = null;
      if (isAnchor) {
        blocker = (ev) => { ev.preventDefault(); };
        window.addEventListener('click', blocker, true);
      }
      // Also pretend that any window.open()/popup a handler triggers actually opened (no real tab).
      if (typeof platform.pretendOpen === 'function') {
        try { platform.pretendOpen(900); } catch (e) { /* ignore */ }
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

    function markUnlocked() {
      state.done = true;
      stopObserver();
      closePanel();
      showToast('X Gate Bypass: 링크를 자동으로 채워 잠금을 해제했습니다.');
    }

    // One link-entry attempt with the current candidate URL. Returns true only when no gate remains (or the page navigated).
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

      const before = fingerprint();
      state.attempts += 1;

      try { inputEl.scrollIntoView({ block: 'center' }); } catch (e) { /* ignore */ }
      try { inputEl.focus({ preventScroll: true }); } catch (e) { /* ignore */ }

      fillInput(inputEl, url);
      await sleep(40);

      // 1) Confident submit button: click it. When the only nearby control is ambiguous (e.g. a clipboard "paste"
      //    helper next to the input, while the real action is an Enter handler), press Enter first, then click.
      const submitScore = gate.submit ? gate.submit.score : 0;
      if (submitEl && submitScore >= 2) {
        clickSubmit(inputEl, submitEl);
      } else {
        pressEnter(inputEl);
        await sleep(130);
        if (!leaving && location.href === before.url && isGateStillActive() && (submitEl || inputEl.form)) {
          clickSubmit(inputEl, submitEl);
        }
      }
      await sleep(160);

      // 2) If nothing happened (e.g. the gate only listens for a paste event), try a synthetic paste and submit again.
      if (!leaving && location.href === before.url && isGateStillActive()) {
        dispatchPaste(inputEl, url);
        if (inputEl.value !== url) fillInput(inputEl, url);
        await sleep(70);
        if (!leaving && location.href === before.url && inputEl.value === url && isGateStillActive()) {
          clickSubmit(inputEl, submitEl);
        }
      }

      await sleep(750);

      const afterGate = XG.detectGate(collectSnapshot());
      const after = fingerprint();
      // Still a gate (link step, follow step or wizard) => not unlocked yet; the scan loop moves on.
      return !afterGate.isGate || after.url !== before.url;
    }

    /*
     * Handles the "follow @user on X, come back and unlock" and "tap follow, wait N seconds, then hit continue"
     * steps that static gates cannot actually verify. It runs the page's own follow handler without opening X
     * or following anyone, waits for the unlock/continue control to become enabled, and clicks it.
     */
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
     * Returns true when an action was performed so the caller re-detects the new step.
     */
    async function tryWizardStep(snap) {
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
          // Even a visually "dim" Next button may work now that the local condition is satisfied;
          // the page checks its own flag on click.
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
      return acted;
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
          // New-tab click races (extension): give the background a moment to deliver the remembered X post.
          if (!state.sourceUrl) await refreshSource();
          if (!state.sourceUrl && !state.sourceCheckedOnce) {
            state.sourceCheckedOnce = true;
            await sleep(350);
            if (state.paused) return;
            await refreshSource();
            snap = collectSnapshot();
            gate = XG.detectGate(snap);
            if (!gate.isGate) { state.lastGate = false; return; }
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
      state.scanTimer = setTimeout(() => {
        scan().catch((e) => { try { console.error('XGB scan error', (e && e.stack) || e); } catch (_) { /* ignore */ } });
      }, delay == null ? 400 : delay);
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
      if (typeof platform.saveSource === 'function') {
        try { await platform.saveSource(parsed.url); } catch (e) { /* ignore */ }
      }
      state.paused = false;
      state.done = false;
      state.candidates = [];
      state.candidateIndex = 0;
      state.attempts = 0;
      state.followTries = 0;
      state.wizardTries = 0;
      state.wizardDummy = 0;
      state.sourceCheckedOnce = true;
      closePanel();
      startObserver();
      await scan();
    }

    // --- lifecycle -----------------------------------------------------------

    function onReturn() {
      if (!state.started || state.done || state.paused || !state.enabled) return;
      scheduleScan(150);
    }

    async function start() {
      if (state.started || !state.enabled) return;
      const rule = XG.findRuleForUrl(state.rules, location.href);
      if (rule) {
        location.replace(rule.target);
        return;
      }
      state.started = true;
      await refreshSource();
      scheduleScan(0);
      startObserver();
    }

    function setEnabled(on) {
      const next = on !== false;
      if (state.enabled === next) return;
      state.enabled = next;
      if (!next) {
        stopObserver();
        closePanel();
        state.paused = true;
        return;
      }
      state.paused = false;
      state.done = false;
      state.lastGate = false;
      state.candidates = [];
      state.candidateIndex = 0;
      state.attempts = 0;
      state.followTries = 0;
      state.wizardTries = 0;
      state.wizardDummy = 0;
      if (!state.started) start().catch(() => {});
      else { startObserver(); scheduleScan(0); }
    }

    function setRules(rules) {
      state.rules = XG.normalizeRules(rules);
    }

    function clearSource() {
      state.sourceUrl = null;
    }

    function getStatus() {
      return {
        gate: state.lastGate,
        done: state.done,
        attempts: state.attempts,
        sourceUrl: state.sourceUrl,
        panelOpen: state.panelOpen,
        panelMode: state.panelMode,
        enabled: state.enabled
      };
    }

    function rerun() {
      state.paused = false;
      state.done = false;
      state.lastGate = false;
      state.attempts = 0;
      state.followTries = 0;
      state.wizardTries = 0;
      state.wizardDummy = 0;
      state.candidates = [];
      state.candidateIndex = 0;
      state.sourceCheckedOnce = true;
      closePanel();
      if (!state.enabled) return Promise.resolve(false);
      if (!state.started) return start().then(() => true);
      return refreshSource().then(() => { startObserver(); return scan(); }).then(() => true).catch(() => false);
    }

    // One-time listeners (DOM events exist before body is parsed, so this is safe at document-start).
    window.addEventListener('beforeunload', () => { leaving = true; });
    window.addEventListener('pagehide', () => { leaving = true; });
    document.addEventListener('visibilitychange', () => { if (!document.hidden) onReturn(); });
    window.addEventListener('focus', onReturn);
    window.addEventListener('pageshow', onReturn);

    return {
      start: start,
      setEnabled: setEnabled,
      setRules: setRules,
      getStatus: getStatus,
      rerun: rerun,
      clearSource: clearSource,
      notify: showToast,
      scheduleScan: scheduleScan
    };
  }

  return { createEngine: createEngine };
});

/* ===== src/userscript/main.js ===== */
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
