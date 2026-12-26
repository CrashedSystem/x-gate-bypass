/*
 * X Gate Bypass - MAIN-world page shim (external pages).
 * Lets the isolated gate engine "pretend" that a follow / registration popup opened:
 * for a short window requested via the synchronous 'xgb-pretend-open' CustomEvent, window.open()
 * returns a harmless fake window instead of creating a real tab. Everything outside that window
 * passes through unchanged.
 */
(function () {
  'use strict';
  if (window.top !== window) return;
  const origOpen = window.open;
  let stubUntil = 0;

  function fakeWindow() {
    const fake = {
      closed: false,
      close() { fake.closed = true; },
      focus() {},
      blur() {},
      postMessage() {},
      document: { write() {}, writeln() {}, close() {}, open() {}, title: '', body: null, documentElement: null },
      location: { href: 'about:blank', assign() {}, replace() {}, reload() {}, toString() { return 'about:blank'; } }
    };
    try {
      fake.self = fake;
      fake.window = fake;
      fake.top = fake;
      fake.parent = fake;
      fake.opener = null;
    } catch (e) { /* ignore */ }
    return fake;
  }

  try {
    window.open = function () {
      if (Date.now() < stubUntil) return fakeWindow();
      return origOpen.apply(window, arguments);
    };
  } catch (e) { /* keep original window.open */ }

  // Synchronous request from the isolated gate engine (CustomEvent dispatch crosses worlds synchronously,
  // which matters because page click handlers call window.open() immediately during the synthetic click).
  document.addEventListener('xgb-pretend-open', function (ev) {
    const ms = Math.max(0, Math.min(3000, Number(ev && ev.detail) || 800));
    stubUntil = Math.max(stubUntil, Date.now() + ms);
  });
})();
