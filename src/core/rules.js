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
