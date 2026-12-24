'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const rules = require('../src/core/rules.js');
const { detectGate, deriveCandidateUrls } = require('../src/core/detector.js');

test('parseXPostUrl accepts the shapes gates accept', () => {
  const cases = [
    'https://x.com/tifeoxweb/status/1234567890',
    'http://x.com/tifeoxweb/status/1234567890?s=20&t=abc',
    'https://www.x.com/tifeoxweb/status/1234567890/photo/1',
    'https://mobile.twitter.com/tifeoxweb/status/1234567890',
    'x.com/tifeoxweb/status/1234567890',
    '  <https://x.com/tifeoxweb/status/1234567890>  ',
    'https://m.twitter.com/tifeoxweb/status/1234567890'
  ];
  for (const raw of cases) {
    const r = rules.parseXPostUrl(raw);
    assert.equal(r.ok, true, raw);
    assert.equal(r.handle, 'tifeoxweb', raw);
    assert.equal(r.url, 'https://x.com/tifeoxweb/status/1234567890');
  }
});

test('parseXPostUrl rejects non-post / non-X / malformed links', () => {
  const cases = [
    ['', 'empty'],
    ['https://x.com/tifeoxweb', 'not-status-url'],
    ['https://x.com/tifeoxweb/status/abc', 'not-status-url'],
    ['https://x.com/i/status/1234567890', 'no-handle'],
    ['https://x.com/tifeoxweb/status/', 'not-status-url'],
    ['https://example.com/tifeoxweb/status/123', 'not-x-host'],
    ['https://x.com.evil.example/tifeoxweb/status/123', 'not-x-host'],
    ['https://x.com:8443/tifeoxweb/status/123', 'invalid-url'],
    ['not a url at all', 'invalid-url']
  ];
  for (const [raw, reason] of cases) {
    const r = rules.parseXPostUrl(raw);
    assert.equal(r.ok, false, raw);
    assert.equal(r.reason, reason, raw);
  }
});

test('canonicalPostUrl strips tracking params and normalizes the host', () => {
  assert.equal(rules.canonicalPostUrl('https://twitter.com/NASA/status/42?s=46&t=xyz'), 'https://x.com/NASA/status/42');
  assert.equal(rules.canonicalPostUrl('https://example.com/a'), null);
});

test('site rules: normalize, match subdomains, skip disabled and self-targets', () => {
  assert.deepEqual(rules.normalizeRule({ domain: 'https://www.WhatShouldIPost.net/path?x=1', target: 'endless.app/radar' }), null);
  assert.deepEqual(rules.normalizeRule({ domain: 'https://www.WhatShouldIPost.net/path', target: 'https://endless.app/radar', enabled: true }), {
    domain: 'whatshouldipost.net',
    target: 'https://endless.app/radar',
    enabled: true
  });

  const list = [
    { domain: 'whatshouldipost.net', target: 'https://endless.app/radar', enabled: true },
    { domain: 'off.example.com', target: 'https://example.org/', enabled: false }
  ];
  assert.equal(rules.findRuleForUrl(list, 'https://whatshouldipost.net/').target, 'https://endless.app/radar');
  assert.equal(rules.findRuleForUrl(list, 'https://sub.whatshouldipost.net/hello').target, 'https://endless.app/radar');
  assert.equal(rules.findRuleForUrl(list, 'https://notwhatshouldipost.net/'), null);
  assert.equal(rules.findRuleForUrl(list, 'https://off.example.com/'), null);
  // already at destination -> no redirect loop
  assert.equal(rules.findRuleForUrl([{ domain: 'endless.app', target: 'https://endless.app/radar', enabled: true }], 'https://endless.app/radar/'), null);
});

test('sameDestination ignores www and trailing slash', () => {
  assert.equal(rules.sameDestination('https://www.example.com/a/', 'https://example.com/a'), true);
  assert.equal(rules.sameDestination('https://example.com/a', 'https://example.com/b'), false);
});

const whatShouldIPost = {
  url: 'https://whatshouldipost.net/',
  title: 'What should I post today?',
  text: 'What should\nI post today?\nCopy the link to the X post that brought you here and paste it below to open the page.\n1. On the X post, tap Share\n2. Tap \u201cCopy link\u201d\n3. Back here, tap \u201cPaste link\u201d\nPaste link',
  inputs: [{
    index: 0, type: 'text', id: '', name: '', title: '',
    placeholder: 'or paste the link here', ariaLabel: 'X or Twitter link',
    inputMode: 'url', label: '', visible: true, relatedButtons: [0]
  }],
  buttons: [{ index: 0, text: 'Paste link', type: 'submit', ariaLabel: '', visible: true, disabled: false }]
};

