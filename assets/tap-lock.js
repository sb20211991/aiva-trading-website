(async () => {
  if (location.origin !== 'https://aivatrading.uk') {
    location.replace('https://aivatrading.uk/merchant-tools/tap' + location.search);
    return;
  }
  const script = document.currentScript.dataset.script;
  const el = id => document.getElementById(id);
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
