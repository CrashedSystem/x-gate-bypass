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
    inputMode: 'url', label: 'post link', visible: false, relatedButtons: [1]
  }],
  buttons: [
    { index: 0, text: 'next: paste a post link', type: 'button', ariaLabel: '', visible: true, disabled: true },
    { index: 1, text: 'unlock the link', type: 'button', ariaLabel: '', visible: false, disabled: false }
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
  assert.equal(g.step, 'link');
  assert.equal(g.input.index, 0);
  assert.equal(g.input.visible, false);
  assert.equal(g.submit.index, 1);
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
    'https://x.com/tifeoxweb/status/1000000000000000000',
    'https://x.com/i/status/1000000000000000000'
  ]);
  // System handles (i, x, twitter, ...) are ignored; a page with no handle gets only the generic fallback.
  assert.deepEqual(deriveCandidateUrls(whatShouldIPost), ['https://x.com/i/status/1000000000000000000']);
  assert.deepEqual(deriveCandidateUrls({
    title: 'Unlock', text: 'Follow @i and @x then paste a post link.',
    inputs: [], buttons: []
  }), ['https://x.com/i/status/1000000000000000000']);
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

// --- omimi-stash style drop page (follow -> wait -> continue -> post link -> unlocked) ---

const omimiInput = {
  index: 0, tag: 'input', type: 'url', id: 'postLink', name: '', title: '',
  placeholder: 'https://x.com/Decentralpapi/status/\u2026', ariaLabel: 'post link',
  inputMode: 'url', label: '', value: '', visible: false, relatedButtons: []
};

const omimiInitial = {
  url: 'https://omimi-stash.web.app/gemini-students/',
  title: 'OMIMI',
  text: 'OMIMI\nfollow to unlock the direct link\nOMIMI\nFollow +',
  inputs: [omimiInput],
  buttons: [
    { index: 0, tag: 'button', text: 'follow @Decentralpapi', ariaLabel: 'follow @Decentralpapi', type: 'button', href: '', visible: true, disabled: false },
    { index: 1, tag: 'a', text: 'Follow +', ariaLabel: '', type: '', href: 'https://x.com/intent/follow?screen_name=Decentralpapi', visible: true, disabled: false }
  ]
};

test('omimi-style gate: initial follow step prefers the real intent anchor over the JS follow button', () => {
  const g = detectGate(omimiInitial);
  assert.equal(g.isGate, true, JSON.stringify(g));
  assert.equal(g.step, 'follow');
  assert.equal(g.follow.index, 1);
  assert.equal(g.unlock, null);
  const urls = deriveCandidateUrls(omimiInitial);
  assert.equal(urls[0], 'https://x.com/Decentralpapi/status/1000000000000000000');
});

test('omimi-style gate: waiting state stays a gate and points back at the follow step', () => {
  const g = detectGate({
    url: omimiInitial.url, title: 'OMIMI',
    text: 'OMIMI\nfollow to unlock the direct link\nOMIMI\nwaiting',
    inputs: [omimiInput],
    buttons: [
      { index: 0, tag: 'button', text: 'waiting for ur follow, reopen follow page', ariaLabel: 'waiting for ur follow, reopen follow page', type: 'button', href: '', visible: true, disabled: false },
      { index: 1, tag: 'a', text: 'waiting', ariaLabel: '', type: '', href: 'https://x.com/intent/follow?screen_name=Decentralpapi', visible: true, disabled: false }
    ]
  });
  assert.equal(g.isGate, true, JSON.stringify(g));
  assert.equal(g.step, 'follow');
  assert.equal(g.follow, null);
  assert.equal(g.unlock, null);
});

test('omimi-style gate: follow-finished state exposes the continue control', () => {
  const g = detectGate({
    url: omimiInitial.url, title: 'OMIMI',
    text: 'OMIMI\nure good. hit continue.\nOMIMI\ncontinue',
    inputs: [omimiInput],
    buttons: [
      { index: 0, tag: 'button', text: 'following @Decentralpapi, continue', ariaLabel: 'following @Decentralpapi, continue', type: 'button', href: '', visible: true, disabled: false },
      { index: 1, tag: 'a', text: 'continue', ariaLabel: '', type: '', href: '#', visible: true, disabled: false }
    ]
  });
  assert.equal(g.isGate, true, JSON.stringify(g));
  assert.equal(g.step, 'follow');
  assert.equal(g.follow, null);
  assert.equal(g.unlock.index, 0);
});

