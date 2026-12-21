(async () => {
  if (location.origin !== 'https://aivatrading.uk') {
    location.replace('https://aivatrading.uk/merchant-tools/tap' + location.search);
    return;
  }
  const script = document.currentScript.dataset.script;
  const el = id => document.getElementById(id);
  // Keep credentials, payment details and Square return data out of shared links.
  const ua = navigator.userAgent;
  const ios = /iPhone|iPad|iPod/i.test(ua) || (/Macintosh/i.test(ua) && navigator.maxTouchPoints > 1);
  const browser = ios ? 'Safari' : 'Chrome';
  const embedded = /FBAN|FBAV|FB_IAB|FB4A|MessengerForiOS|Instagram|; wv\)/i.test(ua)
    || (ios && /AppleWebKit/i.test(ua) && !/Safari\//i.test(ua) && !navigator.standalone);
  const guide = el('tap-browser');
  if (guide) {
    el('tap-browser-title').textContent = 'Open Tap to Pay in ' + browser;
    el('tap-browser-help').textContent = 'Messenger and other in-app browsers can block Square. Tap ⋯ and choose Open in browser, or copy this link and paste it into ' + browser + '. Unlock there if asked and enter the amount.';
    const copy = el('tap-browser-copy');
    copy.textContent = 'Copy link for ' + browser;
    copy.onclick = async () => {
      const url = 'https://aivatrading.uk/merchant-tools/tap';
      try {
        await navigator.clipboard.writeText(url);
        copy.textContent = 'Copied ✓ Paste into ' + browser;
      } catch {
        window.prompt('Copy this link into ' + browser, url);
      }
    };
    if (embedded && !new URLSearchParams(location.search).has('data') &&
        !/com\.squareup\.pos\./.test(location.search)) {
      guide.hidden = false;
      if (/FBAN|FBAV|FB_IAB|FB4A|MessengerForiOS|Instagram/i.test(ua)) return;
    }
  }
  const check = async (method = 'GET', headers = {}) =>
    (await fetch('/api/tap-session', {method, headers, cache:'no-store', redirect:'error'})).status === 204;
  const locked = () => check().catch(() => false).then(ok => !ok);
  if (await locked()) {
    el('tap-lock').hidden = false;
    el('unlock').onsubmit = async event => {
      event.preventDefault();
      const auth = 'Bearer ' + el('key').value;
      el('key').value = '';
      if (await check('POST', {Authorization:auth}).catch(() => false) && !await locked()) location.reload();
      else el('feedback').textContent = 'Could not unlock. Check your merchant key and browser cookies.';
    };
    return;
  }
  el('tap-lock').remove();
  el('till').replaceWith(el('till').content.cloneNode(true));
  el('lock-now').onclick = async () => {
    if (await check('DELETE').catch(() => false)) location.reload();
    else el('lock-now').textContent = 'Lock failed. Try again';
  };
  const verify = async () => { if (await locked()) location.reload(); };
  addEventListener('pageshow', e => { if (e.persisted) verify(); });
  addEventListener('focus', verify);
  setInterval(verify, 30000);
  document.head.appendChild(Object.assign(document.createElement('script'), {src:script}));
})();