const willowStep1 = {
  url: 'https://willow-ember-vk7ub.deed.page/',
  title: 'Venice AI unlock \u00b7 shared by @tifeoxweb',
  text: 'shared by @tifeoxweb independent share\nVenice AI: private AI for creators\nfollow @tifeoxweb and drop a post link to open it.\nSTEP 1 OF 3\nfollow @tifeoxweb on X\ntap the button, follow Tife, then come back to this tab.\nfollow @tifeoxweb\nnext: paste a post link\nthe next button turns on after you open the follow page.',
  inputs: [{
    index: 0, type: 'url', id: 'link', name: '', title: '',
    placeholder: 'https://x.com/tifeoxweb/status/...', ariaLabel: '',
    inputMode: 'url', label: 'post link', visible: false, relatedButtons: [2]
  }],
  buttons: [
    { index: 0, text: 'follow @tifeoxweb', type: '', ariaLabel: '', visible: true, disabled: false },
    { index: 1, text: 'next: paste a post link', type: 'button', ariaLabel: '', visible: true, disabled: true },
    { index: 2, text: 'unlock the link', type: 'button', ariaLabel: '', visible: false, disabled: false }
  ]
};

const willowStep3 = {
  url: 'https://willow-ember-vk7ub.deed.page/',
  title: 'Venice AI unlock \u00b7 shared by @tifeoxweb',
  text: 'shared by @tifeoxweb independent share\nVenice AI: private AI for creators\nSTEP 3 OF 3\nunlocked: Venice AI\n\u2713 link unlocked\nvideo generation with models including Kling, Runway, Veo and Seedance.\nopen venice.ai\nhttps://venice.ai',
  inputs: [{
    index: 0, type: 'url', id: 'link', name: '', title: '',
    placeholder: 'https://x.com/tifeoxweb/status/...', ariaLabel: '',
    inputMode: 'url', label: 'post link', visible: false, relatedButtons: [0]
  }],
  buttons: [
    { index: 0, text: 'unlock the link', type: 'button', ariaLabel: '', visible: false, disabled: false },
    { index: 1, text: 'follow @tifeoxweb', type: '', ariaLabel: '', visible: false, disabled: false }
  ]
};

test('detector: whatshouldipost-style single-step gate', () => {
  const g = detectGate(whatShouldIPost);
  assert.equal(g.isGate, true, JSON.stringify(g));
  assert.equal(g.input.index, 0);
  assert.equal(g.submit.index, 0);
  assert.equal(g.submit.text, 'Paste link');
});

test('detector: multi-step gate with hidden input and hidden unlock button', () => {
  const g = detectGate(willowStep1);
  assert.equal(g.isGate, true, JSON.stringify(g));
  assert.equal(g.input.index, 0);
  assert.equal(g.input.visible, false);
  assert.equal(g.submit.index, 2);
  assert.equal(g.submit.text, 'unlock the link');
});

test('detector: unlocked step (stale hidden input left in DOM) is not treated as an active gate', () => {
  const g = detectGate(willowStep3);
  assert.equal(g.isGate, false, JSON.stringify(g));
});

test('detector: follow step of a multi-step gate is still an active gate', () => {
  const followStep = {
    url: 'https://genius-remote-jobs.surge.sh/',
    title: 'remote startups that fit you \u00b7 @geniusDZN',
    text: 'step 2 of 3\nfollow @geniusDZN\ntap follow, then come back to this tab. the unlock button turns on once you\'ve opened the follow page.\nfollow @geniusDZN on X\nunlock is off until you tap follow.',
    inputs: [{
      index: 0, type: 'url', placeholder: 'https://x.com/geniusDZN/status/...', ariaLabel: '',
      inputMode: 'url', label: 'post link', visible: false, relatedButtons: [2]
    }],
    buttons: [
      { index: 0, text: 'continue', type: 'button', visible: false, disabled: false, href: '' },
      { index: 1, text: 'follow @geniusDZN on X', type: '', visible: true, disabled: false, href: 'https://x.com/intent/follow?screen_name=geniusDZN' },
      { index: 2, text: 'unlock', type: 'button', visible: true, disabled: true, href: '' }
    ]
  };
  const g = detectGate(followStep);
  assert.equal(g.isGate, true, JSON.stringify(g));
  assert.equal(g.step, 'follow');
  assert.equal(g.follow.index, 1);
  assert.equal(g.unlock.index, 2);
  assert.equal(g.unlock.disabled, true);
});