test('omimi-style gate: step 2 link input is a visible link gate with only an ambiguous submit (Enter-first)', () => {
  const g = detectGate({
    url: omimiInitial.url, title: 'OMIMI',
    text: 'OMIMI\nlike a post. like any @Decentralpapi post, paste its link here.\nopen profile\npaste',
    inputs: [Object.assign({}, omimiInput, { visible: true, relatedButtons: [0] })],
    buttons: [
      { index: 0, tag: 'button', text: 'paste', ariaLabel: '', type: 'button', href: '', visible: true, disabled: false },
      { index: 1, tag: 'button', text: 'following @Decentralpapi, open profile', ariaLabel: 'following @Decentralpapi, open profile', type: 'button', href: '', visible: true, disabled: false }
    ]
  });
  assert.equal(g.isGate, true, JSON.stringify(g));
  assert.equal(g.step, 'link');
  assert.equal(g.input.visible, true);
  assert.ok(!g.submit || g.submit.score < 2, JSON.stringify(g.submit));
});

test('omimi-style gate: unlocked state ("boom. ure in.") is no longer a gate', () => {
  const g = detectGate({
    url: omimiInitial.url, title: 'OMIMI',
    text: 'OMIMI\nboom. ure in. ur access is on gemini.google.com.\nopen the access',
    inputs: [omimiInput],
    buttons: [
      { index: 0, tag: 'a', text: 'open the access', ariaLabel: '', type: '', href: 'https://gemini.google/students/', visible: true, disabled: false }
    ]
  });
  assert.equal(g.isGate, false, JSON.stringify(g));
});

// --- freedom-from-porn style 5-step wizard gate ---

const freedomInputs = [
  { index: 0, tag: 'input', type: 'url', id: 'url', placeholder: 'https://x.com/Extin_69/status/\u2026', ariaLabel: 'X post link', inputMode: '', label: '', visible: false, relatedButtons: [] },
  { index: 1, tag: 'input', type: 'text', id: 'uid', placeholder: 'Paste your UID', ariaLabel: 'UID', inputMode: '', label: '', visible: false, relatedButtons: [] }
];

test('multi-follow gate: "next: follow @second" is an advance control, not a follow control', () => {
  const baseInputs = [{
    index: 0, tag: 'input', type: 'url', id: 'link', placeholder: 'https://x.com/tifeoxweb/status/...',
    ariaLabel: '', inputMode: 'url', label: 'post link', visible: false, relatedButtons: []
  }];
  // Step 1 -> 2: first follow done, Next button enabled and labelled with the second follow target.
  const step1 = detectGate({
    url: 'https://willow-ember-vk7ub.deed.page/', title: 'Venice AI unlock',
    text: 'STEP 1 OF 4\nfollow @tifeoxweb on X\ntap the button, follow Tife, then come back to this tab.\nfollow @tifeoxweb\nnext: follow @trextxxy\nnow follow @trextxxy.',
    inputs: baseInputs,
    buttons: [
      { index: 0, tag: 'a', text: 'follow @tifeoxweb', href: 'https://x.com/intent/follow?screen_name=tifeoxweb', visible: true, disabled: false },
      { index: 1, tag: 'button', text: 'next: follow @trextxxy', href: '', visible: true, disabled: false }
    ]
  });
  assert.equal(step1.isGate, true, JSON.stringify(step1));
  assert.equal(step1.step, 'follow');
  assert.equal(step1.follow.index, 0);
  assert.equal(step1.unlock.index, 1);

  // Step 2: second follow control is what must be clicked next; its Next button is still disabled.
  const step2 = detectGate({
    url: 'https://willow-ember-vk7ub.deed.page/', title: 'Venice AI unlock',
    text: 'STEP 2 OF 4\nfollow @trextxxy on X\ntap the button, follow Trex, then come back to this tab.\nfollow @trextxxy\nnext: paste a post link\nthe next button turns on after you open the follow page.',
    inputs: baseInputs,
    buttons: [
      { index: 0, tag: 'a', text: 'follow @trextxxy', href: 'https://x.com/intent/follow?screen_name=trextxxy', visible: true, disabled: false },
      { index: 1, tag: 'button', text: 'next: paste a post link', href: '', visible: true, disabled: true }
    ]
  });
  assert.equal(step2.isGate, true, JSON.stringify(step2));
  assert.equal(step2.step, 'follow');
  assert.equal(step2.follow.index, 0);
  assert.equal(step2.unlock, null);
});

