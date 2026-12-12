'use strict';
// Token-lean text views of a vault for Claude. Plain compact text, not JSON:
// short ids, one line per note, digests before full text.
const D = require('./digest');

const ago = (t) => { const s = (Date.now() - t) / 1000; return s < 90 ? 'just now' : s < 5400 ? Math.round(s / 60) + 'm ago' : s < 129600 ? Math.round(s / 3600) + 'h ago' : Math.round(s / 86400) + 'd ago'; };
const who = (m) => (m.by === 'claude' || m.by === 'claude-auto' ? 'Claude' : m.by === 'orrery' ? 'Orrery' : 'user');
const k = (n) => (n >= 1000 ? (n / 1000).toFixed(n >= 10000 ? 0 : 1) + 'k' : String(n));

function fresh(m) { return m.claude && m.claude.at >= m.updated ? m.claude.summary : null; }

function line(m) {
  const tags = m.tags.length ? ' ' + m.tags.slice(0, 4).map((t) => '#' + t).join(' ') : '';
  const gist = (fresh(m) || m.dg.gist || '').split('\n')[0];
  return `${m.id} ${m.title}${tags} ~${k(m.tok)}${gist ? ' | ' + D.clip(gist, 110) : ''}`;
}

function tree(v) {
  const all = v.all();
  const kids = new Map();
  for (const n of all) { const p = n.parent || ''; if (!kids.has(p)) kids.set(p, []); kids.get(p).push(n); }
  for (const l of kids.values()) l.sort((a, b) => (b.pinned - a.pinned) || a.title.localeCompare(b.title));
  return kids;
}

// Big vaults: a map of the vault (tags → most important notes, pinned, recent) that Claude
// can drill into with tag= or under=, instead of one line per note.
function map(v, all, full) {
  const out = [`◉ ${v.index.topic} — vault "${v.label}" · ${all.length} notes · full≈${k(full)} tok`,
    'Large vault: this is a map. Drill in with overview tag=<tag> or under=<note>, or use search / pack.'];
  const byTag = new Map(); let untagged = 0;
  for (const n of all) { if (!n.tags.length) untagged++; for (const t of n.tags) { if (!byTag.has(t)) byTag.set(t, []); byTag.get(t).push(n); } }
  const rank = (a, b) => (b.pinned - a.pinned) || (b.tok + (b.updated / 1e9) - (a.tok + a.updated / 1e9));
  const tags = [...byTag.entries()].sort((a, b) => b[1].length - a[1].length);
  out.push('topics (#tag count: biggest notes):');
  for (const [t, ns] of tags.slice(0, 40)) out.push(`#${t} ${ns.length}: ${ns.sort(rank).slice(0, 5).map((n) => n.title).join(' · ')}${ns.length > 5 ? ' …' : ''}`);
  if (tags.length > 40) out.push(`+${tags.length - 40} smaller tags (orrery tags lists all)`);
  if (untagged) out.push(`untagged: ${untagged}`);
  const pinned = all.filter((n) => n.pinned);
  if (pinned.length) out.push('pinned:', ...pinned.slice(0, 15).map((n) => '- ' + line(n)));
  out.push('recent:', ...all.slice().sort((a, b) => b.updated - a.updated).slice(0, 8).map((n) => '- ' + line(n)));
  const hubs = all.filter((n) => !n.parent).map((n) => [n, all.filter((c) => c.parent === n.id).length]).filter((x) => x[1] >= 3).sort((a, b) => b[1] - a[1]).slice(0, 10);
  if (hubs.length) out.push('biggest systems (note: children):', hubs.map(([n, c]) => `${n.title}: ${c}`).join(' · '));
  return out.join('\n');
}

