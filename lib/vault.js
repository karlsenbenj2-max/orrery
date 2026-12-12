'use strict';
// Encrypted vault: every note body, the index (titles, tags, links, digests),
// history snapshots and the activity log are AES-256-GCM encrypted at rest.
// Only vault.json (salt, KDF params, wrapped key, a label you choose) is plaintext.
const fs = require('fs');
const path = require('path');
const C = require('./crypto');
const D = require('./digest');

const { deviceSecret } = require('./device');

// PINs have few combinations, so the key is (1) memory-hard scrypt, ~256 MiB per guess, and
// (2) mixed with a per-PC secret protected by Windows (DPAPI): stolen vault files alone can't be brute-forced.
const PIN_KDF = { N: 1 << 18, r: 8, p: 1 };
// New PINs (create / change) must not be trivially guessable: same rule as the create screen.
function checkNewPin(pin) {
  checkPin(pin); const p = String(pin);
  if (new Set(p).size <= 2 || '01234567890 9876543210'.includes(p) || /(\d\d)\1\1/.test(p)) throw Object.assign(new Error('That PIN is too easy to guess — avoid repeats and sequences'), { status: 400 });
}
function checkPin(pin) { if (!/^\d{6,12}$/.test(String(pin || ''))) throw Object.assign(new Error('PIN must be 6–12 digits'), { status: 400 }); }
async function pinKey(root, pin, kdf) {
  checkPin(pin);
  const k = await C.deriveKey(String(pin), Buffer.from(kdf.salt, 'base64'), kdf);
  const kek = require('crypto').createHmac('sha256', deviceSecret(root)).update(k).digest();
  C.wipe(k);
  return kek;
}

const HIST_MAX = 30, HIST_GAP = 10 * 60 * 1000, LOG_MAX = 400;

function atomicWrite(file, data) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = file + '.' + C.randomId(4) + '.tmp';
  fs.writeFileSync(tmp, data, { mode: 0o600 });
  fs.renameSync(tmp, file);
}

class Vault {
  constructor(dir) {
    this.dir = dir;
    this.header = JSON.parse(fs.readFileSync(path.join(dir, 'vault.json'), 'utf8'));
    this.id = this.header.id;
    this.dek = null; this.index = null; this.cache = new Map();
    this.lastActivity = 0;
  }

  static list(root) {
    if (!fs.existsSync(root)) return [];
    return fs.readdirSync(root, { withFileTypes: true })
      .filter((d) => d.isDirectory() && fs.existsSync(path.join(root, d.name, 'vault.json')))
      .map((d) => new Vault(path.join(root, d.name)));
  }

  static async create(root, { label, pin, topic }) {
    checkNewPin(pin);
    const id = C.randomId(6);
    const dir = path.join(root, id);
    const salt = require('crypto').randomBytes(32);
    const kdf = { alg: 'scrypt+dpapi', ...PIN_KDF, salt: salt.toString('base64') };
    const kek = await pinKey(root, pin, kdf);
    const dek = require('crypto').randomBytes(32);
    const header = {
      format: 'orrery-vault', v: 2, auth: 'pin', id, label: String(label || 'Vault').slice(0, 60), created: Date.now(),
      kdf, wrapped: C.seal(kek, dek, 'dek:' + id).toString('base64'),
    };
    fs.mkdirSync(path.join(dir, 'notes'), { recursive: true });
    atomicWrite(path.join(dir, 'vault.json'), JSON.stringify(header, null, 2));
    const v = new Vault(dir);
    v.dek = dek; v.epoch = 1;
    // Claude access (read, write, auto-summaries) is opt-in for every new vault
    v.index = { topic: String(topic || label || 'My Universe'), settings: { bridge: false, bridgeWrite: false, autoSum: false, autoLockMin: 15 }, notes: Object.create(null), trash: Object.create(null), log: [] };
    v.saveIndex();
    v.ensureGuide(); v.ensureCore();
    C.wipe(kek);
    v.lock();
    return v;
  }

  get unlocked() { return !!this.dek; }
  get label() { return this.header.label; }
  get root() { return path.dirname(this.dir); }