test('wizard gate step 0: link input picks the global Next button over the clipboard Paste helper', () => {
  const g = detectGate({
    url: 'https://freedom-from-porn.vercel.app/', title: 'Reboot Nation Unlock | @Extin_69',
    text: 'Open the drop.\nPaste a post link, register, submit UID, follow, then unlock.\n1 / 5\nPaste a post link\nCopy the link of a post on X.\nNext \u2192\n\u2190 Back\n0 of 5 steps done',
    inputs: [Object.assign({}, freedomInputs[0], { visible: true, relatedButtons: [0] })],
    buttons: [
      { index: 0, tag: 'button', text: 'Paste', ariaLabel: '', type: 'button', id: 'paste', href: '', visible: true, disabled: false },
      { index: 1, tag: 'button', text: '\u2190 Back', ariaLabel: '', type: 'button', id: 'back', href: '', visible: true, disabled: true },
      { index: 2, tag: 'button', text: 'Next \u2192', ariaLabel: '', type: 'button', id: 'next', href: '', visible: true, disabled: false }
    ]
  });
  assert.equal(g.isGate, true, JSON.stringify(g));
  assert.equal(g.step, 'link');
  assert.equal(g.submit.index, 2);
  assert.ok(g.submit.score >= 2, JSON.stringify(g.submit));
});

test('wizard gate steps 1/2/4 are detected as wizard steps even at mobile width', () => {
  const step1 = detectGate({
    url: 'https://freedom-from-porn.vercel.app/', title: 'Reboot Nation Unlock | @Extin_69',
    text: 'Open the drop.\n2 / 5\nOpen your account\nRegister on the site to create your account.\nRegister now\n\u2190 Back\nNext \u2192\n1 of 5 steps done',
    inputs: freedomInputs,
    buttons: [
      { index: 0, tag: 'a', text: 'Register now', ariaLabel: '', type: '', id: 'reg', href: 'https://r1iqpj.life/register', visible: true, disabled: false },
      { index: 1, tag: 'button', text: '\u2190 Back', ariaLabel: '', type: 'button', id: 'back', href: '', visible: true, disabled: false },
      { index: 2, tag: 'button', text: 'Next \u2192', ariaLabel: '', type: 'button', id: 'next', href: '', visible: true, disabled: true }
    ]
  });
  assert.equal(step1.isGate, true, JSON.stringify(step1));
  assert.equal(step1.step, 'wizard');

  const step2 = detectGate({
    url: 'https://freedom-from-porn.vercel.app/', title: 'Reboot Nation Unlock | @Extin_69',
    text: 'Open the drop.\n3 / 5\nSubmit your UID\nAfter registering, copy your UID and paste it below.\nSubmit UID\n\u2190 Back\nNext \u2192\n2 of 5 steps done',
    inputs: [freedomInputs[0], Object.assign({}, freedomInputs[1], { visible: true })],
    buttons: [
      { index: 0, tag: 'button', text: 'Submit UID', ariaLabel: '', type: 'button', id: 'submituid', href: '', visible: true, disabled: false },
      { index: 1, tag: 'button', text: '\u2190 Back', ariaLabel: '', type: 'button', id: 'back', href: '', visible: true, disabled: false },
      { index: 2, tag: 'button', text: 'Next \u2192', ariaLabel: '', type: 'button', id: 'next', href: '', visible: true, disabled: true }
    ]
  });
  assert.equal(step2.isGate, true, JSON.stringify(step2));
  assert.equal(step2.step, 'wizard');

  const step4 = detectGate({
    url: 'https://freedom-from-porn.vercel.app/', title: 'Reboot Nation Unlock | @Extin_69',
    text: 'Open the drop.\n5 / 5\nMain link\nComplete all steps to unlock.\nOpen\n\u2190 Back\nNext \u2192\n4 of 5 steps done',
    inputs: freedomInputs,
    buttons: [
      { index: 0, tag: 'a', text: 'Open', ariaLabel: '', type: '', id: 'go', href: '', visible: true, disabled: true },
      { index: 1, tag: 'button', text: '\u2190 Back', ariaLabel: '', type: 'button', id: 'back', href: '', visible: true, disabled: false },
      { index: 2, tag: 'button', text: 'Next \u2192', ariaLabel: '', type: 'button', id: 'next', href: '', visible: true, disabled: false }
    ]
  });
  assert.equal(step4.isGate, true, JSON.stringify(step4));
  assert.equal(step4.step, 'wizard');
});

