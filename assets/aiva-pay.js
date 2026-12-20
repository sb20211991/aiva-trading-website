/* Aiva Pay page logic: /pay checkout (methods from /api/pay-methods, hosted provider checkout or bank transfer details)
   and /pay-receipt.html. Only methods the server reports as active are ever shown. No card details or bank logins are
   entered on aivatrading.uk.
   /pay has two parts: 1 Customer payment (what it is for, agreed amount, reference) and 2 Emergency payment (anyone, any
   amount). /pay#emergency or /pay?part=emergency opens part 2; the universal QR code (/pay) opens part 1. */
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
    alipay: 'Alipay 支付宝', wechat_pay: 'WeChat Pay 微信支付', klarna: 'Klarna', afterpay_clearpay: 'Clearpay', pay_by_bank: 'Bank', any_uk_bank: 'Any UK bank',
    BTC: '₿ BTC', ETH: 'Ξ ETH', USDC: 'USDC' };
  function mark(id) {
    if (OFFICIAL_MARKS[id]) return '<span class="ap-mark"><img src="' + esc(OFFICIAL_MARKS[id]) + '" alt="' + esc(MARK_LABEL[id] || id) + '"></span>';
    return '<span class="ap-mark" translate="no">' + esc(MARK_LABEL[id] || id) + '</span>';
  }
  var METHOD = {
    bank_transfer: { title: 'Bank transfer', desc: 'Any UK bank · no fees · pay in your banking app', marks: ['any_uk_bank'] },
    card: { title: 'Card', desc: 'Visa, Mastercard and American Express', marks: ['visa', 'mastercard', 'amex'] },
    afterpay_clearpay: { title: 'Clearpay', desc: 'Pay in 4 interest-free instalments, if eligible', marks: ['afterpay_clearpay'] },
    klarna: { title: 'Klarna', desc: 'Pay later or in instalments, if eligible', marks: ['klarna'] },
    alipay: { title: 'Alipay', desc: 'Pay with the Alipay app', marks: ['alipay'] },
    wechat_pay: { title: 'WeChat Pay', desc: 'Scan with WeChat to pay', marks: ['wechat_pay'] },
    pay_by_bank: { title: 'Pay by bank', desc: 'Secure transfer from your UK bank app', marks: ['pay_by_bank'] },
    paypal: { title: 'PayPal', desc: 'Pay with your PayPal account', marks: ['paypal'] },
    crypto: { title: 'Cryptocurrency', desc: 'Bitcoin, Ethereum, USDC and more via BitPay', marks: [] }
  };
  /* What a part-1 customer payment is for (the server accepts only these ids). */
  var PURPOSE = { haircut: 'Haircut', aiva_app: 'Aiva Super App', online_work: 'Online job', physical_work: 'Physical job', order: 'Order or invoice', other: 'Other' };

  function msg(text, kind) { var m = $('#ap-msg'); if (m) { m.textContent = text || ''; if (kind) m.setAttribute('data-kind', kind); else m.removeAttribute('data-kind'); } }
  function getJSON(url) {
    return fetch(url, { headers: { Accept: 'application/json' }, cache: 'no-store' }).then(function (r) {
      return r.json().catch(function () { return {}; }).then(function (d) { d.__status = r.status; return d; });
    });
  }

  /* ---------- Bank transfer details (shown on /pay after confirming, and on the receipt until paid) ---------- */
  function copyText(text, btn) {
    var done = function () {
      if (!btn) return;
      btn.setAttribute('data-label', btn.getAttribute('data-label') || btn.textContent);
      btn.textContent = 'Copied ✓'; btn.classList.add('done');
      setTimeout(function () { btn.textContent = btn.getAttribute('data-label'); btn.classList.remove('done'); }, 1800);
    };
    if (navigator.clipboard && window.isSecureContext) navigator.clipboard.writeText(text).then(done, function () { window.prompt('Copy:', text); });
    else window.prompt('Copy:', text);
  }
  function bindCopy(root) {
    root.addEventListener('click', function (e) {
      var b = e.target.closest && e.target.closest('[data-copy]');
      if (b && root.contains(b)) copyText(b.getAttribute('data-copy'), b);
    });
  }
  function bankBlock(b, orderId, withSent) {
    var rows = [
      ['Account name', b.accountName, b.accountName],
      ['Sort code', b.sortCode, String(b.sortCode).replace(/\D/g, '')],
      ['Account number', b.accountNumber, b.accountNumber],
      ['Payment reference', b.reference, b.reference],
      ['Amount', gbp(b.amountPence), (b.amountPence / 100).toFixed(2)]
    ];
    var all = b.accountName + '\nSort code: ' + b.sortCode + '\nAccount number: ' + b.accountNumber + '\nReference: ' + b.reference + '\nAmount: ' + gbp(b.amountPence);
    return '<div class="ap-bank-head"><span class="ap-mark">Any UK bank · no fees</span><strong>Send ' + esc(gbp(b.amountPence)) + ' by bank transfer</strong></div>' +
      '<p>Open your banking app, choose <b>Pay someone new</b> (or <b>New payee</b>) and copy these details in.</p>' +
      '<dl class="ap-bank-list">' + rows.map(function (r) {
        return '<div><dt>' + esc(r[0]) + '</dt><dd translate="no"' + (r[0] === 'Account name' ? ' class="ap-name"' : '') + '>' + esc(r[1]) + '</dd><button type="button" class="ap-copy" data-copy="' + esc(r[2]) +
          '" aria-label="Copy ' + esc(r[0].toLowerCase()) + '">Copy</button></div>';
      }).join('') + '</dl>' +
      '<button type="button" class="ap-btn2 ap-copy-all" data-copy="' + esc(all) + '">Copy all details</button>' +
      '<ol class="ap-steps"><li><b>1</b><span>Your bank checks the name. It should match <strong>' + esc(b.accountName) + '</strong>.</span></li>' +
      '<li><b>2</b><span>Enter the reference <strong translate="no">' + esc(b.reference) + '</strong> so we can match your payment.</span></li>' +
      '<li><b>3</b><span>Confirm the payment in your banking app.</span></li></ol>' +
      (withSent ? '<a class="ap-pay-btn ap-sent" href="/pay-receipt.html?id=' + encodeURIComponent(orderId) + '">I’ve sent the payment</a>' : '') +
      '<p class="ap-bank-warn">Aiva will never ask you to pay into different details. If anything looks different, stop and email ' +
      '<a href="mailto:chia@aivatrading.uk?subject=Aiva%20Pay%20bank%20transfer">chia@aivatrading.uk</a>.</p>';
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
    /* The owner's private QR (/pay?k=…) unlocks bank transfer. The key is kept for this tab only and removed from the
       address bar, so a customer who copies or shares the page address does not pass the private link on. */
    var privateKey = '';
    if (/^[a-z2-9]{22,64}$/.test(q.get('k') || '')) {
      privateKey = q.get('k');
      try { sessionStorage.setItem('aiva-pay-private', privateKey); } catch (e) { /* private mode */ }
      q.delete('k');
      try { history.replaceState(null, '', location.pathname + (q.toString() ? '?' + q.toString() : '') + location.hash); } catch (e) { /* ignore */ }
    } else {
      try { privateKey = sessionStorage.getItem('aiva-pay-private') || ''; } catch (e) { privateKey = ''; }
    }
    var requestId = (q.get('r') || '').toUpperCase();
    var fixedPence = null, requestRef = '';
    var amountEl = $('#ap-amount'), refEl = $('#ap-ref'), emailEl = $('#ap-email'), form = $('#ap-form'), btn = $('#ap-pay');
    var methodsEl = $('#ap-methods'), cryptoEl = $('#ap-crypto'), bankEl = $('#ap-bank');
    var partsEl = $('#ap-parts'), purposeEl = $('#ap-purpose'), purposeField = $('#ap-purpose-field'), refLabel = $('#ap-ref-label'), amountHelp = $('#ap-amount-help');
    bindShare();
    renderQR(ORIGIN + '/pay');
    if (bankEl) bindCopy(bankEl);

    /* ?amount= / ?ref= / ?for= only pre-fill the form: the customer checks and confirms them. Fixed amounts come only from payment requests. */
    if (q.get('amount') && /^\d{1,7}(\.\d{1,2})?$/.test(q.get('amount'))) amountEl.value = Number(q.get('amount')).toFixed(2);
    if (q.get('ref')) refEl.value = q.get('ref').replace(/[^A-Za-z0-9 _./#-]/g, '').slice(0, 40);
    if (q.get('email')) emailEl.value = q.get('email').slice(0, 254);
    if (purposeEl && PURPOSE[q.get('for') || '']) purposeEl.value = q.get('for');

    function pence() {
      if (fixedPence) return fixedPence;
      var v = String(amountEl.value || '').replace(/[£,\s]/g, '');
      if (!/^\d{1,7}(\.\d{1,2})?$/.test(v)) return NaN;
      return Math.round(Number(v) * 100);
    }

    /* Part 1 (customer) or part 2 (emergency: anyone, any amount). Payment requests are always part 1. */
    var PART = {
      customer: { help: 'Enter the amount agreed with Aiva.', ref: 'Order or invoice reference', ph: 'e.g. INV-1001' },
      emergency: { help: 'Enter any amount you want to pay.', ref: 'Your name or a short note', ph: 'e.g. Sam, taxi fare' }
    };
    var part = (q.get('part') || location.hash.slice(1)) === 'emergency' && !requestId ? 'emergency' : 'customer';
    function partUrl() {
      var s = new URLSearchParams(location.search); s.delete('part');
      var qs = s.toString();
      return location.pathname + (qs ? '?' + qs : '') + (part === 'emergency' ? '#emergency' : '');
    }
    function setPart(p, byUser) {
      part = p === 'emergency' && !requestId ? 'emergency' : 'customer';
      if (partsEl) {
        partsEl.hidden = !!requestId;
        Array.prototype.forEach.call(partsEl.querySelectorAll('[data-part]'), function (b) { b.setAttribute('aria-pressed', String(b.getAttribute('data-part') === part)); });
      }
      if (purposeField) purposeField.hidden = part !== 'customer' || !!requestId;
      if (amountHelp) amountHelp.textContent = PART[part].help;
      if (refLabel) refLabel.textContent = PART[part].ref;
      if (!refEl.readOnly) refEl.placeholder = PART[part].ph;
      if (byUser) {
        try { history.replaceState(null, '', partUrl()); } catch (e) { /* older browsers */ }
        if (!fixedPence) amountEl.focus();
      }
      refreshConfirm();
    }

    /* Public QR codes are only the universal link or an opaque payment-request link; amounts are never encoded in them. */
    var confirmEl = $('#ap-confirm'), confirmText = $('#ap-confirm-text');
    function refreshConfirm() {
      var p = pence(), note = refEl.value.trim();
      confirmText.textContent = (p >= 100 ? 'I confirm I am paying ' + gbp(p) : 'I confirm the amount above') + ' to Aiva Trading Limited' +
        (note ? (part === 'emergency' ? ' (' + note + ')' : ' for ' + note) : '') + '.';
      confirmEl.checked = false;
    }
    amountEl.addEventListener('input', function () { refreshConfirm(); quote(); });
    refEl.addEventListener('input', refreshConfirm);
    if (partsEl) partsEl.addEventListener('click', function (e) { var b = e.target.closest && e.target.closest('[data-part]'); if (b) setPart(b.getAttribute('data-part'), true); });
    window.addEventListener('hashchange', function () { setPart(location.hash === '#emergency' ? 'emergency' : 'customer'); });

    var config = null, quoteTimer;
    /* Bank transfers have no Aiva maximum (the payer's bank applies its own limit); other methods use the card limit. */
    function maxPenceFor() {
      var sel = $('input[name=method]:checked');
      return sel && sel.value === 'bank_transfer' && config.bankMaxPence ? config.bankMaxPence : config.maxPence;
    }
    function syncMax() { if (config) { amountEl.min = (config.minPence / 100).toFixed(2); amountEl.max = (maxPenceFor() / 100).toFixed(2); } }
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
      methodsEl.addEventListener('change', function () { quote(); syncMax(); });
      syncMax();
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
    setPart(part);

    Promise.all([getJSON('/api/pay-methods' + (privateKey ? '?k=' + encodeURIComponent(privateKey) : '')), loadRequest]).then(function (res) { renderMethods(res[0]); },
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

    /* Bank transfer: show Aiva's details and the unique reference here; the customer pays in their own banking app. */
    function showBank(b, orderId) {
      if (!bankEl) return;
      bankEl.innerHTML = bankBlock(b, orderId, true) + '<button type="button" class="ap-btn2 ap-back" id="ap-bank-back">Change the amount or payment method</button>';
      form.hidden = true;
      if (partsEl) partsEl.hidden = true;
      bankEl.hidden = false;
      $('#ap-bank-back').addEventListener('click', function () {
        bankEl.hidden = true; bankEl.innerHTML = ''; form.hidden = false;
        if (partsEl) partsEl.hidden = !!requestId;
      });
      try { bankEl.focus({ preventScroll: true }); bankEl.scrollIntoView({ block: 'start', behavior: 'smooth' }); } catch (e) { /* ignore */ }
    }

    form.addEventListener('submit', function (e) {
      e.preventDefault();
      var sel = $('input[name=method]:checked');
      if (!sel) { msg('Choose a payment method.', 'error'); return; }
      var p = pence(), max = maxPenceFor();
      if (!fixedPence && !(p >= config.minPence && p <= max)) {
        msg('Enter an amount between ' + gbp(config.minPence) + ' and ' + gbp(max) + '.', 'error'); amountEl.focus(); return;
      }
      if (!confirmEl.checked) { msg('Please tick the box to confirm the amount and payee.', 'error'); confirmEl.focus(); return; }
      var purpose = part === 'customer' && !requestId && purposeEl ? purposeEl.value : '';
      var body = { method: sel.value, amountPence: p, reference: refEl.value.trim(), email: emailEl.value.trim(), requestId: requestId || undefined,
        part: part, purpose: purpose || undefined, privateKey: sel.value === 'bank_transfer' ? privateKey : undefined, confirmed: true, confirmedAmountPence: p };
      body.key = sessionKey([body.method, p, body.reference, requestId, body.email, part, purpose].join('|'));
      btn.disabled = true; msg(sel.value === 'bank_transfer' ? 'Preparing your bank transfer details…' : 'Opening the secure payment page…');
      fetch('/api/pay-checkout', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
        .then(function (r) { return r.json().catch(function () { return {}; }).then(function (d) { d.__status = r.status; return d; }); })
        .then(function (d) {
          if (d.bank && d.orderId) { btn.disabled = false; msg(''); showBank(d.bank, d.orderId); return; }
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
    var out = $('#ap-receipt'), tries = 0, last = '';
    var LABEL = { paid: 'Paid', pending: 'Waiting for payment', confirming: 'Confirming payment…', failed: 'Not completed', expired: 'Expired', refunded: 'Refunded' };
    var NOTE = {
      paid: 'Thank you. Your payment to Aiva Trading Limited has been received and verified. A receipt is also sent by the payment provider when you gave your email.',
      pending: 'We have not received a confirmed payment yet. If you have just paid, this page updates automatically.',
      confirming: 'Your payment has been submitted and is being confirmed by the provider (for cryptocurrency this can take a few network confirmations). This page updates automatically.',
      failed: 'This payment was not completed and you have not been charged by Aiva. You can try again.',
      expired: 'This payment session expired before payment was confirmed. If you sent funds, contact Aiva with the reference below.',
      refunded: 'This payment has been refunded.'
    };
    var BANK_NOTE = {
      pending: 'Send the transfer from your banking app using the details below. We mark it paid as soon as it reaches Aiva’s account, and this page updates by itself.',
      paid: 'Thank you. Your bank transfer to Aiva Trading Limited has arrived and been confirmed.',
      failed: 'We have not received this bank transfer. If you sent it, email chia@aivatrading.uk with the payment reference.'
    };
    var METHOD_NAME = { bank_transfer: 'Bank transfer', card: 'Card / Apple Pay / Google Pay', paypal: 'PayPal', crypto: 'Cryptocurrency', alipay: 'Alipay', wechat_pay: 'WeChat Pay', klarna: 'Klarna', afterpay_clearpay: 'Clearpay', pay_by_bank: 'Bank payment' };
    if (!/^[A-Za-z0-9_-]{8,191}$/.test(id)) { out.innerHTML = '<p>Missing payment reference. <a href="/pay">Return to Aiva Pay</a>.</p>'; return; }
    bindCopy(out);
    function show(d) {
      var s = d.status, bank = d.method === 'bank_transfer';
      var sig = JSON.stringify([s, d.refundedPence, !!d.bank]);
      if (sig !== last) {
        last = sig;
        var label = bank && s === 'pending' ? 'Waiting for your bank transfer' : (LABEL[s] || s);
        out.innerHTML = '<span class="ap-status" data-s="' + esc(s) + '">' + esc(label) + '</span>' + (d.test ? ' <span class="ap-mark">TEST</span>' : '') +
          '<p>' + esc((bank && BANK_NOTE[s]) || NOTE[s] || '') + '</p><dl>' +
          '<dt>Amount</dt><dd>' + gbp(d.amountPence) + (d.refundedPence ? ' (refunded ' + gbp(d.refundedPence) + ')' : '') + '</dd>' +
          (d.part === 'emergency' ? '<dt>Type</dt><dd>Emergency payment</dd>' : d.purpose && PURPOSE[d.purpose] ? '<dt>Payment for</dt><dd>' + esc(PURPOSE[d.purpose]) + '</dd>' : '') +
          (d.reference ? '<dt>Your reference</dt><dd translate="no">' + esc(d.reference) + '</dd>' : '') +
          '<dt>Method</dt><dd>' + esc(METHOD_NAME[d.method] || d.method) + (d.crypto ? ' (' + esc(d.crypto) + ')' : '') + '</dd>' +
          '<dt>Payment ID</dt><dd translate="no">' + esc(d.id) + '</dd>' +
          '<dt>Date</dt><dd>' + new Date((d.paidAt || d.createdAt) * 1000).toLocaleString('en-GB', { dateStyle: 'medium', timeStyle: 'short' }) + '</dd>' +
          '<dt>Paid to</dt><dd>Aiva Trading Limited (Company No. 17485509)</dd></dl>' +
          (d.bank ? '<div class="ap-bank">' + bankBlock(d.bank, d.id, false) + '</div>' : '');
        $('#ap-retry').hidden = !(s === 'failed' || s === 'expired');
        var paid = s === 'paid' || s === 'refunded';
        $('#ap-title').textContent = paid ? 'Payment receipt' : 'Payment status';
        $('#ap-print').hidden = !paid;
        if (d.requestId) $('#ap-retry').href = '/pay?r=' + encodeURIComponent(d.requestId);
      }
      return s === 'pending' || s === 'confirming';
    }
    (function poll() {
      getJSON('/api/pay-status?id=' + encodeURIComponent(id)).then(function (d) {
        if (d.__status !== 200) { out.innerHTML = '<p>' + esc(d.error || 'Payment not found.') + ' <a href="/pay">Return to Aiva Pay</a>.</p>'; return; }
        /* Bank transfers are confirmed by Aiva when they arrive, so the page keeps checking for longer. */
        var bank = d.method === 'bank_transfer';
        if (show(d) && ++tries < (bank ? 120 : 60)) setTimeout(poll, bank ? 15000 : tries < 15 ? 4000 : 10000);
      }, function () { if (++tries < 60) setTimeout(poll, 6000); });
    })();
    var pr = $('#ap-print'); if (pr) pr.addEventListener('click', function () { window.print(); });
  }

  if (page === 'pay') initPay();
  else if (page === 'receipt') initReceipt();
})();