  // The PIN is always checked, even when the vault is already open: being unlocked must never let
  // another caller in without the PIN.
  async unlock(pin) {
    const kek = await pinKey(this.root, pin, this.header.kdf);
    let dek;
    try { dek = C.open(kek, Buffer.from(this.header.wrapped, 'base64'), 'dek:' + this.id); }
    catch { throw new Error('Wrong PIN'); }
    finally { C.wipe(kek); }
    if (this.dek) { C.wipe(dek); this.touch(); return; }
    this.dek = dek;
    this.epoch = (this.epoch || 0) + 1; // sessions are bound to one unlock; locking ends them
    this.index = C.openJSON(this.dek, fs.readFileSync(path.join(this.dir, 'index.enc')), 'index:' + this.id);
    this.index.trash ||= {}; this.index.log ||= []; this.index.settings ||= {};
    // note tables keyed by user-supplied ids: no prototype, so ids like "__proto__" are just missing keys
    this.index.notes = Object.assign(Object.create(null), this.index.notes);
    this.index.trash = Object.assign(Object.create(null), this.index.trash);
    this.index.atts = Object.assign(Object.create(null), this.index.atts);
    this.ensureGuide(); this.ensureCore();
    this.touch();
  }

  // PIN check without unlocking (used before deleting a vault)
  async checkPin(pin) {
    const kek = await pinKey(this.root, pin, this.header.kdf);
    try { C.wipe(C.open(kek, Buffer.from(this.header.wrapped, 'base64'), 'dek:' + this.id)); }
    catch { throw new Error('Wrong PIN'); } finally { C.wipe(kek); }
  }
  // Deletes the whole vault folder from disk. There is no undo.
  destroy() {
    this.lock();
    fs.rmSync(this.dir, { recursive: true, force: true });
  }

  lock() {
    C.wipe(this.dek); this.dek = null; this.index = null; this.cache.clear();
  }

  async changePin(oldPin, newPin) {
    checkNewPin(newPin);
    const oldK = await pinKey(this.root, oldPin, this.header.kdf);
    try { C.open(oldK, Buffer.from(this.header.wrapped, 'base64'), 'dek:' + this.id); }
    catch { throw new Error('Current PIN is wrong'); } finally { C.wipe(oldK); }
    const kdf = { alg: 'scrypt+dpapi', ...PIN_KDF, salt: require('crypto').randomBytes(32).toString('base64') };
    const kek = await pinKey(this.root, newPin, kdf);
    this.header.kdf = kdf;
    this.header.wrapped = C.seal(kek, this.dek, 'dek:' + this.id).toString('base64');
    C.wipe(kek);
    atomicWrite(path.join(this.dir, 'vault.json'), JSON.stringify(this.header, null, 2));
  }

  need() { if (!this.dek) throw Object.assign(new Error('Vault is locked'), { status: 423 }); }
  touch() { this.lastActivity = Date.now(); }

  saveIndex() {
    this.need();
    this.rev = (this.rev || 0) + 1; // lets an open window notice changes made elsewhere (Claude, auto-summaries)
    atomicWrite(path.join(this.dir, 'index.enc'), C.sealJSON(this.dek, this.index, 'index:' + this.id));
  }

  log(who, op, detail) {
    this.index.log.push({ t: Date.now(), who, op, detail: String(detail || '').slice(0, 140) });
    if (this.index.log.length > LOG_MAX) this.index.log.splice(0, this.index.log.length - LOG_MAX);
  }

  notePath(nid) { return path.join(this.dir, 'notes', nid + '.enc'); }

  meta(nid) { this.need(); return this.index.notes[nid] || null; }
  all() { this.need(); return Object.values(this.index.notes); }

  byTitle(title) {
    const t = String(title || '').toLowerCase().trim();
    return this.all().find((n) => n.title.toLowerCase() === t) || null;
  }
  resolve(ref) { return this.meta(ref) || this.byTitle(ref); }

