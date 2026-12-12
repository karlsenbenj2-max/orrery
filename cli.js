#!/usr/bin/env node
'use strict';
// Orrery CLI bridge — usable from any Claude session that has a shell, no setup or API key.
//   node cli.js overview
//   node cli.js search "query"            node cli.js pack "query"
//   node cli.js read <id|title> [--level digest|outline|section|full] [--heading H]
//   node cli.js recent | tags | vaults
//   node cli.js image <note> | image --id ID   (saves the note's pasted images to temp files and prints their paths)
//   node cli.js create "Title" --body "md" [--parent X]
//   node cli.js edit <note> --old_text "a" --new_text "b"   (or --heading H --content "md", or --append "md")
//   node cli.js append <note> --text "md"     node cli.js patch_section <note> --heading H --content "md"
//   node cli.js update <note> --body "md"      node cli.js set_summary <note> --summary "..."
//   Add --vault NAME when several vaults are open. Use --body - (or --text -, --content -) to read stdin.
const { call } = require('./lib/client');
const fs = require('fs');
const HELP = `Orrery CLI — commands: overview [--under X] [--tag T] | changes [--recent 1] | tasks | search Q | pack Q | read NOTE [--level gist|digest|outline|section|full] [--heading H] [--offset N] | recent | tags | vaults
  create TITLE --body MD [--parent X] (a parent makes it a planet of X) | edit NOTE --old_text A --new_text B (or --heading H --content MD, or --append MD) | update NOTE [--title T] [--parent X] [--body MD]
  image NOTE (or --id ID) [--size full] | set_summary NOTE --summary S (NOTE att:ID = image caption) | append NOTE --text MD | patch_section NOTE --heading H --content MD
  Reading commands take --max_tokens N.
  Add --vault NAME when several vaults are open. Use - as a value to read stdin.`;

const [op, ...rest] = process.argv.slice(2);
if (!op || op === 'help' || op === '--help') { console.log(HELP); process.exit(0); }

const args = { op }, pos = [];
for (let i = 0; i < rest.length; i++) {
  if (rest[i].startsWith('--')) args[rest[i].slice(2)] = rest[++i];
  else pos.push(rest[i]);
}
if (pos.length) {
  if (['search', 'pack'].includes(op)) args.query = pos.join(' ');
  else if (op === 'create') args.title = pos.join(' ');
  else args.note = pos[0];
}
for (const k of ['limit', 'depth', 'offset', 'max_tokens']) if (args[k]) args[k] = Number(args[k]);
for (const k of ['recent', 'replace_all']) if (args[k] !== undefined) args[k] = !/^(0|false|no)$/i.test(String(args[k]));

(async () => {
  for (const k of ['body', 'text', 'content', 'summary', 'old_text', 'new_text', 'append']) {
    if (args[k] === '-') { let s = ''; for await (const c of process.stdin) s += c; args[k] = s; }
  }
  const out = await call(args);
  if (op === 'image' && out.startsWith('{"orreryImages"')) { // write the images out so any tool that can open files can look at them
    const j = JSON.parse(out), os = require('os'), path = require('path'), lines = [];
    for (const im of j.orreryImages) { const f = path.join(os.tmpdir(), 'orrery-' + im.id + '.' + im.mime.split('/')[1].replace('jpeg', 'jpg')); fs.writeFileSync(f, Buffer.from(im.data, 'base64')); lines.push('att:' + im.id + ' "' + im.name + '" (' + im.size + (im.caption ? ', caption: ' + im.caption : '') + ') -> ' + f); }
    process.stdout.write(lines.join('\n') + (j.more ? '\n' + j.more + ' more: ask by --id' : '') + '\n'); return;
  }
  process.stdout.write(out + '\n');
})();