test('detector: follow-style gate with "i followed, unlock" and class-off controls', () => {
  const g = detectGate({
    url: 'https://job-sites-drop.deed.page/',
    title: '5 job sites job seekers should know',
    text: 'Step 2 of 2\nFollow @maidaboii on X\nTap the button, follow Maidaboi on X, then come back to this page and unlock the list.\nFollow @maidaboii on X\nUnlock the 5 job sites',
    inputs: [{
      index: 0, type: 'url', placeholder: 'https://x.com/.../status/...', ariaLabel: 'X post link',
      inputMode: 'url', label: '', visible: false, relatedButtons: [1]
    }],
    buttons: [
      { index: 0, text: 'Paste', type: 'button', visible: false, disabled: false, href: '' },
      { index: 1, text: 'Continue', type: 'button', visible: false, disabled: false, href: '' },
      { index: 2, text: 'Follow @maidaboii on X', type: '', visible: true, disabled: false, href: 'https://x.com/intent/follow?screen_name=maidaboii' },
      { index: 3, text: 'Unlock the 5 job sites', type: 'button', visible: true, disabled: true, href: '' }
    ]
  });
  assert.equal(g.isGate, true, JSON.stringify(g));
  assert.equal(g.step, 'follow');
  assert.equal(g.follow.index, 2);
  assert.equal(g.unlock.index, 3);
});

test('detector: prefers Continue submit over a Paste helper button next to the input', () => {
  const g = detectGate({
    url: 'https://job-sites-drop.deed.page/',
    title: '5 job sites job seekers should know',
    text: 'Unlock the list Step 1 of 2 Paste the X post link Copy the link of the X post where you found this, then paste it below. Open profile and pick a post Paste Continue',
    inputs: [{
      index: 0, type: 'url', placeholder: 'https://x.com/.../status/...', ariaLabel: 'X post link',
      inputMode: 'url', label: '', visible: true, relatedButtons: [0, 1]
    }],
    buttons: [
      { index: 0, text: 'Paste', type: 'button', visible: true, disabled: false, href: '' },
      { index: 1, text: 'Continue', type: 'button', visible: true, disabled: false, href: '' }
    ]
  });
  assert.equal(g.isGate, true, JSON.stringify(g));
  assert.equal(g.submit.index, 1);
});

test('detector: follow step picks explicit unlock over leftover disabled continue', () => {
  const g = detectGate({
    url: 'https://free-remote-jobs-right-now.deed.page/',
    title: 'free remote jobs right now',
    text: 'step 1 of 3 \u00b7 done\nstep 2 of 3\nfollow @jayseeonsol\ntap follow on x, then come back to this tab. the unlock button turns on after you open the follow page.\nfollow @jayseeonsol on x\ni followed, unlock\nthe unlock button turns on after you open the follow page.',
    inputs: [],
    buttons: [
      { index: 0, text: 'continue', type: 'submit', visible: true, disabled: true, href: '' },
      { index: 1, text: 'follow @jayseeonsol on x', type: '', visible: true, disabled: false, href: 'https://x.com/jayseeonsol?s=11' },
      { index: 2, text: 'i followed, unlock', type: 'button', visible: true, disabled: true, href: '' }
    ]
  });
  assert.equal(g.isGate, true, JSON.stringify(g));
  assert.equal(g.step, 'follow');
  assert.equal(g.follow.index, 1);
  assert.equal(g.unlock.index, 2);
});

test('detector: unlocked page with leftover follow controls is not a gate anymore', () => {
  const g = detectGate({
    url: 'https://free-remote-jobs-right-now.deed.page/',
    title: 'free remote jobs right now',
    text: 'step 1 of 3 \u00b7 done\nstep 2 of 3 \u00b7 done\nfollow @jayseeonsol on x\nstep 3 of 3 \u00b7 unlocked\nunlocked\nyour link\nopen free remote jobs',
    inputs: [],
    buttons: [
      { index: 0, text: 'follow @jayseeonsol on x', type: '', visible: true, disabled: false, href: 'https://x.com/jayseeonsol?s=11' },
      { index: 1, text: 'followed \u2713', type: 'button', visible: true, disabled: true, href: '' },
      { index: 2, text: 'copy', type: 'button', visible: true, disabled: false, href: '' },
      { index: 3, text: 'open free remote jobs', type: '', visible: true, disabled: false, href: 'https://remotejobsrightnow.com/' }
    ]
  });
  assert.equal(g.isGate, false, JSON.stringify(g));
});