  body(nid) {
    this.need();
    if (this.cache.has(nid)) return this.cache.get(nid);
    if (!this.index.notes[nid] && !this.index.trash[nid]) throw Object.assign(new Error('No such note'), { status: 404 });
    const b = C.openText(this.dek, fs.readFileSync(this.notePath(nid)), `note:${this.id}:${nid}`);
    this.cache.set(nid, b);
    return b;
  }

  uniqueTitle(title, except) {
    let base = String(title || 'Untitled').replace(/[\[\]|#^\n\r]/g, '').trim().slice(0, 120) || 'Untitled';
    let t = base, i = 2;
    while (this.all().some((n) => n.id !== except && n.title.toLowerCase() === t.toLowerCase())) t = `${base} ${i++}`;
    return t;
  }

  validParent(nid, parent) {
    if (!parent || parent === this.index.core) return null; // orbiting the core = orbiting the black hole
    if (nid === this.index.core) return null; // the core never moves
    if (!this.index.notes[parent]) return null;
    for (let p = parent, guard = 0; p && guard < 1000; p = this.index.notes[p]?.parent, guard++) if (p === nid) return null;
    return parent;
  }

  buildMeta(nid, title, body, prev) {
    const now = Date.now();
    return {
      id: nid, title, parent: prev?.parent || null,
      tags: D.extractTags(body), links: D.extractLinks(body),
      created: prev?.created || now, updated: now,
      chars: body.length, tok: D.tok(body),
      dg: D.digest(title, body),
      claude: prev?.claude || null,
      hist: prev?.hist || [],
      pinned: prev?.pinned || false,
      system: prev?.system || false,
      core: prev?.core || false,
      by: prev?.by || null,
    };
  }

  writeBody(nid, body) {
    atomicWrite(this.notePath(nid), C.sealText(this.dek, body, `note:${this.id}:${nid}`));
    this.cache.set(nid, body);
  }

  snapshot(nid, force) {
    const m = this.index.notes[nid];
    if (!m) return;
    const last = m.hist[m.hist.length - 1];
    if (!force && last && Date.now() - last.t < HIST_GAP) return;
    const f = C.randomId(8);
    atomicWrite(path.join(this.dir, 'hist', f + '.enc'), C.sealJSON(this.dek, { title: m.title, body: this.body(nid) }, `hist:${this.id}:${f}`));
    m.hist.push({ t: Date.now(), f, chars: m.chars });
    while (m.hist.length > HIST_MAX) {
      const old = m.hist.shift();
      try { fs.unlinkSync(path.join(this.dir, 'hist', old.f + '.enc')); } catch { }
    }
  }

  history(nid, f) {
    this.need();
    const m = this.index.notes[nid];
    if (!m) throw Object.assign(new Error('No such note'), { status: 404 });
    if (!f) return m.hist.map((h) => ({ t: h.t, f: h.f, chars: h.chars })).reverse();
    if (!m.hist.some((h) => h.f === f)) throw Object.assign(new Error('No such snapshot'), { status: 404 });
    return C.openJSON(this.dek, fs.readFileSync(path.join(this.dir, 'hist', f + '.enc')), `hist:${this.id}:${f}`);
  }

  create({ title, body = '', parent = null }, who = 'you') {
    this.need();
    let nid; do nid = C.randomId(6); while (this.index.notes[nid] || this.index.trash[nid]);
    const t = this.uniqueTitle(title);
    const m = this.buildMeta(nid, t, String(body));
    m.parent = this.validParent(nid, parent); m.by = who;
    this.writeBody(nid, String(body));
    this.index.notes[nid] = m;
    this.log(who, 'create', t);
    this.saveIndex();
    return m;
  }

  update(nid, { title, body, parent }, who = 'you') {
    this.need();
    const prev = this.index.notes[nid];
    if (!prev) throw Object.assign(new Error('No such note'), { status: 404 });
    if (prev.system) throw Object.assign(new Error(`"${prev.title}" is Orrery's built-in guide. It is read-only and the app keeps it up to date. Put your own notes in new notes.`), { status: 403 });
    const oldBody = this.body(nid);
    const newBody = body === undefined ? oldBody : String(body);
    const newTitle = title === undefined ? prev.title : this.uniqueTitle(title, nid);
    if (newBody !== oldBody) this.snapshot(nid, who !== 'you');
    const m = this.buildMeta(nid, newTitle, newBody, prev);
    if (parent !== undefined) m.parent = this.validParent(nid, parent);
    if (newBody === oldBody && newTitle === prev.title) m.updated = prev.updated; else m.by = who;
    this.index.notes[nid] = m;
    if (newBody !== oldBody) this.writeBody(nid, newBody);
    if (newTitle !== prev.title) this.renameLinks(prev.title, newTitle, nid);
    if (prev.core && newTitle !== prev.title) this.index.topic = newTitle.slice(0, 80); // the core's title is the vault topic
    if (newBody !== oldBody || newTitle !== prev.title || parent !== undefined) {
      this.log(who, 'update', newTitle);
      this.saveIndex();
    }
    return m;
  }

  // Obsidian-style: renaming a note rewrites [[links]] pointing at it.
  renameLinks(oldT, newT, except) {
    const esc = oldT.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const re = new RegExp(`\\[\\[${esc}(?=[\\]|#])`, 'gi');
    for (const n of this.all()) {
      if (n.id === except || !n.links.some((l) => l.toLowerCase() === oldT.toLowerCase())) continue;
      const b = this.body(n.id), nb = b.replace(re, '[[' + newT);
      if (nb !== b) { this.writeBody(n.id, nb); Object.assign(n, this.buildMeta(n.id, n.title, nb, n)); }
    }
  }

  setFlag(nid, key, val) {
    const m = this.meta(nid);
    if (!m) throw Object.assign(new Error('No such note'), { status: 404 });
    if (m.system && key === 'pinned') return m; // the guide always stays pinned
    m[key] = val; this.saveIndex(); return m;
  }

  setClaudeSummary(nid, summary, who = 'claude') {
    const m = this.meta(nid);
    if (!m) throw Object.assign(new Error('No such note'), { status: 404 });
    m.claude = { summary: String(summary).trim().slice(0, 1200), at: Date.now(), by: who };
    this.log(who, 'summarize', m.title);
    this.saveIndex();
    return m;
  }

  remove(nid, who = 'you') {
    const m = this.meta(nid);
    if (!m) throw Object.assign(new Error('No such note'), { status: 404 });
    if (m.system) throw Object.assign(new Error(`"${m.title}" is Orrery's built-in guide and can't be deleted.`), { status: 403 });
    if (m.core) throw Object.assign(new Error(`"${m.title}" is the core of this vault (the black hole) and can't be deleted. Rename or rewrite it instead.`), { status: 403 });
    for (const c of this.all()) if (c.parent === nid) c.parent = m.parent || null;
    delete this.index.notes[nid];
    this.index.trash[nid] = { ...m, deleted: Date.now() };
    this.log(who, 'trash', m.title);
    this.saveIndex();
  }

  restore(nid) {
    this.need();
    const m = this.index.trash[nid];
    if (!m) throw Object.assign(new Error('Not in trash'), { status: 404 });
    delete this.index.trash[nid]; delete m.deleted;
    m.title = this.uniqueTitle(m.title, nid);
    m.parent = this.validParent(nid, m.parent);
    this.index.notes[nid] = m;
    this.log('you', 'restore', m.title);
    this.saveIndex();
    return m;
  }

  purge(nid) {
    this.need();
    const m = this.index.trash[nid];
    if (!m) throw Object.assign(new Error('Not in trash'), { status: 404 });
    for (const h of m.hist || []) try { fs.unlinkSync(path.join(this.dir, 'hist', h.f + '.enc')); } catch { }
    try { fs.unlinkSync(this.notePath(nid)); } catch { }
    delete this.index.trash[nid]; this.cache.delete(nid);
    this.log('you', 'purge', m.title);
    this.saveIndex();
  }

  // Every vault carries one built-in guide note (index.guide): pinned, read-only, can't be deleted.
  // It explains Orrery to the user and to the next Claude session. The app owns its text: on every
  // unlock it is recreated if missing and rewritten if this version of Orrery has a newer guide.
  ensureGuide() {
    const ix = this.index;
    let m = ix.guide && ix.notes[ix.guide];
    if (!m && ix.guide && ix.trash[ix.guide]) { m = ix.trash[ix.guide]; delete ix.trash[ix.guide]; delete m.deleted; ix.notes[m.id] = m; }
    if (!m) {
      let nid; do nid = C.randomId(6); while (ix.notes[nid] || ix.trash[nid]);
      m = { id: nid, hist: [] }; ix.guide = nid;
    }
    const nid = m.id, title = this.uniqueTitle(GUIDE_TITLE, nid);
    let cur = null; try { cur = fs.existsSync(this.notePath(nid)) ? this.body(nid) : null; } catch { }
    if (cur === GUIDE && m.title === title && m.system && m.pinned && !m.parent && m.by === 'orrery' && ix.guideV === GUIDE_V) return;
    if (cur !== GUIDE) this.writeBody(nid, GUIDE);
    const fresh = this.buildMeta(nid, title, GUIDE, m);
    Object.assign(fresh, { parent: null, pinned: true, system: true, by: 'orrery', created: m.created || Date.now() });
    if (cur === GUIDE) fresh.updated = m.updated || fresh.updated;
    ix.notes[nid] = fresh; ix.guideV = GUIDE_V;
    if (cur !== GUIDE) this.log('orrery', cur === null ? 'create' : 'update', title);
    this.saveIndex();
  }

  // The core note: the black hole at the centre of the galaxy. Its title is the vault topic and its text
  // says what the vault is for. Created on first unlock; kept in step with the topic.
  ensureCore() {
    const ix = this.index; let m = ix.core && ix.notes[ix.core];
    if (!m && ix.core && ix.trash[ix.core]) { m = ix.trash[ix.core]; delete ix.trash[ix.core]; delete m.deleted; ix.notes[m.id] = m; }
    const topic = String(ix.topic || 'My Universe').slice(0, 80);
    if (!m) {
      let nid; do nid = C.randomId(6); while (ix.notes[nid] || ix.trash[nid]);
      const t = this.uniqueTitle(topic), body = `# ${t}\n\nThis is the core of the vault: the black hole every star orbits. Write here what this vault is for, and keep it up to date.\n\n## Goal\n\n## Where things stand\n\n## Next steps\n- [ ] \n`;
      m = this.buildMeta(nid, t, body); m.by = 'orrery'; m.core = true; m.pinned = false;
      this.writeBody(nid, body); ix.notes[nid] = m; ix.core = nid;
      this.log('orrery', 'create', t + ' (core)'); this.saveIndex(); return;
    }
    let dirty = false;
    if (!m.core || m.parent) { m.core = true; m.parent = null; dirty = true; }
    for (const n of this.all()) if (n.parent === m.id) { n.parent = null; dirty = true; }
    if (m.title !== topic) { const t = this.uniqueTitle(topic, m.id); if (t !== m.title) { this.renameLinks(m.title, t, m.id); m.title = t; dirty = true; } ix.topic = t; }
    if (dirty) this.saveIndex();
  }
  setTopic(topic) { this.index.topic = String(topic).trim().slice(0, 80) || this.index.topic; this.ensureCore(); }

  // Images pasted into notes: stored encrypted like everything else, referenced as ![name](att:ID)
  putAtt(buf, mime, name, who = 'you') {
    this.need();
    if (!/^image\/(png|jpeg|gif|webp)$/.test(mime)) throw Object.assign(new Error('Only PNG, JPEG, GIF and WebP images'), { status: 400 });
    if (buf.length > 12 * 1024 * 1024) throw Object.assign(new Error('Image too large (12 MB max)'), { status: 413 });
    let aid; do aid = C.randomId(8); while (this.index.atts[aid]);
    atomicWrite(path.join(this.dir, 'att', aid + '.enc'), C.seal(this.dek, buf, `att:${this.id}:${aid}`));
    this.index.atts[aid] = { mime, size: buf.length, name: String(name || 'image').slice(0, 80), created: Date.now(), by: who };
    this.log(who, 'image', this.index.atts[aid].name); this.saveIndex();
    return aid;
  }
  // preview = the same image scaled down (made by the app), so Claude can look for a fraction of the tokens
  getAtt(aid, preview = false) {
    this.need();
    const a = this.index.atts[aid];
    if (!a) throw Object.assign(new Error('No such image'), { status: 404 });
    if (preview && a.pv) return { ...a, mime: a.pv.mime, w: a.pv.w, h: a.pv.h, preview: true, data: C.open(this.dek, fs.readFileSync(path.join(this.dir, 'att', aid + '.p.enc')), `attp:${this.id}:${aid}`) };
    return { ...a, data: C.open(this.dek, fs.readFileSync(path.join(this.dir, 'att', aid + '.enc')), `att:${this.id}:${aid}`) };
  }
  setAttPreview(aid, buf, mime, w, h, fw, fh) {
    this.need();
    const a = this.index.atts[aid];
    if (!a) throw Object.assign(new Error('No such image'), { status: 404 });
    if (!/^image\/(png|jpeg|webp)$/.test(mime) || buf.length > 2 * 1024 * 1024) throw Object.assign(new Error('Bad preview'), { status: 400 });
    atomicWrite(path.join(this.dir, 'att', aid + '.p.enc'), C.seal(this.dek, buf, `attp:${this.id}:${aid}`));
    const n = (x) => Math.max(1, Math.min(20000, Math.round(+x) || 1));
    a.pv = { mime, w: n(w), h: n(h) };
    if (fw && fh) { a.w = n(fw); a.h = n(fh); }
    this.saveIndex();
  }
  setAttCaption(aid, caption, who = 'claude') {
    this.need();
    const a = this.index.atts[aid];
    if (!a) throw Object.assign(new Error('No such image'), { status: 404 });
    a.caption = String(caption).replace(/\s+/g, ' ').trim().slice(0, 300);
    this.log(who, 'caption', a.name); this.saveIndex();
  }
  attsIn(nid) { const b = this.body(nid), out = []; for (const m of b.matchAll(/!\[([^\]]*)\]\(att:([\w-]+)\)/g)) if (this.index.atts[m[2]] && !out.some((x) => x.id === m[2])) out.push({ id: m[2], alt: m[1] }); return out; }

  backlinks(nid) {
    const m = this.meta(nid);
    if (!m) return [];
    const t = m.title.toLowerCase();
    return this.all().filter((n) => n.id !== nid && n.links.some((l) => l.toLowerCase() === t));
  }

  // Full-text search over decrypted bodies (in memory only). Supports tag:x, quoted phrases.
  search(q, limit = 30) {
    this.need();
    const terms = [], tags = [];
    for (const m of String(q || '').toLowerCase().matchAll(/"([^"]+)"|(\S+)/g)) {
      const t = m[1] || m[2];
      if (t.startsWith('tag:') || (t.startsWith('#') && t.length > 1)) tags.push(t.replace(/^tag:|^#/, ''));
      else terms.push(t);
    }
    const out = [];
    for (const n of this.all()) {
      if (tags.length && !tags.every((t) => n.tags.some((nt) => nt === t || nt.startsWith(t + '/')))) continue;
      const b = this.body(n.id), bl = b.toLowerCase(), tl = n.title.toLowerCase();
      let score = 0, pos = -1;
      for (const t of terms) {
        const inT = tl.includes(t), i = bl.indexOf(t);
        if (!inT && i < 0) { score = -1; break; }
        score += (inT ? 10 : 0) + (i >= 0 ? 1 + Math.min(5, bl.split(t).length - 2) : 0);
        if (pos < 0 && i >= 0) pos = i;
      }
      if (score < 0) continue;
      const snip = pos >= 0 ? D.clip(b.slice(Math.max(0, pos - 50), pos + 90).replace(/\s+/g, ' '), 140) : n.dg.gist;
      out.push({ id: n.id, title: n.title, score: score + (terms.length ? 0 : 1), snip, tags: n.tags });
    }
    return out.sort((a, b) => b.score - a.score).slice(0, limit);
  }
}

const GUIDE_TITLE = 'Orrery guide — read me first';
const GUIDE_V = 5;
const GUIDE = require('./guide');

module.exports = { Vault };
