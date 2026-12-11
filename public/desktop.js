'use strict';
// Desktop window chrome. When Orrery runs in its own window (the WebView2 host), there is no Windows
// title bar: this draws Orrery's own, with minimise / maximise / close, and hands dragging, double-click
// and edge resizing back to Windows so snapping and resizing behave natively. In a browser it does nothing.
(() => {
  const host = window.chrome && window.chrome.webview;
  if (!host) return;
  const send = (m) => host.postMessage(m);
  const root = document.documentElement;
  root.classList.add('desktop');

  const svg = (d) => `<svg viewBox="0 0 10 10" width="10" height="10" aria-hidden="true">${d}</svg>`;
  const ICON = {
    min: svg('<path d="M0 5.5h10" stroke="currentColor" stroke-width="1"/>'),
    max: svg('<rect x=".5" y=".5" width="9" height="9" rx="1.2" fill="none" stroke="currentColor" stroke-width="1"/>'),
    restore: svg('<path d="M2.5 2.5V1.6c0-.6.5-1.1 1.1-1.1h4.8c.6 0 1.1.5 1.1 1.1v4.8c0 .6-.5 1.1-1.1 1.1h-.9" fill="none" stroke="currentColor" stroke-width="1"/><rect x=".5" y="2.5" width="7" height="7" rx="1.1" fill="none" stroke="currentColor" stroke-width="1"/>'),
    close: svg('<path d="M.6.6l8.8 8.8M9.4.6L.6 9.4" stroke="currentColor" stroke-width="1.05"/>'),
  };

  const bar = document.createElement('div');
  bar.id = 'titlebar';
  bar.innerHTML = `
    <div class="tb-left"><span class="tb-logo"></span><span class="tb-name">Orrery</span><span class="tb-crumb" id="tbCrumb"></span></div>
    <div class="tb-buttons">
      <button class="tb-btn" data-w="min" title="Minimise" tabindex="-1">${ICON.min}</button>
      <button class="tb-btn" data-w="max" title="Maximise" tabindex="-1">${ICON.max}</button>
      <button class="tb-btn tb-close" data-w="close" title="Close" tabindex="-1">${ICON.close}</button>
    </div>`;
  document.body.prepend(bar);

  // window buttons
  bar.querySelectorAll('.tb-btn').forEach((b) => {
    b.addEventListener('mousedown', (e) => e.stopPropagation());
    b.addEventListener('click', () => send(b.dataset.w));
  });

  // drag the window by its title bar; a quick second press toggles maximise (like a double-click)
  let lastDown = 0, lastX = 0, lastY = 0;
  bar.addEventListener('mousedown', (e) => {
    if (e.button !== 0) return;
    const now = performance.now(), again = now - lastDown < 380 && Math.abs(e.screenX - lastX) < 6 && Math.abs(e.screenY - lastY) < 6;
    lastDown = again ? 0 : now; lastX = e.screenX; lastY = e.screenY;
    e.preventDefault();
    send(again ? 'max' : 'drag');
  });

  // invisible resize edges and corners around the window
  for (const d of ['t', 'b', 'l', 'r', 'tl', 'tr', 'bl', 'br']) {
    const h = document.createElement('div'); h.className = 'rz rz-' + d;
    h.addEventListener('mousedown', (e) => { if (e.button === 0) { e.preventDefault(); send('resize:' + d); } });
    document.body.append(h);
  }

  // maximised / normal state from the window
  const maxBtn = bar.querySelector('[data-w="max"]');
  host.addEventListener('message', (e) => {
    if (typeof e.data !== 'string' || !e.data.startsWith('state:')) return;
    const max = e.data === 'state:max';
    root.classList.toggle('win-max', max);
    maxBtn.innerHTML = max ? ICON.restore : ICON.max; maxBtn.title = max ? 'Restore' : 'Maximise';
  });
  send('hello');

  // breadcrumb: vault › note, inside the app only (the window title stays "Orrery" so note titles never
  // show up in the taskbar or Alt+Tab). Read from the app's own UI, so the app code needs no changes.
  const crumb = bar.querySelector('#tbCrumb');
  let lastCrumb = null;
  setInterval(() => {
    const app = document.getElementById('app');
    let c = '';
    if (app && !app.hidden) {
      const v = (document.getElementById('vaultLabel') || {}).textContent || '';
      const nv = document.getElementById('noteView'), t = document.getElementById('titleInput');
      c = v + (nv && !nv.hidden && t && t.value ? '  ›  ' + t.value : '  ›  Galaxy');
    }
    if (c !== lastCrumb) { crumb.textContent = c; lastCrumb = c; }
  }, 300);
})();