test('detector: non-gate forms are ignored', () => {
  const login = detectGate({
    url: 'https://example.com/login', title: 'Sign in',
    text: 'Sign in to your account\nEmail\nPassword\nSign in',
    inputs: [
      { index: 0, type: 'email', placeholder: 'you@example.com', ariaLabel: 'Email', visible: true, relatedButtons: [0] },
      { index: 1, type: 'password', placeholder: 'Password', ariaLabel: 'Password', visible: true, relatedButtons: [0] }
    ],
    buttons: [{ index: 0, text: 'Sign in', type: 'submit', visible: true, disabled: false }]
  });
  assert.equal(login.isGate, false, JSON.stringify(login));

  const search = detectGate({
    url: 'https://example.com/', title: 'Example',
    text: 'Search the site',
    inputs: [{ index: 0, type: 'search', placeholder: 'Search', ariaLabel: 'Search', visible: true, relatedButtons: [0] }],
    buttons: [{ index: 0, text: 'Search', type: 'submit', visible: true, disabled: false }]
  });
  assert.equal(search.isGate, false, JSON.stringify(search));

  const newsletter = detectGate({
    url: 'https://blog.example.com/', title: 'Blog',
    text: 'Subscribe to our newsletter. Enter your email below. Follow us on X!',
    inputs: [{ index: 0, type: 'email', placeholder: 'Enter your email', ariaLabel: 'Email', visible: true, relatedButtons: [0] }],
    buttons: [{ index: 0, text: 'Subscribe', type: 'submit', visible: true, disabled: false }]
  });
  assert.equal(newsletter.isGate, false, JSON.stringify(newsletter));

  const shorten = detectGate({
    url: 'https://short.example.com/', title: 'Link shortener',
    text: 'Paste a link to shorten it.',
    inputs: [{ index: 0, type: 'url', placeholder: 'Paste link here', ariaLabel: 'Long URL', visible: true, relatedButtons: [0] }],
    buttons: [{ index: 0, text: 'Shorten', type: 'submit', visible: true, disabled: false }]
  });
  assert.equal(shorten.isGate, false, JSON.stringify(shorten));
});

test('detector: Korean copy-link gate', () => {
  const g = detectGate({
    url: 'https://example.kr/gate', title: '링크 열기',
    text: 'X 게시물의 링크를 복사해서 아래에 붙여넣어 주세요.\n링크 붙여넣기',
    inputs: [{ index: 0, type: 'url', placeholder: 'https://x.com/...', ariaLabel: '게시물 링크', visible: true, relatedButtons: [0] }],
    buttons: [{ index: 0, text: '링크 열기', type: 'submit', visible: true, disabled: false }]
  });
  assert.equal(g.isGate, true, JSON.stringify(g));
  assert.equal(g.submit.index, 0);
});

test('deriveCandidateUrls: handle mentioned on the page first, generic X link last', () => {
  assert.deepEqual(deriveCandidateUrls(willowStep1), [
    'https://x.com/tifeoxweb/status/1',
    'https://x.com/i/status/1'
  ]);
  // System handles (i, x, twitter, ...) are ignored; a page with no handle gets only the generic fallback.
  assert.deepEqual(deriveCandidateUrls(whatShouldIPost), ['https://x.com/i/status/1']);
  assert.deepEqual(deriveCandidateUrls({
    title: 'Unlock', text: 'Follow @i and @x then paste a post link.',
    inputs: [], buttons: []
  }), ['https://x.com/i/status/1']);
});

test('detector: prefers the submit-like button and ignores follow / copy buttons', () => {
  const g = detectGate({
    url: 'https://example.com/gate', title: 'Unlock',
    text: 'Copy the link to the X post that brought you here and paste it below to open the page.',
    inputs: [{ index: 0, type: 'url', placeholder: 'https://x.com/user/status/...', ariaLabel: 'X post link', visible: true, relatedButtons: [0, 1, 2] }],
    buttons: [
      { index: 0, text: 'Follow @someone', type: '', visible: true, disabled: false },
      { index: 1, text: 'Copy link', type: 'button', visible: true, disabled: false },
      { index: 2, text: 'Unlock now', type: 'button', visible: true, disabled: false }
    ]
  });
  assert.equal(g.isGate, true, JSON.stringify(g));
  assert.equal(g.submit.index, 2);
});
