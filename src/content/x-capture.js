/*
 * X Gate Bypass - content script on x.com / twitter.com.
 * When the user clicks an external link inside a post, reports that post's permalink to the background worker.
 */
(function () {
  'use strict';
  const XG = globalThis.XGate;
  if (!XG) return;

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

  function handleClick(ev) {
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
    if (XG.isXHost(u.hostname)) return; // another X page, not an external destination

    const scope = findTweetScope(anchor);
    const postUrl = postUrlFromScope(scope) || XG.canonicalPostUrl(location.href);
    if (!postUrl) return;

    try {
      chrome.runtime.sendMessage({ type: 'x-click', postUrl: postUrl, destUrl: href }).catch(() => {});
    } catch (e) { /* extension context invalidated */ }
  }

  document.addEventListener('click', handleClick, true);
  document.addEventListener('auxclick', handleClick, true);
})();
