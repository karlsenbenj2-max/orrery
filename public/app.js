(function () {
  'use strict';
  const $ = (s) => document.querySelector(s);
  const h = (tag, props = {}, ...kids) => {
    const el = document.createElement(tag);
    for (const [k, v] of Object.entries(props || {})) {
      if (k === 'class') el.className = v; else if (k === 'text') el.textContent = v;
      else if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
      else if (k === 'style') Object.assign(el.style, v);
      else if (v !== undefined && v !== null && v !== false) el.setAttribute(k, v === true ? '' : v);
    }
    for (const c of kids.flat()) if (c != null) el.append(c.nodeType ? c : document.createTextNode(String(c)));
    return el;
  };
  const hash = (s) => { let x = 2166136261; for (let i = 0; i < s.length; i++) { x ^= s.charCodeAt(i); x = Math.imul(x, 16777619); } return x >>> 0; };
  const hueOf = (n) => (n.tags && n.tags[0] ? hash(n.tags[0]) % 360 : 195 + (hash(n.id) % 50));
  const fmtK = (n) => (n >= 1000 ? (n / 1000).toFixed(1) + 'k' : String(n));
  const tok = (s) => Math.ceil((s || '').length / 4);
  const ago = (t) => { const s = (Date.now() - t) / 1000; return s < 60 ? 'just now' : s < 3600 ? Math.floor(s / 60) + 'm ago' : s < 86400 ? Math.floor(s / 3600) + 'h ago' : new Date(t).toLocaleDateString(); };

  const S = {
    token: sessionStorage.getItem('orrery.t') || '', vault: sessionStorage.getItem('orrery.v') || '',
    idx: null, notes: new Map(), cur: null, body: '', dirty: false, mode: localStorage.getItem('orrery.mode') || 'split',
    tab: 'outline', collapsed: new Set(JSON.parse(localStorage.getItem('orrery.collapsed') || '[]')), backlinks: [], view: '',
  };

  // ---------- API ----------
  async function api(method, url, body) {
    const r = await fetch(url, { method, headers: { 'x-orrery': '1', 'x-session': S.token, 'content-type': 'application/json' }, body: body ? JSON.stringify(body) : undefined });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) {
      if ((r.status === 423 || (r.status === 401 && j.error === 'No session')) && !url.startsWith('/api/unlock')) { toLock(); }
      throw new Error(j.error || r.statusText);
    }
    return j;
  }
  const V = (p) => `/api/v/${S.vault}/${p}`;

  function toast(msg, ms = 2200) {
    const t = $('#toast'); t.textContent = msg; t.hidden = false;
    clearTimeout(toast._t); toast._t = setTimeout(() => (t.hidden = true), ms);
  }

  // ---------- screen changes ----------
  // Going between the lock screen and a vault swaps two full-window scenes. A black veil covers the swap so
  // the window never shows a half-drawn (white) frame while the new galaxy sizes itself and paints.
  const veil = document.getElementById('veil');
  const frame = () => new Promise((r) => requestAnimationFrame(() => r()));
  async function swapScene(fn) {
    veil.classList.add('on'); await new Promise((r) => setTimeout(r, 140));
    try { await fn(); } finally { await frame(); await frame(); await frame(); veil.classList.remove('on'); }
  }

  // ---------- LOCK SCREEN ----------
  const lockGalaxy = new Galaxy($('#lockbg'), { interactive: false });
  lockGalaxy.setData(Galaxy.demo()); lockGalaxy.speed = 4; lockGalaxy.autoOrbit = true; lockGalaxy.fit(true); lockGalaxy.cam.dist = lockGalaxy.camT.dist *= 0.8;
  let pickedVault = null;

  async function showLock() {
    if (!$('#app').hidden) return swapScene(() => { $('#app').hidden = true; return showLock(); });
    $('#lock').hidden = false; lockGalaxy.start(); galaxy.stop();
    $('#unlockForm').hidden = true; $('#createForm').hidden = true; $('#newVaultBtn').hidden = false; $('#vaultList').hidden = false;
    const list = await api('GET', '/api/vaults').catch(() => []);
    const box = $('#vaultList'); box.replaceChildren();
    if (!list.length) { box.append(h('p', { class: 'muted', text: 'No vaults yet. Create your first encrypted vault.' })); }
    for (const v of list) {
      box.append(h('button', { class: 'vault-item', onclick: () => pickVault(v), oncontextmenu: (e) => { e.preventDefault(); vaultMenu(v, e.clientX, e.clientY); }, title: 'Right-click for more' },
        h('span', {}, h('strong', { text: v.label }), h('br'), h('small', { text: 'created ' + new Date(v.created).toLocaleDateString() })),
        v.unlocked && S.token ? h('span', { class: 'badge', text: 'unlocked' }) : h('span', { class: 'muted', text: '🔒' })));
    }
  }
  // ---------- delete a vault (right-click it in the list) ----------
  function vaultMenu(v, x, y) {
    const m = $('#ctx');
    m.replaceChildren(h('button', { class: 'danger', text: 'Delete vault…', onclick: () => { m.hidden = true; deleteVault(v); } }));
    m.hidden = false; m.style.left = Math.min(x, innerWidth - 200) + 'px'; m.style.top = Math.min(y, innerHeight - 60) + 'px';
  }
  document.addEventListener('pointerdown', (e) => { if (!e.target.closest('#ctx')) $('#ctx').hidden = true; });
  function deleteVault(v) {
    const pin = h('input', { type: 'password', class: 'pin-input', inputmode: 'numeric', maxlength: '12', placeholder: 'Vault PIN', autocomplete: 'off' });
    pin.addEventListener('input', () => { pin.value = pin.value.replace(/\D/g, '').slice(0, 12); });
    const name = h('input', { type: 'text', placeholder: v.label, autocomplete: 'off', spellcheck: 'false' });
    const sure = h('input', { type: 'checkbox' });
    const err = h('div', { class: 'err' });
    const go = h('button', { class: 'danger-solid', text: 'Delete this vault forever', disabled: true });
    const check = () => { go.disabled = !(pin.value.length >= 6 && name.value.trim() === v.label && sure.checked); };
    for (const el of [pin, name]) el.addEventListener('input', check); sure.addEventListener('change', check);
    go.onclick = async () => {
      if (!confirm(`Last check: permanently delete the vault "${v.label}" and every note, image and history snapshot in it? This cannot be undone.`)) return;
      go.disabled = true; go.textContent = 'Deleting…'; err.textContent = '';
      try {
        await api('POST', '/api/vaults/delete', { vault: v.id, pin: pin.value, confirm: 'DELETE' });
        if (S.vault === v.id) { S.vault = ''; sessionStorage.removeItem('orrery.v'); }
        closeDialog(); toast(`Vault "${v.label}" deleted`); showLock();
      } catch (e2) { err.textContent = e2.message; pin.value = ''; go.textContent = 'Delete this vault forever'; check(); }
    };
    dialog('Delete vault', [
      h('p', { class: 'warn-box', text: `This permanently deletes "${v.label}": every note, image and history snapshot. There is no undo and no recovery. Export it first (Settings › Export) if you might want anything back.` }),
      h('label', {}, 'Vault PIN', pin),
      h('label', {}, `Type the vault name (${v.label})`, name),
      h('label', { class: 'chk' }, sure, h('span', { text: 'I understand this cannot be undone' })),
      err, h('div', { class: 'row', style: { justifyContent: 'flex-end' } }, h('button', { text: 'Cancel', onclick: closeDialog }), go)]);
    setTimeout(() => pin.focus(), 30);
  }

  function toLock() { dropImages(); S.idx = null; S.body = ''; S.cur = null; $('#editor').value = ''; $('#preview').replaceChildren(); showLock(); }

  async function pickVault(v) {
    if (v.unlocked && S.token) { S.vault = v.id; sessionStorage.setItem('orrery.v', v.id); return enterApp(); }
    pickedVault = v;
    $('#vaultList').hidden = true; $('#newVaultBtn').hidden = true; $('#unlockForm').hidden = false;
    $('#unlockLabel').textContent = v.label; $('#unlockErr').textContent = ''; $('#unlockPw').value = ''; $('#unlockPw').focus();
  }
  $('#unlockBack').onclick = showLock; $('#createBack').onclick = showLock;
  $('#unlockForm').onsubmit = async (e) => {
    e.preventDefault();
    const btn = $('#unlockBtn'); btn.disabled = true; btn.textContent = 'Unlocking…';
    try {
      const r = await api('POST', '/api/unlock', { vault: pickedVault.id, pin: $('#unlockPw').value });
      $('#unlockPw').value = '';
      S.token = r.token; S.vault = pickedVault.id;
      sessionStorage.setItem('orrery.t', r.token); sessionStorage.setItem('orrery.v', S.vault);
      await enterApp();
    } catch (err) { $('#unlockErr').textContent = err.message; $('#unlockPw').value = ''; $('#unlockPw').animate([{ transform: 'translateX(-8px)' }, { transform: 'translateX(8px)' }, { transform: 'translateX(0)' }], 260); }
    finally { btn.disabled = false; btn.textContent = 'Unlock'; $('#unlockPw').focus(); }
  };
  $('#newVaultBtn').onclick = () => { $('#vaultList').hidden = true; $('#newVaultBtn').hidden = true; $('#createForm').hidden = false; $('#createErr').textContent = ''; $('#cLabel').focus(); };
  // PIN strength: length, and penalise repeats / sequences like 123456 or 111111
  const strength = (p) => {
    if (p.length < 6) return Math.min(1, p.length ? 1 : 0);
    let s = p.length >= 10 ? 5 : p.length >= 8 ? 4 : 3;
    const seq = '01234567890 9876543210';
    if (new Set(p).size <= 2 || seq.includes(p) || /(\d\d)\1\1/.test(p)) s = 1;
    return s;
  };
  // PIN boxes take digits only
  for (const inp of document.querySelectorAll('.pin-input')) inp.addEventListener('input', () => { inp.value = inp.value.replace(/\D/g, '').slice(0, 12); });
  $('#cPw').oninput = () => { const s = strength($('#cPw').value), m = $('#cMeter'); m.style.width = s * 20 + '%'; m.style.background = ['#ff6b8a', '#ff6b8a', '#ffb36b', '#ffd36b', '#9be27a', '#6bffb8'][s]; };
  $('#createForm').onsubmit = async (e) => {
    e.preventDefault();
    if ($('#cPw').value !== $('#cPw2').value) return ($('#createErr').textContent = 'PINs do not match');
    if (!/^\d{6,12}$/.test($('#cPw').value)) return ($('#createErr').textContent = 'Use 6–12 digits');
    if (strength($('#cPw').value) < 2) return ($('#createErr').textContent = 'That PIN is too easy to guess — avoid repeats and sequences');
    const btn = $('#createBtn'); btn.disabled = true; btn.textContent = 'Creating vault…';
    try {
      const r = await api('POST', '/api/vaults', { label: $('#cLabel').value, topic: $('#cTopic').value, pin: $('#cPw').value });
      const u = await api('POST', '/api/unlock', { vault: r.id, pin: $('#cPw').value });
      $('#cPw').value = $('#cPw2').value = '';
      S.token = u.token; S.vault = r.id; sessionStorage.setItem('orrery.t', u.token); sessionStorage.setItem('orrery.v', r.id);
      await enterApp();
    } catch (err) { $('#createErr').textContent = err.message; }
    finally { btn.disabled = false; btn.textContent = 'Create encrypted vault'; }
  };

  // ---------- APP ----------
  const galaxy = new Galaxy($('#galaxy'), {
    onOpen: (id) => openNote(id, { dock: true }),
    onSelect: (id) => { S.sel = id; openNote(id, { dock: true }); },
    onSun: () => { if (S.idx && S.idx.core && S.notes.has(S.idx.core)) openNote(S.idx.core, { dock: true }); },
    onHover: (b, x, y) => showTip(b, x, y),
  });

  // ---------- dates (local time) ----------
  const ymd = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  const addDays = (n) => { const d = new Date(); d.setDate(d.getDate() + n); return ymd(d); };
  const fmtDay = (s, weekday) => new Date(s + 'T12:00').toLocaleDateString(undefined, weekday ? { weekday: 'long' } : { day: 'numeric', month: 'short' });
  function dueInfo(due) {
    const t = ymd(new Date());
    if (due < t) return { cls: 'overdue', label: 'Overdue · ' + fmtDay(due) };
    if (due === t) return { cls: 'today', label: 'Today' };
    if (due === addDays(1)) return { cls: 'soon', label: 'Tomorrow' };
    if (due <= addDays(6)) return { cls: 'soon', label: fmtDay(due, true) };
    return { cls: '', label: fmtDay(due) };
  }
  function decorateDue(root) { for (const el of root.querySelectorAll('.due')) { const i = dueInfo(el.dataset.due); el.className = 'due ' + i.cls; el.textContent = '📅 ' + i.label; el.title = 'Due ' + el.dataset.due; } }
  // "@tomorrow", "@friday" and friends become real dates
  const DAYS = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'];
  const DATE_WORDS = 'today|tomorrow|mon(?:day)?|tue(?:sday)?|wed(?:nesday)?|thu(?:rsday)?|fri(?:day)?|sat(?:urday)?|sun(?:day)?';
  function relDate(w) {
    w = w.toLowerCase(); const d = new Date();
    if (w === 'tomorrow') d.setDate(d.getDate() + 1);
    else if (w !== 'today') { const i = DAYS.indexOf(w.slice(0, 3)); d.setDate(d.getDate() + ((i - d.getDay() + 7) % 7 || 7)); }
    return ymd(d);
  }
  const DATE_ANY = new RegExp('(^|\\s)@(' + DATE_WORDS + ')(?=\\s|$)', 'gi'), DATE_END = new RegExp('(^|\\s)@(' + DATE_WORDS + ') $', 'i');
  const expandDates = (t) => t.replace(DATE_ANY, (_, pre, w) => pre + '@' + relDate(w));
  const DUE_TOKEN = /(^|\s)(?:@|due:\s?|📅\s?)\d{4}-\d{2}-\d{2}\b/gu;

  // Vaults made by earlier versions could have AI access on without a recorded consent: ask once.
  async function checkAiConsent() {
    const s = S.idx.settings;
    if (!(s.bridge || s.bridgeWrite || s.autoSum) || s.aiConsent) return;
    const on = [s.bridge && 'AI tools can read it', s.bridgeWrite && 'AI tools can change it', s.autoSum && 'automatic Claude summaries are on'].filter(Boolean).join(', ');
    const yes = confirm(`This vault was set up by an earlier version of Orrery with AI access turned on (${on}).\n\nWhile on, note text that AI tools read is sent to their provider (such as Anthropic) under your own agreement with them, and you are responsible for what they do (Terms of Use, section 6).\n\nOK keeps these settings. Cancel turns all AI access off for this vault.`);
    const r = await api('PUT', V('settings'), yes ? { aiConsent: true, bridge: !!s.bridge, bridgeWrite: !!s.bridgeWrite, autoSum: !!s.autoSum } : { aiConsent: false });
    S.idx.settings = r.settings;
    toast(yes ? 'AI access kept for this vault' : 'AI access turned off for this vault');
  }

  async function enterApp() {
    await loadIndex();
    await checkAiConsent().catch(() => { });
    await swapScene(() => {
      $('#lock').hidden = true; $('#app').hidden = false; lockGalaxy.stop();
      $('#vaultLabel').textContent = S.idx.label;
      $('#main').classList.remove('dock'); showGalaxy();
    });
    setTimeout(() => backfillPreviews().catch(() => { }), 4000);
    const fresh = [...S.notes.values()].filter(unseenClaude);
    if (fresh.length) toast(`Claude changed ${fresh.length} note${fresh.length > 1 ? 's' : ''} since you last looked — marked ✦ in the list`);
  }

  async function loadIndex() {
    S.idx = await api('GET', V('index'));
    S.notes = new Map(S.idx.notes.map((n) => [n.id, n]));
    refreshAll();
  }
  // notes Claude changed that you haven't opened since (remembered per vault on this PC)
  const seenKey = () => 'orrery.seen.' + S.vault;
  let seenC = null, seenV = null;
  const seen = () => { if (seenV !== S.vault) { try { seenC = JSON.parse(localStorage.getItem(seenKey()) || '{}'); } catch { seenC = {}; } seenV = S.vault; } return seenC; };
  const byClaude = (n) => n.by === 'claude' || n.by === 'claude-auto';
  const unseenClaude = (n) => byClaude(n) && n.by !== 'claude-auto' && (seen()[n.id] || 0) < n.updated;
  function markSeen(id) { const s = seen(); s[id] = Date.now(); localStorage.setItem(seenKey(), JSON.stringify(s)); }
  const starNotes = () => [...S.notes.values()].filter((n) => !n.core);
  function refreshAll() { renderTree(); renderTrash(); renderStats(); galaxy.setData({ topic: S.idx.topic, notes: starNotes() }); fillParentSel(); refreshTaskBadge(); if (S.cur) renderPlanets(); }
  const titleIdx = () => new Map([...S.notes.values()].map((n) => [n.title.toLowerCase(), n]));

  function renderStats() {
    const all = [...S.notes.values()];
    $('#stats').textContent = `${all.length} notes · ${fmtK(all.reduce((a, n) => a + n.tok, 0))} tok`;
  }

  // ---------- tree ----------
  function renderTree(results) {
    const box = $('#tree'); box.replaceChildren();
    if (results) {
      if (!results.length) box.append(h('p', { class: 'muted', text: 'No matches' }));
      for (const r of results) box.append(h('div', { class: 'res', onclick: () => openNote(r.id) }, h('div', { text: r.title }), h('small', { text: r.snip })));
      return;
    }
    const kids = new Map();
    for (const n of S.notes.values()) { if (n.core) continue; const p = n.parent && S.notes.has(n.parent) ? n.parent : ''; if (!kids.has(p)) kids.set(p, []); kids.get(p).push(n); }
    const core = S.idx.core && S.notes.get(S.idx.core);
    if (core) box.append(h('div', { class: 'item core' + (core.id === S.cur ? ' on' : ''), title: 'The core: what this vault is about (the black hole)', onclick: () => openNote(core.id) },
      h('span', { class: 'tw' }), h('span', { class: 'hole' }), h('span', { class: 't', text: core.title }), h('span', { class: 'n', text: 'core' })));
    for (const l of kids.values()) l.sort((a, b) => (b.pinned - a.pinned) || a.title.localeCompare(b.title));
    const build = (pid, parentEl) => {
      for (const n of kids.get(pid) || []) {
        const has = kids.has(n.id), open = !S.collapsed.has(n.id);
        const star = h('span', { class: n.parent ? 'star planet' : 'star' }); const col = Galaxy.colorOf(n);
        star.style.background = `rgb(${col})`; star.style.boxShadow = `0 0 8px rgba(${col},0.9)`;
        const item = h('div', { class: 'item' + (n.id === S.cur ? ' on' : ''), draggable: 'true', title: n.dg.gist || n.title },
          h('span', { class: 'tw', text: has ? (open ? '▾' : '▸') : '', onclick: (e) => { e.stopPropagation(); toggleCollapse(n.id); } }),
          star, h('span', { class: 't', text: (n.pinned ? '★ ' : '') + n.title }),
          unseenClaude(n) ? h('span', { class: 'cl-badge', title: 'Claude changed this note since you last opened it', text: '✦' }) : '',
          h('span', { class: 'n', text: fmtK(n.tok) }));
        item.onclick = () => openNote(n.id);
        item.ondragstart = (e) => { e.dataTransfer.setData('text/orrery', n.id); };
        item.ondragover = (e) => { if (e.dataTransfer.types.includes('text/orrery')) { e.preventDefault(); e.stopPropagation(); item.classList.add('drop'); } };
        item.ondragleave = () => item.classList.remove('drop');
        item.ondrop = (e) => { e.preventDefault(); e.stopPropagation(); item.classList.remove('drop'); setParent(e.dataTransfer.getData('text/orrery'), n.id); };
        parentEl.append(item);
        if (has && open) { const k = h('div', { class: 'kids' }); parentEl.append(k); build(n.id, k); }
      }
    };
    build('', box);
  }
  $('#tree').ondragover = (e) => { if (e.dataTransfer.types.includes('text/orrery')) { e.preventDefault(); $('#tree').classList.add('rootdrop'); } };
  $('#tree').ondragleave = () => $('#tree').classList.remove('rootdrop');
  $('#tree').ondrop = (e) => { $('#tree').classList.remove('rootdrop'); const id = e.dataTransfer.getData('text/orrery'); if (id) { e.preventDefault(); setParent(id, null); } };
  function toggleCollapse(id) { S.collapsed.has(id) ? S.collapsed.delete(id) : S.collapsed.add(id); localStorage.setItem('orrery.collapsed', JSON.stringify([...S.collapsed])); renderTree(); }

  async function setParent(id, parent) {
    if (!id || id === parent) return;
    try { const m = await api('PUT', V('note/' + id), { parent }); S.notes.set(id, m); refreshAll(); toast(parent ? `“${m.title}” is now a planet of “${S.notes.get(parent).title}”` : `“${m.title}” is now a star orbiting the black hole`); }
    catch (e) { toast(e.message); }
  }

  function renderTrash() {
    const t = S.idx.trash || []; $('#trashCount').textContent = t.length ? `(${t.length})` : '';
    $('#trash').replaceChildren(...t.map((n) => h('div', { class: 'titem' }, h('span', { text: n.title }),
      h('button', { text: 'restore', onclick: async () => { const m = await api('POST', V('restore/' + n.id)); S.notes.set(m.id, m); S.idx.trash = S.idx.trash.filter((x) => x.id !== n.id); refreshAll(); } }),
      h('button', { class: 'danger', text: 'purge', onclick: async () => { if (!confirm(`Permanently delete “${n.title}” and its history? This cannot be undone.`)) return; await api('DELETE', V('purge/' + n.id)); S.idx.trash = S.idx.trash.filter((x) => x.id !== n.id); renderTrash(); } }))));
  }

  // ---------- search ----------
  let searchT;
  $('#search').oninput = () => {
    clearTimeout(searchT);
    const q = $('#search').value.trim();
    if (!q) { renderTree(); galaxy.setHighlight(null); return; }
    searchT = setTimeout(async () => {
      const r = await api('GET', V('search') + '?q=' + encodeURIComponent(q));
      renderTree(r); galaxy.setHighlight(r.map((x) => x.id));
    }, 160);
  };
  $('#search').onkeydown = (e) => { if (e.key === 'Escape') { $('#search').value = ''; $('#search').oninput(); } };

  // ---------- galaxy view ----------
  // the galaxy fills the window under glass panels: keep its centre in the part you can actually see
  function layoutGalaxy() {
    requestAnimationFrame(() => {
      const app = $('#app'), L = $('#left'), N = $('#noteView');
      const left = getComputedStyle(L).display !== 'none' && !app.classList.contains('focus') ? L.getBoundingClientRect().right : 0;
      const right = $('#main').classList.contains('dock') && !N.hidden ? innerWidth - N.getBoundingClientRect().left : 0;
      galaxy.setInsets(left, right);
    });
  }
  window.addEventListener('resize', layoutGalaxy);
  function showGalaxy() {
    flushSave();
    const wasDocked = $('#main').classList.contains('dock');
    $('#main').classList.remove('dock');
    $('#noteView').hidden = true; $('#galaxyView').hidden = false; $('#app').classList.add('no-right'); $('#app').classList.remove('focus');
    galaxy.start(); if (S.cur && !wasDocked) galaxy.focus(S.cur);
    layoutGalaxy();
  }
  function showTip(b, x, y) {
    const tip = $('#tip');
    if (!b) { tip.hidden = true; return; }
    const star = b.kind === 'star' ? b : b.kind === 'planet' ? b.parent : b.parent.parent;
    const n = star.note;
    tip.replaceChildren(
      h('b', { text: b.kind === 'star' ? n.title : `${n.title} › ${b.name}` }),
      h('div', { text: n.dg.gist || '' }),
      h('div', { class: 'k', text: `${n.tags.map((t) => '#' + t).join(' ')}  ~${fmtK(n.tok)} tok · ${star.children.length} planet${star.children.length === 1 ? '' : 's'} · ${ago(n.updated)}` }));
    tip.hidden = false;
    tip.style.left = Math.min(window.innerWidth - 340, x + 16) + 'px'; tip.style.top = Math.min(window.innerHeight - 120, y + 12) + 'px';
  }
  $('#gxPause').onclick = () => { galaxy.paused = !galaxy.paused; $('#gxPause').textContent = galaxy.paused ? '▶' : '❚❚'; };
  $('#gxSpeed').oninput = (e) => (galaxy.speed = +e.target.value);
  $('#gxCine').onclick = () => { galaxy.autoOrbit = !galaxy.autoOrbit; $('#gxCine').classList.toggle('on', galaxy.autoOrbit); localStorage.setItem('orrery.cine', galaxy.autoOrbit ? '1' : '0'); };
  $('#gxTop').onclick = () => { galaxy.camT.pitch = galaxy.camT.pitch > 1.3 ? 0.62 : 1.45; };
  if (localStorage.getItem('orrery.cine') === '1') { galaxy.autoOrbit = true; $('#gxCine').classList.add('on'); }
  const toggleFull = () => (document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen()).catch(() => { });
  $('#gxFull').onclick = toggleFull;
  document.addEventListener('fullscreenchange', () => $('#gxFull').classList.toggle('on', !!document.fullscreenElement));
  window.addEventListener('keydown', (e) => { if (e.key === 'F11' && !$('#app').hidden) { e.preventDefault(); toggleFull(); } });
  $('#galaxyBtn').onclick = showGalaxy; $('#backGalaxy').onclick = showGalaxy;

  // ---------- note view ----------
  // opts.dock: show the note in a panel on the right with the galaxy still running beside it. Opening a note
  // while the galaxy is on screen docks it; the ⤢ button switches between the panel and a full page.
  async function openNote(id, opts = {}) {
    if (!S.notes.has(id)) return;
    if (typeof opts === 'string') opts = { heading: opts };
    const heading = opts.heading;
    const dock = opts.dock !== undefined ? opts.dock : !$('#galaxyView').hidden;
    await flushSave();
    const r = await api('GET', V('note/' + id));
    S.cur = id; S.body = r.body; S.backlinks = r.backlinks; S.view = r.view; S.notes.set(id, r.meta); markSeen(id);
    $('#main').classList.toggle('dock', dock); $('#tip').hidden = true;
    $('#dockBtn').title = dock ? 'Open as a full page' : 'Show beside the galaxy';
    if (dock) {
      $('#galaxyView').hidden = false; $('#noteView').hidden = false; $('#app').classList.add('no-right'); galaxy.start();
      if (!r.meta.core && galaxy.byNote && galaxy.byNote.get(id) && galaxy.selected !== id) galaxy.focus(id);
    } else { $('#galaxyView').hidden = true; $('#noteView').hidden = false; $('#app').classList.remove('no-right'); galaxy.stop(); }
    $('#noteView').classList.toggle('core', !!r.meta.core); layoutGalaxy();
    $('#titleInput').value = r.meta.title; $('#editor').value = r.body;
    $('#pinBtn').textContent = r.meta.pinned ? '★' : '☆';
    // the built-in guide: read-only, can't be deleted, moved or renamed
    const sys = !!r.meta.system;
    $('#noteView').classList.toggle('system', sys);
    $('#editor').readOnly = sys; $('#titleInput').readOnly = sys;
    for (const id of ['#delBtn', '#pinBtn', '#parentSel', '#modeSeg']) { const el = $(id); if (el) el.hidden = sys; }
    $('#parentSel').hidden = sys || !!r.meta.core;
    if (sys) { $('#panes').className = 'panes read'; renderPreview(); renderRight(); renderTree(); fillParentSel(); renderStatus(); renderPlanets(); galaxy.setSelected(id); return; }
    setMode(S.mode); renderPreview(); renderRight(); renderTree(); fillParentSel(); renderStatus(); renderPlanets();
    galaxy.setSelected(id);
    if (heading) setTimeout(() => jumpTo(heading), 30);
    else if (S.mode !== 'read' && !dock) $('#editor').focus();
  }
  $('#dockBtn').onclick = () => { if (S.cur) openNote(S.cur, { dock: !$('#main').classList.contains('dock') }); };
  $('#closeNote').onclick = showGalaxy;

  // ---------- planets: a note's sub-notes ----------
  // The simple way to build the galaxy: "＋ Planet" makes a new note that orbits this one. No headings needed.
  function renderPlanets() {
    const box = $('#planets'), n = S.notes.get(S.cur);
    if (!box) return;
    if (!n || n.system) { box.hidden = true; return; }
    box.hidden = false;
    if (box.dataset.for !== n.id) { box.classList.remove('open'); box.dataset.for = n.id; }
    const kids = [...S.notes.values()].filter((c) => c.parent === n.id && !c.core).sort((a, b) => a.created - b.created);
    const parent = n.parent && S.notes.get(n.parent);
    const chips = []; let addAt = 1;
    if (n.core) chips.push(h('span', { class: 'pl-label', text: 'Core · ' + [...S.notes.values()].filter((c) => !c.parent && !c.core).length + ' stars orbit it' }));
    else {
      chips.push(h('span', { class: 'pl-label', text: parent ? 'Planet of' : 'Star' }));
      if (parent) chips.push(h('button', { class: 'chip up', text: '↖ ' + parent.title, onclick: () => openNote(parent.id) }));
      chips.push(h('span', { class: 'pl-label', text: kids.length ? 'Planets' : 'No planets yet' })); addAt = chips.length;
      // the add button and the 'All N' toggle come first, so they're never cut off at the end of the row
      const open = box.classList.contains('open') && box.dataset.for === n.id, SHOW = 3;
      if (kids.length > SHOW) chips.push(h('button', { class: 'chip more', text: open ? 'Show fewer ▴' : `All ${kids.length} ▾`, title: open ? '' : 'Show every planet of this note',
        onclick: () => { box.classList.toggle('open', !open); renderPlanets(); } }));
      for (const c of open ? kids : kids.slice(0, SHOW)) chips.push(h('button', { class: 'chip', text: '● ' + c.title, title: c.dg.gist || c.title, onclick: () => openNote(c.id) }));
    }
    const add = h('button', { class: 'chip add', text: n.core ? '＋ Star' : '＋ Planet', title: n.core ? 'A new note orbiting the black hole' : 'A new note that orbits this one' });
    add.onclick = () => {
      const inp = h('input', { class: 'chip-input', placeholder: n.core ? 'New star title…' : 'New planet title…', maxlength: '120' });
      add.replaceWith(inp); inp.focus();
      let fired = false;
      const done = async (ok) => {
        if (fired) return; fired = true;
        const t = inp.value.trim(); inp.disabled = true;
        if (ok && t) {
          try {
            const m = await api('POST', V('note'), { title: t, body: `# ${t}\n\n`, parent: n.core ? null : n.id });
            S.notes.set(m.id, m); refreshAll(); toast(n.core ? `New star “${m.title}”` : `New planet “${m.title}” orbits “${n.title}”`);
          } catch (e) { toast(e.message); }
        }
        renderPlanets();
      };
      inp.onkeydown = (e) => { if (e.key === 'Enter') { e.preventDefault(); done(true); } else if (e.key === 'Escape') { e.preventDefault(); done(false); } };
      inp.onblur = () => done(!!inp.value.trim());
    };
    chips.splice(addAt, 0, add);
    box.replaceChildren(...chips);
  }

  // ---------- images: paste or drop into a note; stored encrypted, shown inline, readable by Claude ----------
  const imgCache = new Map();
  function dropImages() { for (const u of imgCache.values()) URL.revokeObjectURL(u); imgCache.clear(); }
  async function imgURL(id) {
    if (imgCache.has(id)) return imgCache.get(id);
    const r = await fetch(V('att/' + id), { headers: { 'x-orrery': '1', 'x-session': S.token } });
    if (!r.ok) throw new Error('image missing');
    const u = URL.createObjectURL(await r.blob()); imgCache.set(id, u); return u;
  }
  function hydrateImages(root) {
    for (const im of root.querySelectorAll('img.att:not([src])')) {
      imgURL(im.dataset.att).then((u) => (im.src = u)).catch(() => { im.replaceWith(h('span', { class: 'img-missing', text: '🖼 image not found' })); });
      im.onclick = () => { const big = h('img', { class: 'att-big', src: im.src, alt: im.alt }); dialog(im.alt || 'Image', [big]); };
    }
  }
  // shrink very large pictures before they are stored (keeps the vault small and Claude's view sharp enough)
  async function prepImage(file) {
    const MAX = 2000;
    let blob = file, mime = file.type;
    try {
      const bm = await createImageBitmap(file), big = Math.max(bm.width, bm.height);
      if (big > MAX || file.size > 4e6) {
        const k = Math.min(1, MAX / big), c = document.createElement('canvas'); c.width = Math.round(bm.width * k); c.height = Math.round(bm.height * k);
        c.getContext('2d').drawImage(bm, 0, 0, c.width, c.height);
        blob = await new Promise((res) => c.toBlob(res, 'image/png'));
        mime = 'image/png';
        if (blob.size > 4e6) { blob = await new Promise((res) => c.toBlob(res, 'image/jpeg', 0.9)); mime = 'image/jpeg'; }
      }
    } catch { }
    const out = { data: await b64of(blob), mime };
    try { Object.assign(out, await makePreview(blob)); } catch { }
    return out;
  }
  const b64of = (blob) => new Promise((res) => { const fr = new FileReader(); fr.onload = () => res(String(fr.result).split(',')[1]); fr.readAsDataURL(blob); });
  // A small copy for Claude: about 768 px on the long side costs Claude ~400 tokens to look at, instead of ~1,600.
  async function makePreview(blob) {
    const bm = await createImageBitmap(blob), big = Math.max(bm.width, bm.height), k = Math.min(1, 768 / big);
    const c = document.createElement('canvas'); c.width = Math.max(1, Math.round(bm.width * k)); c.height = Math.max(1, Math.round(bm.height * k));
    const g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); g.drawImage(bm, 0, 0, c.width, c.height);
    const pb = await new Promise((res) => c.toBlob(res, 'image/jpeg', 0.85));
    return { w: bm.width, h: bm.height, preview: { data: await b64of(pb), mime: 'image/jpeg', w: c.width, h: c.height } };
  }
  // images pasted before previews existed get one in the background, a few at a time
  async function backfillPreviews() {
    const vid = S.vault;
    let ids = []; try { ids = await api('GET', V('needpreview')); } catch { return; }
    for (const id of ids.slice(0, 40)) {
      if (S.vault !== vid || !S.token) return;
      try {
        const r = await fetch(V('att/' + id), { headers: { 'x-orrery': '1', 'x-session': S.token } });
        if (!r.ok) continue;
        const p = await makePreview(await r.blob());
        await api('POST', V('att/' + id + '/preview'), { ...p.preview, fw: p.w, fh: p.h });
      } catch { }
      await new Promise((r) => setTimeout(r, 300));
    }
  }
  async function insertImages(files) {
    if (!S.cur || S.notes.get(S.cur)?.system) return;
    const ed = $('#editor');
    for (const file of files) {
      if (!/^image\/(png|jpeg|gif|webp)$/.test(file.type)) continue;
      $('#stSave').textContent = 'encrypting image…';
      try {
        const { data, mime, w, h, preview } = await prepImage(file);
        const name = (file.name && !/^image\.\w+$/.test(file.name) ? file.name.replace(/\.[^.]+$/, '') : 'pasted image ' + new Date().toLocaleString()).replace(/[\[\]]/g, '');
        const { id } = await api('POST', V('att'), { data, mime, name, w, h, preview });
        const md = `![${name}](att:${id})`, at = ed.selectionStart ?? ed.value.length;
        const pre = at > 0 && ed.value[at - 1] !== '\n' ? '\n' : '';
        ed.setRangeText(pre + md + '\n', at, ed.selectionEnd ?? at, 'end');
        onEdit(); toast('Image added · encrypted in the vault');
      } catch (e) { toast('Could not add image: ' + e.message); }
    }
  }
  $('#editor').addEventListener('paste', (e) => {
    const files = [...(e.clipboardData?.files || [])].filter((f) => f.type.startsWith('image/'));
    if (files.length) { e.preventDefault(); insertImages(files); }
  });
  $('#noteView').addEventListener('drop', (e) => {
    const files = [...(e.dataTransfer?.files || [])].filter((f) => f.type.startsWith('image/'));
    if (files.length && S.cur) { e.preventDefault(); e.stopPropagation(); if (S.mode === 'read') setMode('edit'); insertImages(files); }
  });
  async function openByTitle(title, heading) {
    const n = titleIdx().get(title.toLowerCase());
    if (n) return openNote(n.id, heading);
    const m = await api('POST', V('note'), { title, body: `# ${title}\n\n`, parent: S.cur || null });
    S.notes.set(m.id, m); refreshAll(); openNote(m.id); toast(`Created “${m.title}”`);
  }
  function fillParentSel() {
    const sel = $('#parentSel'); if (!S.cur) return;
    const cur = S.notes.get(S.cur); if (!cur) return;
    const bad = new Set([S.cur]); let grew = true;
    while (grew) { grew = false; for (const n of S.notes.values()) if (n.parent && bad.has(n.parent) && !bad.has(n.id)) { bad.add(n.id); grew = true; } }
    sel.replaceChildren(h('option', { value: '', text: '✦ Star (orbits the black hole)' }),
      ...[...S.notes.values()].filter((n) => !bad.has(n.id) && !n.core && !n.system).sort((a, b) => a.title.localeCompare(b.title)).map((n) => h('option', { value: n.id, text: '● Planet of ' + n.title })));
    sel.value = cur.parent || '';
  }
  $('#parentSel').onchange = (e) => setParent(S.cur, e.target.value || null);

  function setMode(m) {
    S.mode = m; localStorage.setItem('orrery.mode', m);
    $('#panes').className = 'panes ' + m;
    for (const b of $('#modeSeg').children) b.classList.toggle('on', b.dataset.mode === m);
    if (m !== 'edit') renderPreview();
  }
  $('#modeSeg').onclick = (e) => { if (e.target.dataset.mode) setMode(e.target.dataset.mode); };

  function renderPreview() {
    if (S.mode === 'edit') return;
    const ti = titleIdx();
    $('#preview').innerHTML = MD.render(S.body, { exists: (t) => ti.has(t.toLowerCase()) });
    decorateDue($('#preview')); hydrateImages($('#preview'));
  }
  $('#preview').onclick = (e) => {
    const a = e.target.closest('a.wikilink');
    if (a) { e.preventDefault(); return openByTitle(a.dataset.note, a.dataset.heading); }
    const tg = e.target.closest('.tag');
    if (tg) { $('#search').value = 'tag:' + tg.dataset.tag; $('#search').oninput(); return; }
    if (e.target.matches('input[data-task]')) {
      S.body = MD.toggleTask(S.body, +e.target.dataset.task); $('#editor').value = S.body; onEdit();
    }
  };

  function renderStatus() {
    const n = S.notes.get(S.cur); if (!n) return;
    const words = (S.body.match(/\S+/g) || []).length;
    $('#stWords').textContent = `${words} words · ${Math.max(1, Math.round(words / 230))} min read`;
    const dTok = tok(S.view);
    $('#stTok').textContent = `full ~${fmtK(tok(S.body))} tok · Claude digest ~${fmtK(dTok)} tok`;
  }

  // autosave
  let saveT, saving = null;
  function onEdit() {
    S.body = $('#editor').value; S.dirty = true; $('#stSave').textContent = 'editing…';
    clearTimeout(saveT); saveT = setTimeout(flushSave, 700);
    clearTimeout(onEdit._p); onEdit._p = setTimeout(() => { renderPreview(); if (S.tab === 'outline') renderRight(); }, 120);
  }
  async function flushSave() {
    clearTimeout(saveT);
    if (saving) await saving;
    if (!S.dirty || !S.cur) return;
    const id = S.cur, body = S.body; S.dirty = false;
    // an untitled note takes its name from its first "# heading", like Obsidian
    const cur = S.notes.get(id), first = (body.split('\n').find((l) => l.trim()) || '');
    const hm = /^#\s+(.+?)\s*#*\s*$/.exec(first);
    const title = cur && !cur.system && /^Untitled( \d+)?$/.test(cur.title) && hm && !/^Untitled( \d+)?$/.test(hm[1]) ? hm[1].slice(0, 120) : undefined;
    saving = api('PUT', V('note/' + id), title ? { body, title } : { body }).then((m) => {
      S.notes.set(id, m); $('#stSave').textContent = 'saved · encrypted';
      if (title && S.cur === id && document.activeElement !== $('#titleInput')) $('#titleInput').value = m.title;
      if (S.tab === 'outline' && S.cur === id) renderRight();
      renderStatus(); renderTree($('#search').value.trim() ? undefined : undefined);
      galaxy.setData({ topic: S.idx.topic, notes: starNotes() }); renderStats(); renderPlanets();
      if (S.tab !== 'outline') api('GET', V('note/' + id)).then((r) => { if (S.cur === id) { S.view = r.view; S.backlinks = r.backlinks; renderRight(); renderStatus(); } });
    }).catch((e) => { S.dirty = true; $('#stSave').textContent = 'save failed: ' + e.message; }).finally(() => (saving = null));
    await saving;
  }
  window.addEventListener('beforeunload', () => { if (S.dirty) flushSave(); });

  $('#titleInput').onchange = async () => {
    const t = $('#titleInput').value.trim(); if (!t || !S.cur) return;
    await flushSave();
    try { const m = await api('PUT', V('note/' + S.cur), { title: t }); S.notes.set(m.id, m); $('#titleInput').value = m.title; await loadIndex(); const r = await api('GET', V('note/' + S.cur)); S.body = r.body; $('#editor').value = r.body; renderPreview(); toast('Renamed — links updated'); }
    catch (e) { toast(e.message); }
  };
  $('#titleInput').onkeydown = (e) => { if (e.key === 'Enter') { e.preventDefault(); $('#editor').focus(); } };
  $('#pinBtn').onclick = async () => { const n = S.notes.get(S.cur); const m = await api('POST', V('pin/' + S.cur), { pinned: !n.pinned }); S.notes.set(m.id, m); $('#pinBtn').textContent = m.pinned ? '★' : '☆'; refreshAll(); };
  $('#delBtn').onclick = async () => {
    const n = S.notes.get(S.cur); if (!n || !confirm(`Move “${n.title}” to the trash? You can restore it from Trash.`)) return;
    await api('DELETE', V('note/' + S.cur)); S.dirty = false; S.cur = null; await loadIndex(); showGalaxy(); toast('Moved to trash');
  };

  // ---------- editor ----------
  const ed = $('#editor');
  ed.addEventListener('input', (e) => { if (e.data === ' ') expandDateBeforeCaret(); onEdit(); autocomplete(); });
  function expandDateBeforeCaret() {
    const c = ed.selectionStart, ls = ed.value.lastIndexOf('\n', c - 1) + 1;
    const m = DATE_END.exec(ed.value.slice(ls, c)); if (!m) return;
    ed.setRangeText('@' + relDate(m[2]) + ' ', ls + m.index + m[1].length, c, 'end');
  }
  function wrapSel(a, b) {
    const s0 = ed.selectionStart, s1 = ed.selectionEnd, sel = ed.value.slice(s0, s1);
    ed.setRangeText(a + sel + b, s0, s1, 'end');
    if (sel) ed.setSelectionRange(s0 + a.length, s0 + a.length + sel.length); else ed.selectionStart = ed.selectionEnd = s0 + a.length;
    onEdit(); return !sel;
  }
  // Ctrl+Enter: tick / untick the task on this line, or turn the line into a task
  function toggleLineTask() {
    const v = ed.value, c = ed.selectionStart, ls = v.lastIndexOf('\n', c - 1) + 1; let le = v.indexOf('\n', c); if (le < 0) le = v.length;
    const line = v.slice(ls, le); let m, nl;
    if ((m = /^(\s*[-*+]\s+\[)([ xX])(\].*)$/.exec(line))) nl = m[1] + (m[2] === ' ' ? 'x' : ' ') + m[3];
    else if ((m = /^(\s*)([-*+]|\d+\.)\s+(.*)$/.exec(line))) nl = `${m[1]}- [ ] ${m[3]}`;
    else nl = line.replace(/^(\s*)/, (w) => w + '- [ ] ');
    ed.setRangeText(nl, ls, le, 'preserve'); const p = Math.max(ls, c + nl.length - line.length); ed.setSelectionRange(p, p); onEdit();
  }
  // Alt+Up / Alt+Down: move the current line (or selected lines)
  function moveLines(dir) {
    const v = ed.value, s0 = ed.selectionStart, s1 = ed.selectionEnd;
    const a = v.lastIndexOf('\n', s0 - 1) + 1; let b = v.indexOf('\n', s1 > s0 && v[s1 - 1] === '\n' ? s1 - 1 : s1); if (b < 0) b = v.length;
    const block = v.slice(a, b);
    if (dir < 0) {
      if (a === 0) return;
      const pa = v.lastIndexOf('\n', a - 2) + 1, prev = v.slice(pa, a - 1);
      ed.setRangeText(block + '\n' + prev, pa, b, 'preserve'); ed.setSelectionRange(s0 - prev.length - 1, s1 - prev.length - 1);
    } else {
      if (b >= v.length) return;
      let nb = v.indexOf('\n', b + 1); if (nb < 0) nb = v.length; const next = v.slice(b + 1, nb);
      ed.setRangeText(next + '\n' + block, a, nb, 'preserve'); ed.setSelectionRange(s0 + next.length + 1, s1 + next.length + 1);
    }
    onEdit();
  }
  ed.addEventListener('keydown', (e) => {
    if (!$('#ac').hidden && acKey(e)) return;
    const emod = e.ctrlKey || e.metaKey, ek = e.key.toLowerCase();
    if (emod && e.key === 'Enter') { e.preventDefault(); toggleLineTask(); return; }
    if (emod && !e.shiftKey && ek === 'k') { e.preventDefault(); if (wrapSel('[[', ']]')) autocomplete(); return; }
    if (emod && e.shiftKey && ek === 'h') { e.preventDefault(); wrapSel('==', '=='); return; }
    if (emod && e.key === ';') { e.preventDefault(); ed.setRangeText(ymd(new Date()), ed.selectionStart, ed.selectionEnd, 'end'); onEdit(); return; }
    if (e.altKey && (e.key === 'ArrowUp' || e.key === 'ArrowDown')) { e.preventDefault(); moveLines(e.key === 'ArrowUp' ? -1 : 1); return; }
    if (e.key === 'Tab') {
      e.preventDefault();
      const { selectionStart: s, selectionEnd: en, value: v } = ed;
      const ls = v.lastIndexOf('\n', s - 1) + 1;
      if (e.shiftKey) { if (v.slice(ls, ls + 2) === '  ') { ed.setRangeText('', ls, ls + 2, 'preserve'); } }
      else if (s === en) ed.setRangeText('  ', s, en, 'end');
      else ed.setRangeText('  ', ls, ls, 'preserve');
      onEdit();
    }
    if (e.key === 'Enter' && !e.shiftKey) { // continue lists
      const v = ed.value, s = ed.selectionStart, ls = v.lastIndexOf('\n', s - 1) + 1, line = v.slice(ls, s);
      const m = /^(\s*)([-*+]|\d+\.)(\s+\[[ xX]\])?\s+(.*)$/.exec(line);
      if (m) {
        e.preventDefault();
        if (!m[4]) { ed.setRangeText('', ls, s, 'end'); }
        else { const bullet = /\d/.test(m[2]) ? (parseInt(m[2]) + 1) + '.' : m[2]; ed.setRangeText('\n' + m[1] + bullet + (m[3] ? ' [ ]' : '') + ' ', s, ed.selectionEnd, 'end'); }
        onEdit();
      }
    }
    if ((e.ctrlKey || e.metaKey) && (e.key === 'b' || e.key === 'i')) {
      e.preventDefault(); const w = e.key === 'b' ? '**' : '*';
      const s = ed.selectionStart, en = ed.selectionEnd; ed.setRangeText(w + ed.value.slice(s, en) + w, s, en, 'select'); onEdit();
    }
  });

  // [[ autocomplete
  let acItems = [], acSel = 0, acStart = -1;
  function caretXY() {
    const m = $('#mirror'), cs = getComputedStyle(ed);
    for (const p of ['font', 'padding', 'lineHeight', 'letterSpacing', 'tabSize', 'border']) m.style[p] = cs[p];
    m.style.width = ed.clientWidth + 'px';
    m.textContent = ed.value.slice(0, ed.selectionStart);
    const span = document.createElement('span'); span.textContent = '​'; m.append(span);
    const r = ed.getBoundingClientRect();
    return { x: r.left + span.offsetLeft, y: r.top + span.offsetTop - ed.scrollTop + parseFloat(cs.lineHeight) };
  }
  function autocomplete() {
    const before = ed.value.slice(0, ed.selectionStart);
    const m = /\[\[([^\]\n|#]*)$/.exec(before);
    if (!m) return ($('#ac').hidden = true);
    acStart = ed.selectionStart - m[1].length;
    const q = m[1].toLowerCase();
    acItems = [...S.notes.values()].filter((n) => n.id !== S.cur && n.title.toLowerCase().includes(q))
      .sort((a, b) => a.title.toLowerCase().indexOf(q) - b.title.toLowerCase().indexOf(q)).slice(0, 8).map((n) => n.title);
    if (q && !acItems.some((t) => t.toLowerCase() === q)) acItems.push('＋ ' + m[1]);
    if (!acItems.length) return ($('#ac').hidden = true);
    acSel = 0; drawAc();
    const p = caretXY(), ac = $('#ac'); ac.hidden = false;
    ac.style.left = Math.min(window.innerWidth - 370, p.x) + 'px'; ac.style.top = Math.min(window.innerHeight - 250, p.y + 4) + 'px';
  }
  function drawAc() { $('#ac').replaceChildren(...acItems.map((t, i) => h('div', { class: i === acSel ? 'on' : '', text: t, onmousedown: (e) => { e.preventDefault(); acPick(i); } }))); }
  function acPick(i) {
    const t = acItems[i].replace(/^＋ /, '');
    const after = ed.value.slice(ed.selectionStart).startsWith(']]') ? '' : ']]';
    ed.setRangeText(t + after, acStart, ed.selectionStart, 'end');
    if (!after) ed.selectionStart = ed.selectionEnd = ed.selectionEnd + 2;
    $('#ac').hidden = true; onEdit();
  }
  function acKey(e) {
    if (e.key === 'ArrowDown') { acSel = (acSel + 1) % acItems.length; drawAc(); }
    else if (e.key === 'ArrowUp') { acSel = (acSel - 1 + acItems.length) % acItems.length; drawAc(); }
    else if (e.key === 'Enter' || e.key === 'Tab') acPick(acSel);
    else if (e.key === 'Escape') $('#ac').hidden = true;
    else return false;
    e.preventDefault(); return true;
  }
  ed.addEventListener('blur', () => setTimeout(() => ($('#ac').hidden = true), 150));

  function jumpTo(heading) {
    const want = heading.toLowerCase();
    if (S.mode !== 'edit') {
      const el = [...$('#preview').querySelectorAll('h1,h2,h3,h4,h5,h6')].find((x) => x.textContent.toLowerCase() === want);
      if (el) { el.scrollIntoView({ behavior: 'smooth', block: 'start' }); el.animate([{ background: 'rgba(238,181,106,0.3)' }, { background: 'transparent' }], 1400); }
    }
    if (S.mode !== 'read') {
      const lines = ed.value.split('\n'); let pos = 0;
      for (const l of lines) { const m = /^#{1,6}\s+(.+?)\s*#*$/.exec(l); if (m && m[1].toLowerCase() === want) break; pos += l.length + 1; }
      if (pos < ed.value.length) { ed.focus(); ed.setSelectionRange(pos, pos); const lh = parseFloat(getComputedStyle(ed).lineHeight); ed.scrollTop = Math.max(0, ed.value.slice(0, pos).split('\n').length * lh - 80); }
    }
  }

  // ---------- right panel ----------
  $('#rtabs').onclick = (e) => {
    const t = e.target.dataset.tab; if (!t) return;
    S.tab = t; for (const b of $('#rtabs').children) b.classList.toggle('on', b.dataset.tab === t);
    if (t !== 'outline' && S.cur) { flushSave().then(() => api('GET', V('note/' + S.cur))).then((r) => { S.view = r.view; S.backlinks = r.backlinks; renderRight(); }); }
    renderRight();
  };
  async function renderRight() {
    const box = $('#rbody'); const n = S.notes.get(S.cur);
    if (!n) return box.replaceChildren();
    if (S.tab === 'outline') {
      const heads = [...S.body.matchAll(/^(#{1,6})\s+(.+?)\s*#*$/gm)];
      box.replaceChildren(h('h4', { text: 'Outline' }),
        ...(heads.length ? heads.map((m) => { const d = h('div', { class: 'ol-item', text: (m[1].length >= 3 ? '☾ ' : m[1].length === 2 ? '● ' : '☀ ') + m[2], onclick: () => jumpTo(m[2]) }); d.style.paddingLeft = (m[1].length - 1) * 12 + 6 + 'px'; return d; }) : [h('p', { class: 'muted', text: 'No headings. To add parts to this note, use ＋ Planet above the text.' })]),
        h('h4', { text: 'Tags' }), h('div', {}, ...(n.tags.length ? n.tags.map((t) => h('span', { class: 'lnk', text: '#' + t + ' ', onclick: () => { $('#search').value = 'tag:' + t; $('#search').oninput(); } })) : [h('span', { class: 'muted', text: 'none' })])),
        h('h4', { text: 'Info' }), h('div', { class: 'muted', text: `created ${new Date(n.created).toLocaleString()}\nupdated ${ago(n.updated)}${n.dg.tasks ? '\ntasks ' + n.dg.tasks : ''}` }));
      box.lastChild.style.whiteSpace = 'pre-line';
    } else if (S.tab === 'links') {
      const ti = titleIdx();
      const out = n.links.map((l) => { const t = ti.get(l.toLowerCase()); return h('div', { class: 'lnk' + (t ? '' : ' missing'), text: '→ ' + l, onclick: () => openByTitle(l) }); });
      const back = S.backlinks.map((b) => h('div', { class: 'lnk', text: '← ' + b.title, onclick: () => openNote(b.id) }));
      const unl = h('div', {}, h('span', { class: 'muted', text: 'searching…' }));
      box.replaceChildren(h('h4', { text: `Outgoing (${out.length})` }), ...(out.length ? out : [h('p', { class: 'muted', text: 'none' })]),
        h('h4', { text: `Backlinks (${back.length})` }), ...(back.length ? back : [h('p', { class: 'muted', text: 'none' })]),
        h('h4', { text: 'Unlinked mentions' }), unl);
      const r = await api('GET', V('search') + '?q=' + encodeURIComponent('"' + n.title + '"')).catch(() => []);
      const linked = new Set(S.backlinks.map((b) => b.id));
      const um = r.filter((x) => x.id !== n.id && !linked.has(x.id));
      unl.replaceChildren(...(um.length ? um.map((x) => h('div', { class: 'lnk', text: x.title, title: x.snip, onclick: () => openNote(x.id) })) : [h('span', { class: 'muted', text: 'none' })]));
    } else if (S.tab === 'claude') {
      const full = tok(S.body), dig = tok(S.view), saved = full ? Math.max(0, Math.round(100 - (dig / full) * 100)) : 0;
      const bar = h('div', { class: 'bar' }, h('i')); bar.firstChild.style.width = Math.min(100, full ? (dig / full) * 100 : 0) + '%';
      box.replaceChildren(
        h('div', { class: 'gauge' }, h('div', {}, h('span', { class: 'big', text: saved + '%' }), h('span', { class: 'muted', text: ' fewer tokens when Claude reads the digest' })), bar,
          h('div', { class: 'muted', text: `digest ~${fmtK(dig)} tok vs full ~${fmtK(full)} tok` })),
        h('h4', { text: 'What Claude sees first' }), h('pre', { class: 'claude', text: S.view }),
        h('p', { class: 'muted', text: n.claude ? (n.claude.at >= n.updated ? '✓ Claude-written summary is fresh.' : '⚠ Claude summary is stale (note changed).') : 'Claude can save a better summary of this note with set_summary.' }),
        h('button', { class: 'ghost', text: 'View whole-vault overview', onclick: vaultOverview }));
    } else if (S.tab === 'history') {
      const list = await api('GET', V('history/' + n.id));
      box.replaceChildren(h('h4', { text: 'Encrypted snapshots' }),
        ...(list.length ? list.map((x) => h('div', { class: 'hist', onclick: () => showSnapshot(n.id, x) }, h('span', { text: new Date(x.t).toLocaleString() }), h('span', { class: 'muted', text: fmtK(x.chars) + ' ch' }))) : [h('p', { class: 'muted', text: 'Snapshots are taken at most every 10 minutes while you edit, and before every Claude edit.' })]));
    }
  }
  async function showSnapshot(id, x) {
    const snap = await api('GET', V(`history/${id}/${x.f}`));
    const ti = titleIdx();
    const art = h('article', { class: 'md' }); art.innerHTML = MD.render(snap.body, { exists: (t) => ti.has(t.toLowerCase()) });
    dialog('Snapshot · ' + new Date(x.t).toLocaleString(), [
      h('div', { class: 'row' }, h('button', { class: 'primary', text: 'Restore this version', onclick: async () => {
        $('#editor').value = snap.body; onEdit(); await flushSave(); closeDialog(); openNote(id); toast('Restored (current version kept in history)');
      } })), art]);
  }
  async function vaultOverview() {
    const r = await api('GET', V('claudeview'));
    dialog('What Claude sees: vault overview', [h('p', { class: 'muted', text: 'One compact call gives Claude the map of everything. It then reads digests, single sections, or full notes only when needed.' }), h('pre', { class: 'claude', text: r.text })]);
  }

  // ---------- dialog ----------
  function dialog(title, kids) { $('#dlgTitle').textContent = title; $('#dlgBody').replaceChildren(...kids); $('#dialog').hidden = false; }
  function closeDialog() { $('#dialog').hidden = true; }
  $('#dlgClose').onclick = closeDialog;
  $('#dialog').onclick = (e) => { if (e.target.id === 'dialog') closeDialog(); };

  // ---------- settings ----------
  async function openSettings() {
    const s = S.idx.settings, info = await api('GET', '/api/info');
    const topic = h('input', { type: 'text', value: S.idx.topic });
    const curLock = s.autoLockMin === 0 ? 0 : (s.autoLockMin || 15), lockOpts = [5, 15, 30, 60, 120, 240];
    if (curLock && !lockOpts.includes(curLock)) lockOpts.push(curLock);
    const auto = h('select', {}, ...lockOpts.sort((a, b) => a - b).map((m) => h('option', { value: String(m), text: m < 60 ? m + (m === 1 ? ' minute' : ' minutes') : (m / 60) + (m === 60 ? ' hour' : ' hours') })),
      h('option', { value: '0', text: 'Never (stays unlocked until you lock it or quit Orrery)' }));
    auto.value = String(curLock);
    const autoNote = h('p', { class: 'muted', text: 'Never: anyone who can use this PC while Orrery is open can read this vault. Your notes stay encrypted on disk, and quitting Orrery or Ctrl+L still locks it.' });
    const showNote = () => { autoNote.hidden = auto.value !== '0'; }; auto.addEventListener('change', showNote); showNote();
    const br = h('input', { type: 'checkbox', class: 'switch' }); br.checked = !!s.bridge;
    const bw = h('input', { type: 'checkbox', class: 'switch' }); bw.checked = !!s.bridgeWrite;
    const as = h('input', { type: 'checkbox', class: 'switch' }); as.checked = s.autoSum === true;
    const asStatus = h('p', { class: 'muted' });
    const showAuto = (i) => {
      if (!i) return;
      const msg = { signin: 'Paused: Claude Code is not signed in on this PC. Open a terminal, run  claude  and log in once, then press "Summarise now".',
        missing: 'Paused: Claude Code (the claude command) is not installed on this PC.', error: 'Paused after an error: ' + (i.detail || '') }[i.state];
      asStatus.textContent = !i.on ? 'Off.' : msg || `${i.covered} of ${i.total} notes have a Claude summary · ${i.pending} waiting${i.state === 'working' ? ' · ' + i.detail : ''}${i.done ? ' · ' + i.done + ' written this session' : ''}`;
    };
    api('GET', V('autosum')).then(showAuto).catch(() => { });
    // what Claude's reads of this vault cost, by tool (estimated tokens)
    const usage = h('div', { class: 'usage muted' });
    api('GET', V('claudeusage')).then((u) => {
      if (!u || !Object.keys(u.ops).length) { usage.textContent = 'Claude hasn\'t read this vault yet.'; return; }
      const fmt = (n) => (n >= 10000 ? Math.round(n / 1000) + 'k' : n >= 1000 ? (n / 1000).toFixed(1) + 'k' : String(n));
      const today = u.days[new Date().toISOString().slice(0, 10)] || 0, tot = Object.values(u.ops).reduce((a, o) => a + o.tok, 0);
      const rows = Object.entries(u.ops).sort((a, b) => b[1].tok - a[1].tok).slice(0, 8);
      usage.replaceChildren(
        h('p', { text: `About ${fmt(today)} tokens today and ${fmt(tot)} since ${new Date(u.since).toLocaleDateString()} went to Claude from this vault (Orrery's answers only, estimated).` }),
        h('table', { class: 'usage-t' }, ...rows.map(([op, o]) => h('tr', {}, h('td', { text: op }), h('td', { text: o.calls + (o.calls === 1 ? ' call' : ' calls') }), h('td', { text: '~' + fmt(o.tok) + ' tok' }), h('td', { text: '~' + fmt(Math.round(o.tok / o.calls)) + ' each' })))));
    }).catch(() => { });
    const shield = h('input', { type: 'checkbox', class: 'switch' }); shield.checked = localStorage.getItem('orrery.shield') === '1';
    const save = async () => {
      const r = await api('PUT', V('settings'), { topic: topic.value, autoLockMin: +auto.value, bridge: br.checked, bridgeWrite: bw.checked, autoSum: as.checked, aiConsent: consented || undefined });
      api('GET', V('autosum')).then(showAuto).catch(() => { });
      S.idx.topic = r.topic; S.idx.settings = r.settings; await loadIndex(); toast('Settings saved');
    };
    // Turning on anything that lets AI see or change notes asks for informed consent first (Terms of Use §6).
    const consent = {
      br: 'Let AI tools read this vault?\n\nAny AI tool you connect (such as Claude through MCP) will be able to read every note in this vault while it is unlocked. Text it reads is sent to that tool\'s provider (for example Anthropic) under your own agreement with them.\n\nYou are responsible for what connected tools do (Terms of Use, section 6).',
      bw: 'Let AI tools change this vault?\n\nConnected AI tools will be able to create notes, rewrite or replace whole notes, rename and move them. AI can make mistakes or follow instructions hidden in content it reads. Orrery keeps limited history snapshots, but they are not a backup.\n\nYou are responsible for every change an AI tool makes (Terms of Use, section 6).',
      as: 'Turn on automatic Claude summaries?\n\nOrrery will run the claude program with your own Claude login and send the text of changed notes to Anthropic to be summarised. This uses your Claude plan allowance or credits.\n\nYou are responsible for this use and any cost (Terms of Use, section 6).',
    };
    let consented = false;
    const ask = (el, key) => el.addEventListener('change', () => {
      if (el.checked && !confirm(consent[key])) { el.checked = false; return; }
      if (el.checked) consented = true;
      save().catch((e) => { el.checked = false; toast(e.message); });
    });
    ask(br, 'br'); ask(bw, 'bw'); ask(as, 'as');
    for (const el of [topic, auto]) el.addEventListener('change', save);
    shield.onchange = () => localStorage.setItem('orrery.shield', shield.checked ? '1' : '0');
    const bgf = h('input', { type: 'checkbox', class: 'switch' }); bgf.checked = localStorage.getItem('orrery.bgfps') !== '0';
    bgf.onchange = () => { localStorage.setItem('orrery.bgfps', bgf.checked ? '1' : '0'); applyBgFps(); };
    const pinAttrs = { type: 'password', inputmode: 'numeric', maxlength: 12, autocomplete: 'off', class: 'pin-input' };
    const oldPw = h('input', { ...pinAttrs, placeholder: 'Current PIN' });
    const newPw = h('input', { ...pinAttrs, placeholder: 'New PIN (6–12 digits)' });
    for (const i of [oldPw, newPw]) i.addEventListener('input', () => (i.value = i.value.replace(/\D/g, '').slice(0, 12)));
    const log = await api('GET', V('log')), terms = await api('GET', '/api/terms');
    dialog('Settings', [
      h('h3', { text: 'Vault' }),
      h('label', {}, 'Topic (the black hole: also the core note’s title)', topic),
      h('label', {}, 'Auto-lock when idle for', auto), autoNote,
      h('label', {}, 'Privacy shield when window loses focus', shield),
      h('label', {}, 'Save power in the background: slow the galaxy to 15 fps while Orrery isn\'t the active window', bgf),
      h('h3', { text: 'Claude bridge' }),
      h('p', { class: 'muted', text: 'Lets Claude (Claude Code or the Claude desktop app) work with this vault through a local connection, with no API key. Orrery sends nothing itself, but any note Claude reads is sent to Anthropic as part of your conversation. Off until you turn it on, and only while this vault is unlocked.' }),
      h('label', {}, 'Allow Claude to read this vault', br),
      h('label', {}, 'Allow Claude to create & edit notes (a snapshot is taken first; Claude can rewrite notes but cannot delete them)', bw),
      h('label', {}, 'Auto-summaries: Claude keeps a dense summary of every note, so it reads your vault for far fewer tokens', as),
      h('p', { class: 'muted', text: 'Runs in the background through your Claude Code login (no API key) while this vault is unlocked. Note text is sent to Claude to be summarised, with no tools, and edited notes are re-summarised after they settle. Needs "Allow Claude to read" on.' }),
      asStatus,
      h('button', { class: 'ghost', text: 'Summarise now', onclick: async () => showAuto(await api('POST', V('autosum'))) }),
      h('h4', { text: 'Claude token use' }), usage,
      h('p', { class: 'muted', text: 'Connect Claude Code once (run in a terminal):' }),
      h('div', { class: 'codebox', text: info.mcpCmd }),
      h('p', { class: 'muted', text: 'Or from any Claude session with a shell, no setup:' }),
      h('div', { class: 'codebox', text: info.cliCmd }),
      h('h3', { text: 'Security' }),
      h('div', { class: 'stack' }, oldPw, newPw, h('button', { text: 'Change PIN', onclick: async () => {
        try { await api('POST', V('pin'), { old: oldPw.value, new: newPw.value }); oldPw.value = newPw.value = ''; toast('PIN changed'); } catch (e) { toast(e.message); }
      } })),
      h('p', { class: 'muted', text: `Encrypted files: ${info.root}. Back up that folder to protect against disk failure — but vaults only open on this PC under this Windows account, so also keep an export somewhere safe if you might reinstall Windows.` }),
      h('div', { class: 'row' },
        h('button', { text: 'Export decrypted markdown…', onclick: exportVault })),
      h('h3', { text: 'Terms of use' }),
      h('p', { class: 'muted', text: terms.acceptedAt ? `You accepted version ${terms.accepted} on ${new Date(terms.acceptedAt).toLocaleString()}.` : '' }),
      h('div', { class: 'row' }, h('button', { text: 'Read the terms', onclick: () => {
        const art = h('article', { class: 'md terms-text' }); art.innerHTML = MD.render(terms.text, { exists: () => true });
        dialog('Terms of use', [art]);
      } })),
      h('h3', { text: 'Activity log (encrypted)' }),
      h('div', { class: 'log' }, ...log.slice(0, 150).map((l) => h('div', { class: l.who === 'claude' ? 'claude' : '', text: `${new Date(l.t).toLocaleString()}  ${l.who.padEnd(6)} ${l.op}  ${l.detail}` }))),
    ]);
  }
  async function exportVault() {
    if (!confirm('Export this vault as a decrypted, readable file?\n\nThe exported file is NOT encrypted. Anyone who can open it can read all your notes. Keep it somewhere safe (Terms of Use, section 5.5).')) return;
    if (!confirm('This writes ALL notes as plain, unencrypted text to a file in your downloads. Continue?')) return;
    const r = await fetch(V('export'), { headers: { 'x-orrery': '1', 'x-session': S.token } });
    const blob = await r.blob(); const url = URL.createObjectURL(blob);
    const a = h('a', { href: url, download: `orrery-${S.idx.label}.md` }); document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
  $('#settingsBtn').onclick = openSettings;

  // ---------- commands ----------
  async function newNote(title, body = '') {
    const t = title || 'Untitled';
    const m = await api('POST', V('note'), { title: t, body: body || `# ${t}\n\n` });
    S.notes.set(m.id, m); refreshAll(); await openNote(m.id);
    if (!title) { $('#titleInput').focus(); $('#titleInput').select(); }
  }
  // Today's daily note, created if needed (without opening it). Unfinished tasks from the last daily note
  // move into today's Focus; in the old note they are ticked and point here ("→ [[2026-12-12]]").
  async function ensureDaily() {
    const d = new Date(), t = ymd(d);
    const ex = titleIdx().get(t); if (ex) return ex.id;
    await flushSave();
    const prev = [...S.notes.values()].filter((n) => /^\d{4}-\d{2}-\d{2}$/.test(n.title) && n.title < t).sort((a, b) => b.title.localeCompare(a.title))[0];
    let carried = [], prevLines = null;
    if (prev) {
      prevLines = (await api('GET', V('note/' + prev.id))).body.replace(/\r\n?/g, '\n').split('\n');
      for (const l of prevLines) { const m = /^\s*[-*+]\s+\[ \]\s*(.*)$/.exec(l); if (m && m[1].trim()) carried.push(m[1].trim()); }
    }
    const focus = (carried.length ? `_Carried over from [[${prev.title}]]_\n` + carried.map((c) => '- [ ] ' + c).join('\n') + '\n' : '') + '- [ ] ';
    const m = await api('POST', V('note'), { title: t, body: `# ${d.toLocaleDateString(undefined, { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric' })}\n\n## Focus\n${focus}\n\n## Notes\n\n## Log\n` });
    S.notes.set(m.id, m);
    if (carried.length) {
      const moved = prevLines.map((l) => l.replace(/^(\s*[-*+]\s+\[) (\]\s*)(\S.*)$/, (_, a, b, rest) => `${a}x${b}${rest} → [[${t}]]`));
      const pm = await api('PUT', V('note/' + prev.id), { body: moved.join('\n') }); S.notes.set(pm.id, pm);
      toast(`${carried.length} unfinished task${carried.length > 1 ? 's' : ''} carried over from ${prev.title}`);
    }
    refreshAll(); return m.id;
  }
  async function dailyNote() { await flushSave(); openNote(await ensureDaily()); }

  // ---------- tasks across the vault ----------
  let badgeT;
  function refreshTaskBadge() {
    clearTimeout(badgeT);
    badgeT = setTimeout(async () => {
      if (!S.vault || $('#app').hidden) return;
      const l = await api('GET', V('tasks')).catch(() => null); if (!l) return;
      const t = ymd(new Date()), n = l.filter((x) => x.due && x.due <= t).length, b = $('#taskBadge');
      b.hidden = !n; b.textContent = n; $('#tasksBtn').title = n ? `All tasks: ${n} due today or overdue (Ctrl+Shift+T)` : 'All tasks (Ctrl+Shift+T)';
    }, 500);
  }
  async function afterTaskChange(nid) {
    refreshAll();
    if (S.cur === nid && !S.dirty) { const r = await api('GET', V('note/' + nid)); if (S.cur === nid && !S.dirty) { S.body = r.body; $('#editor').value = r.body; renderPreview(); renderStatus(); } }
  }
  // a quick-added task goes into today's daily note, under Focus
  async function addTask(text) {
    text = expandDates(text.trim()); if (!text) return;
    await flushSave();
    const id = await ensureDaily(), lines = (await api('GET', V('note/' + id))).body.replace(/\r\n?/g, '\n').split('\n'), line = '- [ ] ' + text;
    const at = lines.findIndex((l) => /^##\s+Focus\s*$/i.test(l));
    if (at < 0) lines.push(line);
    else {
      let i = at + 1, last = at, blank = -1;
      for (; i < lines.length && !/^#{1,6}\s/.test(lines[i]); i++) if (/^\s*[-*+]\s/.test(lines[i])) { last = i; if (blank < 0 && /^\s*[-*+]\s+\[ \]\s*$/.test(lines[i])) blank = i; }
      if (blank >= 0) lines[blank] = line; else lines.splice(last + 1, 0, line);
    }
    const m = await api('PUT', V('note/' + id), { body: lines.join('\n') }); S.notes.set(m.id, m); await afterTaskChange(id);
  }
  async function openTasks() {
    await flushSave();
    const list = await api('GET', V('tasks')), t = ymd(new Date()), wk = addDays(7), ti = titleIdx();
    const add = h('input', { type: 'text', class: 'tk-add', placeholder: 'Add a task… (try "call mum @tomorrow")' });
    add.onkeydown = async (e) => { if (e.key === 'Enter' && add.value.trim()) { const v = add.value; add.value = ''; try { await addTask(v); toast('Added to today\'s daily note'); openTasks(); } catch (er) { toast(er.message); } } };
    const row = (x) => {
      const cb = h('input', { type: 'checkbox' }), txt = h('span', { class: 'tk-text' });
      txt.innerHTML = MD.render(x.text.replace(DUE_TOKEN, ' ').trim() || '(empty task)', { exists: (n) => ti.has(n.toLowerCase()) }).replace(/^<p>|<\/p>$/g, '');
      const info = x.due ? dueInfo(x.due) : null;
      const r = h('div', { class: 'tk' }, cb, txt, info ? h('span', { class: 'due ' + info.cls, text: '📅 ' + info.label, title: 'Due ' + x.due }) : '',
        h('button', { class: 'link tk-note', text: x.title, title: 'Open note', onclick: () => { closeDialog(); openNote(x.note); } }));
      txt.onclick = (e) => { const a = e.target.closest('a.wikilink'); if (a) { closeDialog(); openByTitle(a.dataset.note, a.dataset.heading); } };
      cb.onchange = async () => {
        try { const m = await api('POST', V('task/' + x.note), { idx: x.idx, done: cb.checked, text: x.text }); S.notes.set(m.id, m); r.classList.toggle('done', cb.checked); await afterTaskChange(x.note); }
        catch (e) { cb.checked = !cb.checked; toast(e.message); }
      };
      return r;
    };
    const groups = [['Overdue', (x) => x.due && x.due < t], ['Today', (x) => x.due === t], ['Next 7 days', (x) => x.due && x.due > t && x.due <= wk], ['Later', (x) => x.due && x.due > wk], ['No due date', (x) => !x.due]];
    const kids = [add, h('p', { class: 'muted tk-help', text: 'Every "- [ ]" checkbox in every note shows up here. Give one a due date with @2026-12-20, @tomorrow or @friday.' })];
    for (const [name, test] of groups) { const g = list.filter(test); if (g.length) kids.push(h('h3', { text: `${name} · ${g.length}` }), ...g.map(row)); }
    if (!list.length) kids.push(h('p', { class: 'muted', text: 'No open tasks. Nice.' }));
    dialog('Tasks', kids); setTimeout(() => add.focus(), 30);
  }
  $('#tasksBtn').onclick = openTasks;

  // ---------- templates ----------
  const TEMPLATES = [
    { name: 'Meeting notes', icon: '👥', title: 'Meeting {{date}}', body: '# {{title}}\n\n{{date:long}} · {{time}}\n\n## Attendees\n- \n\n## Agenda\n- \n\n## Notes\n\n## Decisions\n- \n\n## Action items\n- [ ] \n' },
    { name: 'Journal entry', icon: '📓', title: 'Journal {{date}}', body: '# {{title}}\n\n{{date:long}}\n\n## How I feel\n\n## Grateful for\n1. \n\n## What happened\n\n## Tomorrow\n- [ ] \n' },
    { name: 'To-do list', icon: '☑', title: '', body: '# {{title}}\n\n- [ ] \n' },
    { name: 'Project', icon: '🚀', title: '', body: '# {{title}}\n\n## Goal\n\n## Why it matters\n\n## Milestones\n- [ ] \n\n## Resources\n- \n\n## Log\n- {{date}}: started\n' },
    { name: 'Weekly review', icon: '🗓', title: 'Week of {{date}}', body: '# {{title}}\n\n## Wins\n- \n\n## Challenges\n- \n\n## Lessons\n- \n\n## Next week\n- [ ] \n' },
    { name: 'Book or article', icon: '📚', title: '', body: '# {{title}}\n\n**Author:** \n**Started:** {{date}}\n\n## Key ideas\n- \n\n## Quotes\n> \n\n## My thoughts\n\n## Rating\n☆☆☆☆☆\n' },
    { name: 'Recipe', icon: '🍳', title: '', body: '# {{title}}\n\n**Serves:** \n**Time:** \n\n## Ingredients\n- \n\n## Steps\n1. \n\n## Notes\n' },
  ];
  function fillTemplate(src, title) {
    const d = new Date();
    return src.replace(/\{\{\s*(title|date:long|date|time|weekday)\s*\}\}/g, (_, k) => k === 'title' ? title : k === 'date' ? ymd(d) : k === 'time' ? d.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' })
      : k === 'weekday' ? d.toLocaleDateString(undefined, { weekday: 'long' }) : d.toLocaleDateString(undefined, { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric' }));
  }
  function openTemplates() {
    const tIn = h('input', { type: 'text', class: 'tpl-title', placeholder: 'Title (optional)' });
    const pick = async (tpl) => {
      let body = tpl.body;
      if (tpl.note) body = (await api('GET', V('note/' + tpl.note))).body.replace(/(^|[ \t])#template\b[ \t]*/gi, (_, p) => p).replace(/^\s+/, '');
      const title = tIn.value.trim() || fillTemplate(tpl.title || '', '');
      if (!title) body = body.replace(/^#\s+\{\{\s*title\s*\}\}\s*\n+/, '');
      closeDialog(); await newNote(title, fillTemplate(body, title || 'Untitled'));
    };
    const card = (tpl) => h('button', { class: 'tpl', onclick: () => pick(tpl) }, h('span', { class: 'tpl-ic', text: tpl.icon || '📄' }), h('b', { text: tpl.name }),
      h('small', { text: tpl.note ? 'your template' : (tpl.body.match(/^##\s+(.+)$/gm) || []).map((x) => x.slice(3)).slice(0, 3).join(' · ') || 'checklist' }));
    const mine = [...S.notes.values()].filter((n) => !n.system && n.tags.includes('template')).map((n) => ({ name: n.title, icon: '📄', note: n.id }));
    dialog('New note from a template', [tIn, h('div', { class: 'tpl-grid' }, ...TEMPLATES.map(card)), h('h3', { text: 'Your templates' }),
      mine.length ? h('div', { class: 'tpl-grid' }, ...mine.map(card)) : h('p', { class: 'muted', text: 'Tag any note #template and it appears here. {{title}}, {{date}}, {{date:long}}, {{time}} and {{weekday}} are filled in for you.' })]);
    setTimeout(() => tIn.focus(), 30);
  }

  // ---------- focus mode & print ----------
  function toggleFocus(on = !$('#app').classList.contains('focus')) {
    if (on && $('#noteView').hidden) return;
    $('#app').classList.toggle('focus', on);
    if (on) { toast('Focus mode: Esc or Ctrl+Shift+F to leave'); if (S.mode !== 'read') $('#editor').focus(); }
  }
  $('#focusBtn').onclick = () => toggleFocus();
  function printNote() {
    if (!S.cur || $('#noteView').hidden) return toast('Open a note to print it');
    const n = S.notes.get(S.cur), ti = titleIdx(), box = h('article', { id: 'printView', class: 'md' }), body = h('div');
    body.innerHTML = MD.render(S.body, { exists: (t) => ti.has(t.toLowerCase()) }); decorateDue(body);
    if (!/^#\s/.test(S.body.trimStart())) box.append(h('h1', { text: n.title }));
    box.append(body); document.body.append(box);
    try { window.print(); } finally { setTimeout(() => box.remove(), 500); }
  }
  async function lockAll() { await flushSave(); await api('POST', '/api/lock', { vault: S.vault }).catch(() => { }); toLock(); }
  // sidebar open / closed, remembered between sessions
  function toggleSide(open) {
    const hide = open === undefined ? !$('#app').classList.contains('hide-left') : !open;
    $('#app').classList.toggle('hide-left', hide); localStorage.setItem('orrery.sideHidden', hide ? '1' : '0'); layoutGalaxy();
  }
  $('#sideClose').onclick = () => toggleSide(false); $('#sideOpen').onclick = () => toggleSide(true);
  if (localStorage.getItem('orrery.sideHidden') === '1') $('#app').classList.add('hide-left');
  $('#newNoteBtn').onclick = () => newNote(); $('#dailyBtn').onclick = dailyNote; $('#lockBtn').onclick = lockAll;
  $('#switchVault').onclick = async () => { await flushSave(); showLock(); };

  const commands = [
    { name: 'New star (note)', key: 'Ctrl+N', run: () => newNote() },
    { name: 'New planet of this note', run: () => { if (S.cur) { const b = $('#planets .chip.add'); if (b) b.click(); } } },
    { name: 'Open the core (black hole) note', run: () => S.idx.core && openNote(S.idx.core) },
    { name: 'New note from template', key: 'Ctrl+Shift+N', run: openTemplates },
    { name: 'Open today\'s daily note', key: 'Ctrl+D', run: dailyNote },
    { name: 'Tasks: everything to do', key: 'Ctrl+Shift+T', run: openTasks },
    { name: 'Focus mode', key: 'Ctrl+Shift+F', run: () => toggleFocus() },
    { name: 'Print / save note as PDF', run: printNote },
    { name: 'Show galaxy', key: 'Ctrl+G', run: showGalaxy },
    { name: 'Lock vault', key: 'Ctrl+L', run: lockAll },
    { name: 'Switch vault', run: () => $('#switchVault').click() },
    { name: 'Settings', key: 'Ctrl+,', run: openSettings },
    { name: 'What Claude sees (vault overview)', run: vaultOverview },
    { name: 'Toggle edit / split / read', key: 'Ctrl+E', run: () => setMode(S.mode === 'edit' ? 'split' : S.mode === 'split' ? 'read' : 'edit') },
    { name: 'Toggle sidebar', key: 'Ctrl+Shift+\\', run: () => toggleSide() },
    { name: 'Toggle right panel', key: 'Ctrl+\\', run: () => $('#app').classList.toggle(innerWidth <= 1150 ? 'show-right' : 'hide-right') },
    { name: 'Pause / play orbits', key: 'Space', run: () => $('#gxPause').click() },
    { name: 'Cinematic camera orbit', key: 'C', run: () => $('#gxCine').click() },
    { name: 'Top-down / angled view', key: 'T', run: () => $('#gxTop').click() },
    { name: 'Random note', run: () => { const a = [...S.notes.keys()]; if (a.length) openNote(a[Math.floor(Math.random() * a.length)]); } },
    { name: 'Export decrypted markdown', run: exportVault },
  ];
  let palItems = [], palSel = 0, palNotesOnly = false;
  function openPalette(notesOnly) {
    palNotesOnly = notesOnly; $('#palette').hidden = false; $('#palInput').value = ''; $('#palInput').placeholder = notesOnly ? 'Jump to note…' : 'Type a command or note…';
    drawPalette(); $('#palInput').focus();
  }
  const fuzzy = (q, s) => { q = q.toLowerCase(); s = s.toLowerCase(); if (!q) return 1; const i = s.indexOf(q); if (i >= 0) return 100 - i; let j = 0; for (const c of s) if (c === q[j]) j++; return j === q.length ? 1 : 0; };
  function drawPalette() {
    const q = $('#palInput').value.trim();
    // with nothing typed, notes are listed most recently edited first
    const notes = [...S.notes.values()].map((n) => ({ name: n.title, sub: q ? fmtK(n.tok) + ' tok' : 'edited ' + ago(n.updated), run: () => openNote(n.id), s: q ? fuzzy(q, n.title) + (n.pinned ? 5 : 0) : 1 + n.updated / 1e14 }));
    const cmds = palNotesOnly ? [] : commands.map((c) => ({ name: '› ' + c.name, sub: c.key || '', run: c.run, s: fuzzy(q, c.name) + 2 }));
    palItems = [...cmds, ...notes].filter((x) => x.s > 0).sort((a, b) => b.s - a.s).slice(0, 40);
    if (q && palNotesOnly !== null) palItems.push({ name: `＋ Create “${q}”`, sub: 'new note', run: () => newNote(q) });
    palSel = 0; renderPal();
  }
  function renderPal() { $('#palList').replaceChildren(...palItems.map((x, i) => h('div', { class: i === palSel ? 'on' : '', onmousedown: () => runPal(i) }, h('span', { text: x.name }), h('small', { text: x.sub })))); $('#palList').children[palSel]?.scrollIntoView({ block: 'nearest' }); }
  function runPal(i) { const x = palItems[i]; $('#palette').hidden = true; x && x.run(); }
  $('#palInput').oninput = drawPalette;
  $('#palInput').onkeydown = (e) => {
    if (e.key === 'ArrowDown') { palSel = Math.min(palItems.length - 1, palSel + 1); renderPal(); e.preventDefault(); }
    else if (e.key === 'ArrowUp') { palSel = Math.max(0, palSel - 1); renderPal(); e.preventDefault(); }
    else if (e.key === 'Enter') runPal(palSel);
    else if (e.key === 'Escape') $('#palette').hidden = true;
  };
  $('#palette').onclick = (e) => { if (e.target.id === 'palette') $('#palette').hidden = true; };

  document.addEventListener('keydown', (e) => {
    if ($('#app').hidden) return;
    const mod = e.ctrlKey || e.metaKey, k = e.key.toLowerCase();
    if (mod && e.shiftKey && k === 'n') { e.preventDefault(); openTemplates(); }
    else if (mod && e.shiftKey && k === 't') { e.preventDefault(); openTasks(); }
    else if (mod && e.shiftKey && k === 'f') { e.preventDefault(); toggleFocus(); }
    else if (mod && k === 'p') { e.preventDefault(); openPalette(false); }
    else if (mod && k === 'o') { e.preventDefault(); openPalette(true); }
    else if (mod && k === 'n') { e.preventDefault(); newNote(); }
    else if (mod && k === 'd') { e.preventDefault(); dailyNote(); }
    else if (mod && k === 'g') { e.preventDefault(); showGalaxy(); }
    else if (mod && k === 'l') { e.preventDefault(); lockAll(); }
    else if (mod && k === 'e') { e.preventDefault(); if (S.cur) setMode(S.mode === 'edit' ? 'split' : S.mode === 'split' ? 'read' : 'edit'); }
    else if (mod && e.shiftKey && (e.key === '|' || e.code === 'Backslash')) { e.preventDefault(); toggleSide(); }
    else if (mod && e.key === '\\') { e.preventDefault(); commands.find((c) => c.name === 'Toggle right panel').run(); }
    else if (mod && k === 's') { e.preventDefault(); flushSave(); }
    else if (mod && e.key === ',') { e.preventDefault(); openSettings(); }
    else if (e.key === 'Escape') { if ($('#palette').hidden && $('#dialog').hidden) toggleFocus(false); $('#palette').hidden = true; closeDialog(); }
    else if (!$('#galaxyView').hidden && document.activeElement === document.body && !mod) {
      if (e.key === ' ') { e.preventDefault(); $('#gxPause').click(); }
      else if (k === 'c') $('#gxCine').click();
      else if (k === 't') $('#gxTop').click();
      else if (k === 'f') galaxy.fit();
    }
  });

  // drag & drop .md / .txt import
  document.addEventListener('dragover', (e) => { if (e.dataTransfer.types.includes('Files')) e.preventDefault(); });
  document.addEventListener('drop', async (e) => {
    if (!e.dataTransfer.files.length || $('#app').hidden) return;
    if ([...e.dataTransfer.files].every((f) => f.type.startsWith('image/'))) { if (S.cur && !$('#noteView').hidden) { e.preventDefault(); insertImages([...e.dataTransfer.files]); } return; }
    e.preventDefault();
    let n = 0;
    for (const f of e.dataTransfer.files) {
      if (!/\.(md|markdown|txt)$/i.test(f.name) || f.size > 5e6) continue;
      const m = await api('POST', V('note'), { title: f.name.replace(/\.[^.]+$/, ''), body: await f.text() });
      S.notes.set(m.id, m); n++;
    }
    refreshAll(); toast(`Imported and encrypted ${n} file(s)`);
  });

  // ---------- live updates ----------
  // Claude (or the auto-summariser) can change the vault while it's open. Every couple of seconds the window
  // checks a change counter; when it moves, the index is reloaded and only what really changed is redrawn:
  // new notes form as stars in the galaxy, new sections as planets.
  let liveBusy = false;
  const sig = (n) => [n.updated, n.title, n.parent || '', n.tok, (n.tags || []).join(), n.pinned ? 1 : 0, n.claude ? n.claude.at : 0].join('|');
  async function liveCheck() {
    if (liveBusy || $('#app').hidden || !S.vault || !S.idx || document.hidden) return;
    liveBusy = true;
    try {
      const { rev } = await api('GET', V('rev'));
      if (rev === S.idx.rev) return;
      const idx = await api('GET', V('index'));
      const before = S.notes, added = [], changed = [];
      for (const n of idx.notes) { const o = before.get(n.id); if (!o) added.push(n); else if (sig(o) !== sig(n)) changed.push(n); }
      const removed = [...before.keys()].filter((id) => !idx.notes.some((n) => n.id === id));
      S.idx = idx;
      if (!added.length && !changed.length && !removed.length) return;
      S.notes = new Map(idx.notes.map((n) => [n.id, n]));
      refreshAll();
      const fromClaude = [...added, ...changed].filter((n) => n.by === 'claude');
      if (added.length) toast(added.length === 1 ? `New note: ${added[0].title}` : `${added.length} new notes`);
      else if (fromClaude.length) toast(fromClaude.length === 1 ? `Claude updated ${fromClaude[0].title}` : `Claude updated ${fromClaude.length} notes`);
      // the note on screen changed underneath us: reload it unless you're in the middle of typing
      const cur = S.cur && changed.find((n) => n.id === S.cur);
      if (cur && !$('#noteView').hidden && before.get(S.cur).updated !== cur.updated) {
        if (!S.dirty && !saving) {
          const E = $('#editor'), focused = document.activeElement === E;
          const ed = E.scrollTop, pv = $('#preview').scrollTop, s0 = E.selectionStart, s1 = E.selectionEnd;
          await openNote(S.cur);
          E.scrollTop = ed; $('#preview').scrollTop = pv;
          if (focused) { E.focus(); E.setSelectionRange(s0, s1); }
          if (!fromClaude.length) toast('Note updated');
        } else toast('This note was also changed outside this window while you were typing. Your version will save over it.', 6000);
      }
      if (S.cur && removed.includes(S.cur)) showGalaxy();
    } catch { } finally { liveBusy = false; }
  }
  setInterval(liveCheck, 2000);
  document.addEventListener('visibilitychange', liveCheck);

  // activity + auto-lock sync + privacy shield
  let active = false;
  for (const ev of ['keydown', 'pointerdown', 'wheel']) document.addEventListener(ev, () => (active = true), { passive: true });
  setInterval(async () => {
    if ($('#app').hidden || !S.vault) return;
    const r = await api('POST', '/api/ping', { vault: S.vault, active }).catch(() => null);
    active = false;
    if (r && !r.unlocked) { toLock(); toast('Vault auto-locked'); }
  }, 30000);
  window.addEventListener('blur', () => { if (localStorage.getItem('orrery.shield') === '1' && !$('#app').hidden) $('#shield').hidden = false; });
  window.addEventListener('focus', () => ($('#shield').hidden = true));
  // background frame cap (on unless turned off in Settings); applies to the lock-screen galaxy too
  function applyBgFps() { Galaxy.bgFps = localStorage.getItem('orrery.bgfps') === '0' ? 0 : 15; }
  applyBgFps();

  // ---------- boot ----------
  // First run: the terms of use must be accepted before any vault can be created or opened.
  async function ensureTerms() {
    const t = await api('GET', '/api/terms');
    if (t.accepted) return;
    $('#lock').hidden = true; $('#app').hidden = true; $('#terms').hidden = false; veil.classList.remove('on');
    $('#termsText').innerHTML = MD.render(t.text, { exists: () => true });
    const check = $('#termsCheck'), agree = $('#termsAgree'), box = $('#termsText');
    check.checked = false; check.disabled = true; agree.disabled = true; box.scrollTop = 0;
    $('#termsCheckRow').classList.add('locked');
    // the tick box only unlocks once the whole text has been scrolled through
    const reached = () => {
      if (box.scrollTop + box.clientHeight >= box.scrollHeight - 24) { check.disabled = false; $('#termsCheckRow').classList.remove('locked'); box.removeEventListener('scroll', reached); }
    };
    box.addEventListener('scroll', reached); requestAnimationFrame(reached);
    check.onchange = () => (agree.disabled = !check.checked);
    $('#termsDecline').onclick = () => {
      if (window.chrome && window.chrome.webview) return window.chrome.webview.postMessage('close');
      $('#termsErr').textContent = 'You need to agree to use Orrery. You can close this tab.';
    };
    await new Promise((resolve) => {
      agree.onclick = async () => {
        if (!check.checked) return;
        try { await api('POST', '/api/terms', { agree: true, ageConfirmed: true, version: t.version }); $('#terms').hidden = true; resolve(); }
        catch (e) { $('#termsErr').textContent = e.message; }
      };
    });
  }

  (async () => {
    try { await ensureTerms(); } catch { veil.classList.remove('on'); }
    if (S.token && S.vault) {
      try { await enterApp(); return; } catch { }
    }
    await showLock().catch(() => { });
    await frame(); await frame(); veil.classList.remove('on');
  })();
})();