test('wizard gate step 3: follow control with a dim Next is a follow step; unlocked step 5 is not a gate', () => {
  const step3 = detectGate({
    url: 'https://freedom-from-porn.vercel.app/', title: 'Reboot Nation Unlock | @Extin_69',
    text: 'Open the drop.\n4 / 5\nFollow @Extin_69\nFollow on X, then come back to this page.\nFollow on X\n\u2190 Back\nNext \u2192\n3 of 5 steps done',
    inputs: freedomInputs,
    buttons: [
      { index: 0, tag: 'a', text: 'Follow on X', ariaLabel: '', type: '', id: 'follow', href: 'https://x.com/Extin_69', visible: true, disabled: false },
      { index: 1, tag: 'button', text: '\u2190 Back', ariaLabel: '', type: 'button', id: 'back', href: '', visible: true, disabled: false },
      { index: 2, tag: 'button', text: 'Next \u2192', ariaLabel: '', type: 'button', id: 'next', href: '', visible: true, disabled: true }
    ]
  });
  assert.equal(step3.isGate, true, JSON.stringify(step3));
  assert.equal(step3.step, 'follow');
  assert.equal(step3.follow.index, 0);

  const step5 = detectGate({
    url: 'https://freedom-from-porn.vercel.app/', title: 'Reboot Nation Unlock | @Extin_69',
    text: 'Open the drop.\n5 / 5\nMain link\nUnlocked. Tap Open.\nOpen\n\u2190 Back\nNext \u2192',
    inputs: freedomInputs,
    buttons: [
      { index: 0, tag: 'a', text: 'Open', ariaLabel: '', type: '', id: 'go', href: 'https://rebootnation.org', visible: true, disabled: false },
      { index: 1, tag: 'button', text: '\u2190 Back', ariaLabel: '', type: 'button', id: 'back', href: '', visible: true, disabled: false },
      { index: 2, tag: 'button', text: 'Next \u2192', ariaLabel: '', type: 'button', id: 'next', href: '', visible: true, disabled: false }
    ]
  });
  assert.equal(step5.isGate, false, JSON.stringify(step5));
});

// --- negative corpus: ordinary pages that must NOT be treated as gates ---

