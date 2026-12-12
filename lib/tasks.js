'use strict';
// Tasks across the whole vault: every "- [ ] ..." line in every note, with an optional due date
// written as @2026-12-14, due:2026-12-14 or 📅 2026-12-14. Task numbers count checkboxes in the
// same order as the app's click-to-tick (MD.toggleTask), so a task can be ticked from anywhere.

const TASK_RE = /^(\s*[-*+]\s+\[)([ xX])(\]\s*)(.*)$/;
const DUE_RE = /(?:^|\s)(?:@|due:\s?|📅\s?)(\d{4}-\d{2}-\d{2})\b/u;

function parse(body) {
  const out = []; let k = -1;
  for (const line of String(body).replace(/\r\n?/g, '\n').split('\n')) {
    const m = TASK_RE.exec(line); if (!m) continue;
    k++;
    const d = DUE_RE.exec(m[4]);
    out.push({ idx: k, done: m[2] !== ' ', text: m[4].trim(), due: d ? d[1] : null });
  }
  return out;
}

// all open tasks in the vault, soonest due first, skipping the read-only guide
function list(v) {
  const res = [];
  for (const n of v.all()) {
    if (n.system) continue;
    for (const t of parse(v.body(n.id))) if (!t.done && t.text) res.push({ note: n.id, title: n.title, ...t });
  }
  res.sort((a, b) => (a.due || '9999') < (b.due || '9999') ? -1 : (a.due || '9999') > (b.due || '9999') ? 1 : a.title.localeCompare(b.title));
  return res;
}

// tick or untick task number idx; the text must still match, so an edit made meanwhile isn't clobbered
function set(v, nid, idx, done, text) {
  const n = v.meta(nid);
  if (!n) throw Object.assign(new Error('No such note'), { status: 404 });
  if (n.system) throw Object.assign(new Error('The guide is read-only'), { status: 403 });
  let k = -1, hit = false;
  const lines = v.body(nid).replace(/\r\n?/g, '\n').split('\n');
  for (let i = 0; i < lines.length; i++) {
    const m = TASK_RE.exec(lines[i]); if (!m) continue;
    if (++k !== idx) continue;
    if (typeof text === 'string' && m[4].trim() !== text.trim()) break;
    lines[i] = lines[i].replace(TASK_RE, (_, a, x, b, rest) => a + (done ? 'x' : ' ') + b + rest);
    hit = true; break;
  }
  if (!hit) throw Object.assign(new Error('That task changed since the list was loaded; refresh and try again'), { status: 409 });
  return v.update(nid, { body: lines.join('\n') });
}

module.exports = { parse, list, set, DUE_RE };
