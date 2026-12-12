// The information galaxy, in 3D.
// A black hole (the vault topic) sits at the core. Every point of light is one of your notes,
// grouped into labelled clusters by its first tag and woven together by thin threads.
// Zoom in on a note to see its system: ## headings = planets, ### = moons, child notes orbit it.
// Camera: drag to orbit, scroll to zoom, click to focus.
(function () {
  const TAU = Math.PI * 2;
  const hash = (s) => { let h = 2166136261; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return h >>> 0; };
  const rand = (seed) => () => ((seed = Math.imul(seed ^ (seed >>> 15), 2246822507) + 0x9e3779b9 >>> 0) / 4294967296);
  const gauss = (R) => Math.sqrt(-2 * Math.log(R() + 1e-9)) * Math.cos(TAU * R());
  const period = (orbit, k) => Math.max(4, k * Math.pow(orbit / 30, 1.2));
  const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
  const FONT = 'Inter, Segoe UI, sans-serif';
  const IGNITE = 0.62; // share of a star's formation spent gathering dust before it lights up
  const easeOutBack = (t) => 1 + 2.2 * (t - 1) ** 3 + 1.2 * (t - 1) ** 2;
  const smooth = (e0, e1, x) => { const t = clamp((x - e0) / (e1 - e0), 0, 1); return t * t * (3 - 2 * t); };
  const mix = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
  // tileable (in x) value noise + fractal sum
  const makeNoise = (seed) => {
    const R = rand(seed), T = new Float32Array(1 << 16); for (let i = 0; i < T.length; i++) T[i] = R();
    const h = (x, y, px) => T[((((x % px) + px) % px) * 977 + (y & 1023) * 59 + seed) & 65535];
    const n = (x, y, px) => {
      const xi = Math.floor(x), yi = Math.floor(y), xf = x - xi, yf = y - yi, u = xf * xf * (3 - 2 * xf), v = yf * yf * (3 - 2 * yf);
      const a = h(xi, yi, px), b = h(xi + 1, yi, px), c = h(xi, yi + 1, px), d = h(xi + 1, yi + 1, px);
      return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
    };
    return (x, y, px, oct = 5) => { let s = 0, amp = 0.5, f = 1, norm = 0; for (let o = 0; o < oct; o++) { s += n(x * f, y * f, px * f) * amp; norm += amp; amp *= 0.5; f *= 2; } return s / norm; };
  };

  const STAR_FORM = 3200, PLANET_FORM = 1600, GLIDE = 1400; // ms
  // real stellar colours (hot blue-white → cool orange), fixed per note; mostly white and gold
  const STAR_COLS = [[0.14, '168,198,255'], [0.44, '236,242,255'], [0.7, '255,238,210'], [0.9, '255,206,148'], [1, '255,170,112']];
  const colorOf = (n) => { const u = (hash(n.id + '*') % 10000) / 10000; return STAR_COLS.find((c) => u < c[0])[1]; };
  // soft, lumpy nebula tints for tag clusters
  const NEB_COLS = ['238,160,82', '120,150,255', '214,110,170', '96,200,196', '255,200,120', '160,120,240', '240,120,96', '130,210,150'];
  const GALAXY_PERIOD = 260, MAX_LABELS = 90, MAX_CLUSTERS = 8;

  class Galaxy {
    constructor(canvas, opts = {}) {
      this.c = canvas; this.ctx = canvas.getContext('2d');
      this.opts = opts; this.interactive = opts.interactive !== false;
      this.speed = 1; this.paused = false; this.autoOrbit = !!opts.autoOrbit;
      this.cam = { yaw: 0.5, pitch: 0.32, dist: 2600, tx: 0, ty: 0, tz: 0 };
      this.camT = { ...this.cam };
      this.follow = null; this.hover = null; this.selected = null; this.highlight = null;
      this.t = 0; this.last = performance.now(); this.fps = 60;
      this.bodies = []; this.root = null; this.sprites = new Map(); this.clusters = []; this.edges = []; this.comets = [];
      this.resize(); this.makeBackdrop();
      this._ro = new ResizeObserver(() => { this.resize(); this.makeBackdrop(); });
      this._ro.observe(canvas);
      if (this.interactive) this.bind();
      // build the shared accretion-disc texture while the browser is idle, not on the first frame that needs it
      if (!Galaxy._discShared) (window.requestIdleCallback || ((f) => setTimeout(f, 200)))(() => this.discTex());
      this.loop = this.loop.bind(this);
    }

    resize() {
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      const r = this.c.getBoundingClientRect(), prevW = this.w || 0;
      this.w = Math.max(1, r.width); this.h = Math.max(1, r.height); this.dpr = dpr;
      this.c.width = Math.round(this.w * dpr); this.c.height = Math.round(this.h * dpr);
      this.f = this.h / (2 * Math.tan((52 * Math.PI) / 360));
      if (this.root && prevW <= 2 && this.w > 2 && !this.follow) this.fit(true);
    }

    // Pure black space with drifting grey smoke (fractal noise), strongest toward the edges.
    makeBackdrop() {
      const W = Math.max(2, Math.round(this.w * 0.75)), H = Math.max(2, Math.round(this.h * 0.75)), R = rand(11);
      const cv = document.createElement('canvas'); cv.width = W; cv.height = H;
      const g = cv.getContext('2d');
      g.imageSmoothingEnabled = true; g.imageSmoothingQuality = 'high';
      g.globalCompositeOperation = 'lighter';
      for (let o = 0; o < 6; o++) { // octaves of value noise, upscaled smoothly
        const nw = 3 << o, nh = Math.max(2, Math.round(nw * H / W)), oc = document.createElement('canvas');
        oc.width = nw; oc.height = nh;
        const og = oc.getContext('2d'), img = og.createImageData(nw, nh);
        for (let i = 0; i < nw * nh; i++) { const v = Math.pow(R(), 1.6) * 255; img.data[i * 4] = img.data[i * 4 + 1] = img.data[i * 4 + 2] = v; img.data[i * 4 + 3] = 255; }
        og.putImageData(img, 0, 0);
        g.globalAlpha = [0.55, 0.42, 0.28, 0.16, 0.09, 0.05][o];
        g.drawImage(oc, -W * 0.05, -H * 0.05, W * 1.1, H * 1.1);
      }
      // contrast curve: keep only the denser wisps, as smoke
      g.globalCompositeOperation = 'source-over'; g.globalAlpha = 1;
      const d = g.getImageData(0, 0, W, H), px = d.data;
      for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
        const i = (y * W + x) * 4, v = px[i] / 255;
        // smoke lives in the lower-left and right; the centre stays clean for the notes
        const ux = x / W, uy = y / H;
        const m = Math.max(Math.exp(-(((ux - 0.08) ** 2) / 0.09 + ((uy - 0.85) ** 2) / 0.12)), 0.85 * Math.exp(-(((ux - 0.97) ** 2) / 0.05 + ((uy - 0.45) ** 2) / 0.25)), 0.35 * Math.exp(-(((ux - 0.6) ** 2) / 0.2 + ((uy - 0.05) ** 2) / 0.04)));
        const s = clamp((v - 0.42) / 0.5, 0, 1) ** 1.4 * m;
        const c = Math.round(s * 70);
        px[i] = px[i + 1] = px[i + 2] = c; px[i + 3] = 255;
      }
      g.putImageData(d, 0, 0);
      this.backdrop = cv;
    }

    // glow sprite: white-hot centre fading through the star's own colour (one cached sprite per colour)
    starSprite(col = '235,240,255') {
      const key = 'star' + col;
      if (this.sprites.has(key)) return this.sprites.get(key);
      const s = document.createElement('canvas'); s.width = s.height = 64;
      const g = s.getContext('2d'), gr = g.createRadialGradient(32, 32, 0, 32, 32, 32);
      gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(0.08, 'rgba(255,255,255,0.9)'); gr.addColorStop(0.2, `rgba(${col},0.42)`);
      gr.addColorStop(0.45, `rgba(${col},0.1)`); gr.addColorStop(1, `rgba(${col},0)`);
      g.fillStyle = gr; g.fillRect(0, 0, 64, 64);
      this.sprites.set(key, s); return s;
    }
    // wide, faint bloom around bright stars
    bloomSprite(col) {
      const key = 'bloom' + col;
      if (this.sprites.has(key)) return this.sprites.get(key);
      const s = document.createElement('canvas'); s.width = s.height = 64;
      const g = s.getContext('2d'), gr = g.createRadialGradient(32, 32, 0, 32, 32, 32);
      gr.addColorStop(0, `rgba(${col},0.55)`); gr.addColorStop(0.3, `rgba(${col},0.16)`); gr.addColorStop(1, `rgba(${col},0)`);
      g.fillStyle = gr; g.fillRect(0, 0, 64, 64);
      this.sprites.set(key, s); return s;
    }
    // lumpy coloured nebula for a cluster
    nebulaSprite(col, seed) {
      const key = 'neb' + col + seed;
      if (this.sprites.has(key)) return this.sprites.get(key);
      const S = 256, s = document.createElement('canvas'); s.width = s.height = S;
      const g = s.getContext('2d'), R = rand(seed);
      g.globalCompositeOperation = 'lighter';
      for (let i = 0; i < 26; i++) {
        const d = Math.pow(R(), 0.8) * S * 0.28, th = R() * TAU, x = S / 2 + Math.cos(th) * d, y = S / 2 + Math.sin(th) * d * 0.7, r = S * (0.08 + R() * 0.2);
        const gr = g.createRadialGradient(x, y, 0, x, y, r), a = 0.15 + R() * 0.25, c2 = R() < 0.3 ? '255,236,214' : col;
        gr.addColorStop(0, `rgba(${c2},${a})`); gr.addColorStop(1, `rgba(${c2},0)`);
        g.fillStyle = gr; g.fillRect(0, 0, S, S);
      }
      this.sprites.set(key, s); return s;
    }

    // ---------- model ----------
    setData({ topic, notes }) {
      const keepFollow = this.follow?.note?.id;
      // live updates: remember what was already in the sky, so new notes and sections can form in place
      // and stars that move because the layout changed glide to their new spot instead of jumping
      const oldPos = new Map(), oldBodies = new Set();
      if (this.root) for (const b of this.bodies) {
        const key = b.kind === 'star' ? b.note.id : b.kind === 'planet' ? b.parent.note.id + '\u0000' + b.name : null;
        if (key) oldBodies.add(key);
        if (b.kind === 'star' && Number.isFinite(b.x)) oldPos.set(key, [b.x, b.y, b.z]);
      }
      const byId = new Map(notes.map((n) => [n.id, n]));
      const kids = new Map();
      for (const n of notes) { const p = n.parent && byId.has(n.parent) ? n.parent : ''; if (!kids.has(p)) kids.set(p, []); kids.get(p).push(n); }
      for (const l of kids.values()) l.sort((a, b) => a.created - b.created || (a.id < b.id ? -1 : 1));
      const now = Date.now();
      const build = (n, depth) => {
        let ol = ((n.dg && n.dg.outline) || []).slice();
        if (ol.length) {
          let minD = 9; for (const o of ol) if (o.d < minD) minD = o.d;
          if (ol[0].d === minD && ol.filter((o) => o.d === minD).length === 1) ol = ol.slice(1);
        }
        let pd = 9; for (const o of ol) if (o.d < pd) pd = o.d;
        const planets = [];
        for (const o of ol) {
          if (o.d === pd) planets.push({ name: o.h, moons: [] });
          else if (o.d === pd + 1 && planets.length) planets[planets.length - 1].moons.push(o.h);
        }
        const scale = Math.pow(0.72, depth), hs = hash(n.id);
        const r = (9 + Math.min(20, Math.sqrt(n.tok || 1) / 2)) * scale;
        const sys = { kind: 'star', note: n, r, hue: 0, col: colorOf(n), depth, scale, planets: [], children: [],
          bright: 0.45 + 0.55 * clamp(Math.sqrt(n.tok || 1) / 30, 0, 1),
          phase: ((hs % 1000) / 1000) * TAU, inc: (((hs >>> 10) % 1000) / 1000 - 0.5) * 0.7,
          recent: now - n.updated < 86400000, pinned: n.pinned };
        let orbit = r + 12 * scale;
        planets.forEach((p) => {
          const pr = (3.4 + Math.min(4, p.moons.length * 0.8)) * scale;
          const hp = hash(n.id + p.name), jit = (((hp >>> 12) % 1000) / 1000 - 0.5); // per-planet tilt and spacing, so orbits are not perfectly nested
          const pl = { kind: 'planet', parent: sys, name: p.name, r: pr, orbit: orbit + pr + jit * 3 * scale, phase: ((hp % 1000) / 1000) * TAU, moons: [],
            tilt: ((((hp >>> 3) % 1000) / 1000) - 0.5) * 0.5, inc: 0 };
          pl.w = TAU / period(pl.orbit, 9);
          p.moons.forEach((mn, q) => {
            const mo = { kind: 'moon', parent: pl, name: mn, r: 1.5 * scale + 0.5, orbit: pr + 3.5 * scale + q * 3 * scale, phase: q * 2.1 };
            mo.w = TAU / period(mo.orbit * 3, 6);
            pl.moons.push(mo);
          });
          orbit += pr * 2 + (p.moons.length ? 4 + p.moons.length * 3 : 5) * scale + (3 + 3 * (jit + 0.5)) * scale;
          sys.planets.push(pl);
        });
        sys.own = orbit;
        sys.children = (kids.get(n.id) || []).map((c) => build(c, depth + 1));
        for (const c of sys.children) c.up = sys;
        sys.ext = this.ring(sys.children, sys.own + 18 * scale, 14 * scale);
        return sys;
      };
      const roots = (kids.get('') || []).map((n) => build(n, 0));
      const ext = this.layout(roots, notes);
      const sameShape = this.root && this.root.roots.length === roots.length && Math.abs(this.root.ext - ext) < 1;
      this.root = { topic, roots, ext };
      if (!sameShape) { this.makeComets(ext, roots.length); this.makeDust(ext, roots.length); }
      this.bodies = [];
      const collect = (s) => { this.bodies.push(s); s.planets.forEach((p) => { this.bodies.push(p); p.moons.forEach((m) => this.bodies.push(m)); }); s.children.forEach(collect); };
      roots.forEach(collect);
      this.stars = this.bodies.filter((b) => b.kind === 'star');
      this.byNote = new Map(this.stars.map((b) => [b.note.id, b]));
      const titleIdx = new Map(notes.map((n) => [n.title.toLowerCase(), n.id]));
      this.markBirths(oldBodies, oldPos);
      this.links = [];
      for (const n of notes) for (const l of n.links || []) {
        const tid = titleIdx.get(l.toLowerCase());
        if (tid && tid !== n.id) this.links.push([this.byNote.get(n.id), this.byNote.get(tid)]);
      }
      // the web: real [[links]] plus constellation threads to each note's nearest cluster-mates
      const seen = new Set(), edges = [];
      const addE = (A, B) => { if (!A || !B || A === B) return; const k = A.note.id < B.note.id ? A.note.id + B.note.id : B.note.id + A.note.id; if (!seen.has(k)) { seen.add(k); edges.push([A, B]); } };
      // a link from a note to its own child is already shown by the child orbiting it: no straight spoke
      for (const [A, B] of this.links) if (A && B && A.up !== B && B.up !== A) addE(A, B);
      for (const cl of this.clusters) {
        const m = cl.members, cand = m.length > 700 ? m.filter((_, i) => i % Math.ceil(m.length / 700) === 0) : m;
        for (const a of m) {
          let b1 = null, b2 = null, d1 = Infinity, d2 = Infinity;
          for (const b of cand) {
            if (b === a) continue;
            const d = (a.lx - b.lx) ** 2 + (a.y0 - b.y0) ** 2 + (a.lz - b.lz) ** 2;
            if (d < d1) { d2 = d1; b2 = b1; d1 = d; b1 = b; } else if (d < d2) { d2 = d; b2 = b; }
          }
          addE(a, b1); if (hash(a.note.id) % (m.length > 300 ? 9 : 3) === 0) addE(a, b2);
        }
      }
      this.edges = edges;
      if (this.selected && !this.byNote.has(this.selected)) this.selected = null;
      this.follow = keepFollow ? this.byNote.get(keepFollow) || null : null;
      if (!this._fitted) { this.fit(true); this._fitted = true; }
    }

    // Root notes gather into clusters by first tag, arranged around the core in a flattened sphere.
    layout(roots, notes) {
      const N = roots.length;
      let cell = 0; for (const s of roots) cell += 2 * s.ext + 30; cell /= Math.max(1, N);
      const Rc = Math.max(300, cell * Math.cbrt(N) * 0.95);
      this.holeR = Rc * 0.1;
      const groups = new Map();
      for (const s of roots) { const t = (s.note.tags && s.note.tags[0]) || 'Other'; if (!groups.has(t)) groups.set(t, []); groups.get(t).push(s); }
      let list = [...groups.entries()].sort((a, b) => b[1].length - a[1].length);
      if (list.length > MAX_CLUSTERS) {
        const top = list.filter((x) => x[0] !== 'Other').slice(0, MAX_CLUSTERS - 1);
        list = [...top, ['Other', list.filter((x) => !top.includes(x)).flatMap((x) => x[1])]];
      }
      const K = list.length, maxN = Math.max(1, ...list.map((x) => x[1].length));
      // count every note in the cluster, children included
      const total = (s) => 1 + s.children.reduce((a, c) => a + total(c), 0);
      this.clusters = list.map(([name, members], i) => {
        const R = rand(hash(name)), a = (i / K) * TAU + 0.4, ring = Rc * (K > 1 ? 0.62 : 0);
        const cx = Math.cos(a) * ring, cz = Math.sin(a) * ring, cy = (i % 2 ? 1 : -1) * Rc * 0.32 * (K > 2 ? 1 : 0) + gauss(R) * Rc * 0.08;
        const sig = Rc * (0.17 + 0.17 * Math.sqrt(members.length / maxN));
        for (const s of members) {
          const Q = rand(hash(s.note.id));
          let x = cx + gauss(Q) * sig, y = cy + gauss(Q) * sig * 0.85, z = cz + gauss(Q) * sig;
          const d = Math.hypot(x, y, z), min = this.holeR * 4.5;
          if (d < min) { const k = (min + Q() * Rc * 0.1) / (d || 1); x *= k; y *= k; z *= k; }
          s.lx = x; s.lz = z; s.y0 = y; s.orbit = Math.hypot(x, z); s.phase = Math.atan2(z, x);
        }
        return { name, members, count: members.reduce((a, s) => a + total(s), 0), x: cx, y: cy, z: cz, sig, neb: NEB_COLS[hash(name) % NEB_COLS.length], nseed: hash(name) & 0xffff,
          orbit: Math.hypot(cx, cz), phase: Math.atan2(cz, cx) };
      });
      // label sits where the cluster's notes actually are
      for (const cl of this.clusters) {
        cl.orbit = Math.hypot(cl.x, cl.z) || 0; cl.phase = Math.atan2(cl.z, cl.x); cl.y = cl.y + (cl.orbit ? 0 : -this.holeR * 3);
      }
      return Rc;
    }

    // Sub-systems orbit their parent star in a loose, uneven swarm rather than tidy rings: each child
    // gets its own distance, angle and tilt (sunflower spacing keeps them from overlapping, then
    // per-note jitter breaks the pattern), and turns at its own Keplerian speed, so the shape keeps
    // shearing and never settles into a perfect wheel however many children a note has.
    ring(items, start, gap) {
      if (!items.length) return start;
      let maxExt = 0; for (const b of items) if (b.ext > maxExt) maxExt = b.ext;
      const d = 2 * maxExt + gap, A = d * d * 1.3, r0 = start + maxExt;
      let rMax = r0;
      items.forEach((b, k) => {
        const R = rand(hash(b.note.id) ^ 0x5bd1e995);
        const base = Math.sqrt(r0 * r0 + ((k + 0.5) * A) / Math.PI);
        b.orbit = Math.max(r0, base + (R() - 0.5) * d * 0.55);
        b.phase = k * 2.39996 + (R() - 0.5) * 0.9; // golden angle, jittered
        b.tilt = gauss(R) * 0.28;
        b.w = (TAU / period(b.orbit, 12)) * (0.85 + R() * 0.3);
        if (b.orbit > rMax) rMax = b.orbit;
      });
      return rMax + maxExt + gap;
    }

    // Long faint arcs sweeping around far outside the cloud, each led by a bright head.
    makeComets(Rc, n) {
      const R = rand(77 + n);
      this.comets = Array.from({ length: 11 }, (_, i) => ({
        rho: Rc * (1.28 + i * 0.085 + R() * 0.06), a0: R() * TAU, w: (0.02 + R() * 0.03) * (i % 4 === 3 ? -1 : 1),
        len: 0.35 + R() * 0.75, a: 0.5 + R() * 0.4, inc: gauss(R) * 0.35, node: R() * TAU,
      }));
    }
    // Cosmic dust (not stars): faint drifting motes through the volume, soft dust clouds, and a
    // spiral of dust streaming in toward the black hole, faster and hotter as it falls.
    makeDust(Rc, n) {
      const R = rand(303 + n), motes = [], clouds = [], fall = [];
      for (let i = 0; i < 2200; i++) {
        const rr = Rc * 1.75 * Math.cbrt(R()), th = R() * TAU, u = R() * 2 - 1, sq = Math.sqrt(1 - u * u);
        motes.push({ r: rr * sq, ph: th, y: rr * u * 0.55, a: 0.06 + Math.pow(R(), 2) * 0.28, s: R() < 0.15 ? 1.6 : 1 });
      }
      for (let i = 0; i < 46; i++) {
        const rr = Rc * (0.3 + R() * 1.2), th = R() * TAU;
        clouds.push({ r: rr, ph: th, y: gauss(R) * Rc * 0.18, size: Rc * (0.25 + R() * 0.45), a: 0.035 + R() * 0.04, warm: R() < 0.4 });
      }
      const rmin = this.holeR * 3.2, rmax = Rc * 0.75;
      for (let i = 0; i < 1100; i++) fall.push({ f0: R(), arm: i % 3, off: gauss(R) * 0.18, y: gauss(R), a: 0.15 + R() * 0.35 });
      this.dust = { motes, clouds, fall, rmin, rmax };
    }
    dustPuff(warm) {
      const key = warm ? 'dw' : 'dc';
      if (this.sprites.has(key)) return this.sprites.get(key);
      const s = document.createElement('canvas'); s.width = s.height = 96;
      const g = s.getContext('2d'), R = rand(warm ? 9 : 10);
      for (let i = 0; i < 14; i++) { // lumpy, not a perfect circle
        const x = 48 + gauss(R) * 12, y = 48 + gauss(R) * 12, r = 14 + R() * 22, gr = g.createRadialGradient(x, y, 0, x, y, r);
        const c = warm ? '150,120,95' : '130,128,135';
        gr.addColorStop(0, `rgba(${c},0.35)`); gr.addColorStop(1, `rgba(${c},0)`);
        g.fillStyle = gr; g.fillRect(0, 0, 96, 96);
      }
      this.sprites.set(key, s); return s;
    }
    drawDust(g, near) {
      const D = this.dust; if (!D) return;
      const p = this._p, G = this.G;
      // clouds
      for (const c of D.clouds) {
        const a = c.ph + G;
        if (!this.proj(Math.cos(a) * c.r, c.y, Math.sin(a) * c.r)) continue;
        const sz = c.size * p.s * 2; if (sz < 4 || !this.onScreen(p, sz / 2)) continue;
        const fade = clamp((this.w * 0.9) / sz, 0, 1); if (fade < 0.05) continue;
        g.globalAlpha = c.a * fade; g.drawImage(this.dustPuff(c.warm), p.x - sz / 2, p.y - sz / 2, sz, sz);
      }
      g.globalAlpha = 1;
      // motes, batched in 3 brightness bands
      const bands = [[], [], []];
      for (const m of D.motes) {
        const a = m.ph + G * 0.85;
        if (!this.proj(Math.cos(a) * m.r, m.y, Math.sin(a) * m.r) || !this.onScreen(p, 2)) continue;
        bands[m.a < 0.12 ? 0 : m.a < 0.22 ? 1 : 2].push(p.x, p.y, m.s);
      }
      [0.09, 0.17, 0.28].forEach((al, bi) => {
        const L = bands[bi]; if (!L.length) return;
        g.fillStyle = `rgba(205,196,184,${al * near})`; g.beginPath();
        for (let i = 0; i < L.length; i += 3) g.rect(L[i] - L[i + 2] / 2, L[i + 1] - L[i + 2] / 2, L[i + 2], L[i + 2]);
        g.fill();
      });
      // infalling spiral: log-spiral arms, each mote sliding inward and speeding up, then recycled outward
      const span = Math.log(D.rmax / D.rmin);
      const hot = [], warm = [], cool = [];
      for (const q of D.fall) {
        const f = (((q.f0 - this.t * 0.012) % 1) + 1) % 1;       // 1 = outer edge, 0 = at the hole
        const r = D.rmin * Math.exp(span * f);
        const a = (q.arm / 3) * TAU - 2.6 * Math.log(r / D.rmin) + this.t * 0.35 * Math.pow(D.rmin / r, 0.5) + q.off * (0.3 + f);
        if (!this.proj(Math.cos(a) * r, q.y * r * 0.025, Math.sin(a) * r) || !this.onScreen(p, 2)) continue;
        (f < 0.25 ? hot : f < 0.55 ? warm : cool).push(p.x, p.y);
      }
      [[cool, 'rgba(190,180,170,0.22)'], [warm, 'rgba(235,190,140,0.32)'], [hot, 'rgba(255,190,120,0.55)']].forEach(([L, col]) => {
        if (!L.length) return; g.fillStyle = col; g.beginPath();
        for (let i = 0; i < L.length; i += 2) g.rect(L[i] - 0.6, L[i + 1] - 0.6, 1.2, 1.2);
        g.fill();
      });
    }

    cometAt(c, t, out) { // point on a tilted circular orbit
      const x0 = Math.cos(t) * c.rho, z0 = Math.sin(t) * c.rho, y = z0 * Math.sin(c.inc), z1 = z0 * Math.cos(c.inc);
      const cn = Math.cos(c.node), sn = Math.sin(c.node);
      out[0] = x0 * cn - z1 * sn; out[1] = y; out[2] = x0 * sn + z1 * cn; return out;
    }

    fit(instant) {
      const ext = this.root?.ext || 800;
      this.camT.dist = clamp((ext * 3.3 * this.f) / Math.min(this.w, this.h * 1.45), 300, 400000);
      this.camT.pitch = 0.32; this.camT.tx = this.camT.ty = this.camT.tz = 0;
      this.follow = null;
      if (instant) Object.assign(this.cam, this.camT);
    }
    focus(id, dist) {
      const b = this.byNote?.get(id);
      if (!b) return;
      this.follow = b; this.selected = id;
      this.camT.dist = dist || clamp((b.ext || 60) * 3.4, 70, 4000);
      if (this.camT.pitch < 0.35) this.camT.pitch = 0.45;
    }
    setHighlight(ids) { this.highlight = ids ? new Set(ids) : null; }
    setSelected(id) { this.selected = id; }

    // ---------- physics ----------
    place() {
      const t = this.t;
      this.G = (TAU / GALAXY_PERIOD) * t;
      const local = (cx, cy, cz, R, a, inc, out) => {
        const ca = Math.cos(a), sa = Math.sin(a);
        out.x = cx + ca * R; out.y = cy + sa * R * Math.sin(inc); out.z = cz + sa * R * Math.cos(inc);
      };
      const sys = (s, P) => {
        if (P) { s.pinc = P.inc * 0.6 + (s.tilt || 0); local(P.x, P.y, P.z, s.orbit, s.phase + s.w * t, s.pinc, s); s.cx = P.x; s.cy = P.y; s.cz = P.z; }
        else { const a = s.phase + this.G; s.x = Math.cos(a) * s.orbit; s.z = Math.sin(a) * s.orbit; s.y = s.y0; }
        for (const p of s.planets) {
          p.inc = s.inc + p.tilt;
          local(s.x, s.y, s.z, p.orbit, p.phase + p.w * t, p.inc, p);
          for (const m of p.moons) local(p.x, p.y, p.z, m.orbit, m.phase + m.w * t, p.inc + 0.4, m);
        }
        for (const c of s.children) sys(c, s);
      };
      if (this.root) for (const s of this.root.roots) sys(s, null);
      // stars pushed aside by a newly formed one glide to their new place (offset eases to zero)
      const now = performance.now();
      for (const b of this.bodies) {
        const s = b.kind === 'star' ? b : b.kind === 'planet' ? b.parent : b.parent.parent;
        if (!s.off) continue;
        const e = 1 - (now - s.offT) / GLIDE;
        if (e <= 0) { if (b === s) s.off = null; continue; }
        const k = e * e * (3 - 2 * e);
        b.x += s.off[0] * k; b.y += s.off[1] * k; b.z += s.off[2] * k;
      }
    }

    // ---------- camera ----------
    basis() {
      const c = this.cam, cp = Math.cos(c.pitch);
      const px = c.tx + c.dist * cp * Math.sin(c.yaw), py = c.ty + c.dist * Math.sin(c.pitch), pz = c.tz + c.dist * cp * Math.cos(c.yaw);
      let fx = c.tx - px, fy = c.ty - py, fz = c.tz - pz; const fl = Math.hypot(fx, fy, fz) || 1; fx /= fl; fy /= fl; fz /= fl;
      let rx = -fz, rz = fx; const rl = Math.hypot(rx, rz) || 1; rx /= rl; rz /= rl;
      const ux = -rz * fy, uy = rz * fx - rx * fz, uz = rx * fy;
      this.B = { px, py, pz, fx, fy, fz, rx, rz, ux, uy, uz };
    }
    proj(x, y, z) {
      const B = this.B, dx = x - B.px, dy = y - B.py, dz = z - B.pz;
      const zc = dx * B.fx + dy * B.fy + dz * B.fz;
      if (zc < 2) return false;
      const s = this.f / zc, p = this._p || (this._p = {});
      p.x = this.w / 2 + (dx * B.rx + dz * B.rz) * s;
      p.y = this.h / 2 - (dx * B.ux + dy * B.uy + dz * B.uz) * s;
      p.s = s; p.z = zc;
      return true;
    }
    onScreen(p, m = 60) { return p.x > -m && p.y > -m && p.x < this.w + m && p.y < this.h + m; }

    // ---------- loop ----------
    start() { if (!this.running) { this.running = true; this.last = performance.now(); requestAnimationFrame(this.loop); } }
    stop() { this.running = false; }
    destroy() { this.stop(); this._ro.disconnect(); }

    loop(now) {
      if (!this.running) return;
      const dt = Math.min(0.1, (now - this.last) / 1000); this.last = now;
      if (dt > 0) this.fps += (1 / dt - this.fps) * 0.05;
      // adaptive quality for the ray-traced black hole: trade resolution for smoothness on slower GPUs
      this.lq = this.lq || 1;
      if (this.fps < 45 && this.lq > 0.5) this.lq = Math.max(0.5, this.lq - 0.01); else if (this.fps > 58 && this.lq < 1) this.lq = Math.min(1, this.lq + 0.004);
      if (!this.paused) this.t += dt * this.speed;
      this.place();
      if (this.autoOrbit && !this.dragging) this.camT.yaw += dt * 0.045;
      if (this.follow) { this.camT.tx = this.follow.x; this.camT.ty = this.follow.y; this.camT.tz = this.follow.z; }
      const k = 1 - Math.pow(0.002, dt), c = this.cam, T = this.camT;
      c.yaw += (T.yaw - c.yaw) * k; c.pitch += (T.pitch - c.pitch) * k;
      c.tx += (T.tx - c.tx) * k; c.ty += (T.ty - c.ty) * k; c.tz += (T.tz - c.tz) * k;
      c.dist *= Math.pow(T.dist / c.dist, k);
      this.basis();
      this.draw(now / 1000);
      requestAnimationFrame(this.loop);
    }

    // New stars condense out of swirling dust and ignite; new sections form as planets after them.
    // Nothing animates on the first load or when a different vault is shown (most of the sky is new).
    markBirths(oldBodies, oldPos) {
      const now = performance.now();
      const kept = this.stars.filter((s) => oldBodies.has(s.note.id)).length;
      if (!oldBodies.size || kept < this.stars.length / 2) return;
      this.place();
      let lane = 0;
      for (const s of this.stars) {
        const isNew = !oldBodies.has(s.note.id);
        if (isNew) s.bornIn = lane++ * 450; // several at once form one after another
        else {
          const o = oldPos.get(s.note.id);
          if (o && Math.hypot(o[0] - s.x, o[1] - s.y, o[2] - s.z) > 0.5) { s.off = [o[0] - s.x, o[1] - s.y, o[2] - s.z]; s.offT = now; }
        }
        let k = 0;
        for (const p of s.planets) {
          if (isNew || !oldBodies.has(s.note.id + '\u0000' + p.name)) {
            p.bornIn = (isNew ? s.bornIn + STAR_FORM * 0.7 : 0) + k++ * 280;
            p.moons.forEach((m, q) => (m.bornIn = p.bornIn + PLANET_FORM * 0.6 + q * 220));
          }
        }
      }
    }
    // 0 -> 1 over a body's formation (1 for anything that was already there)
    // (the clock starts on the first frame drawn, so notes added while the galaxy is hidden form when you come back to it)
    formed(b, now) {
      if (b.bornIn != null) { b.born = now + b.bornIn; b.bornIn = null; }
      if (!b.born) return 1;
      const f = (now - b.born) / (b.kind === 'star' ? STAR_FORM : PLANET_FORM);
      if (f >= 1) { b.born = 0; return 1; }
      return f;
    }

    starOf(b) { return b.kind === 'star' ? b : b.kind === 'planet' ? b.parent : b.parent.parent; }

    draw(time) {
      const g = this.ctx, p = this._p || (this._p = {});
      this._spheresThisFrame = 0; this._surfThisFrame = 0;
      g.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
      g.globalCompositeOperation = 'source-over'; g.globalAlpha = 1;
      g.fillStyle = '#000'; g.fillRect(0, 0, this.w, this.h);
      // smoke, with a little parallax as the camera swings round
      const bw = this.w * 1.12, bh = this.h * 1.12;
      g.drawImage(this.backdrop, -this.w * 0.06 + Math.sin(this.cam.yaw) * this.w * 0.05, -this.h * 0.06 + Math.sin(this.cam.pitch) * this.h * 0.03, bw, bh);
      if (!this.root) return;

      const hole = this.proj(0, 0, 0) ? { kind: 'hole', sx: p.x, sy: p.y, ss: p.s, sz: p.z } : null;
      const near = clamp(this.cam.dist / (this.root.ext * 1.2), 0, 1);

      // comets: real orbits in 3D around the core, fading out when you dive into the cloud
      if (near > 0.15) {
        g.lineCap = 'round'; g.lineWidth = 1.1;
        const q = [0, 0, 0], SEG = 32;
        for (const c of this.comets) {
          const head = c.a0 + c.w * this.t, dir = Math.sign(c.w) || 1;
          let prev = null;
          for (let i = 0; i <= SEG; i++) { // tail → head, getting brighter
            const f = i / SEG;
            this.cometAt(c, head - dir * c.len * (1 - f), q);
            if (!this.proj(q[0], q[1], q[2])) { prev = null; continue; }
            const pt = [p.x, p.y];
            if (prev) { g.strokeStyle = `rgba(255,255,255,${c.a * near * f * f})`; g.beginPath(); g.moveTo(prev[0], prev[1]); g.lineTo(pt[0], pt[1]); g.stroke(); }
            prev = pt;
          }
          if (!prev) continue;
          g.globalCompositeOperation = 'lighter'; g.globalAlpha = near;
          g.drawImage(this.starSprite(), prev[0] - 7, prev[1] - 7, 14, 14);
          g.globalCompositeOperation = 'source-over'; g.globalAlpha = 1;
          g.fillStyle = `rgba(255,255,255,${near})`; g.beginPath(); g.arc(prev[0], prev[1], 1.3, 0, TAU); g.fill();
        }
      }

      g.globalCompositeOperation = 'source-over'; g.globalAlpha = 1;
      this.drawDust(g, Math.max(0.35, near));
      // a coloured nebula glowing behind each tag cluster
      g.globalCompositeOperation = 'lighter';
      for (const cl of this.clusters) {
        const a = cl.phase + this.G;
        if (!this.proj(Math.cos(a) * cl.orbit, cl.y, Math.sin(a) * cl.orbit)) continue;
        const sz = cl.sig * 5.2 * p.s; if (sz < 6) continue;
        const fade = smooth(0.15, 0.9, this.w / sz); if (fade < 0.02 || !this.onScreen(p, sz / 2)) continue;
        g.globalAlpha = 0.27 * fade * (this.highlight ? 0.35 : 1); g.imageSmoothingQuality = 'high';
        g.drawImage(this.nebulaSprite(cl.neb, cl.nseed), p.x - sz / 2, p.y - sz * 0.42, sz, sz * 0.84);
      }
      g.globalCompositeOperation = 'source-over'; g.globalAlpha = 1;

      const hl = this.highlight, sel = this.selected, hov = this.hover;
      const dimOf = (b) => (hl && !hl.has(this.starOf(b).note.id) ? 0.12 : 1);

      // project every body once
      for (const b of this.bodies) {
        if (this.proj(b.x, b.y, b.z)) { b.sx = p.x; b.sy = p.y; b.ss = p.s; b.sz = p.z; b.vis = this.onScreen(p); }
        else { b.vis = false; b.ss = 0; }
      }

      // the web of threads, one path
      const sStar = sel && this.byNote.get(sel), hStar = hov ? this.starOf(hov) : null;
      const active = [];
      // short, local threads read clearly; long ones that cross the cloud stay faint
      const longD2 = (this.root.ext * 0.4) ** 2, far = [];
      g.beginPath();
      let n = 0;
      for (const [A, Bb] of this.edges) {
        if (!(A.ss > 0) || !(Bb.ss > 0)) continue;
        if ((sStar && (A === sStar || Bb === sStar)) || (hStar && (A === hStar || Bb === hStar))) { active.push([A, Bb]); continue; }
        if (!A.vis && !Bb.vis) continue;
        if (++n > 9000) break;
        if ((A.x - Bb.x) ** 2 + (A.y - Bb.y) ** 2 + (A.z - Bb.z) ** 2 > longD2) { far.push(A, Bb); continue; }
        g.moveTo(A.sx, A.sy); g.lineTo(Bb.sx, Bb.sy);
      }
      const ea = hl ? 0.04 : clamp(6.5 / Math.sqrt(this.edges.length + 1), 0.07, 0.3);
      g.strokeStyle = `rgba(225,228,236,${ea})`; g.lineWidth = 0.6; g.stroke();
      g.beginPath(); for (let i = 0; i < far.length; i += 2) { g.moveTo(far[i].sx, far[i].sy); g.lineTo(far[i + 1].sx, far[i + 1].sy); }
      g.strokeStyle = `rgba(225,228,236,${ea * 0.3})`; g.stroke();
      if (active.length) {
        g.beginPath(); for (const [A, Bb] of active) { g.moveTo(A.sx, A.sy); g.lineTo(Bb.sx, Bb.sy); }
        g.strokeStyle = 'rgba(255,255,255,0.75)'; g.lineWidth = 1; g.stroke();
      }

      // planet / sub-system orbits, only when zoomed in
      g.beginPath();
      const ringPath = (cx, cy, cz, R, inc) => {
        let first = true;
        for (let i = 0; i <= 40; i++) {
          const a = (i / 40) * TAU, ca = Math.cos(a), sa = Math.sin(a);
          if (!this.proj(cx + ca * R, cy + sa * R * Math.sin(inc), cz + sa * R * Math.cos(inc))) { first = true; continue; }
          if (first) { g.moveTo(p.x, p.y); first = false; } else g.lineTo(p.x, p.y);
        }
      };
      // orbit rings fade in as their orbit grows on screen; drawn in four opacity steps (one path each)
      let rings = 0; const buckets = [[], [], [], []];
      for (const b of this.bodies) {
        if (rings > 300) break;
        let f = 0;
        if (b.kind === 'planet' && b.vis && dimOf(b) === 1 && (b.parent.planets.length <= 5 || b.parent === sStar || b.parent === hStar)) f = smooth(22, 60, b.orbit * b.ss);
        // a child's orbit is drawn only in small families (or for the selected note); in big ones the
        // overlapping circles would read as a target, which is exactly the over-tidy look to avoid
        else if (b.kind === 'star' && b.depth > 0 && b.ss > 0 && dimOf(b) === 1 && (b.up.children.length <= 4 || b.note.id === sel)) f = smooth(26, 70, b.orbit * b.ss);
        if (f > 0.05) { buckets[Math.min(3, f * 4 | 0)].push(b); rings++; }
      }
      buckets.forEach((L, i) => {
        if (!L.length) return;
        g.beginPath();
        for (const b of L) b.kind === 'planet' ? ringPath(b.parent.x, b.parent.y, b.parent.z, b.orbit, b.inc) : ringPath(b.cx, b.cy, b.cz, b.orbit, b.pinc || 0);
        g.strokeStyle = `rgba(255,255,255,${0.08 * (i + 1) / 4})`; g.lineWidth = 0.8; g.stroke();
      });

      // bodies and the black hole, far → near, so the hole's shadow hides what is behind it
      const order = [];
      const nowMs = performance.now();
      for (const b of this.bodies) {
        b.fm = this.formed(b, nowMs);
        if (b.kind !== 'star' && (b.fm <= 0 || (b.kind === 'moon' && b.parent.fm < 1))) continue; // not formed yet
        if (b.vis && (b.kind === 'star' || b.r * b.ss >= 0.9 || b.fm < 1)) order.push(b);
      }
      if (hole) order.push(hole);
      order.sort((a, b) => b.sz - a.sz);
      const dens = clamp(Math.sqrt(900 / (this.stars.length + 1)), 0.8, 1); // big vaults barely dim
      for (const b of order) {
        if (b.kind === 'hole') { this.drawHole(g, b, time); continue; }
        let r = b.r * b.ss; const a = dimOf(b);
        if (b.fm < 1) {
          this.drawForming(g, b, r, a, time);
          if (b.kind === 'star') { if (b.fm < IGNITE) continue; }
          else r *= easeOutBack(clamp(b.fm / 0.75, 0, 1));
        }
        if (b.kind === 'star') {
          const ign = b.fm < 1 ? smooth(IGNITE, 1, b.fm) : 1, flash = b.fm < 1 ? Math.max(0, 1 - Math.abs(b.fm - IGNITE - 0.04) * 14) : 0;
          // every star stays clearly visible: a size floor, a brightness floor, and bigger notes shine harder
          const twk = 0.86 + 0.14 * Math.sin(time * (1.1 + (b.phase % 1) * 1.7) + b.phase * 7);
          const size = 0.8 + 0.55 * b.bright;
          const br = Math.max(0.62, b.bright * (r > 8 ? 1 : dens)) * a * twk * (0.35 + 0.65 * ign) * (1 + 1.6 * flash);
          const core = clamp(r * 0.15, 1.25, 4.6) * size, glow = core * 11;
          g.globalCompositeOperation = 'lighter';
          if (b.bright > 0.55 || r > 6 || b.pinned) { // wide coloured bloom on the brighter notes
            const bl = core * (24 + 16 * b.bright); g.globalAlpha = Math.min(1, br * 0.42);
            g.drawImage(this.bloomSprite(b.col), b.sx - bl / 2, b.sy - bl / 2, bl, bl);
          }
          g.globalAlpha = Math.min(1, br);
          g.drawImage(this.starSprite(b.col), b.sx - glow / 2, b.sy - glow / 2, glow, glow);
          if ((r > 8 || b.bright > 0.8 || b.pinned) && (this.interactive || b.bright > 0.93)) { // diffraction spikes on the biggest ones, fading along their length
            const L = core * (7 + 6 * b.bright) * (0.9 + 0.1 * twk); g.lineWidth = Math.max(0.7, core * 0.32);
            for (const [dx, dy, w] of [[1, 0, 1], [0, 1, 1], [0.7071, 0.7071, 0.35], [0.7071, -0.7071, 0.35]]) {
              const l = L * w, gr = g.createLinearGradient(b.sx - dx * l, b.sy - dy * l, b.sx + dx * l, b.sy + dy * l);
              gr.addColorStop(0, `rgba(${b.col},0)`); gr.addColorStop(0.5, `rgba(255,255,255,${Math.min(1, br * 0.8 * w)})`); gr.addColorStop(1, `rgba(${b.col},0)`);
              g.strokeStyle = gr; g.globalAlpha = 1; g.beginPath(); g.moveTo(b.sx - dx * l, b.sy - dy * l); g.lineTo(b.sx + dx * l, b.sy + dy * l); g.stroke();
            }
          }
          g.globalCompositeOperation = 'source-over'; g.globalAlpha = Math.min(1, br + 0.25);
          g.fillStyle = '#fff';
          if (core < 1.1) g.fillRect(b.sx - core, b.sy - core, core * 2, core * 2);
          else { g.beginPath(); g.arc(b.sx, b.sy, core, 0, TAU); g.fill(); }
          g.globalAlpha = a;
          if (r > 5) {
            if (b.recent) { g.strokeStyle = `rgba(255,255,255,${0.25 + 0.15 * Math.sin(time * 3)})`; g.lineWidth = 0.8; g.beginPath(); g.arc(b.sx, b.sy, core * 3 + 3, 0, TAU); g.stroke(); }
            if (b.pinned) { g.strokeStyle = 'rgba(255,214,150,0.75)'; g.setLineDash([2, 3]); g.lineWidth = 0.8; g.beginPath(); g.arc(b.sx, b.sy, core * 3 + 6, 0, TAU); g.stroke(); g.setLineDash([]); }
          }
          if (b.note.id === sel || b === hov) { g.strokeStyle = 'rgba(255,255,255,0.85)'; g.lineWidth = 1; g.beginPath(); g.arc(b.sx, b.sy, Math.max(7, core * 4), 0, TAU); g.stroke(); }
        } else {
          g.globalAlpha = a;
          const pr = Math.max(1, r);
          // realism fades in as the planet grows on screen (no sudden switch at one distance)
          let k = smooth(2.5, 16, pr);
          if (k > 0.01) { g.globalAlpha = a * k; if (!this.drawPlanet(g, b, pr, k > 0.5 ? hov : null)) k = 0; }
          if (k < 1) {
            g.globalAlpha = a * (1 - k);
            // lit from the same side as the detailed planet: day side bright, night side dim
            const L = this.lightDir(b), day = 0.22 + 0.78 * smooth(-0.7, 0.7, L[2]), base = b.kind === 'planet' ? 225 : 200;
            const hi = Math.round(base * Math.max(day, 0.35)), lo = Math.round(base * 0.13);
            if (pr > 2.5) {
              const ox = clamp(L[0], -1, 1) * pr * 0.55, oy = clamp(L[1], -1, 1) * pr * 0.55;
              const grd = g.createRadialGradient(b.sx + ox, b.sy + oy, pr * 0.1, b.sx, b.sy, pr * 1.05);
              grd.addColorStop(0, `rgb(${hi},${hi},${hi + 4})`); grd.addColorStop(1, `rgb(${lo},${lo},${lo + 3})`);
              g.fillStyle = grd;
            } else { const m = Math.round(base * Math.max(day, 0.5)); g.fillStyle = `rgb(${m},${m},${m + 6})`; }
            g.beginPath(); g.arc(b.sx, b.sy, pr, 0, TAU); g.fill();
          }
          if (b === hov && k <= 0.5) { g.globalAlpha = a; g.strokeStyle = 'rgba(255,255,255,0.8)'; g.lineWidth = 1; g.beginPath(); g.arc(b.sx, b.sy, pr + 4, 0, TAU); g.stroke(); }
        }
      }
      g.globalAlpha = 1; g.globalCompositeOperation = 'source-over';
      // cinematic vignette: darker edges pull the eye to the core
      if (this.interactive) {
        const vg = g.createRadialGradient(this.w / 2, this.h / 2, Math.min(this.w, this.h) * 0.35, this.w / 2, this.h / 2, Math.hypot(this.w, this.h) * 0.62);
        vg.addColorStop(0, 'rgba(0,0,0,0)'); vg.addColorStop(1, 'rgba(0,0,0,0.55)'); g.fillStyle = vg; g.fillRect(0, 0, this.w, this.h);
      }

      // topic pill under the black hole
      g.textAlign = 'center'; g.textBaseline = 'alphabetic'; g.lineJoin = 'round';
      if (hole && (this.interactive || this.opts.showTopic) && this.root.topic) {
        const R = this.holeR * hole.ss, fs = clamp(R * 0.3, 9.5, 14);
        g.font = `500 ${fs}px ${FONT}`;
        const tw = g.measureText(this.root.topic).width, ph = fs + 8, pw = tw + fs * 1.6, px = hole.sx - pw / 2, py = hole.sy + R * 1.55;
        g.fillStyle = 'rgba(58,58,62,0.82)'; g.strokeStyle = 'rgba(255,255,255,0.14)'; g.lineWidth = 1;
        g.beginPath(); g.roundRect ? g.roundRect(px, py, pw, ph, ph / 2) : g.rect(px, py, pw, ph); g.fill(); g.stroke();
        g.fillStyle = 'rgba(236,236,240,0.95)'; g.fillText(this.root.topic, hole.sx, py + ph / 2 + fs * 0.36);
      }
      if (!this.interactive) return;

      // cluster labels: name + "N notes"
      if (near > 0.2 && !this.follow) {
        g.globalAlpha = clamp((near - 0.2) * 3, 0, 1);
        for (const cl of this.clusters) {
          const a = cl.phase + this.G;
          if (!this.proj(Math.cos(a) * cl.orbit, cl.y, Math.sin(a) * cl.orbit)) continue;
          const x = p.x, y = p.y - 6;
          g.font = `650 13px ${FONT}`; g.fillStyle = 'rgba(255,250,242,0.98)';
          g.lineWidth = 3; g.strokeStyle = 'rgba(0,0,0,0.7)'; g.strokeText(cl.name, x, y); g.fillText(cl.name, x, y);
          g.font = `400 10px ${FONT}`; g.fillStyle = 'rgba(214,206,196,0.85)';
          const sub = `${cl.count} note${cl.count === 1 ? "" : "s"}`;
          g.strokeText(sub, x, y + 13); g.fillText(sub, x, y + 13);
        }
        g.globalAlpha = 1;
      }

      // note labels only up close (plus hovered / selected)
      const cand = [];
      for (const b of order) {
        if (b.kind === 'hole' || (dimOf(b) < 1 && b !== hov && !(b.kind === 'star' && b.note.id === sel))) continue;
        const r = b.r * b.ss;
        const must = b === hov || (b.kind === 'star' && b.note.id === sel);
        if (must || (b.kind === 'star' && r > 6) || (b.kind === 'planet' && r > 4) || (b.kind === 'moon' && r > 3)) cand.push({ b, r, must });
      }
      cand.sort((a, b) => (b.must - a.must) || (b.r - a.r));
      g.lineWidth = 3; g.strokeStyle = 'rgba(0,0,0,0.75)';
      const placed = []; let shown = 0;
      const free = (x0, y0, x1, y1) => { for (const q of placed) if (x0 < q[2] && x1 > q[0] && y0 < q[3] && y1 > q[1]) return false; return true; };
      for (const { b, r, must } of cand) {
        if (shown >= MAX_LABELS) break;
        let text, y;
        if (b.kind === 'star') {
          g.font = `${b.note.id === sel ? 600 : 500} ${clamp(9 + r * 0.12, 10, 14)}px ${FONT}`;
          g.fillStyle = 'rgba(240,240,244,0.92)';
          text = b.note.title; y = b.sy + clamp(r * 0.16, 0.55, 3.2) * 4 + 12;
        } else {
          g.font = `${b.kind === 'planet' ? 10 : 9}px ${FONT}`;
          g.fillStyle = b.kind === 'planet' ? 'rgba(210,210,216,0.85)' : 'rgba(180,180,188,0.75)';
          text = b.name; y = b.sy - r - 6;
        }
        const hw = g.measureText(text).width / 2 + 3, box = [b.sx - hw, y - 12, b.sx + hw, y + 4];
        if (!must && !free(...box)) continue;
        placed.push(box); shown++;
        g.strokeText(text, b.sx, y); g.fillText(text, b.sx, y);
      }
    }

    // A black hole with real gravitational lensing (modelled on NASA's SVS accretion-disc visualisation).
    // Everything already drawn behind it, plus the far half of its accretion disc, is re-projected
    // through the point-mass lens equation  β = θ − θE²/θ : space bends around the shadow, the far
    // side of the disc arches over the top and reappears as a thin image underneath. The near half
    // of the disc then crosses in front of the shadow. The disc lies flat in the galaxy's plane.
    // High-resolution accretion-disc texture, generated once: turbulent clumps sheared into a spiral,
    // thin filaments, and a temperature gradient (white-hot inner edge → orange → deep red).
    // Split into three soft-edged rings so each can turn at its own Keplerian speed (inner fastest).
    discTex() {
      if (this._disc) return this._disc;
      if (Galaxy._discShared) return (this._disc = Galaxy._discShared); // one copy for every view
      const S = 900, ext = 4.25, Nz = makeNoise(4242), Nf = makeNoise(777);
      const rings = [0, 1, 2].map(() => { const c = document.createElement('canvas'); c.width = c.height = S; const g = c.getContext('2d'); return { c, g, img: g.createImageData(S, S) }; });
      const col = (t) => t < 0.35 ? [255, 246 - t / 0.35 * 50, 228 - t / 0.35 * 110] : t < 0.7 ? [255, 196 - (t - 0.35) / 0.35 * 70, 118 - (t - 0.35) / 0.35 * 63] : [255 - (t - 0.7) / 0.3 * 70, 126 - (t - 0.7) / 0.3 * 56, 55 - (t - 0.7) / 0.3 * 30];
      for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
        const dx = (x + 0.5) / S * 2 * ext - ext, dy = (y + 0.5) / S * 2 * ext - ext, r = Math.hypot(dx, dy);
        if (r < 1.0 || r > 4.25) continue;
        const a = Math.atan2(dy, dx) / TAU + 0.5, lr = Math.log(r);
        const u = a + 0.32 * lr; // spiral shear
        const turb = Nz(u * 24, lr * 14, 24, 4);
        const fil = smooth(0.42, 0.78, Nf(u * 60, lr * 110, 60, 3));
        const prof = smooth(1.0, 1.08, r) * (1 - smooth(3.0, 4.2, r)) * Math.pow(1.2 / r, 0.9);
        const I = clamp(prof * (0.45 + 0.9 * turb) * (0.62 + 0.6 * fil) * 1.25, 0, 1);
        if (I < 0.004) continue;
        const c = col(clamp((r - 1.1) / 3.4, 0, 1));
        const w0 = 1 - smooth(1.7, 2.1, r), w2 = smooth(2.7, 3.1, r), w = [w0, 1 - w0 - w2, w2], o = (y * S + x) * 4;
        for (let k = 0; k < 3; k++) if (w[k] > 0.001) { const D = rings[k].img.data; D[o] = c[0]; D[o + 1] = c[1]; D[o + 2] = c[2]; D[o + 3] = I * w[k] * 255; }
      }
      rings.forEach((R) => R.g.putImageData(R.img, 0, 0));
      this._disc = Galaxy._discShared = { ext, rings: rings.map((R, k) => ({ c: R.c, w: 1.1 / Math.pow([1.45, 2.4, 3.5][k], 1.5) })) };
      return this._disc;
    }
    // Renders the disc (in disc coordinates) into two offscreen layers that add up to the whole disc:
    //   L – the part directly behind the hole, which gets bent over/under the shadow by the lens
    //   F – everything else, drawn flat (the sides sit level with the hole, so they barely bend)
    // The split is a smooth angular weight, so the warped arch meets the flat sides without a seam.
    buildDisc(Sd, phi, edge) {
      const D = this.discTex(), ext = D.ext, sc = Sd / (2 * ext), back = phi + Math.PI;
      if (!this._dl || this._dl.S !== Sd) {
        const mk = () => { const c = document.createElement('canvas'); c.width = c.height = Sd; return { c, g: c.getContext('2d') }; };
        this._dl = { S: Sd, L: mk(), F: mk() };
      }
      const W = (th) => edge * smooth(0.05, 0.75, Math.cos(th - back));
      for (const [lay, lensed] of [[this._dl.L, true], [this._dl.F, false]]) {
        const g = lay.g;
        g.setTransform(1, 0, 0, 1, 0, 0); g.globalCompositeOperation = 'source-over'; g.globalAlpha = 1; g.clearRect(0, 0, Sd, Sd);
        if (lensed && edge < 0.01) continue;
        g.setTransform(sc, 0, 0, sc, Sd / 2, Sd / 2);
        const dg = g.createRadialGradient(0, 0, 1.0, 0, 0, 3.6); // smooth hot glow under the texture
        dg.addColorStop(0, 'rgba(255,240,215,0)'); dg.addColorStop(0.03, 'rgba(255,236,200,0.5)'); dg.addColorStop(0.15, 'rgba(255,190,110,0.2)');
        dg.addColorStop(0.5, 'rgba(230,120,50,0.05)'); dg.addColorStop(1, 'rgba(180,70,25,0)');
        g.fillStyle = dg; g.fillRect(-3.7, -3.7, 7.4, 7.4);
        g.globalCompositeOperation = 'lighter';
        for (const R of D.rings) { g.save(); g.rotate(this.t * R.w); g.drawImage(R.c, -ext, -ext, ext * 2, ext * 2); g.restore(); }
        // angular weight mask
        g.setTransform(1, 0, 0, 1, 0, 0); g.globalCompositeOperation = 'destination-in';
        const cg = g.createConicGradient(0, Sd / 2, Sd / 2);
        for (let i = 0; i <= 48; i++) { const w = W((i / 48) * TAU); cg.addColorStop(i / 48, `rgba(0,0,0,${lensed ? w : 1 - w})`); }
        g.fillStyle = cg; g.fillRect(0, 0, Sd, Sd);
        g.globalCompositeOperation = 'source-over';
      }
      return this._dl;
    }
    // draws a prepared layer in disc coordinates; half: 'near', 'far' or null for all of it
    drawDiscLayer(g, layer, half, phi) {
      const ext = this.discTex().ext;
      g.save();
      if (half) { const a0 = half === 'near' ? phi - Math.PI / 2 : phi + Math.PI / 2; g.beginPath(); g.moveTo(0, 0); g.arc(0, 0, ext + 0.1, a0, a0 + Math.PI); g.closePath(); g.clip(); }
      g.drawImage(layer.c, -ext, -ext, ext * 2, ext * 2);
      g.restore();
    }

    // Lens map for an N×N patch: for each output pixel, where in the unlensed picture its light comes
    // from (point-mass lens equation β = θ − θE²/θ), plus shadow coverage and photon-ring brightening.
    // Depends only on N, so it is built once and each frame is a plain gather.
    lensMap(N) {
      if (this._lmap && this._lmap.N === N) return this._lmap;
      const c = N / 2, rl = N / 2, Rs = rl / 6, Es2 = (Rs * 0.84) ** 2, f0 = rl * 0.45;
      const idx = new Int32Array(N * N), ax = new Float32Array(N * N), ay = new Float32Array(N * N), mul = new Float32Array(N * N), al = new Uint8Array(N * N);
      for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
        const p = j * N + i, dx = i + 0.5 - c, dy = j + 0.5 - c, r = Math.hypot(dx, dy);
        if (r >= rl) { idx[p] = -1; continue; }
        const w = r < f0 ? 1 : 1 - smooth(f0, rl, r), sc = r > 0 ? (r - (Es2 / r) * w) / r : 0;
        let sx = c + dx * sc - 0.5, sy = c + dy * sc - 0.5;
        sx = clamp(sx, 0, N - 1.001); sy = clamp(sy, 0, N - 1.001);
        const x0 = sx | 0, y0 = sy | 0; idx[p] = (y0 * N + x0) * 4; ax[p] = sx - x0; ay[p] = sy - y0;
        const cover = clamp(r - Rs + 0.5, 0, 1); // antialiased shadow edge
        mul[p] = cover * (1 + 0.5 * Math.exp(-(((r - Rs) / (Rs * 0.06 + 0.8)) ** 2)));
        al[p] = r > rl * 0.92 ? 255 * (rl - r) / (rl * 0.08) : 255;
      }
      this._lmap = { N, idx, ax, ay, mul, al };
      return this._lmap;
    }

    // GPU lens: same lens equation as lensMap, run as a fragment shader. Returns null if WebGL is unavailable.
    glLens() {
      if (this._gll !== undefined) return this._gll;
      this._gll = null;
      try {
        const c = document.createElement('canvas'), gl = c.getContext('webgl', { premultipliedAlpha: true, preserveDrawingBuffer: true, antialias: false });
        if (!gl) return null;
        const sh = (t, src) => { const o = gl.createShader(t); gl.shaderSource(o, src); gl.compileShader(o); if (!gl.getShaderParameter(o, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(o)); return o; };
        const p = gl.createProgram();
        gl.attachShader(p, sh(gl.VERTEX_SHADER, 'attribute vec2 a; varying vec2 v; void main(){ v = vec2(a.x, -a.y); gl_Position = vec4(a, 0.0, 1.0); }'));
        gl.attachShader(p, sh(gl.FRAGMENT_SHADER, `precision highp float; varying vec2 v;
          uniform sampler2D src, r0, r1, r2;
          uniform float rs, es2, f0, px, gr, Rl, foc, k2, tm, ext, pxb;
          uniform vec3 cam, rgt, upv, fwd, wr; uniform vec2 off;
          vec4 ring(sampler2D s, vec2 p, float a) { float c = cos(a), sn = sin(a); vec2 q = vec2(c * p.x + sn * p.y, -sn * p.x + c * p.y); return texture2D(s, (q + ext) / (2.0 * ext)); }
          vec3 glow(float pr) { // the smooth hot glow under the disc texture (emissive)
            float s = (pr - 1.0) / 2.6;
            vec4 a = vec4(1.0, 0.925, 0.784, 0.5), b = vec4(1.0, 0.745, 0.431, 0.2), c = vec4(0.9, 0.47, 0.196, 0.05);
            vec4 k = s < 0.03 ? a * smoothstep(0.0, 0.03, s) : s < 0.15 ? mix(a, b, (s - 0.03) / 0.12) : s < 0.5 ? mix(b, c, (s - 0.15) / 0.35) : c * (1.0 - smoothstep(0.5, 1.0, s));
            return k.rgb * k.a;
          }
          void main(){
            float r = length(v);
            if (r >= 1.0) { gl_FragColor = vec4(0.0); return; }
            float al = r > 0.92 ? (1.0 - r) / 0.08 : 1.0;
            // background: weak-field lens of the scene behind (fades to nothing at the patch edge)
            float w = r < f0 ? 1.0 : 1.0 - smoothstep(f0, 1.0, r);
            float sc = (r - es2 / max(r, 1e-4) * w) / max(r, 1e-4);
            vec3 bg = texture2D(src, clamp(v * sc * 0.5 + 0.5, 0.0, 1.0)).rgb;
            if (gr < 0.5) {
              float cover = clamp((r - rs) / px + 0.5, 0.0, 1.0), d = (r - rs) / (rs * 0.06 + 0.8 * px);
              gl_FragColor = vec4(bg * cover * (1.0 + 0.5 * exp(-d * d)) * al, al); return;
            }
            // accretion disc + shadow: trace the light ray through Schwarzschild space (units of the
            // Schwarzschild radius). Photon orbit: x'' = -1.5 h^2 x / |x|^5. Every time the ray crosses
            // the disc plane it picks up the disc's light, so the far side shows up bent over and under.
            vec2 sp = off + v * Rl;
            vec3 d = normalize(fwd + rgt * (sp.x / foc) - upv * (sp.y / foc));
            vec3 x = cam, acc = vec3(0.0); bool go = true; int hits = 0; float tr = 1.0; // tr: light let through by dust so far
            // impact parameter: the shadow edge is b = 3√3/2; antialiased over one pixel
            float b = length(cross(cam, d)), shade = clamp((b - 2.598) / pxb + 0.5, 0.0, 1.0);
            float R0 = 32.0, cd = dot(x, d), c2 = dot(x, x) - R0 * R0;
            if (b > 15.0) go = false; // passes outside the disc and its dust: nothing to trace
            if (go && c2 > 0.0) { float q = cd * cd - c2; if (q < 0.0 || cd > 0.0) go = false; else x += d * (-cd - sqrt(q)); }
            if (go) {
              vec3 vel = d; float h2 = b * b;
              for (int i = 0; i < 200; i++) {
                float rr = length(x);
                if (rr < 1.0 || hits >= 3) break;
                if (rr > R0 + 0.5 && dot(x, vel) > 0.0) break;
                float dt = clamp(0.06 * rr, 0.015, 1.2);
                vec3 vh = vel - 0.5 * dt * 1.5 * h2 * x / pow(rr, 5.0);
                vec3 xn = x + dt * vh; float rn = length(xn);
                vel = vh - 0.5 * dt * 1.5 * h2 * xn / pow(rn, 5.0);
                if (x.y * xn.y < 0.0) {
                  vec3 hp = mix(x, xn, x.y / (x.y - xn.y)); vec2 p = hp.xz * k2; float pr = length(p);
                  if (pr > 1.0 && pr < ext) {
                    vec4 a0 = ring(r0, p, tm * wr.x), a1 = ring(r1, p, tm * wr.y), a2 = ring(r2, p, tm * wr.z);
                    // higher-order images (rays that looped round) are dimmer and thinner
                    acc += tr * (a0.rgb * a0.a + a1.rgb * a1.a + a2.rgb * a2.a + glow(pr)) * (hits == 0 ? 1.0 : hits == 1 ? 0.85 : 0.5);
                    hits++;
                  }
                }
                // a thin layer of dust around the disc, so it never vanishes edge-on: glows warm (lit by
                // the disc) and dims what lies behind it, like the dust lane of an edge-on galaxy
                float dr = length(xn.xz) * k2;
                if (abs(xn.y) < 1.2 && dr > 1.0 && dr < ext + 1.3) {
                  float H = 0.12 + 0.06 * dr / k2 * 0.1, rho = exp(-(xn.y * xn.y) / (H * H)) * smoothstep(1.0, 1.35, dr) * (1.0 - smoothstep(ext * 0.75, ext + 1.3, dr));
                  if (rho > 0.01) {
                    vec4 cl = ring(r1, xn.xz * k2, tm * wr.y * 0.6);
                    float clump = 0.55 + 0.9 * cl.a, em = rho * dt * clump * 0.16 * pow(1.3 / dr, 1.3);
                    acc += tr * em * vec3(1.0, 0.66, 0.38);
                    tr *= exp(-rho * dt * clump * 0.22);
                  }
                }
                x = xn;
              }
            }
            // light just outside the shadow comes from far away behind the hole (sky): keep it dark, not magnified dust
            vec3 col = bg * tr * shade * smoothstep(2.598, 4.2, b) + acc;
            gl_FragColor = vec4(min(col, 1.0) * al, al);
          }`));
        gl.linkProgram(p); if (!gl.getProgramParameter(p, gl.LINK_STATUS)) return null;
        gl.useProgram(p);
        const b = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, b);
        gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
        const loc = gl.getAttribLocation(p, 'a'); gl.enableVertexAttribArray(loc); gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);
        const tex = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, tex);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
        const u = (n) => gl.getUniformLocation(p, n);
        const U = {}; for (const n of ['rs', 'es2', 'f0', 'px', 'pxb', 'gr', 'Rl', 'foc', 'k2', 'tm', 'ext', 'cam', 'rgt', 'upv', 'fwd', 'wr', 'off']) U[n] = u(n);
        gl.uniform1i(u('src'), 0); gl.uniform1i(u('r0'), 1); gl.uniform1i(u('r1'), 2); gl.uniform1i(u('r2'), 3);
        this._gll = { c, gl, U, tex, ringTex: null };
      } catch (e) { console.warn('lens: WebGL unavailable, using CPU', e); this._gll = null; }
      return this._gll;
    }

    drawHole(g, h, time) {
      const R = this.holeR * h.ss;
      if (R < 0.6) return;
      const x = h.sx, y = h.sy, d = this.holeR, dpr = this.dpr;
      if (!this.proj(d, 0, 0)) return; const ux = this._p.x - x, uy = this._p.y - y; // screen px per holeR along world x
      if (!this.proj(0, 0, d)) return; const vx = this._p.x - x, vy = this._p.y - y; // … along world z
      const B = this.B, phi = Math.atan2(B.pz, B.px); // direction to the camera, in the disc plane
      // how edge-on we see the disc: the lensed far half only shows near edge-on; from above it lies flat
      const elev = Math.abs(B.py) / Math.hypot(B.px, B.py, B.pz), edge = 1 - smooth(0.3, 0.75, elev);

      // ray-traced on the GPU when possible; the camera must be outside the hole's neighbourhood
      const GLx = R >= 2.5 ? this.glLens() : null, camD = Math.hypot(B.px, B.py, B.pz), rt = !!GLx && camD > this.holeR * 3;
      const Sd = clamp(Math.ceil(8.5 * Math.hypot(ux, uy) * Math.min(dpr, 2)) >> 5 << 5, 64, 1024), DL = rt ? null : this.buildDisc(Sd, phi, R >= 2.5 ? edge : 0);
      if (R >= 2.5) {
        // 1 · lens everything behind (scene + far half of the disc), at full screen resolution
        const GL = GLx, Rl = R * 6, N = GL ? clamp(Math.round(Rl * 2 * Math.min(dpr, 2) * (this.lq || 1)) >> 4 << 4, 64, 1600) : clamp(Math.round(Rl * 2 * Math.min(dpr, 1.5) * 0.8) & ~1, 64, 520), k = N / (2 * Rl);
        if (!this._lens || this._lens.N !== N) {
          const mk = () => { const c = document.createElement('canvas'); c.width = c.height = N; return c; };
          const src = mk(), dst = mk(), dg = dst.getContext('2d');
          this._lens = { N, src, dst, sg: src.getContext('2d', { willReadFrequently: !GL }), dg, out: GL ? null : dg.createImageData(N, N) };
        }
        const Lz = this._lens, sg = Lz.sg;
        sg.setTransform(1, 0, 0, 1, 0, 0); sg.globalCompositeOperation = 'source-over'; sg.globalAlpha = 1;
        sg.fillStyle = '#000'; sg.fillRect(0, 0, N, N);
        sg.drawImage(this.c, (x - Rl) * dpr, (y - Rl) * dpr, Rl * 2 * dpr, Rl * 2 * dpr, 0, 0, N, N);
        if (!rt && edge > 0.01) {
          sg.setTransform(ux * k, uy * k, vx * k, vy * k, N / 2, N / 2);
          sg.globalCompositeOperation = 'lighter';
          this.drawDiscLayer(sg, DL.L, null, phi);
          sg.setTransform(1, 0, 0, 1, 0, 0);
        }
        let out;
        if (GL) {
          const gl = GL.gl;
          if (GL.c.width !== N) { GL.c.width = GL.c.height = N; }
          gl.viewport(0, 0, N, N);
          gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
          gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, GL.tex);
          gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, Lz.src);
          const U = GL.U; gl.uniform1f(U.rs, 1 / 6); gl.uniform1f(U.es2, (0.84 / 6) ** 2); gl.uniform1f(U.f0, 0.45); gl.uniform1f(U.px, 2 / N);
          gl.uniform1f(U.gr, rt ? 1 : 0);
          if (rt) {
            const D = this.discTex();
            if (!GL.ringTex) { // upload the disc texture once
              GL.ringTex = D.rings.map((ring, i) => {
                const t = gl.createTexture(); gl.activeTexture(gl.TEXTURE1 + i); gl.bindTexture(gl.TEXTURE_2D, t);
                gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
                gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
                gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, ring.c);
                return t;
              });
              gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, GL.tex);
            }
            const rsW = this.holeR / 2.598; // shadow radius = 3√3/2 Schwarzschild radii
            gl.uniform3f(U.cam, B.px / rsW, B.py / rsW, B.pz / rsW);
            gl.uniform3f(U.rgt, B.rx, 0, B.rz); gl.uniform3f(U.upv, B.ux, B.uy, B.uz); gl.uniform3f(U.fwd, B.fx, B.fy, B.fz);
            gl.uniform2f(U.off, x - this.w / 2, y - this.h / 2); gl.uniform1f(U.Rl, Rl); gl.uniform1f(U.foc, this.f);
            gl.uniform1f(U.k2, 1 / 2.598); gl.uniform1f(U.pxb, (2.598 / R) * (Rl * 2 / N) * 1.2); gl.uniform1f(U.tm, this.t); gl.uniform1f(U.ext, D.ext);
            gl.uniform3f(U.wr, D.rings[0].w, D.rings[1].w, D.rings[2].w);
          }
          gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT); gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
          out = GL.c;
        } else {
        const M = this.lensMap(N), S = sg.getImageData(0, 0, N, N).data, O = Lz.out.data, { idx, ax, ay, mul, al } = M, row = N * 4;
        for (let p = 0, o = 0; p < idx.length; p++, o += 4) {
          const k0 = idx[p];
          if (k0 < 0) { O[o + 3] = 0; continue; }
          const fx = ax[p], fy = ay[p], m = mul[p], k1 = k0 + row;
          const w00 = (1 - fx) * (1 - fy) * m, w10 = fx * (1 - fy) * m, w01 = (1 - fx) * fy * m, w11 = fx * fy * m;
          O[o] = S[k0] * w00 + S[k0 + 4] * w10 + S[k1] * w01 + S[k1 + 4] * w11;
          O[o + 1] = S[k0 + 1] * w00 + S[k0 + 5] * w10 + S[k1 + 1] * w01 + S[k1 + 5] * w11;
          O[o + 2] = S[k0 + 2] * w00 + S[k0 + 6] * w10 + S[k1 + 2] * w01 + S[k1 + 6] * w11;
          O[o + 3] = al[p];
        }
        Lz.dg.putImageData(Lz.out, 0, 0); out = Lz.dst;
        }
        g.save(); g.globalCompositeOperation = 'source-over'; g.globalAlpha = 1; g.imageSmoothingQuality = 'high';
        g.drawImage(out, x - Rl, y - Rl, Rl * 2, Rl * 2);
        g.restore();
      }
      // flat part of the far half, then the shadow over it (the ray tracer already did all of this)
      if (!rt) {
      g.save(); g.setTransform(ux * dpr, uy * dpr, vx * dpr, vy * dpr, x * dpr, y * dpr); g.globalCompositeOperation = 'lighter';
      this.drawDiscLayer(g, DL.F, 'far', phi); g.restore();
      g.fillStyle = '#000'; g.beginPath(); g.arc(x, y, R, 0, TAU); g.fill();
      }

      g.save();
      g.globalCompositeOperation = 'lighter';
      // 2 · photon ring: thin and sharp, with a faint glow (2D fallback only; the ray tracer makes its own)
      if (!rt) {
      g.strokeStyle = 'rgba(255,220,170,0.25)'; g.lineWidth = Math.max(1.5, R * 0.06);
      g.beginPath(); g.arc(x, y, R * 1.015, 0, TAU); g.stroke();
      g.strokeStyle = 'rgba(255,236,205,0.9)'; g.lineWidth = Math.max(0.6, R * 0.012);
      g.beginPath(); g.arc(x, y, R * 1.012, 0, TAU); g.stroke();
      }
      // 3 · near half of the disc, in front of the shadow
      if (!rt) {
        g.setTransform(ux * dpr, uy * dpr, vx * dpr, vy * dpr, x * dpr, y * dpr);
        this.drawDiscLayer(g, DL.F, 'near', phi);
        g.setTransform(dpr, 0, 0, dpr, 0, 0);
      }
      // 4 · soft warm halo
      const gk = clamp(70 / R, 0.3, 1), gr = g.createRadialGradient(x, y, R * 1.15, x, y, R * 8);
      gr.addColorStop(0, `rgba(255,178,104,${0.3 * gk})`); gr.addColorStop(0.3, `rgba(255,150,80,${0.09 * gk})`); gr.addColorStop(1, 'rgba(255,140,70,0)');
      g.fillStyle = gr; g.beginPath(); g.arc(x, y, R * 8, 0, TAU); g.arc(x, y, R * 1.05, 0, TAU, true); g.fill();
      g.restore();
    }

    // ---------- planets up close ----------
    // Each planet/moon gets a procedural surface (gas giant, rocky, icy, desert; moons are cratered rock),
    // rendered onto a lit, rotating sphere when it is big on screen. Light comes from the black hole.
    surface(b) {
      const key = b.kind === 'moon' ? b.parent.parent.note.id + '|' + b.parent.name + '|' + b.name : b.parent.note.id + '|' + b.name;
      this.surfaces = this.surfaces || new Map();
      if (this.surfaces.has(key)) return this.surfaces.get(key);
      if (this._surfThisFrame >= 2) return null; // at most two new surfaces a frame; others wait their turn
      this._surfThisFrame = (this._surfThisFrame || 0) + 1;
      const hs = hash(key), R = rand(hs), N = makeNoise(hs & 0xffff), W = 384, H = 192;
      const type = b.kind === 'moon' ? 'moon' : ['gas', 'gas', 'gas', 'rock', 'rock', 'ice', 'ice', 'desert'][hs % 8];
      const cv = document.createElement('canvas'); cv.width = W; cv.height = H;
      const g = cv.getContext('2d'), img = g.createImageData(W, H), px = img.data;
      const pal = {
        gas: [[[214, 196, 168], [168, 138, 108], [232, 222, 204], [140, 112, 92]], [[190, 200, 214], [120, 136, 160], [222, 228, 236], [96, 108, 130]], [[206, 190, 160], [150, 120, 96], [236, 226, 206], [120, 96, 80]]][hs % 3],
        rock: [[150, 140, 128], [96, 88, 80], [184, 176, 164]], ice: [[214, 226, 236], [160, 182, 204], [244, 248, 252]],
        desert: [[188, 150, 112], [140, 102, 74], [214, 184, 150]], moon: [[162, 160, 158], [104, 102, 100], [196, 194, 190]],
      }[type];
      const ph = R() * TAU, bands = 3 + Math.floor(R() * 4);
      for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) {
        const u = (i / W) * 8, v = (j / H) * 4, lat = j / H;
        let c;
        if (type === 'gas') {
          const warp = (N(u * 0.75, v * 3, 6, 4) - 0.5) * 0.9;
          const yb = lat + warp * 0.06;
          const t = smooth(0.25, 0.75, 0.5 + 0.5 * Math.sin(yb * bands * TAU + ph));
          const fine = 0.5 + 0.5 * Math.sin(yb * bands * 3.1 * TAU + ph * 2);
          const streak = N(u * 2.5, yb * 40, 20, 3); // stretched along the bands
          c = mix(pal[0], pal[1], t);
          c = mix(c, pal[2], smooth(0.55, 0.95, fine) * 0.35);
          c = mix(c, pal[3], smooth(0.5, 0.85, streak) * 0.3);
        } else if (type === 'ice') {
          const e = N(u, v, 8, 5); c = mix(pal[1], pal[2], smooth(0.3, 0.75, e));
        } else {
          const e = N(u, v, 8, 6), m = N(u * 0.5 + 3, v * 0.5, 4, 4);
          c = mix(pal[1], pal[2], smooth(0.25, 0.8, e));
          if (m < 0.42) c = mix(c, pal[1], 0.55); // darker plains / maria
          if (type === 'desert') { const dn = 0.5 + 0.5 * Math.sin(u * 9 + N(u * 2, v * 2, 16, 3) * 6); c = mix(c, pal[2], dn * 0.18); }
        }
        if (type !== 'gas' && type !== 'moon' && (lat < 0.08 || lat > 0.92)) c = mix(c, [236, 240, 244], smooth(0.08, 0.02, Math.min(lat, 1 - lat)) * 0.9); // polar caps
        const k = (j * W + i) * 4; px[k] = c[0]; px[k + 1] = c[1]; px[k + 2] = c[2]; px[k + 3] = 255;
      }
      g.putImageData(img, 0, 0);
      if (type === 'rock' || type === 'moon' || type === 'desert') { // craters: dark floor, bright rim
        const n = type === 'moon' ? 70 : 26;
        for (let q = 0; q < n; q++) {
          const cx = R() * W, cy = 14 + R() * (H - 28), r = 2 + Math.pow(R(), 3) * 16;
          for (const ox of [0, -W, W]) {
            const cg = g.createRadialGradient(cx + ox - r * 0.2, cy - r * 0.2, 0, cx + ox, cy, r * 1.25);
            cg.addColorStop(0, 'rgba(40,38,36,0.38)'); cg.addColorStop(0.62, 'rgba(60,58,56,0.2)'); cg.addColorStop(0.8, 'rgba(230,228,222,0.22)'); cg.addColorStop(1, 'rgba(230,228,222,0)');
            g.fillStyle = cg; g.beginPath(); g.ellipse(cx + ox, cy, r * 1.25, r * 1.25, 0, 0, TAU); g.fill();
          }
        }
      }
      if (type === 'ice') { // cracks
        for (let q = 0; q < 26; q++) {
          let cx = R() * W, cy = 12 + R() * (H - 24), ang = (R() - 0.5) * 1.2, len = 40 + R() * 120;
          g.strokeStyle = `rgba(${R() < 0.6 ? '150,110,90' : '100,120,145'},${0.25 + R() * 0.3})`; g.lineWidth = 0.6 + R() * 0.9;
          g.beginPath(); g.moveTo(cx, cy);
          for (let k = 0; k < len; k += 4) { ang += gauss(R) * 0.05; cx += Math.cos(ang) * 4; cy += Math.sin(ang) * 4; g.lineTo(cx, cy); }
          g.stroke();
        }
      }
      if (type === 'gas' && R() < 0.6) { // a storm
        const cx = R() * W, cy = H * (0.3 + R() * 0.4), rx = 14 + R() * 20;
        const sg = g.createRadialGradient(cx, cy, 0, cx, cy, rx);
        sg.addColorStop(0, 'rgba(250,240,228,0.85)'); sg.addColorStop(0.5, 'rgba(190,150,120,0.55)'); sg.addColorStop(1, 'rgba(190,150,120,0)');
        g.fillStyle = sg; g.beginPath(); g.ellipse(cx, cy, rx, rx * 0.55, 0, 0, TAU); g.fill();
      }
      const S = { tex: g.getImageData(0, 0, W, H).data, W, H, type,
        atmo: type === 'gas' ? '220,214,200' : type === 'ice' ? '190,214,240' : type === 'desert' ? '230,200,170' : null,
        ring: type === 'gas' ? R() < 0.55 : type === 'ice' ? R() < 0.25 : false,
        spin: (type === 'gas' ? 0.16 : 0.07) * (0.6 + R() * 0.8), tilt: gauss(R) * 0.35, ringTilt: 0.25 + R() * 0.5, ringRot: gauss(R) * 0.4,
        ringCol: type === 'ice' ? '200,215,230' : '226,214,190', cache: null };
      this.surfaces.set(key, S);
      if (this.surfaces.size > 160) this.surfaces.delete(this.surfaces.keys().next().value);
      return S;
    }

    // Ray-cast the textured sphere into a small canvas (cached; redrawn only as it turns).
    sphere(b, S, size, L) {
      const spin = this.t * S.spin, c = S.cache;
      if (c && c.size === size && Math.abs(c.spin - spin) < 0.6 / size && Math.abs(c.lx - L[0]) + Math.abs(c.ly - L[1]) + Math.abs(c.lz - L[2]) < 0.04) return c.cv;
      if (this._spheresThisFrame > 3) return c ? c.cv : null; // spread the work over frames
      this._spheresThisFrame = (this._spheresThisFrame || 0) + 1;
      const cv = c && c.size === size ? c.cv : document.createElement('canvas'); cv.width = cv.height = size;
      const g = cv.getContext('2d'), img = g.createImageData(size, size), px = img.data, T = S.tex, W = S.W, H = S.H;
      const ct = Math.cos(S.tilt), st = Math.sin(S.tilt), gas = S.type === 'gas';
      for (let j = 0; j < size; j++) {
        const ny = ((j + 0.5) / size) * 2 - 1;
        for (let i = 0; i < size; i++) {
          const nx = ((i + 0.5) / size) * 2 - 1, r2 = nx * nx + ny * ny;
          if (r2 >= 1) continue;
          const nz = Math.sqrt(1 - r2);
          // axial tilt: rotate the normal about the view axis
          const tx = nx * ct - ny * st, ty = nx * st + ny * ct;
          const lat = Math.asin(clamp(-ty, -1, 1)), lon = Math.atan2(tx, nz) + spin;
          const fu = ((((lon / TAU) % 1) + 1) % 1) * W - 0.5, fv = clamp((0.5 - lat / Math.PI) * H - 0.5, 0, H - 1.001);
          const u0 = ((fu | 0) + W) % W, u1 = (u0 + 1) % W, v0 = fv | 0, v1 = Math.min(H - 1, v0 + 1), au = fu - Math.floor(fu), av = fv - v0;
          const k00 = (v0 * W + u0) * 4, k10 = (v0 * W + u1) * 4, k01 = (v1 * W + u0) * 4, k11 = (v1 * W + u1) * 4;
          const w00 = (1 - au) * (1 - av), w10 = au * (1 - av), w01 = (1 - au) * av, w11 = au * av;
          const dif = nx * L[0] + ny * L[1] + nz * L[2];
          let lit = 0.13 + 0.87 * smooth(-0.12, 0.45, dif); // faint ambient light keeps the night side readable
          if (gas) lit *= 0.7 + 0.3 * nz; // limb darkening
          const o = (j * size + i) * 4, edge = clamp((1 - Math.sqrt(r2)) * size * 0.5, 0, 1);
          for (let ch = 0; ch < 3; ch++) px[o + ch] = (T[k00 + ch] * w00 + T[k10 + ch] * w10 + T[k01 + ch] * w01 + T[k11 + ch] * w11) * lit;
          px[o + 3] = 255 * edge;
        }
      }
      g.putImageData(img, 0, 0);
      S.cache = { cv, size, spin, lx: L[0], ly: L[1], lz: L[2] };
      return cv;
    }

    // planet rings: a flat annulus in the planet's equatorial plane, split into the half behind and in front
    planetRing(g, b, S, near) {
      const d = b.r, ct = Math.cos(S.ringTilt), st = Math.sin(S.ringTilt), cr = Math.cos(S.ringRot), sr = Math.sin(S.ringRot);
      const e1 = [cr * d, 0, sr * d], e2 = [-sr * ct * d, st * d, cr * ct * d];
      if (!this.proj(b.x + e1[0], b.y + e1[1], b.z + e1[2])) return; const ux = this._p.x - b.sx, uy = this._p.y - b.sy;
      if (!this.proj(b.x + e2[0], b.y + e2[1], b.z + e2[2])) return; const vx = this._p.x - b.sx, vy = this._p.y - b.sy;
      const B = this.B, cx = B.px - b.x, cy = B.py - b.y, cz = B.pz - b.z; // camera, in ring coordinates
      const phi = Math.atan2(cx * e2[0] + cy * e2[1] + cz * e2[2], cx * e1[0] + cy * e1[1] + cz * e1[2]);
      const a0 = near ? phi - Math.PI / 2 : phi + Math.PI / 2, a1 = a0 + Math.PI, dpr = this.dpr;
      g.setTransform(ux * dpr, uy * dpr, vx * dpr, vy * dpr, b.sx * dpr, b.sy * dpr);
      const rg = g.createRadialGradient(0, 0, 1.35, 0, 0, 2.4);
      const c = S.ringCol;
      rg.addColorStop(0, `rgba(${c},0)`); rg.addColorStop(0.08, `rgba(${c},0.55)`); rg.addColorStop(0.3, `rgba(${c},0.3)`); rg.addColorStop(0.36, `rgba(${c},0.06)`);
      rg.addColorStop(0.42, `rgba(${c},0.6)`); rg.addColorStop(0.75, `rgba(${c},0.35)`); rg.addColorStop(0.9, `rgba(${c},0.12)`); rg.addColorStop(1, `rgba(${c},0)`);
      g.fillStyle = rg; g.beginPath(); g.arc(0, 0, 2.4, a0, a1); g.arc(0, 0, 1.35, a1, a0, true); g.closePath(); g.fill();
      g.setTransform(dpr, 0, 0, dpr, 0, 0);
    }

    // light from the black hole at the origin, in camera space (x right, y down, z toward the viewer)
    lightDir(b) {
      const B = this.B; let lx = -b.x, ly = -b.y, lz = -b.z; const ll = Math.hypot(lx, ly, lz) || 1; lx /= ll; ly /= ll; lz /= ll;
      return [lx * B.rx + lz * B.rz, -(lx * B.ux + ly * B.uy + lz * B.uz), -(lx * B.fx + ly * B.fy + lz * B.fz)];
    }
    // Dust spiralling in and condensing. Stars: a wide swirl that collapses, then ignites with a flash
    // and a ring of light. Planets and moons: a small knot of dust gathering on their orbit.
    drawForming(g, b, r, a, time) {
      const f = b.fm, star = b.kind === 'star';
      const col = star ? b.col : '210,214,224';
      const N = star ? 48 : 16, gather = star ? clamp(f / IGNITE, 0, 1) : clamp(f / 0.7, 0, 1);
      const R0 = star ? Math.max(34, r * 3.2 + 26) : Math.max(10, r * 4 + 8);
      const reach = (1 - gather) ** 1.6, fadeOut = star ? 1 - smooth(IGNITE, IGNITE + 0.2, f) : 1 - smooth(0.6, 1, f);
      g.globalCompositeOperation = 'lighter';
      const seed = hash(star ? b.note.id : b.name || '');
      if (fadeOut > 0.01) for (let i = 0; i < N; i++) {
        const u = ((seed >>> (i % 24)) % 997) / 997, ring = 0.35 + 0.65 * ((i * 0.618 + u) % 1);
        const ang = i * 2.39996 + time * (star ? 0.9 : 1.6) / (0.3 + ring) + gather * 7;
        const rr = R0 * ring * (0.06 + reach);
        const x = b.sx + Math.cos(ang) * rr, y = b.sy + Math.sin(ang) * rr * 0.55; // a flattened disc
        g.globalAlpha = a * fadeOut * (0.25 + 0.75 * gather) * (0.45 + 0.55 * u);
        g.fillStyle = `rgb(${col})`;
        const d = star ? 1.1 + u * 0.9 : 0.8 + u * 0.6;
        g.fillRect(x - d / 2, y - d / 2, d, d);
      }
      if (star) {
        // protostar glow building up in the middle of the cloud
        const glow = (8 + r * 1.4) * (0.4 + gather);
        g.globalAlpha = a * 0.55 * gather * fadeOut;
        g.drawImage(this.starSprite(), b.sx - glow / 2, b.sy - glow / 2, glow, glow);
        // ignition: a ring of light racing outwards
        const k = clamp((f - IGNITE) / (1 - IGNITE), 0, 1);
        if (k > 0 && k < 1) {
          g.globalCompositeOperation = 'source-over';
          g.globalAlpha = a * (1 - k) ** 2 * 0.9;
          g.strokeStyle = `rgb(${col})`; g.lineWidth = 1.4 * (1 - k) + 0.3;
          const R = 4 + k * R0 * 2.2;
          g.beginPath(); g.ellipse(b.sx, b.sy, R, R * 0.62, 0, 0, TAU); g.stroke();
        }
      }
      g.globalCompositeOperation = 'source-over'; g.globalAlpha = 1;
    }

    drawPlanet(g, b, pr, hov) {
      const S = this.surface(b);
      if (!S) return false;
      const L = this.lightDir(b);
      const size = clamp(Math.round(pr * 2 / 8) * 8, 16, 240);
      const cv = this.sphere(b, S, size, L); if (!cv) return false;
      if (S.ring) this.planetRing(g, b, S, false);
      g.drawImage(cv, b.sx - pr, b.sy - pr, pr * 2, pr * 2);
      if (S.atmo) { // thin atmosphere, brightest on the day side
        const ag = g.createRadialGradient(b.sx, b.sy, pr * 0.94, b.sx, b.sy, pr * 1.14);
        ag.addColorStop(0, `rgba(${S.atmo},0.35)`); ag.addColorStop(1, `rgba(${S.atmo},0)`);
        g.save(); g.globalCompositeOperation = 'lighter'; g.fillStyle = ag;
        g.beginPath(); g.arc(b.sx, b.sy, pr * 1.14, 0, TAU); g.arc(b.sx, b.sy, pr * 0.94, 0, TAU, true); g.fill(); g.restore();
      }
      if (S.ring) this.planetRing(g, b, S, true);
      if (b === hov) { g.strokeStyle = 'rgba(255,255,255,0.8)'; g.lineWidth = 1; g.beginPath(); g.arc(b.sx, b.sy, pr + 4, 0, TAU); g.stroke(); }
      return true;
    }

    // ---------- interaction ----------
    pick(sx, sy) {
      let best = null, bd = Infinity;
      for (const b of this.bodies) {
        if (!b.vis) continue;
        const r = Math.max(b.kind === 'star' ? 7 : 6, b.r * b.ss * (b.kind === 'star' ? 0.6 : 1.6));
        const dx = b.sx - sx, dy = b.sy - sy;
        if (Math.abs(dx) > r || Math.abs(dy) > r) continue;
        const d = Math.hypot(dx, dy);
        if (d < r && d / r - b.ss * 0.001 < bd) { bd = d / r; best = b; }
      }
      if (!best && this.proj(0, 0, 0) && Math.hypot(this._p.x - sx, this._p.y - sy) < this.holeR * 1.3 * this._p.s) return { kind: 'sun' };
      return best;
    }

    bind() {
      const c = this.c; let drag = null, lastPick = 0;
      c.addEventListener('contextmenu', (e) => e.preventDefault());
      c.addEventListener('wheel', (e) => {
        e.preventDefault();
        const nearHole = Math.hypot(this.camT.tx, this.camT.ty, this.camT.tz) < (this.holeR || 0) * 6;
        this.camT.dist = clamp(this.camT.dist * Math.exp(e.deltaY * 0.0012), nearHole ? this.holeR * 3.5 : 25, (this.root?.ext || 1000) * 10);
      }, { passive: false });
      c.addEventListener('pointerdown', (e) => {
        drag = { x: e.clientX, y: e.clientY, moved: false };
        c.setPointerCapture(e.pointerId);
      });
      c.addEventListener('pointermove', (e) => {
        if (drag) {
          const dx = e.clientX - drag.x, dy = e.clientY - drag.y;
          if (!drag.moved && Math.abs(dx) + Math.abs(dy) > 4) { drag.moved = true; this.dragging = true; }
          if (!drag.moved) return;
          drag.x = e.clientX; drag.y = e.clientY;
          this.camT.yaw -= dx * 0.0055;
          this.camT.pitch = clamp(this.camT.pitch + dy * 0.0045, -1.45, 1.45);
          c.style.cursor = 'grabbing';
          return;
        }
        const now = performance.now(); if (now - lastPick < 30) return; lastPick = now; // throttle hover tests
        const b = this.pick(e.offsetX, e.offsetY);
        this.hover = b && b.kind !== 'sun' ? b : null;
        c.style.cursor = b ? 'pointer' : 'grab';
        this.opts.onHover && this.opts.onHover(this.hover, e.clientX, e.clientY);
      });
      c.addEventListener('pointerup', (e) => {
        const d = drag; drag = null; this.dragging = false; c.style.cursor = 'grab';
        if (!d || d.moved || e.button !== 0) return;
        const b = this.pick(e.offsetX, e.offsetY);
        if (!b) return;
        if (b.kind === 'sun') { this.fit(); this.selected = null; return; }
        const star = this.starOf(b);
        if (this.selected === star.note.id && b.kind === 'star') { this.opts.onOpen && this.opts.onOpen(star.note.id); return; }
        this.focus(star.note.id);
        this.opts.onSelect && this.opts.onSelect(star.note.id, b.kind === 'star' ? null : b.name);
        if (b.kind !== 'star') this.opts.onOpen && this.opts.onOpen(star.note.id, b.name);
      });
      c.addEventListener('pointerleave', () => { this.hover = null; this.opts.onHover && this.opts.onHover(null); });
      c.addEventListener('dblclick', (e) => { if (!this.pick(e.offsetX, e.offsetY)) this.fit(); });
    }
  }

  // Fake universe for the lock screen.
  Galaxy.demo = function () {
    const R = rand(42), notes = [];
    for (let i = 0; i < 240; i++) {
      const outline = [];
      const np = Math.floor(R() * 4);
      for (let p = 0; p < np; p++) outline.push({ d: 2, h: 'p' + p });
      notes.push({ id: 'd' + i, title: '', tok: 50 + R() * 1500, tags: [['facts', 'plans', 'projects', 'records', 'decisions', 'other'][Math.floor(R() * 6)]], links: [],
        parent: null, created: i, updated: 0, dg: { outline } });
    }
    return { topic: '', notes };
  };

  Galaxy.colorOf = colorOf;
  window.Galaxy = Galaxy;
})();
