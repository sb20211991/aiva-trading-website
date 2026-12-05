/* Aiva Pay page logic: /pay checkout (methods from /api/pay-methods, hosted provider checkout) and /pay-receipt.html.
   Only methods the server reports as active are ever shown. No payment details are entered on aivatrading.uk. */
(function () {
  'use strict';
  var page = document.documentElement.getAttribute('data-aiva-pay');
  var $ = function (s, r) { return (r || document).querySelector(s); };
  var esc = function (s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return '&#' + c.charCodeAt(0) + ';'; }); };
  var gbp = function (p) { return '£' + (p / 100).toLocaleString('en-GB', { minimumFractionDigits: 2, maximumFractionDigits: 2 }); };
  var ORIGIN = location.origin;

  /* Official acceptance marks: drop the brand-supplied SVG into /assets and list it here to replace the text badge. */
  var OFFICIAL_MARKS = {};
  var MARK_LABEL = { visa: 'VISA', mastercard: 'Mastercard', amex: 'AMEX', apple_pay: 'Apple Pay', google_pay: 'G Pay', paypal: 'PayPal',
    alipay: 'Alipay 支付宝', wechat_pay: 'WeChat Pay 微信支付', klarna: 'Klarna', afterpay_clearpay: 'Clearpay', pay_by_bank: 'Bank', BTC: '₿ BTC', ETH: 'Ξ ETH', USDC: 'USDC' };
  function mark(id) {
    if (OFFICIAL_MARKS[id]) return '<span class="ap-mark"><img src="' + esc(OFFICIAL_MARKS[id]) + '" alt="' + esc(MARK_LABEL[id] || id) + '"></span>';
    return '<span class="ap-mark" translate="no">' + esc(MARK_LABEL[id] || id) + '</span>';
  }
  var METHOD = {
    card: { title: 'Card', desc: 'Visa, Mastercard and American Express', marks: ['visa', 'mastercard', 'amex'] },
    afterpay_clearpay: { title: 'Clearpay', desc: 'Pay in 4 interest-free instalments, if eligible', marks: ['afterpay_clearpay'] },
    klarna: { title: 'Klarna', desc: 'Pay later or in instalments, if eligible', marks: ['klarna'] },
    alipay: { title: 'Alipay', desc: 'Pay with the Alipay app', marks: ['alipay'] },
    wechat_pay: { title: 'WeChat Pay', desc: 'Scan with WeChat to pay', marks: ['wechat_pay'] },
    pay_by_bank: { title: 'Pay by bank', desc: 'Secure transfer from your UK bank app', marks: ['pay_by_bank'] },
    paypal: { title: 'PayPal', desc: 'Pay with your PayPal account', marks: ['paypal'] },
    crypto: { title: 'Cryptocurrency', desc: 'Bitcoin, Ethereum, USDC and more via BitPay', marks: [] }
  };

  function msg(text, kind) { var m = $('#ap-msg'); if (m) { m.textContent = text || ''; if (kind) m.setAttribute('data-kind', kind); else m.removeAttribute('data-kind'); } }
  function getJSON(url) {
    return fetch(url, { headers: { Accept: 'application/json' }, cache: 'no-store' }).then(function (r) {
      return r.json().catch(function () { return {}; }).then(function (d) { d.__status = r.status; return d; });
    });
  }

  /* ---------- QR share panel ---------- */
  var qrLink = ORIGIN + '/pay';
  function renderQR(link, label) {
    qrLink = link;
    var box = $('#ap-qr-box'); if (!box || !window.AivaQR) return;
    box.innerHTML = window.AivaQR.svg(link, { label: 'Aiva Pay QR code' });
    $('#ap-qr-url').textContent = link.replace(/^https?:\/\//, '');
    $('#ap-qr-label').textContent = label || 'Universal Aiva Pay QR code';
    var pl = $('#ap-print-label'); if (pl) pl.textContent = label || 'Scan to pay Aiva Trading Limited';
  }
  function qrFileName() { return 'aiva-pay-qr' + (qrLink.indexOf('?') > 0 ? '-' + qrLink.split('?')[1].replace(/[^A-Za-z0-9]+/g, '-').slice(0, 40) : '') ; }
  function bindShare() {
    var copy = $('#ap-copy'), share = $('#ap-share'), png = $('#ap-png'), svg = $('#ap-svg'), print = $('#ap-print');
    if (copy) copy.addEventListener('click', function () {
      (navigator.clipboard ? navigator.clipboard.writeText(qrLink) : Promise.reject()).then(function () { copy.textContent = 'Link copied ✓'; setTimeout(function () { copy.textContent = 'Copy link'; }, 2000); },
        function () { window.prompt('Copy this payment link:', qrLink); });
    });
    if (share) {
      if (!navigator.share) share.hidden = true;
      share.addEventListener('click', function () { navigator.share({ title: 'Pay Aiva Trading Limited', text: 'Secure payment link — Aiva Trading Limited', url: qrLink }).catch(function () {}); });
    }
    if (png) png.addEventListener('click', function () { window.AivaQR.png(qrLink, 1200).then(function (b) { window.AivaQR.download(b, qrFileName() + '.png'); }); });
    if (svg) svg.addEventListener('click', function () { window.AivaQR.download(new Blob([window.AivaQR.svg(qrLink)], { type: 'image/svg+xml' }), qrFileName() + '.svg'); });
    if (print) print.addEventListener('click', function () { window.print(); });
  }

  /* ---------- /pay ---------- */
  function initPay() {
    var q = new URLSearchParams(location.search);
    var requestId = (q.get('r') || '').toUpperCase();
    var fixedPence = null, requestRef = '';
    var amountEl = $('#ap-amount'), refEl = $('#ap-ref'), emailEl = $('#ap-email'), form = $('#ap-form'), btn = $('#ap-pay');
    var methodsEl = $('#ap-methods'), cryptoEl = $('#ap-crypto');
    bindShare();
    renderQR(ORIGIN + '/pay');

    /* ?amount= / ?ref= only pre-fill the form: the customer checks and confirms them. Fixed amounts come only from payment requests. */
    if (q.get('amount') && /^\d{1,6}(\.\d{1,2})?$/.test(q.get('amount'))) amountEl.value = Number(q.get('amount')).toFixed(2);
    if (q.get('ref')) refEl.value = q.get('ref').replace(/[^A-Za-z0-9 _./#-]/g, '').slice(0, 40);
    if (q.get('email')) emailEl.value = q.get('email').slice(0, 254);

    function pence() {
      if (fixedPence) return fixedPence;
      var v = String(amountEl.value || '').replace(/[£,\s]/g, '');
      if (!/^\d{1,6}(\.\d{1,2})?$/.test(v)) return NaN;
      return Math.round(Number(v) * 100);
    }
    /* Public QR codes are only the universal link or an opaque payment-request link; amounts are never encoded in them. */
    var confirmEl = $('#ap-confirm'), confirmText = $('#ap-confirm-text');
    function refreshConfirm() {
      var p = pence();
      confirmText.textContent = (p >= 100 ? 'I confirm I am paying ' + gbp(p) : 'I confirm the amount above') + ' to Aiva Trading Limited' + (refEl.value.trim() ? ' for ' + refEl.value.trim() : '') + '.';
      confirmEl.checked = false;
    }
    amountEl.addEventListener('input', function () { refreshConfirm(); quote(); });
    refEl.addEventListener('input', refreshConfirm);

    var config = null, quoteTimer;
    function quote() {
      clearTimeout(quoteTimer);
      var sel = $('input[name=method]:checked');
      if (!cryptoEl) return;
      if (!sel || sel.value !== 'crypto') { cryptoEl.hidden = true; return; }
      cryptoEl.hidden = false;
      var p = pence();
      if (!(p >= config.minPence && p <= config.maxPence)) { cryptoEl.innerHTML = 'Enter an amount to see the approximate cryptocurrency equivalent. Supported: ' + esc(config.cryptoCurrencies.join(', ')) + '.'; return; }
      quoteTimer = setTimeout(function () {
        getJSON('/api/pay-crypto-quote?amountPence=' + p).then(function (d) {
          if (!d.quotes || !d.quotes.length) { cryptoEl.textContent = 'The exact amount is calculated by BitPay when your invoice opens. Supported: ' + config.cryptoCurrencies.join(', ') + '.'; return; }
          cryptoEl.innerHTML = '<strong>Approximate amount for ' + gbp(p) + '</strong> — the exact amount is locked on your BitPay invoice (usually for 15 minutes).<ul>' +
            d.quotes.map(function (x) { return '<li translate="no">' + mark(x.currency) + ' ' + esc(x.amount) + ' ' + esc(x.currency) + '</li>'; }).join('') + '</ul>';
        });
      }, 300);
    }

    function renderMethods(c) {
      config = c;
      if (!c.ready || !c.methods.length) {
        methodsEl.innerHTML = '';
        $('#ap-unavailable').hidden = false; form.querySelector('.ap-pay-area').hidden = true; return;
      }
      var want = q.get('method');
      methodsEl.innerHTML = '<legend>Choose how to pay</legend>' + c.methods.map(function (m, i) {
        var meta = METHOD[m.id] || { title: m.id, desc: '', marks: [] };
        var marks = meta.marks.slice();
        if (m.id === 'card') marks = marks.concat(c.wallets);
        if (m.id === 'crypto') marks = c.cryptoCurrencies.slice(0, 4);
        var title = m.id === 'card' && c.wallets.length ? 'Card, Apple Pay or Google Pay' : meta.title;
        return '<label class="ap-method"><input type="radio" name="method" value="' + esc(m.id) + '"' + ((want ? want === m.id : i === 0) ? ' checked' : '') + '>' +
          (m.test ? '<span class="ap-test">TEST</span>' : '') + '<b>' + esc(title) + '</b><em>' + esc(meta.desc) + '</em><span class="ap-marks">' + marks.map(mark).join('') + '</span></label>';
      }).join('');
      if (!$('input[name=method]:checked')) methodsEl.querySelector('input').checked = true;
      methodsEl.addEventListener('change', quote);
      amountEl.min = (c.minPence / 100).toFixed(2); amountEl.max = (c.maxPence / 100).toFixed(2);
      quote();
    }

    var loadRequest = requestId ? getJSON('/api/pay-request?id=' + encodeURIComponent(requestId)).then(function (r) {
      if (r.__status !== 200) { msg(r.error || 'This payment link is not valid.', 'error'); btn.disabled = true; return; }
      if (r.status !== 'open') { msg(r.status === 'paid' ? 'This payment request has already been paid. Thank you.' : 'This payment request is no longer available. Please contact Aiva.', r.status === 'paid' ? null : 'error'); btn.disabled = true; }
      requestRef = r.reference || '';
      if (r.amountPence) {
        fixedPence = r.amountPence;
        $('#ap-fixed').hidden = false;
        $('#ap-fixed-amount').textContent = gbp(r.amountPence);
        $('#ap-fixed-ref').textContent = [r.reference, r.description].filter(Boolean).join(' · ') || 'Aiva Trading Limited';
        $('#ap-amount-field').hidden = true;
      }
      if (r.reference) { refEl.value = r.reference; refEl.readOnly = true; }
      renderQR(ORIGIN + '/pay?r=' + r.id, 'QR for payment request ' + r.id + (r.amountPence ? ' · ' + gbp(r.amountPence) : ''));
      refreshConfirm();
    }) : Promise.resolve();
    refreshConfirm();

    Promise.all([getJSON('/api/pay-methods'), loadRequest]).then(function (res) { renderMethods(res[0]); },
      function () { msg('Payment options could not be loaded. Check your connection and reload.', 'error'); });

    function sessionKey(sig) {
      var store = {};
      try { store = JSON.parse(sessionStorage.getItem('aiva-pay-keys') || '{}'); } catch (e) { store = {}; }
      if (!store[sig]) {
        store[sig] = (crypto.randomUUID ? crypto.randomUUID() : String(Date.now()) + '-' + Math.random().toString(36).slice(2) + Math.random().toString(36).slice(2));
        try { sessionStorage.setItem('aiva-pay-keys', JSON.stringify(store)); } catch (e) { /* private mode */ }
      }
      return store[sig];
    }

    form.addEventListener('submit', function (e) {
      e.preventDefault();
      var sel = $('input[name=method]:checked');
      if (!sel) { msg('Choose a payment method.', 'error'); return; }
      var p = pence();
      if (!fixedPence && !(p >= config.minPence && p <= config.maxPence)) {
        msg('Enter an amount between ' + gbp(config.minPence) + ' and ' + gbp(config.maxPence) + '.', 'error'); amountEl.focus(); return;
      }
      if (!confirmEl.checked) { msg('Please tick the box to confirm the amount and payee.', 'error'); confirmEl.focus(); return; }
      var body = { method: sel.value, amountPence: p, reference: refEl.value.trim(), email: emailEl.value.trim(), requestId: requestId || undefined,
        confirmed: true, confirmedAmountPence: p };
      body.key = sessionKey([body.method, p, body.reference, requestId, body.email].join('|'));
      btn.disabled = true; msg('Opening the secure payment page…');
      fetch('/api/pay-checkout', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
        .then(function (r) { return r.json().catch(function () { return {}; }).then(function (d) { d.__status = r.status; return d; }); })
        .then(function (d) {
          if (d.url) { location.assign(d.url); return; }
          if (d.paid && d.orderId) { location.assign('/pay-receipt.html?id=' + encodeURIComponent(d.orderId)); return; }
          btn.disabled = false; msg(d.error || 'Payment could not be started. Please try again.', 'error');
        }, function () { btn.disabled = false; msg('Network error. Check your connection and try again.', 'error'); });
    });
    window.addEventListener('pageshow', function (ev) { if (ev.persisted) { btn.disabled = false; msg(''); } });
  }

  /* ---------- /pay-receipt.html ---------- */
  function initReceipt() {
    var q = new URLSearchParams(location.search);
    var id = q.get('id') || q.get('orderId') || '';
    var out = $('#ap-receipt'), tries = 0;
    var LABEL = { paid: 'Paid', pending: 'Waiting for payment', confirming: 'Confirming payment…', failed: 'Not completed', expired: 'Expired', refunded: 'Refunded' };
    var NOTE = {
      paid: 'Thank you. Your payment to Aiva Trading Limited has been received and verified. A receipt is also sent by the payment provider when you gave your email.',
      pending: 'We have not received a confirmed payment yet. If you have just paid, this page updates automatically.',
      confirming: 'Your payment has been submitted and is being confirmed by the provider (for cryptocurrency this can take a few network confirmations). This page updates automatically.',
      failed: 'This payment was not completed and you have not been charged by Aiva. You can try again.',
      expired: 'This payment session expired before payment was confirmed. If you sent funds, contact Aiva with the reference below.',
      refunded: 'This payment has been refunded.'
    };
    var METHOD_NAME = { card: 'Card / Apple Pay / Google Pay', paypal: 'PayPal', crypto: 'Cryptocurrency', alipay: 'Alipay', wechat_pay: 'WeChat Pay', klarna: 'Klarna', afterpay_clearpay: 'Clearpay', pay_by_bank: 'Bank payment' };
    if (!/^[A-Za-z0-9_-]{8,191}$/.test(id)) { out.innerHTML = '<p>Missing payment reference. <a href="/pay">Return to Aiva Pay</a>.</p>'; return; }
    function show(d) {
      var s = d.status;
      out.innerHTML = '<span class="ap-status" data-s="' + esc(s) + '">' + esc(LABEL[s] || s) + '</span>' + (d.test ? ' <span class="ap-mark">TEST</span>' : '') +
        '<p>' + esc(NOTE[s] || '') + '</p><dl>' +
        '<dt>Amount</dt><dd>' + gbp(d.amountPence) + (d.refundedPence ? ' (refunded ' + gbp(d.refundedPence) + ')' : '') + '</dd>' +
        (d.reference ? '<dt>Your reference</dt><dd translate="no">' + esc(d.reference) + '</dd>' : '') +
        '<dt>Method</dt><dd>' + esc(METHOD_NAME[d.method] || d.method) + (d.crypto ? ' (' + esc(d.crypto) + ')' : '') + '</dd>' +
        '<dt>Payment ID</dt><dd translate="no">' + esc(d.id) + '</dd>' +
        '<dt>Date</dt><dd>' + new Date((d.paidAt || d.createdAt) * 1000).toLocaleString('en-GB', { dateStyle: 'medium', timeStyle: 'short' }) + '</dd>' +
        '<dt>Paid to</dt><dd>Aiva Trading Limited (Company No. 17485509)</dd></dl>';
      $('#ap-retry').hidden = !(s === 'failed' || s === 'expired');
      var paid = s === 'paid' || s === 'refunded';
      $('#ap-title').textContent = paid ? 'Payment receipt' : 'Payment status';
      $('#ap-print').hidden = !paid;
      if (d.requestId) $('#ap-retry').href = '/pay?r=' + encodeURIComponent(d.requestId);
      return s === 'pending' || s === 'confirming';
    }
    (function poll() {
      getJSON('/api/pay-status?id=' + encodeURIComponent(id)).then(function (d) {
        if (d.__status !== 200) { out.innerHTML = '<p>' + esc(d.error || 'Payment not found.') + ' <a href="/pay">Return to Aiva Pay</a>.</p>'; return; }
        if (show(d) && ++tries < 60) setTimeout(poll, tries < 15 ? 4000 : 10000);
      }, function () { if (++tries < 60) setTimeout(poll, 6000); });
    })();
    var pr = $('#ap-print'); if (pr) pr.addEventListener('click', function () { window.print(); });
  }

  if (page === 'pay') initPay();
  else if (page === 'receipt') initReceipt();
})();
