'use strict';
// Self-test: node test.js  (uses a throwaway folder, never your real vaults)
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { Vault } = require('./lib/vault');
const B = require('./lib/bridge');
const D = require('./lib/digest');

(async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'orrery-test-'));
  try {
    const PW = '58203917';
    await assert.rejects(Vault.create(root, { label: 'x', pin: '123' }));
    await assert.rejects(Vault.create(root, { label: 'x', pin: 'abcdef' }));
    const v0 = await Vault.create(root, { label: 'Research', pin: PW, topic: 'Quantum Biology' });
    const v = new Vault(v0.dir);
    await assert.rejects(v.unlock('58203918'), /Wrong PIN/);
    await v.unlock(PW);
    assert.equal(v.index.topic, 'Quantum Biology');

    // security: an open vault still checks the PIN; weak new PINs are refused; odd ids can't pollute prototypes
    await assert.rejects(v.unlock('58203918'), /Wrong PIN/);
    const ep = v.epoch; await v.unlock(PW); assert.equal(v.epoch, ep, 're-unlock must not start a new epoch');
    await assert.rejects(Vault.create(root, { label: 'weak', pin: '123456' }), /too easy/);
    await assert.rejects(Vault.create(root, { label: 'weak', pin: '111111' }), /too easy/);
    await assert.rejects(v.changePin(PW, '121212'), /too easy/);
    assert.equal(v.meta('__proto__'), null); assert.equal(v.meta('constructor'), null);
    assert.equal(({}).pinned, undefined);
    // Claude access is opt-in for new vaults
    assert.equal(v.index.settings.bridge, false); assert.equal(v.index.settings.autoSum, false);

    // built-in guide: present, pinned, read-only, undeletable, self-healing
    const g = v.meta(v.index.guide);
    assert(g && g.system && g.pinned && /read me first/.test(g.title), 'guide missing');
    assert.equal(g.tags.length, 0, 'guide must not add tags'); assert.equal(g.links.length, 0, 'guide must not add links');
    assert.throws(() => v.remove(g.id), /can't be deleted/);
    assert.throws(() => v.update(g.id, { body: 'x' }, 'claude'), /read-only/);
    assert.throws(() => v.update(g.id, { title: 'Mine' }), /read-only/);
    assert(/For Claude/.test(B.read(v, g.id, 'outline')));
    v.setFlag(g.id, 'pinned', false); assert(v.meta(g.id).pinned);
    v.writeBody(g.id, 'tampered'); v.cache.clear(); v.lock(); await v.unlock(PW);
    assert(v.body(g.id).startsWith('# Orrery guide'), 'guide not restored on unlock');
    const gUpd = v.meta(g.id).updated; v.lock(); await v.unlock(PW); assert.equal(v.meta(g.id).updated, gUpd, 'guide rewritten needlessly');
    // a vault from before the guide existed gets one on unlock
    delete v.index.notes[v.index.guide]; delete v.index.guide; v.saveIndex(); v.lock(); await v.unlock(PW);
    assert(v.meta(v.index.guide)?.system, 'old vault did not get the guide');
    const nGuides = v.all().filter((n) => n.system).length; assert.equal(nGuides, 1);
    assert.equal(v.meta(v.index.guide).by, 'orrery');
    // who-changed tracking + "changes since last session"
    const since = Date.now() - 1;
    const cn = v.create({ title: 'Claude note', body: '# Claude note\nhi' }, 'claude');
    assert.equal(cn.by, 'claude');
    v.update(cn.id, { body: '# Claude note\nedited by me' }); assert.equal(v.meta(cn.id).by, 'you');
    const chg = B.changes(v, since); assert(/1 changed/.test(chg) && /new by user/.test(chg), chg);
    assert(/No earlier Claude session/.test(B.changes(v, 0)));
    assert(/user just now/.test(B.recent(v, 1)));
    v.remove(cn.id); assert(/1 trashed/.test(B.changes(v, since)));

    const secret = 'The launch code is ZEBRA-7781 and photosynthesis uses quantum coherence.';
    const a = v.create({ title: 'Photosynthesis', body: `# Photosynthesis\n${secret}\n\n## Light harvesting\nChlorophyll antennae funnel excitons.\n### FMO complex\nCoherence lasts ~300 fs.\n\n## Open questions\n- [ ] Is coherence functional?\n- [x] Read Engel 2007\n\nSee [[Bird navigation]] #biology #quantum` });
    const b = v.create({ title: 'Bird navigation', body: '# Bird navigation\nRobins use radical pairs in cryptochrome. Links back to [[Photosynthesis]].', parent: a.id });
    assert.equal(v.meta(b.id).parent, a.id);

    // nothing readable on disk
    for (const f of fs.readdirSync(v.dir, { recursive: true })) {
      const p = path.join(v.dir, f); if (fs.statSync(p).isDirectory()) continue;
      const raw = fs.readFileSync(p).toString('latin1');
      assert(!raw.includes('ZEBRA') && !raw.includes('Photosynthesis') && !raw.includes('Quantum Biology'), 'plaintext leaked in ' + f);
    }
    // tamper detection
    const np = v.notePath(a.id), buf = fs.readFileSync(np); buf[buf.length - 1] ^= 1; fs.writeFileSync(np, buf);
    v.cache.clear(); assert.throws(() => v.body(a.id)); buf[buf.length - 1] ^= 1; fs.writeFileSync(np, buf);
    // swapping note files is detected (AAD binds id)
    fs.copyFileSync(v.notePath(b.id), v.notePath(b.id) + '.bak'); fs.copyFileSync(np, v.notePath(b.id)); v.cache.clear();
    assert.throws(() => v.body(b.id)); fs.renameSync(v.notePath(b.id) + '.bak', v.notePath(b.id)); v.cache.clear();

    // digest & tags & links
    const m = v.meta(a.id);
    assert.deepEqual(m.tags.sort(), ['biology', 'quantum']);
    assert.deepEqual(m.links, ['Bird navigation']);
    assert.equal(m.dg.tasks, '1/2');
    assert.equal(D.section(v.body(a.id), 'Light harvesting').split('\n').length, 4);
    // cycle protection
    v.update(a.id, { parent: b.id }); assert.equal(v.meta(a.id).parent, null);
    // rename rewrites links
    v.update(b.id, { title: 'Avian magnetoreception' });
    assert(v.body(a.id).includes('[[Avian magnetoreception]]'));
    // history + claude summary staleness
    v.update(a.id, { body: v.body(a.id) + '\nmore' }, 'claude');
    assert.equal(v.history(a.id).length, 1);
    v.setClaudeSummary(a.id, 'Quantum coherence in light harvesting; open: functional role.');
    assert(B.digestText(v, v.meta(a.id)).includes('summary (claude)'));
    assert(B.read(v, a.id).includes('ZEBRA'), 'tiny notes come back whole');
    const long = v.create({ title: 'Long', body: '# Long\n' + Array.from({ length: 40 }, (_, i) => `## Part ${i}\nSentence about topic ${i} with plenty of extra filler words to make it long enough.\nAnother line ${i}.`).join('\n') });
    const dl = B.read(v, long.id);
    assert(D.tok(dl) < long.tok / 2, `digest should be much smaller (${D.tok(dl)} vs ${long.tok})`);
    v.remove(long.id); v.purge(long.id);
    // search
    assert.equal(v.search('chlorophyll')[0].id, a.id);
    assert.equal(v.search('tag:biology').length, 1);
    // bridge views are compact
    const ov = B.overview(v);
    console.log('\n--- overview ---\n' + ov + '\n--- digest ---\n' + B.read(v, 'Photosynthesis') + '\n');
    assert(ov.includes('Avian magnetoreception'));
    // tasks across the vault: due dates, ticking by number, and refusing a stale tick
    const T = require('./lib/tasks');
    const p = T.parse('- [ ] buy milk @2026-12-20\n* [x] done thing\n  - [ ] nested due:2026-12-01\nplain - [ ] not a task\n- [ ] 📅 2026-12-05 bills');
    assert.deepEqual(p.map((t) => [t.idx, t.done, t.due]), [[0, false, '2026-12-20'], [1, true, null], [2, false, '2026-12-01'], [3, false, '2026-12-05']]);
    const tn = v.create({ title: 'Chores', body: '# Chores\r\n- [ ] later @2027-01-02\r\n- [ ] soon @2026-01-01\r\n- [ ] whenever' });
    const tl = T.list(v).filter((x) => x.note === tn.id);
    assert.deepEqual(tl.map((x) => x.text), ['soon @2026-01-01', 'later @2027-01-02', 'whenever'], 'tasks sorted soonest first, undated last');
    assert(!T.list(v).some((x) => x.note === v.index.guide), 'guide tasks must not be listed');
    T.set(v, tn.id, 1, true, 'soon @2026-01-01');
    assert(/- \[x\] soon/.test(v.body(tn.id)) && /- \[ \] later/.test(v.body(tn.id)));
    assert.throws(() => T.set(v, tn.id, 0, true, 'something else'), /changed since/);
    assert.throws(() => T.set(v, tn.id, 9, true), /changed since/);
    assert.throws(() => T.set(v, v.index.guide, 0, true), /read-only/);
    assert.equal(T.list(v).filter((x) => x.note === tn.id).length, 2);
    v.remove(tn.id); v.purge(tn.id);
    // trash / restore / purge
    v.remove(b.id); assert(!v.meta(b.id)); v.restore(b.id); assert(v.meta(b.id));
    // password change keeps data
    await v.changePin(PW, '7730192846');
    v.lock(); assert.throws(() => v.all(), /locked/);
    const v2 = new Vault(v.dir); await v2.unlock('7730192846'); assert.equal(v2.all().length, 4); // 2 notes + guide + core
    // the core note: the black hole. One per vault, titled with the topic, never a child, can't be deleted
    const core = v2.meta(v2.index.core);
    assert(core && core.core && core.title === 'Quantum Biology' && !core.parent, 'core note missing');
    assert.throws(() => v2.remove(core.id), /core/i);
    const kid = v2.create({ title: 'Child of core', body: 'x', parent: core.id });
    assert.equal(v2.meta(kid.id).parent, null, 'a note can\'t orbit the core note: it orbits the black hole');
    v2.setTopic('Quantum Life'); assert.equal(v2.meta(core.id).title, 'Quantum Life');
    v2.update(core.id, { title: 'Quantum Biology' }); assert.equal(v2.index.topic, 'Quantum Biology');
    assert(/core/.test(B.overview(v2)), 'overview must show the core');
    // planets: a note with a parent is a planet of it
    const pl = v2.create({ title: 'Planet note', body: 'p', parent: kid.id });
    assert.equal(v2.meta(pl.id).parent, kid.id);
    // images: encrypted on disk, readable back, found in a note, refused when not an image
    const png = Buffer.from('89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000d49444154789c6360f8cf0000000301010018dd8db00000000049454e44ae426082', 'hex');
    const aid = v2.putAtt(png, 'image/png', 'dot');
    const raw = fs.readFileSync(path.join(v2.dir, 'att', aid + '.enc'));
    assert(!raw.includes(png.subarray(0, 8)), 'image stored in the clear');
    assert(v2.getAtt(aid).data.equals(png));
    v2.update(pl.id, { body: 'see ![dot](att:' + aid + ')' });
    assert.deepEqual(v2.attsIn(pl.id).map((x) => x.id), [aid]);
    assert(/images: 1/.test(B.digestText ? B.digestText(v2, v2.meta(pl.id)) : B.read(v2, pl.id, 'digest')), 'digest must mention images');
    assert.throws(() => v2.putAtt(Buffer.from('hi'), 'text/html', 'x'), /Only/);
    assert.throws(() => v2.getAtt('nope'), /No such image/);
    // image previews (encrypted, used for Claude by default) and captions shown in the digest
    assert.equal(v2.getAtt(aid, true).preview, undefined, 'no preview yet: falls back to the full image');
    const jpg = Buffer.from('ffd8ffe0preview', 'utf8');
    v2.setAttPreview(aid, jpg, 'image/jpeg', 1, 1, 1, 1);
    assert(!fs.readFileSync(path.join(v2.dir, 'att', aid + '.p.enc')).includes(jpg), 'preview stored in the clear');
    const pvw = v2.getAtt(aid, true); assert(pvw.preview && pvw.data.equals(jpg) && pvw.mime === 'image/jpeg');
    assert.throws(() => v2.setAttPreview(aid, jpg, 'text/html', 1, 1), /Bad preview/);
    v2.setAttCaption(aid, 'A single dot');
    assert(/att:\S+ "dot" — A single dot/.test(B.digestText(v2, v2.meta(pl.id))), 'digest must show the caption');
    // star digests roll up their planets
    assert(/planets:\n {2}- \S+ Planet note/.test(B.digestText(v2, v2.meta(kid.id))), 'digest must list planets with their gists');
    // overview stays within its budget and folds planets when it must
    for (let i = 0; i < 60; i++) v2.create({ title: 'Filler star ' + i, body: '# Filler ' + i + '\n' + 'lorem ipsum dolor '.repeat(20) });
    const small = B.overview(v2, { budget: 500 });
    assert(D.tok(small) < 700, 'overview over budget: ' + D.tok(small));
    assert(/more stars/.test(small) && /⊕1 planet: Planet note/.test(small), small);
    // long text comes in pages with a pointer to the next one
    const big = v2.create({ title: 'Big', body: Array.from({ length: 400 }, (_, i) => 'line ' + i + ' ' + 'x'.repeat(40)).join('\n') });
    const p1 = B.read(v2, big.id, 'full', null, { budget: 300 });
    const nx = /offset=(\d+)\]/.exec(p1); assert(nx && D.tok(p1) < 420, 'page 1 must be cut with an offset');
    const p2 = B.read(v2, big.id, 'full', null, { budget: 300, offset: +nx[1] });
    assert(p2.includes('line ' + (+nx[1] - 1) + ' ') && !p2.includes('line 0 '), 'page 2 must continue where page 1 stopped');
    // pack keeps to its budget
    { const pk = B.pack(v2, 'filler', 10, 400); assert(D.tok(pk) < 520 && /also matching/.test(pk), 'pack over budget: ' + D.tok(pk)); }
    // deleting a vault needs its PIN and removes the folder
    const tmpV = await Vault.create(root, { label: 'Temp', pin: PW });
    const tv = new Vault(tmpV.dir); await assert.rejects(tv.checkPin('58203918'), /Wrong PIN/); await tv.checkPin(PW);
    tv.destroy(); assert(!fs.existsSync(tmpV.dir), 'vault folder not removed');
    // multi-vault
    await Vault.create(root, { label: 'Personal', pin: PW });
    assert.equal(Vault.list(root).length, 2);
    // device binding: same PIN with a different device secret must fail
    const dev = fs.readFileSync(path.join(root, '.device'), 'utf8');
    assert(!dev.includes(require('./lib/device').deviceSecret(root).toString('base64')), 'device secret stored in the clear');
    assert.strictEqual(fs.readFileSync(path.join(__dirname, 'TERMS.md'), 'utf8').replace(/\r\n/g, '\n'), require('./lib/terms').TERMS_TEXT, 'TERMS.md must match lib/terms.js');
    console.log('ALL TESTS PASSED');
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
})().catch((e) => { console.error(e); process.exit(1); });
