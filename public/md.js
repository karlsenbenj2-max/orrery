// Small, safe markdown renderer: everything is HTML-escaped first, then a fixed
// set of constructs is turned into tags. No raw HTML passes through.
(function () {
  const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  const slug = (s) => s.toLowerCase().replace(/<[^>]+>/g, '').replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-|-$/g, '');

  function inline(s, ctx) {
    const codes = [];
    s = s.replace(/`([^`]+)`/g, (_, c) => { codes.push(c); return `\u0000${codes.length - 1}\u0000`; });
    s = esc(s);
    // pasted images live encrypted in the vault: ![name](att:ID); the app fills in src after rendering
    s = s.replace(/!\[([^\]]*)\]\(att:([\w-]+)\)/g, (_, alt, id) => `<img class="att" data-att="${id}" alt="${alt}" title="${alt}">`);
    s = s.replace(/\[\[([^\]|#]+)(#[^\]|]*)?(?:\|([^\]]+))?\]\]/g, (_, t, h, alias) => {
      const exists = ctx.exists(t.trim());
      return `<a class="wikilink${exists ? '' : ' missing'}" data-note="${t.trim()}"${h ? ` data-heading="${h.slice(1)}"` : ''}>${alias || t}${h && !alias ? ' › ' + h.slice(1) : ''}</a>`;
    });
    s = s.replace(/\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)/g, (_, t, u) => `<a class="ext" href="${u}" target="_blank" rel="noopener noreferrer">${t}</a>`);
    // Everything after links works on text only, never inside a tag we already built: otherwise a "#tag",
    // "_" or "*" inside an href or data- attribute could break out of it.
    const text = (str, fn) => str.split(/(<[^>]*>)/).map((part, i) => (i % 2 ? part : fn(part))).join('');
    s = text(s, (t0) => t0.replace(/(^|[\s(])#([\p{L}\p{N}_][\p{L}\p{N}_/-]*)/gu, (_, pre, t) => `${pre}\u0001${t}\u0001`));
    s = text(s, (t0) => t0
      .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>').replace(/__([^_]+)__/g, '<strong>$1</strong>')
      .replace(/(^|[^*])\*([^*\s][^*]*)\*/g, '$1<em>$2</em>').replace(/(^|\W)_([^_\s][^_]*)_(?=\W|$)/g, '$1<em>$2</em>')
      .replace(/~~([^~]+)~~/g, '<del>$1</del>').replace(/==([^=]+)==/g, '<mark>$1</mark>'));
    s = text(s, (t0) => t0.replace(/(^|\s)(?:@|due:\s?|📅\s?)(\d{4}-\d{2}-\d{2})\b/gu, (_, pre, d) => `${pre}<span class="due" data-due="${d}">${d}</span>`));
    s = s.replace(/\u0001([^\u0001<>]*)\u0001/g, (_, t) => `<span class="tag" data-tag="${t.toLowerCase()}">#${t}</span>`);
    s = s.replace(/\u0000(\d+)\u0000/g, (_, i) => `<code>${esc(codes[+i])}</code>`);
    return s;
  }

  function render(src, ctx) {
    const lines = String(src || '').replace(/\r\n?/g, '\n').split('\n');
    const out = []; let i = 0; let taskIdx = 0;
    const listStack = [];
    const closeLists = (to = 0) => { while (listStack.length > to) out.push(`</${listStack.pop().tag}>`); };
    while (i < lines.length) {
      const line = lines[i];
      let m;
      if ((m = /^\s*```\s*([\w+-]*)/.exec(line))) {
        closeLists(); const buf = []; i++;
        while (i < lines.length && !/^\s*```/.test(lines[i])) buf.push(lines[i++]);
        i++; out.push(`<pre><code class="lang-${esc(m[1] || 'text')}">${esc(buf.join('\n'))}</code></pre>`); continue;
      }
      if ((m = /^(#{1,6})\s+(.+?)\s*#*\s*$/.exec(line))) {
        closeLists(); const h = inline(m[2], ctx);
        out.push(`<h${m[1].length} id="h-${slug(m[2])}" data-line="${i}">${h}</h${m[1].length}>`); i++; continue;
      }
      if (/^\s*([-*_])\s*\1\s*\1[\s\1]*$/.test(line)) { closeLists(); out.push('<hr>'); i++; continue; }
      if (/^\s*>/.test(line)) {
        closeLists(); const buf = [];
        while (i < lines.length && /^\s*>/.test(lines[i])) buf.push(lines[i++].replace(/^\s*>\s?/, ''));
        const cm = /^\[!(\w+)\]\s*(.*)$/.exec(buf[0] || '');
        if (cm) out.push(`<div class="callout c-${esc(cm[1].toLowerCase())}"><div class="callout-title">${inline(cm[2] || cm[1], ctx)}</div>${render(buf.slice(1).join('\n'), ctx)}</div>`);
        else out.push(`<blockquote>${render(buf.join('\n'), ctx)}</blockquote>`);
        continue;
      }
      if (/^\s*\|.*\|\s*$/.test(line) && i + 1 < lines.length && /^\s*\|[\s:|-]+\|\s*$/.test(lines[i + 1])) {
        closeLists();
        const row = (l) => l.trim().replace(/^\||\|$/g, '').split('|').map((c) => inline(c.trim(), ctx));
        const head = row(line); i += 2; const body = [];
        while (i < lines.length && /^\s*\|.*\|\s*$/.test(lines[i])) body.push(row(lines[i++]));
        out.push(`<table><thead><tr>${head.map((c) => `<th>${c}</th>`).join('')}</tr></thead><tbody>${body.map((r) => `<tr>${r.map((c) => `<td>${c}</td>`).join('')}</tr>`).join('')}</tbody></table>`);
        continue;
      }
      if ((m = /^(\s*)([-*+]|\d+\.)\s+(.*)$/.exec(line))) {
        const depth = Math.floor(m[1].replace(/\t/g, '  ').length / 2) + 1;
        const tag = /\d/.test(m[2]) ? 'ol' : 'ul';
        while (listStack.length > depth) out.push(`</${listStack.pop().tag}>`);
        while (listStack.length < depth) { listStack.push({ tag }); out.push(`<${tag}>`); }
        let text = m[3]; const t = /^\[([ xX])\]\s*(.*)$/.exec(text);
        if (t) out.push(`<li class="task"><input type="checkbox" data-task="${taskIdx++}"${t[1] !== ' ' ? ' checked' : ''}> <span${t[1] !== ' ' ? ' class="done"' : ''}>${inline(t[2], ctx)}</span></li>`);
        else out.push(`<li>${inline(text, ctx)}</li>`);
        i++; continue;
      }
      if (!line.trim()) { closeLists(); i++; continue; }
      closeLists(); const buf = [];
      while (i < lines.length && lines[i].trim() && !/^(#{1,6}\s|\s*```|\s*>|\s*([-*+]|\d+\.)\s|\s*\|)/.test(lines[i])) buf.push(lines[i++]);
      if (!buf.length) buf.push(lines[i++]);
      out.push(`<p>${buf.map((b) => inline(b, ctx)).join('<br>')}</p>`);
    }
    closeLists();
    return out.join('\n');
  }

  // Toggle the n-th task checkbox in the source.
  function toggleTask(src, n) {
    let k = -1;
    return src.replace(/^(\s*[-*+]\s+\[)([ xX])(\])/gm, (all, a, x, b) => (++k === n ? a + (x === ' ' ? 'x' : ' ') + b : all));
  }

  window.MD = { render, toggleTask, slug, esc };
})();
