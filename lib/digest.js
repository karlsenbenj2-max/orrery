'use strict';
// Compaction: turns a markdown note into a small "digest" that keeps the meaning
// (outline, key sentences, tags, links, keywords) at a fraction of the tokens.
// Claude reads digests first and only pulls full text / single sections when needed.

const STOP = new Set(('a an and are as at be been but by can could did do does for from had has have he her his ' +
  'i if in into is it its just me more most my no not of on or our out over she so some such than that the their them ' +
  'then there these they this to too up us very was we were what when which who will with would you your yours about ' +
  'also all any each few how only other own same should both after again against because before being below between ' +
  'down during further here once under until while why where through above off nor re s t don now get got like make ' +
  'use used using one two new may might must need via etc e g ie eg vs').split(' '));

const tok = (s) => Math.ceil((s || '').length / 4); // rough token estimate

function stripMd(s) {
  return s
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/`([^`]*)`/g, '$1')
    .replace(/!\[[^\]]*\]\([^)]*\)/g, ' ')
    .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/\[\[([^\]|]+)\|([^\]]+)\]\]/g, '$2')
    .replace(/\[\[([^\]]+)\]\]/g, '$1')
    .replace(/[*_~>#]+/g, ' ')
    .replace(/^\s*[-+]\s+\[[ xX]\]\s*/gm, '')
    .replace(/^\s*([-+]|\d+\.)\s+/gm, '')
    .replace(/\|/g, ' ')
    .replace(/[ \t]+/g, ' ');
}

function parse(body) {
  const lines = String(body || '').replace(/\r\n?/g, '\n').split('\n');
  const sections = []; // {level, heading, text}
  let cur = { level: 0, heading: '', text: [] };
  let inCode = false;
  for (const line of lines) {
    if (/^\s*```/.test(line)) { inCode = !inCode; cur.text.push(line); continue; }
    const m = !inCode && /^(#{1,6})\s+(.+?)\s*#*\s*$/.exec(line);
    if (m) {
      sections.push(cur);
      cur = { level: m[1].length, heading: m[2].trim(), text: [] };
    } else cur.text.push(line);
  }
  sections.push(cur);
  for (const s of sections) s.text = s.text.join('\n').trim();
  return sections.filter((s, i) => i > 0 || s.text);
}

function extractTags(body) {
  const tags = new Set();
  const clean = String(body || '').replace(/```[\s\S]*?```/g, '').replace(/`[^`]*`/g, '');
  for (const m of clean.matchAll(/(^|[\s(])#([\p{L}\p{N}_][\p{L}\p{N}_/-]*)/gu)) tags.add(m[2].toLowerCase());
  return [...tags];
}

function extractLinks(body) {
  const links = new Set();
  const clean = String(body || '').replace(/```[\s\S]*?```/g, '').replace(/`[^`]*`/g, ''); // links in code are examples, not links
  for (const m of clean.matchAll(/\[\[([^\]|#]+)(?:#[^\]|]*)?(?:\|[^\]]*)?\]\]/g)) links.add(m[1].trim());
  return [...links];
}

function words(s) {
  return (s.toLowerCase().match(/[\p{L}\p{N}][\p{L}\p{N}'-]*/gu) || []).filter((w) => w.length > 2 && !STOP.has(w) && !/^\d+$/.test(w));
}

function sentences(text) {
  return stripMd(text).split(/\n+|(?<=[.!?])\s+/).map((s) => s.trim()).filter((s) => s.length > 3);
}

function clip(s, n) { s = s.replace(/\s+/g, ' ').trim(); return s.length > n ? s.slice(0, n - 1).replace(/\s+\S*$/, '') + '…' : s; }

function keywords(body, n = 8) {
  const f = new Map();
  for (const w of words(stripMd(body))) f.set(w, (f.get(w) || 0) + 1);
  return [...f.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).slice(0, n).map((e) => e[0]);
}

function bestSentence(text, kw) {
  const ss = sentences(text);
  if (!ss.length) return '';
  const kws = new Set(kw);
  let best = ss[0], score = -1;
  ss.forEach((s, i) => {
    const ws = words(s);
    const sc = ws.reduce((a, w) => a + (kws.has(w) ? 1 : 0), 0) / Math.sqrt(ws.length + 1) + (i === 0 ? 0.6 : 0);
    if (sc > score) { score = sc; best = s; }
  });
  return best;
}

// Build the digest stored (encrypted) in the vault index.
function digest(title, body) {
  const sections = parse(body);
  const kw = keywords(body);
  const outline = sections.filter((s) => s.level > 0).map((s) => ({ d: s.level, h: s.heading }));
  const lead = sections.find((s) => s.text && sentences(s.text).length);
  const gist = lead ? clip(bestSentence(lead.text, kw), 160) : '';
  const lines = [];
  let budget = 700;
  for (const s of sections) {
    if (!s.text) continue;
    const b = clip(bestSentence(s.text, kw), 120);
    if (!b || b === gist) continue;
    const line = (s.heading ? '§'.repeat(Math.max(1, s.level - 1)) + ' ' + s.heading + ': ' : '') + b;
    if (budget - line.length < 0) break;
    budget -= line.length;
    lines.push(line);
  }
  const tasks = (String(body).match(/^\s*[-*]\s+\[ \]/gm) || []).length;
  const done = (String(body).match(/^\s*[-*]\s+\[[xX]\]/gm) || []).length;
  return {
    gist, kw, outline, summary: lines.join('\n'),
    tasks: tasks + done ? `${done}/${tasks + done}` : '',
    words: words(body).length,
    imgs: (String(body).match(/!\[[^\]]*\]\(att:[\w-]+\)/g) || []).length,
  };
}

// Pull a single section (and its sub-sections) by heading text — lets Claude read
// just the part it needs instead of the whole note.
function section(body, heading) {
  const lines = String(body || '').replace(/\r\n?/g, '\n').split('\n');
  const want = String(heading).toLowerCase().trim();
  let start = -1, level = 0, inCode = false;
  for (let i = 0; i < lines.length; i++) {
    if (/^\s*```/.test(lines[i])) inCode = !inCode;
    const m = !inCode && /^(#{1,6})\s+(.+?)\s*#*\s*$/.exec(lines[i]);
    if (!m) continue;
    if (start < 0 && m[2].toLowerCase().trim() === want) { start = i; level = m[1].length; continue; }
    if (start >= 0 && m[1].length <= level) return lines.slice(start, i).join('\n').trim();
  }
  return start >= 0 ? lines.slice(start).join('\n').trim() : null;
}

// Replace (or add) a section's content in place.
function replaceSection(body, heading, content) {
  const lines = String(body || '').replace(/\r\n?/g, '\n').split('\n');
  const want = String(heading).toLowerCase().trim();
  let start = -1, end = lines.length, level = 2, inCode = false;
  for (let i = 0; i < lines.length; i++) {
    if (/^\s*```/.test(lines[i])) inCode = !inCode;
    const m = !inCode && /^(#{1,6})\s+(.+?)\s*#*\s*$/.exec(lines[i]);
    if (!m) continue;
    if (start < 0 && m[2].toLowerCase().trim() === want) { start = i; level = m[1].length; continue; }
    if (start >= 0 && m[1].length <= level) { end = i; break; }
  }
  const block = content.replace(/\s+$/, '') + '\n';
  if (start < 0) return String(body || '').replace(/\s*$/, '') + `\n\n## ${heading}\n${block}`;
  return [...lines.slice(0, start + 1), block, ...lines.slice(end)].join('\n');
}

module.exports = { digest, parse, extractTags, extractLinks, section, replaceSection, tok, clip, stripMd };
