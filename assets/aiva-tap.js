/* Aiva Tap to Pay (aivatrading.uk/merchant-tools/tap): contactless payments on the owner's phone through Square Point of Sale.
   The owner types the amount and presses Tap to Pay. This page opens Square's app with that amount already entered
   (Square Point of Sale API for mobile web: square-commerce-v1:// on iPhone, an Android intent on Android). The customer
   taps their card, phone or watch on the owner's phone; Square returns here with the result, which the server then
   confirms with Square (/api/tap-check). No card details ever pass through Aiva.
   The URL builders and the callback reader are exposed as window.AivaTap for scripts/tap-to-pay-test.mjs. */
(function () {
  'use strict';
  var ATTEMPTS = 'aiva-tap-attempts';
  var gbp = function (p) { return '£' + (p / 100).toLocaleString('en-GB', { minimumFractionDigits: 2, maximumFractionDigits: 2 }); };

  function platform(ua, touchPoints) {
    ua = String(ua || '');
    if (/android/i.test(ua)) return 'android';
    if (/iPhone|iPad|iPod/i.test(ua) || (/Macintosh/i.test(ua) && touchPoints > 1)) return 'ios';
    return 'other';
  }
  function parsePence(v) {
    v = String(v == null ? '' : v).replace(/[£,\s]/g, '');
    if (!/^\d{1,6}(\.\d{1,2})?$/.test(v)) return NaN;
    return Math.round(Number(v) * 100);
  }
  /* iPhone: Square Point of Sale API, mobile web, version 1.3. Cards include contactless taps (Tap to Pay on iPhone). */
  function iosUrl(cfg, pence, note, state) {
    var data = {
      amount_money: { amount: String(pence), currency_code: cfg.currency || 'GBP' },
      callback_url: cfg.callbackUrl,
      client_id: cfg.applicationId,
      version: '1.3',
      notes: note,
      state: state,
      options: { supported_tender_types: ['CREDIT_CARD'], auto_return: true, skip_receipt: true }
    };
    return 'square-commerce-v1://payment/create?data=' + encodeURIComponent(JSON.stringify(data));
  }
  /* Android: an intent for Square Point of Sale (package com.squareup); Android opens the Play Store if it is missing. */
  function androidUrl(cfg, pence, note, state) {
    var e = encodeURIComponent;
    return 'intent:#Intent;' + [
      'action=com.squareup.pos.action.CHARGE',
      'package=com.squareup',
      'S.com.squareup.pos.WEB_CALLBACK_URI=' + e(cfg.callbackUrl),
      'S.com.squareup.pos.CLIENT_ID=' + e(cfg.applicationId),
      'S.com.squareup.pos.API_VERSION=v2.0',
      'i.com.squareup.pos.TOTAL_AMOUNT=' + pence,
      'S.com.squareup.pos.CURRENCY_CODE=' + (cfg.currency || 'GBP'),
      'S.com.squareup.pos.TENDER_TYPES=com.squareup.pos.TENDER_CARD',
      'S.com.squareup.pos.NOTE=' + e(note),
      'S.com.squareup.pos.REQUEST_METADATA=' + e(state),
      'l.com.squareup.pos.AUTO_RETURN_TIMEOUT_MS=3200'
    ].join(';') + ';end';
  }
  /* Square's answer when it returns to this page: iPhone sends ?data={json}, Android sends com.squareup.pos.* fields. */
  function parseCallback(search) {
    var q = new URLSearchParams(search || '');
    if (q.has('data')) {
      var d;
      try { d = JSON.parse(q.get('data')); } catch (e) { return { platform: 'ios', ok: false, code: 'data_invalid', transactionId: '', state: '' }; }
      d = d || {};
      return { platform: 'ios', ok: d.status === 'ok', transactionId: String(d.transaction_id || ''), clientTransactionId: String(d.client_transaction_id || ''),
        state: String(d.state || ''), code: String(d.error_code || (d.status === 'ok' ? '' : 'NO_RESULT')) };
    }
    var P = 'com.squareup.pos.';
    if (q.has(P + 'SERVER_TRANSACTION_ID') || q.has(P + 'CLIENT_TRANSACTION_ID') || q.has(P + 'ERROR_CODE')) {
      var code = q.get(P + 'ERROR_CODE') || '';
      return { platform: 'android', ok: !code, transactionId: q.get(P + 'SERVER_TRANSACTION_ID') || '', clientTransactionId: q.get(P + 'CLIENT_TRANSACTION_ID') || '',
        state: q.get(P + 'REQUEST_METADATA') || '', code: code, description: q.get(P + 'ERROR_DESCRIPTION') || '' };
    }
    return null;
  }
  var CANCELLED = { payment_canceled: 1, TRANSACTION_CANCELED: 1 };
  var EXPLAIN = {
    not_logged_in: 'Sign in to the Square app on this phone, then try again.',
    USER_NOT_LOGGED_IN: 'Sign in to the Square app on this phone, then try again.',
    NO_EMPLOYEE_LOGGED_IN: 'Sign in to the Square app as a team member, then try again.',
    user_not_active: 'Your Square account is not activated for card payments yet. Finish the set-up in the Square app.',
    USER_NOT_ACTIVATED: 'Your Square account is not activated for card payments yet. Finish the set-up in the Square app.',
    no_network_connection: 'This phone has no internet connection. Connect and try again.',
    NO_NETWORK: 'This phone has no internet connection. Connect and try again.',
    could_not_perform: 'Square has an unfinished sale open. Finish or cancel it in the Square app, then try again.',
    TRANSACTION_ALREADY_IN_PROGRESS: 'Square has an unfinished sale open. Finish or cancel it in the Square app, then try again.',
    unsupported_api_version: 'Update the Square Point of Sale app, then try again.',
    UNSUPPORTED_API_VERSION: 'Update the Square Point of Sale app, then try again.',
    UNSUPPORTED_WEB_API_VERSION: 'Update the Square Point of Sale app, then try again.',
    UNAUTHORIZED_CLIENT_ID: 'Square has not linked this page yet. Do step 3 below (Web callback URL), then try again.',
    data_invalid: 'Square could not read the request. Check step 3 below, then try again.',
    INVALID_REQUEST: 'Square could not read the request. Check step 3 below, then try again.',
    amount_too_large: 'That amount is above Square’s limit for one payment.',
    amount_too_small: 'That amount is below Square’s minimum.',
    amount_invalid_format: 'Square could not read the amount. Type it like 15.00.',
    currency_code_mismatch: 'Your Square account does not take pounds (GBP).',
    currency_code_missing: 'Your Square account does not take pounds (GBP).',
    unsupported_currency_code: 'Your Square account does not take pounds (GBP).',
    invalid_tender_type: 'Square did not accept the payment type. Update the Square app and try again.',
    unsupported_tender_type: 'Square did not accept the payment type. Update the Square app and try again.',
    user_id_mismatch: 'The Square app is signed in to a different business location.',
    ILLEGAL_LOCATION_ID: 'The Square app is signed in to a different business location.',
    DISABLED: 'Square says its Point of Sale API is not available for this app right now.',
    NO_RESULT: 'Square did not send a result. Check the Square app to see whether the payment went through.',
    UNEXPECTED: 'Square had an unexpected problem. Try again.'
  };
  function explain(code) { return EXPLAIN[code] || ('Square reported: ' + (code || 'unknown problem') + '. Try again.'); }

  /* Each request carries a random state so the result can show its own amount and note. Kept on this phone only. */
  function attempts() { try { return JSON.parse(localStorage.getItem(ATTEMPTS) || '[]') || []; } catch (e) { return []; } }
  function saveAttempt(a) {
    var list = attempts().filter(function (x) { return x && x.state !== a.state; });
    list.unshift(a);
    try { localStorage.setItem(ATTEMPTS, JSON.stringify(list.slice(0, 20))); } catch (e) { /* private mode */ }
  }
  function findAttempt(state) {
    if (!state) return null;
    return attempts().filter(function (x) { return x && x.state === state; })[0] || null;
  }
  function newState() {
    var r = (window.crypto && crypto.getRandomValues) ? Array.prototype.map.call(crypto.getRandomValues(new Uint8Array(9)), function (b) { return ('0' + b.toString(16)).slice(-2); }).join('') : Math.random().toString(36).slice(2);
    return 'aivatap-' + Date.now().toString(36) + '-' + r;
  }

  window.AivaTap = { platform: platform, parsePence: parsePence, iosUrl: iosUrl, androidUrl: androidUrl, parseCallback: parseCallback, explain: explain };

  function init() {
    var $ = function (s) { return document.querySelector(s); };
    var form = $('#tap-form');
    if (!form) return;
    var amountEl = $('#tap-amount'), go = $('#tap-go'), goText = $('#tap-go-text'), msgEl = $('#tap-msg');
    var result = $('#tap-result'), forEl = $('#tap-for'), appIdEl = $('#tap-appid'), setup = $('#tap-setup');
    var plat = platform(navigator.userAgent, navigator.maxTouchPoints || 0);
    var cfg = null, busy = false, forText = '';

    function msg(text, kind) { msgEl.textContent = text || ''; if (kind) msgEl.setAttribute('data-kind', kind); else msgEl.removeAttribute('data-kind'); }
    function ok(p) { return !!cfg && cfg.ready && p >= cfg.minPence && p <= cfg.maxPence; }
    function refresh() {
      var p = parsePence(amountEl.value);
      go.disabled = busy || !ok(p);
      goText.textContent = ok(p) ? 'Tap to Pay ' + gbp(p) : 'Tap to Pay';
    }
    function el(tag, cls, text) { var e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; }

    function showResult(cb) {
      var att = findAttempt(cb.state);
      var kind = cb.ok ? 'pending' : CANCELLED[cb.code] ? 'cancelled' : 'error';
      var box = el('div', 'tap-res');
      box.setAttribute('data-kind', kind);
      var icon = el('div', 'tap-res-icon', cb.ok ? '…' : kind === 'cancelled' ? '–' : '!');
      var heading = el('h2', null, cb.ok ? 'Payment unconfirmed' : kind === 'cancelled' ? 'Cancelled' : 'Not paid');
      box.append(icon, heading);
      var amount = el('p', 'tap-res-amount', att ? gbp(att.pence) : '');
      box.append(amount, el('p', 'tap-res-note', att && att.note ? att.note : ''));
      var detail = el('p', 'tap-res-detail', kind === 'pending'
        ? (cb.transactionId ? 'Checking with Square…' : 'Check this sale in Square before handing over goods or charging again.')
        : kind === 'cancelled' ? 'Nothing was charged.' : explain(cb.code));
      box.append(detail, el('p', 'tap-res-ref', cb.transactionId ? 'Square ref ' + cb.transactionId : ''));
      var again = el('button', 'ap-pay-btn', kind === 'pending' ? 'Take another payment' : 'Try again');
      again.type = 'button';
      again.addEventListener('click', function () {
        result.hidden = true; result.textContent = '';
        if (kind !== 'pending' && att) amountEl.value = (att.pence / 100).toFixed(2);
        refresh(); amountEl.focus();
      });
      box.append(again);
      result.textContent = ''; result.append(box); result.hidden = false;
      try { result.focus({ preventScroll: true }); window.scrollTo(0, 0); } catch (e) { /* ignore */ }
      if (kind === 'error' && /step 3/.test(detail.textContent) && setup) setup.open = true;
      if (kind === 'pending' && cb.transactionId) {
        fetch('/api/tap-check?id=' + encodeURIComponent(cb.transactionId), { cache: 'no-store' })
          .then(function (r) { return r.json(); })
          .then(function (d) {
            if (d.found && d.paid && att && d.amountPence === att.pence && d.currency === 'GBP') {
              box.setAttribute('data-kind', 'paid');
              icon.textContent = '✓';
              heading.textContent = 'Paid';
              if (d.amountPence) amount.textContent = gbp(d.amountPence);
              detail.textContent = 'Confirmed by Square. The money goes to your Square account.';
            } else if (d.found) {
              detail.textContent = 'Check the amount and payment status in Square before continuing.';
            } else {
              detail.textContent = 'Check this sale in Square before handing over goods or charging again.';
            }
          }, function () { detail.textContent = 'Check this sale in Square before handing over goods or charging again.'; });
      }
    }

    /* 1. Square returning to this page with a result. */
    var cb = parseCallback(location.search);
    if (cb) {
      try { history.replaceState(null, '', location.pathname); } catch (e) { /* ignore */ }
      showResult(cb);
    }

    /* 2. The owner's amount and what it is for. */
    amountEl.addEventListener('input', function () { msg(''); refresh(); });
    forEl.addEventListener('click', function (e) {
      var b = e.target.closest && e.target.closest('[data-for]');
      if (!b) return;
      var on = b.getAttribute('aria-pressed') !== 'true';
      Array.prototype.forEach.call(forEl.querySelectorAll('[data-for]'), function (x) { x.setAttribute('aria-pressed', 'false'); });
      b.setAttribute('aria-pressed', String(on));
      forText = on ? b.getAttribute('data-for') : '';
    });
    var copy = $('#tap-copy');
    if (copy) copy.addEventListener('click', function () {
      var text = (cfg && cfg.callbackUrl) || 'https://aivatrading.uk/merchant-tools/tap';
      var done = function () { copy.textContent = 'Copied ✓'; setTimeout(function () { copy.textContent = 'Copy the address'; }, 1800); };
      if (navigator.clipboard && window.isSecureContext) navigator.clipboard.writeText(text).then(done, function () { window.prompt('Copy:', text); });
      else window.prompt('Copy:', text);
    });

    /* 3. Square details from the server (application ID and the callback address Square must return to). */
    fetch('/api/tap-config', { cache: 'no-store' }).then(function (r) { return r.json(); }).then(function (c) {
      cfg = c || {};
      if (appIdEl) appIdEl.textContent = cfg.applicationId || 'not found yet';
      if (!cfg.ready) msg('Tap to Pay cannot reach your Square account yet. Check that Square is connected in the Aiva Pay dashboard.', 'error');
      else if (plat === 'other') msg('Open this page on your phone (iPhone or Android) to take a contactless payment.');
      refresh();
    }, function () { msg('Could not load. Check the internet connection and reload.', 'error'); });

    /* 4. Tap to Pay: open Square with the amount. Visibility changes are hints only. */
    form.addEventListener('submit', function (e) {
      e.preventDefault();
      var p = parsePence(amountEl.value);
      if (!ok(p)) { msg(cfg && cfg.ready ? 'Type an amount between ' + gbp(cfg.minPence) + ' and ' + gbp(cfg.maxPence) + '.' : 'Tap to Pay is not connected yet.', 'error'); amountEl.focus(); return; }
      if (plat === 'other') { msg('Open this page on your phone (iPhone or Android) to take a contactless payment.', 'error'); return; }
      var state = newState(), note = 'Aiva Tap to Pay' + (forText ? ' · ' + forText : '');
      saveAttempt({ state: state, pence: p, note: forText, at: Date.now() });
      busy = true; refresh(); msg('Opening Square…');
      var left = false;
      var onLeave = function () { left = true; };
      window.addEventListener('pagehide', onLeave);
      var onHide = function () { if (document.visibilityState === 'hidden') left = true; };
      document.addEventListener('visibilitychange', onHide);
      setTimeout(function () {
        document.removeEventListener('visibilitychange', onHide);
        window.removeEventListener('pagehide', onLeave);
        busy = false; refresh();
        if (left || document.hidden) { msg('Check Transactions in Square before charging again.'); return; }
        msg('If Square did not open, accept the Open prompt and check that you are signed in to Square Point of Sale on this phone. Check Transactions before retrying.');
        var guide = $('#tap-browser');
        if (guide) {
          form.appendChild(guide);
          guide.hidden = false;
        }
      }, 6000);
      location.href = plat === 'ios' ? iosUrl(cfg, p, note, state) : androidUrl(cfg, p, note, state);
    });
    window.addEventListener('pageshow', function (ev) { if (ev.persisted) { busy = false; refresh(); } });
    refresh();
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
