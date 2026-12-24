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
  var POSITIVE_BUTTON_RE = /\b(?:unlock|paste|open|continue|verify|submit|reveal|get|next|go)\b|열기|풀기|인증|확인|다음|계속/i;
  var STRONG_BUTTON_RE = /\b(?:unlock|continue|verify|submit|reveal)\b|열기|풀기|인증|다음/i;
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
      if (String(inp.type || '').toLowerCase() === 'url' || String(inp.inputMode || '').toLowerCase() === 'url') score += 1;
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
    for (var i = 0; i < buttons.length; i++) {
      var b = buttons[i] || {};
      var idx = b.index != null ? b.index : i;
      if (related && related.indexOf(idx) === -1) continue;
      pool.push(b);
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

  /*
   * Derives X post-link candidates straight from the gate page itself.
   * Static gates check the pasted link on the client, so the "right answer" is visible on the page:
   * the mentioned @handle (e.g. "@tifeoxweb" -> x.com/tifeoxweb/status/1), or any X link at all.
   * The plain x.com/i/status/1 link comes last as a generic fallback for gates that accept any X URL.
   */
  function deriveCandidateUrls(snapshot) {
    snapshot = snapshot || {};
    var parts = [snapshot.title || '', snapshot.text || ''];
    var inputs = Array.isArray(snapshot.inputs) ? snapshot.inputs : [];
    for (var i = 0; i < inputs.length; i++) {
      parts.push(inputs[i].placeholder || '', inputs[i].ariaLabel || '', inputs[i].label || '');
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
    for (var j = 0; j < handles.length; j++) out.push('https://x.com/' + handles[j] + '/status/1');
    out.push('https://x.com/i/status/1');
    return out;
  }

  var UNLOCKED_CUE_RE = /\bunlocked\b|잠금\s*해제|잠금이\s*풀/i;
  var FOLLOW_TEXT_RE = /\bfollow\b|팔로우/i;
  var FOLLOW_INTENT_RE = /intent\/follow|[?&]screen_name=|[?&]follow=1/i;
  var UNLOCK_STRONG_RE = /\b(?:unlock|i followed|followed)\b|풀기|인증/i;
  var UNLOCK_WEAK_RE = /\b(?:continue|next|reveal|open)\b|열기|다음|계속/i;

  /*
   * Second or third step of engagement-bait gates: "follow @someone on X, come back, then unlock".
   * Static pages cannot verify a follow; they only wait for their own follow button to set a local flag.
   */
  function findFollowStep(snapshot) {
    var buttons = Array.isArray(snapshot.buttons) ? snapshot.buttons : [];
    var follow = null;
    var unlock = null;
    var unlockScore = -Infinity;
    for (var i = 0; i < buttons.length; i++) {
      var b = buttons[i] || {};
      if (b.visible === false) continue;
      var text = [b.text, b.ariaLabel].filter(Boolean).join(' ');
      var href = String(b.href || '');
      var isFollow = FOLLOW_TEXT_RE.test(text) && (/@/.test(text) || /\bon\s+(?:x|twitter)\b/i.test(text) || FOLLOW_INTENT_RE.test(href) || /x\.com|twitter\.com/i.test(href));
      if (isFollow) {
        if (!follow) follow = b;
        continue;
      }
      // Prefer an explicit "unlock" control over leftover "continue/next" buttons from finished steps.
      var score = 0;
      if (UNLOCK_STRONG_RE.test(text)) score += 4;
      else if (UNLOCK_WEAK_RE.test(text) && !NEGATIVE_BUTTON_RE.test(text)) score += 1;
      if (score <= 0) continue;
      if (b.disabled) score -= 2;
      if (score > unlockScore) { unlockScore = score; unlock = b; }
    }
    if (!follow || !unlock || unlockScore <= 0) return null;
    var body = String(snapshot.text || '');
    if (!FOLLOW_TEXT_RE.test(body)) return null;
    if (!(UNLOCK_WORD_RE.test(body) || /\bunlock\b|\bcome back\b|\bturns on\b/i.test(body))) return null;
    return {
      follow: {
        index: follow.index != null ? follow.index : buttons.indexOf(follow),
        text: follow.text || '',
        disabled: !!follow.disabled
      },
      unlock: {
        index: unlock.index != null ? unlock.index : buttons.indexOf(unlock),
        text: unlock.text || '',
        disabled: !!unlock.disabled
      }
    };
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

    if (bestInput && bestInput.visible) {
      // Visible link input: needs at least a weak text cue, or an unmistakable X-post input on its own.
      reasons.push('input:' + bestInput.reason);
      if (bestInput.score >= 4 && text.score >= 1) isGate = true;
      else if (bestInput.score >= 3 && text.score >= 2) isGate = true;
      else if (bestInput.score >= 6) isGate = true;
      if (isGate) step = 'link';
    }

    if (!isGate && bestInput && !bestInput.visible && !unlockedCue) {
      // Hidden input in an earlier step of a multi-step gate: require a solid textual cue on screen.
      if (bestInput.score >= 4 && text.score >= 2) {
        isGate = true;
        step = 'link';
        reasons.push('input:' + bestInput.reason);
      }
    }

    var followStep = null;
    if (!isGate && !unlockedCue) {
      followStep = findFollowStep(snapshot);
      if (followStep) {
        isGate = true;
        step = 'follow';
        reasons.push('follow-step');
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