function overview(v, { depth = 9, limit = 400, tag, under } = {}) {
  let all = v.all();
  const core = v.index.core && v.meta(v.index.core);
  const full0 = all.reduce((a, n) => a + n.tok, 0);
  if (tag) { const t = String(tag).replace(/^#/, '').toLowerCase(); all = all.filter((n) => n.tags.some((x) => x === t || x.startsWith(t + '/'))); }
  if (!tag && !under && all.length > 250) return map(v, all, full0);
  const full = all.reduce((a, n) => a + n.tok, 0);
  const out = [`◉ ${v.index.topic} — vault "${v.label}" · ${all.length} notes · full≈${k(full)} tok`,
    'format: id title #tags ~tokens | gist   (indent = planet, i.e. sub-note, of the star above)'];
  if (core && !tag && !under) out.push('core (the black hole, what this vault is for): ' + line(core));
  const kids = tree(v);
  if (tag) { kids.clear(); kids.set('', all.slice().sort((a, b) => a.title.localeCompare(b.title))); }
  let root = '';
  if (under) { const u = v.resolve(under); if (!u) return `No note "${under}".`; root = u.id; out.push('under: ' + line(u)); }
  let count = 0;
  const walk = (pid, d) => {
    for (const n of kids.get(pid) || []) {
      if (core && n.id === core.id && !under) continue;
      if (count++ >= limit) return;
      out.push('  '.repeat(d) + '- ' + line(n));
      if (d + 1 < depth) walk(n.id, d + 1);
    }
  };
  walk(root, 0);
  if (count > limit) out.push(`… ${all.length - limit} more (use search)`);
  const digestTok = D.tok(out.join('\n'));
  out.push(`(overview ≈${k(digestTok)} tok vs ${k(full)} full — ${full ? Math.round(100 - (digestTok / full) * 100) : 0}% saved)`);
  return out.join('\n');
}

function outlineText(m) {
  return m.dg.outline.map((o) => '  '.repeat(Math.max(0, o.d - 1)) + o.h).join('\n');
}

function digestText(v, m) {
  const parent = m.parent && v.meta(m.parent);
  const back = v.backlinks(m.id).map((b) => b.title);
  const parts = [`# ${m.title} [${m.id}] ~${k(m.tok)} tok full`];
  const meta = [];
  if (m.tags.length) meta.push('tags: ' + m.tags.map((t) => '#' + t).join(' '));
  if (m.core) meta.push('CORE note (the black hole): what this vault is for');
  if (parent) meta.push('planet of: ' + parent.title);
  const planets = v.all().filter((c) => c.parent === m.id).map((c) => c.title);
  if (planets.length) meta.push('planets: ' + planets.slice(0, 12).join(', ') + (planets.length > 12 ? ' …' : ''));
  const imgs = (m.dg.imgs || 0);
  if (imgs) meta.push(`images: ${imgs} (orrery_image note=${m.id})`);
  if (m.links.length) meta.push('→ ' + m.links.join(', '));
  if (back.length) meta.push('← ' + back.join(', '));
  if (m.dg.tasks) meta.push('tasks done ' + m.dg.tasks);
  meta.push('updated ' + new Date(m.updated).toISOString().slice(0, 10));
  parts.push(meta.join(' · '));
  const cs = fresh(m);
  if (cs) parts.push('summary (claude): ' + cs);
  else {
    if (m.claude) parts.push('(claude summary stale — note changed since)');
    if (m.dg.gist) parts.push(m.dg.gist);
    if (m.dg.summary) parts.push(m.dg.summary);
  }
  if (m.dg.kw.length) parts.push('kw: ' + m.dg.kw.join(', '));
  return parts.join('\n');
}

// Never pay more for the digest than for the note itself: tiny notes come back whole.
function smart(v, m) {
  const d = digestText(v, m);
  if (D.tok(d) < m.tok) return d;
  return d.split('\n').slice(0, 2).join('\n').replace(' tok full', ' tok (full text — smaller than a digest)') + '\n' + v.body(m.id).replace(/^#\s+.*\n+/, '');
}

function read(v, ref, level = 'digest', heading) {
  const m = v.resolve(ref);
  if (!m) return `No note "${ref}". Try search.`;
  switch (level) {
    case 'gist': return line(m);
    case 'outline': return `# ${m.title} [${m.id}]\n` + (outlineText(m) || '(no headings)');
    case 'section': {
      if (!heading) return 'section level needs a heading. Outline:\n' + outlineText(m);
      const s = D.section(v.body(m.id), heading);
      return s == null ? `No heading "${heading}". Outline:\n${outlineText(m)}` : s;
    }
    case 'full': return `# ${m.title} [${m.id}]\n` + v.body(m.id);
    default: return smart(v, m);
  }
}

function search(v, q, limit = 12) {
  const r = v.search(q, limit);
  if (!r.length) return 'No matches.';
  const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return r.map((x) => {
    const m = v.meta(x.id);
    const snip = String(x.snip || '').replace(new RegExp('^#*\\s*' + esc(x.title) + '\\s*', 'i'), '').trim(); // don't repeat the title
    return `${x.id} ${x.title}${m && m.tags.length ? ' ' + m.tags.slice(0, 3).map((t) => '#' + t).join(' ') : ''}${m ? ' ~' + k(m.tok) : ''} | ${snip}`;
  }).join('\n');
}

// Context pack: digests of the best matches in one call.
function pack(v, q, limit = 5) {
  const r = v.search(q, limit);
  if (!r.length) return 'No matches.';
  return r.map((x) => smart(v, v.meta(x.id))).join('\n\n---\n');
}

function recent(v, n = 10) {
  return v.all().sort((a, b) => b.updated - a.updated).slice(0, n).map((m) => line(m) + ` · ${who(m)} ${ago(m.updated)}`).join('\n') || 'No notes.';
}

// What changed since Claude's previous session (or a given time): continuity for a new conversation.
function changes(v, since) {
  if (!since) return 'No earlier Claude session recorded for this vault. Use orrery_overview / orrery_recent.';
  const ch = v.all().filter((m) => m.updated > since).sort((a, b) => b.updated - a.updated);
  const gone = Object.values(v.index.trash).filter((t) => t.deleted > since);
  const out = [`Since ${new Date(since).toISOString().slice(0, 16).replace('T', ' ')} UTC (${ago(since)}): ${ch.length} changed, ${gone.length} trashed`];
  for (const m of ch.slice(0, 40)) out.push(`- ${m.created > since ? 'new' : 'edited'} by ${who(m)} ${ago(m.updated)}: ${line(m)}`);
  if (ch.length > 40) out.push(`… ${ch.length - 40} more (orrery_recent)`);
  for (const t of gone.slice(0, 15)) out.push(`- trashed: ${t.title}`);
  return out.join('\n');
}

function tags(v) {
  const c = new Map();
  for (const n of v.all()) for (const t of n.tags) c.set(t, (c.get(t) || 0) + 1);
  return [...c.entries()].sort((a, b) => b[1] - a[1]).map(([t, n]) => `#${t}(${n})`).join(' ') || 'No tags.';
}

module.exports = { overview, read, search, pack, recent, changes, tags, line, digestText, smart };
