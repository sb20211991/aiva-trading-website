(() => {
  const base = 'https://aivatrading.uk';
  let link;
  async function refresh() {
    link?.remove();
    try {
      const response = await fetch(base + '/api/tap-session', {credentials:'include', cache:'no-store'});
      if (response.status !== 204) return;
      link?.remove();
      link = document.createElement('a');
      link.href = base + '/merchant-tools/tap';
      link.textContent = 'Tap to Pay';
      link.style.cssText = 'position:fixed;left:12px;bottom:calc(84px + env(safe-area-inset-bottom));z-index:9999;padding:12px 16px;border-radius:24px;background:#173d33;color:white;font:bold 15px system-ui;text-decoration:none';
      document.body.append(link);
    } catch {}
  }
  addEventListener('pageshow', refresh);
  addEventListener('focus', refresh);
  setInterval(() => { if (link?.isConnected && !document.hidden) refresh(); }, 30000);
})();