test('negative corpus: ordinary pages with forms, pagination, comments, social links are not gates', () => {
  const pages = [
    {
      name: 'blog comments mentioning "paste the link to the X post"',
      snapshot: {
        url: 'https://blog.example.com/post', title: 'How to share links',
        text: 'How to share links\nPaste the link to the X post you like in the comments below and tell us why.',
        inputs: [{ index: 0, type: 'textarea', placeholder: 'Add a comment\u2026', ariaLabel: 'Comment', visible: true, relatedButtons: [0] }],
        buttons: [{ index: 0, text: 'Post comment', type: 'submit', visible: true, disabled: false }]
      }
    },
    {
      name: 'link shortener mentioning x.com',
      snapshot: {
        url: 'https://short.example.com/', title: 'Shorten your links',
        text: 'Shorten your links\nPaste a link to shorten it. Works with x.com links too.',
        inputs: [{ index: 0, type: 'url', placeholder: 'Paste your long URL', ariaLabel: 'Long URL', visible: true, relatedButtons: [0] }],
        buttons: [{ index: 0, text: 'Shorten', type: 'submit', visible: true, disabled: false }]
      }
    },
    {
      name: 'search results with pagination (Next/Back + "1 / 5", no X post input)',
      snapshot: {
        url: 'https://example.com/search?q=x', title: 'Search results',
        text: '1 / 5 results\nSearch results for X posts\nNext \u2192\n\u2190 Back',
        inputs: [{ index: 0, type: 'search', placeholder: 'Search', ariaLabel: 'Search', visible: true, relatedButtons: [0] }],
        buttons: [
          { index: 0, text: '\u2190 Back', type: 'button', visible: true, disabled: false },
          { index: 1, text: 'Next \u2192', type: 'button', visible: true, disabled: false }
        ]
      }
    },
    {
      name: 'signup page with follow-us footer',
      snapshot: {
        url: 'https://app.example.com/signup', title: 'Create account',
        text: 'Create your free account\nEmail\nCreate account\nFollow us on X',
        inputs: [{ index: 0, type: 'email', placeholder: 'you@example.com', ariaLabel: 'Email', visible: true, relatedButtons: [0] }],
        buttons: [
          { index: 0, text: 'Create account', type: 'submit', visible: true, disabled: false },
          { index: 1, text: 'Follow us on X', tag: 'a', href: 'https://x.com/brand', visible: true, disabled: false }
        ]
      }
    },
    {
      name: 'article with follow link and continue reading',
      snapshot: {
        url: 'https://mag.example.com/article', title: 'Long read',
        text: 'Long read\nBy Jane\nContinue reading\nFollow @author on X',
        inputs: [],
        buttons: [
          { index: 0, text: 'Continue reading', type: 'button', visible: true, disabled: false },
          { index: 1, text: 'Follow @author on X', tag: 'a', href: 'https://x.com/author', visible: true, disabled: false }
        ]
      }
    },
    {
      name: 'contact form',
      snapshot: {
        url: 'https://example.com/contact', title: 'Contact us',
        text: 'Contact us\nName\nEmail\nMessage\nSend message\nFollow us on X for updates.',
        inputs: [
          { index: 0, type: 'text', placeholder: 'Your name', visible: true, relatedButtons: [0] },
          { index: 1, type: 'email', placeholder: 'Email', visible: true, relatedButtons: [0] },
          { index: 2, type: 'textarea', placeholder: 'Message', visible: true, relatedButtons: [0] }
        ],
        buttons: [
          { index: 0, text: 'Send message', type: 'submit', visible: true, disabled: false },
          { index: 1, text: 'Follow us on X', tag: 'a', href: 'https://x.com/example', visible: true, disabled: false }
        ]
      }
    },
    {
      name: 'website URL setting field',
      snapshot: {
        url: 'https://dash.example.com/settings', title: 'Settings',
        text: 'Settings\nWebsite URL\nPaste your website URL\nSave changes',
        inputs: [{ index: 0, type: 'url', placeholder: 'https://example.com', ariaLabel: 'Website URL', visible: true, relatedButtons: [0] }],
        buttons: [{ index: 0, text: 'Save changes', type: 'submit', visible: true, disabled: false }]
      }
    },
    {
      name: 'korean newsletter',
      snapshot: {
        url: 'https://news.example.kr/', title: '뉴스레터',
        text: '매주 유용한 소식을 보내드립니다. 이메일을 입력해 주세요. X(트위터)에서도 만나요.',
        inputs: [{ index: 0, type: 'email', placeholder: '이메일 주소', ariaLabel: '이메일', visible: true, relatedButtons: [0] }],
        buttons: [{ index: 0, text: '구독하기', type: 'submit', visible: true, disabled: false }]
      }
    },
    {
      name: 'password reset',
      snapshot: {
        url: 'https://example.com/reset', title: 'Reset password',
        text: 'Reset your password\nEnter your email and we will send a reset link.\nSend reset link',
        inputs: [{ index: 0, type: 'email', placeholder: 'Email address', visible: true, relatedButtons: [0] }],
        buttons: [{ index: 0, text: 'Send reset link', type: 'submit', visible: true, disabled: false }]
      }
    },
    {
      name: 'parcel tracking lookup',
      snapshot: {
        url: 'https://parcel.example.com/', title: 'Track parcel',
        text: 'Track your parcel\nPaste your tracking number below.\nTrack',
        inputs: [{ index: 0, type: 'text', placeholder: 'Tracking number', ariaLabel: 'Tracking number', visible: true, relatedButtons: [0] }],
        buttons: [{ index: 0, text: 'Track', type: 'submit', visible: true, disabled: false }]
      }
    }
  ];
  for (const p of pages) {
    const g = detectGate(p.snapshot);
    assert.equal(g.isGate, false, p.name + ' -> ' + JSON.stringify(g));
  }
});

test('deriveCandidateUrls: picks a handle from button aria-labels when no placeholder/text mentions it', () => {
  const urls = deriveCandidateUrls({
    title: 'Unlock', text: 'follow the creator and paste a post link',
    inputs: [{ placeholder: 'https://x.com/.../status/...', ariaLabel: 'post link' }],
    buttons: [{ text: 'follow @HiddenCreator', ariaLabel: 'follow @HiddenCreator', href: '' }]
  });
  assert.equal(urls[0], 'https://x.com/HiddenCreator/status/1000000000000000000');
});
