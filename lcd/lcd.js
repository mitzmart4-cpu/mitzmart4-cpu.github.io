/* ThinkCalc LCD engine.
   - LCD: a 1-bit framebuffer drawn like a real reflective dot-matrix screen,
     using the calculator's own pixel fonts (lcd-fonts.js).
   - RealCalc: the calculator itself: calculator mode is the Casio engine (casio-calc.js), the
     AI mode is the firmware's Deck compiled to WebAssembly (deck.js).
   - <tc-calculator>: the clickable calculator. <tc-screen>: a real calculator that plays a named
     scene (used by the story, feature tiles, 404, empty cart), or the credit section's readout.
   Every animation respects prefers-reduced-motion (scenes jump to their end). */
(() => {
  'use strict';
  const TC = (window.ThinkCalc = window.ThinkCalc || {});
  const S = () => TC.strings?.demo || {};
  const reduced = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  /* ---------------- Fonts ---------------- */
  const EXTRA = { // extra glyphs for the 6x10 font (rows top→bottom, bit0 = left)
    '√': [56, 8, 8, 9, 11, 6, 4, 0, 0], 'π': [0, 0, 31, 10, 10, 10, 18, 0, 0], '⁻': [0, 14, 0, 0, 0, 0, 0, 0, 0],
    '→': [0, 0, 8, 16, 31, 16, 8, 0, 0], '≈': [0, 0, 22, 13, 0, 22, 13, 0, 0], 'θ': [12, 18, 18, 30, 18, 18, 12, 0, 0],
    'Δ': [0, 4, 10, 10, 17, 17, 31, 0, 0], '∛': [56, 11, 10, 11, 11, 6, 4, 0, 0], '▌': [63, 63, 63, 63, 63, 63, 63, 63, 63],
  };
  const MAP = { '−': '-', '–': '-', '—': '-', '’': "'", '‘': "'", '“': '"', '”': '"', '…': '...', ' ': ' ', 'ⁱ': 'i' };
  const fonts = {};
  function font(name) {
    if (fonts[name]) return fonts[name];
    const src = (window.TCFonts || {})[name];
    if (!src) return null;
    const g = {};
    for (const code in src.g) {
      const [w, hex] = src.g[code].split('|');
      const digits = Math.ceil(+w / 4), rows = [];
      for (let i = 0; i < hex.length; i += digits) rows.push(parseInt(hex.slice(i, i + digits), 16));
      g[String.fromCharCode(+code)] = { w: +w, rows };
    }
    if (name === '6x10') for (const ch in EXTRA) g[ch] = { w: 6, rows: EXTRA[ch] };
    return (fonts[name] = { h: src.h, a: src.a, g, w: (g.M || g.A).w });
  }
  const norm = (s) => String(s).replace(/[−–—’‘“”… ⁱ]/g, (c) => MAP[c] ?? c);

  /* ---------------- LCD ---------------- */
  class LCD {
    constructor(canvas, w = 192, h = 71) {
      this.canvas = canvas; this.w = w; this.h = h;
      this.buf = new Uint8Array(w * h);
      this.ctx = canvas.getContext('2d');
      this.resize();
      // The canvas is drawn at the screen's own pixel size, so the browser never stretches it
      // (stretching 192 dots over ~1.6 screen pixels each made them uneven and made them crawl as the
      // calculator floats). device-pixel-content-box gives that size exactly where supported; zoom and
      // moving to another monitor change it without resizing the element, hence the window listener.
      if ('ResizeObserver' in window) {
        const ro = new ResizeObserver((es) => this.resize(es[es.length - 1]));
        try { ro.observe(canvas, { box: 'device-pixel-content-box' }); } catch { ro.observe(canvas); }
      }
      window.addEventListener('resize', () => this.resize());
    }
    colors() {
      const cs = getComputedStyle(this.canvas);
      return { bg: cs.getPropertyValue('--c-lcd-bg').trim() || '#C3CCB1', ink: cs.getPropertyValue('--c-lcd-ink').trim() || '#16211A' };
    }
    resize(entry) {
      const box = entry && entry.devicePixelContentBoxSize && entry.devicePixelContentBoxSize[0];
      if (!this.canvas.getClientRects().length) return; // hidden (closed drawer, other gallery slide)
      // Layout size, not getBoundingClientRect: that one includes transforms (the reveal's scale).
      const cs = getComputedStyle(this.canvas), dpr = window.devicePixelRatio || 1;
      let pw = Math.round(parseFloat(cs.width) * dpr), ph = Math.round(parseFloat(cs.height) * dpr);
      // The device-pixel box is exact, but Chrome reports it without the pixel ratio inside an animated
      // transform (the floating calculator), so it is only used when it agrees with the layout size.
      if (box && Math.abs(box.inlineSize - pw) <= 1 && Math.abs(box.blockSize - ph) <= 1) { pw = box.inlineSize; ph = box.blockSize; }
      if (!(pw > 0 && ph > 0) || (pw === this.canvas.width && ph === this.canvas.height && this.sx)) return;
      this.canvas.width = pw; this.canvas.height = ph;
      this.sx = pw / this.w; this.sy = ph / this.h; // screen pixels per LCD dot (fractional)
      this.ghost = null; this.flush();
    }
    clear(v = 0) { this.buf.fill(v); return this; }
    px(x, y, v = 1) { x |= 0; y |= 0; if (x >= 0 && y >= 0 && x < this.w && y < this.h) this.buf[y * this.w + x] = v === 2 ? this.buf[y * this.w + x] ^ 1 : v; }
    fill(x, y, w, h, v = 1) { for (let j = y; j < y + h; j++) for (let i = x; i < x + w; i++) this.px(i, j, v); }
    hline(x, y, w, v = 1) { this.fill(x, y, w, 1, v); }
    vline(x, y, h, v = 1) { this.fill(x, y, 1, h, v); }
    rect(x, y, w, h, v = 1) { this.hline(x, y, w, v); this.hline(x, y + h - 1, w, v); this.vline(x, y, h, v); this.vline(x + w - 1, y, h, v); }
    measure(s, f = '6x10', scale = 1) { const F = font(f); let w = 0; for (const ch of norm(s)) w += ((F.g[ch] || F.g['?'] || { w: F.w }).w) * scale; return w; }
    text(s, x, y, f = '6x10', v = 1, scale = 1) {
      const F = font(f); if (!F) return x;
      for (const ch of norm(s)) {
        const g = F.g[ch] || F.g['?'];
        if (!g) { x += F.w * scale; continue; }
        for (let r = 0; r < g.rows.length; r++) {
          const row = g.rows[r]; if (!row) continue;
          for (let c = 0; c < g.w; c++) if (row & (1 << c)) {
            if (scale === 1) this.px(x + c, y + r, v); else this.fill(x + c * scale, y + r * scale, scale, scale, v);
          }
        }
        x += g.w * scale;
      }
      return x;
    }
    textR(s, xr, y, f, v, scale) { return this.text(s, xr - this.measure(s, f, scale), y, f, v, scale); }
    textC(s, y, f, v, scale) { return this.text(s, Math.round((this.w - this.measure(s, f, scale)) / 2), y, f, v, scale); }
    wrap(s, maxW, f = '6x10') {
      const F = font(f), cw = F.w, out = [];
      for (const para of norm(s).split('\n')) {
        let line = '';
        for (const word of para.split(/(\s+)/)) {
          if (!word) continue;
          const cand = line + word;
          if (this.measure(cand.trimEnd(), f) <= maxW) { line = cand; continue; }
          if (line.trim()) out.push(line.trimEnd());
          let w = word.trimStart();
          while (this.measure(w, f) > maxW) { const n = Math.max(1, Math.floor(maxW / cw)); out.push(w.slice(0, n)); w = w.slice(n); }
          line = w;
        }
        out.push(line.trimEnd());
      }
      return out;
    }
    titleBar(title, right = '') {
      this.fill(0, 0, this.w, 10, 1);
      this.text(title, 2, 1, '6x10', 0);
      if (right) this.text(right, this.measure(title) + 14, 1, '6x10', 0);
      // signal bars + battery (top right), like the device's status bar
      const bx = this.w - 26;
      for (let i = 0; i < 4; i++) this.fill(bx + i * 3, 7 - i * 2 - 1, 2, i * 2 + 2, 0);
      this.rect(this.w - 12, 2, 9, 6, 0); this.fill(this.w - 3, 4, 1, 2, 0); this.fill(this.w - 10, 4, 5, 2, 0);
    }
    footer(left, right = '') {
      this.hline(0, this.h - 11, this.w);
      this.text(left, 1, this.h - 9);
      if (right) this.textR(right, this.w - 1, this.h - 9);
    }
    blit(bits, bw, bh, x0, y0) { for (let y = 0; y < bh; y++) for (let x = 0; x < bw; x++) if (bits[y * bw + x]) this.px(x0 + x, y0 + y, 1); }
    flush() {
      if (!this.sx) return;
      const { ctx, w, h, sx, sy } = this, W = this.canvas.width, H = this.canvas.height;
      const c = this.colors();
      // Under 2.5 screen pixels per dot (ordinary desktop monitors), the gaps between dots can't be drawn
      // evenly: draw solid dots, scaled smoothly, so every dot and stroke has the same weight.
      const low = Math.min(sx, sy) < 2.5;
      if (low) {
        const d = this.dots && this.dots.width === w && this.dots.height === h ? this.dots : (this.dots = Object.assign(document.createElement('canvas'), { width: w, height: h }));
        const dx = d.getContext('2d'), img = dx.createImageData(w, h);
        const m = /^#?([\da-f]{2})([\da-f]{2})([\da-f]{2})$/i.exec(c.ink) || [0, '16', '21', '1a'];
        const r = parseInt(m[1], 16), g = parseInt(m[2], 16), b = parseInt(m[3], 16);
        for (let i = 0; i < w * h; i++) if (this.buf[i]) { const k = i * 4; img.data[k] = r; img.data[k + 1] = g; img.data[k + 2] = b; img.data[k + 3] = 255; }
        dx.putImageData(img, 0, 0);
        const grad = ctx.createLinearGradient(0, 0, 0, H);
        grad.addColorStop(0, c.bg); grad.addColorStop(1, shade(c.bg, -0.06));
        ctx.globalAlpha = 1; ctx.fillStyle = grad; ctx.fillRect(0, 0, W, H);
        ctx.imageSmoothingEnabled = true; ctx.imageSmoothingQuality = 'high';
        ctx.globalAlpha = 0.16; ctx.drawImage(d, Math.max(1, sx * 0.28), Math.max(1, sy * 0.28), W, H); // pixel shadow
        ctx.globalAlpha = 0.94; ctx.drawImage(d, 0, 0, W, H);
        ctx.globalAlpha = 1;
        return;
      }
      if (!this.ghost || this.ghostKey !== c.bg + c.ink || this.ghost.width !== W || this.ghost.height !== H) {
        const g = document.createElement('canvas'); g.width = W; g.height = H;
        const gx = g.getContext('2d');
        const grad = gx.createLinearGradient(0, 0, 0, H);
        grad.addColorStop(0, c.bg); grad.addColorStop(1, shade(c.bg, -0.06));
        gx.fillStyle = grad; gx.fillRect(0, 0, W, H);
        gx.globalAlpha = 0.07; gx.fillStyle = c.ink;
        const dx = sx * 0.84, dy = sy * 0.84;
        for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) gx.fillRect(x * sx + (sx - dx) / 2, y * sy + (sy - dy) / 2, dx, dy);
        this.ghost = g; this.ghostKey = c.bg + c.ink;
      }
      ctx.globalAlpha = 1; ctx.drawImage(this.ghost, 0, 0);
      const dx = sx * 0.86, dy = sy * 0.86, ox = (sx - dx) / 2, oy = (sy - dy) / 2;
      const shx = Math.max(1, sx * 0.28), shy = Math.max(1, sy * 0.28);
      ctx.fillStyle = c.ink;
      ctx.globalAlpha = 0.16; // pixel shadow on the backplane
      for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (this.buf[y * w + x]) ctx.fillRect(x * sx + ox + shx, y * sy + oy + shy, dx, dy);
      ctx.globalAlpha = 0.94;
      for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (this.buf[y * w + x]) ctx.fillRect(x * sx + ox, y * sy + oy, dx, dy);
      ctx.globalAlpha = 1;
    }
  }
  function shade(hex, amt) {
    const m = /^#?([\da-f]{2})([\da-f]{2})([\da-f]{2})$/i.exec(hex); if (!m) return hex;
    const f = (v) => Math.max(0, Math.min(255, Math.round(parseInt(v, 16) * (1 + amt))));
    return `rgb(${f(m[1])},${f(m[2])},${f(m[3])})`;
  }

  /* ---------------- The picture the camera sees in the photo scenes ---------------- */
  // A grey picture (0 = black) of a handwritten question on lined paper; the Deck dithers it itself.
  function photoGray(w, h, text = '3x - 7 = 11') {
    const c = document.createElement('canvas'); c.width = w * 3; c.height = h * 3;
    const g = c.getContext('2d');
    const grd = g.createLinearGradient(0, 0, c.width, c.height); grd.addColorStop(0, '#b4b4b4'); grd.addColorStop(1, '#8c8c8c');
    g.fillStyle = grd; g.fillRect(0, 0, c.width, c.height);
    g.save(); g.translate(c.width * 0.05, c.height * 0.1); g.rotate(-0.04);
    g.fillStyle = '#fff'; g.fillRect(0, 0, c.width * 0.92, c.height * 0.84);
    g.strokeStyle = '#ddd'; g.lineWidth = 2;
    for (let y = c.height * 0.2; y < c.height * 0.84; y += c.height * 0.3) { g.beginPath(); g.moveTo(0, y); g.lineTo(c.width * 0.92, y); g.stroke(); }
    g.fillStyle = '#000';
    let size = Math.round(c.height * 0.3);
    const face = (px) => `700 ${px}px "Segoe Print","Bradley Hand","Comic Sans MS",cursive`;
    g.font = face(size);
    while (size > 10 && g.measureText(norm(text)).width > c.width * 0.84) g.font = face(--size);
    g.fillText(norm(text), c.width * 0.04, c.height * 0.5);
    g.font = `700 ${Math.round(c.height * 0.16)}px "Segoe Print","Bradley Hand",cursive`;
    g.fillText('Q4.', c.width * 0.04, c.height * 0.18);
    g.restore();
    const src = g.getImageData(0, 0, c.width, c.height).data, out = new Uint8Array(w * h);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      let sum = 0;
      for (let j = 0; j < 3; j++) for (let i = 0; i < 3; i++) { const k = ((y * 3 + j) * c.width + (x * 3 + i)) * 4; sum += src[k] * 0.3 + src[k + 1] * 0.59 + src[k + 2] * 0.11; }
      out[y * w + x] = Math.round(sum / 9);
    }
    return out;
  }

  function parseCredit(s) { const n = parseFloat(String(s).replace(/[^\d.]/g, '')); return Math.round((isNaN(n) ? 5 : n) * 100); }

  /* ---------------- Scenes (for <tc-screen> and the story) ----------------
     Each screen runs the real thing: calculator mode is the Casio engine, the AI mode is its own
     instance of the Deck (deck.js). A scene presses keys on it; set-up steps happen at once (the Deck's
     clock is moved on with skip()), and the steps worth watching happen at a readable pace. */
  const wait = (run, ms) => new Promise((res, rej) => { if (run.stop) return rej('stop'); const t = setTimeout(() => run.stop ? rej('stop') : res(), run.instant ? 0 : ms); run.timers.push(t); });
  // Waits ms; with reduced motion the Deck's clock jumps on instead, so it still gets there.
  async function pause(dev, run, ms) { if (run.instant && dev.M) dev.skip(ms); await wait(run, ms); }
  async function keys(dev, run, list, gap = 170) { for (const k of list) { await pause(dev, run, gap); await dev.press(k); } }
  async function typeText(dev, run, text, gap = 55) { for (const ch of letters(TC.calc ? TC.calc(String(text)) : String(text))) { await pause(dev, run, gap); dev.typeChar(ch); } }
  // One at a time as they're read: a letter with its accents and signs together.
  const letters = (s) => (Intl.Segmenter ? [...new Intl.Segmenter(TC.lang).segment(s)].map((x) => x.segment) : [...s]);
  async function quick(dev, list) { for (const k of list) await dev.press(k); }
  // Fresh calculator, into the AI mode (the passcode typed on the calculator, then OK), on the
  // Deck's home screen: all at once (the unlock animation is skipped through).
  async function toHome(dev, setup) {
    await dev.loadDeck(); dev.reset(); if (setup) setup();
    await quick(dev, ['1', '2', '3', '4', 'ok']); dev.skip(2400);
  }
  async function newChat(dev) { await quick(dev, ['1']); dev.skip(500); await quick(dev, ['pgup', 'pgup', 'pgup', 'exe']); dev.skip(300); }
  const example = (dev, data) => dev.examples[data.index || 0] || dev.examples[0] || { q: 'What is 3x - 7 = 11?', a: 'x = 6', c: 1 };

  // A calculator fresh from the box, through its first-time setup up to `until`:
  // 'wifi' (Setup 1/3), 'link' (2/3: the link code), 'pass' (3/3: choose a passcode).
  async function toSetup(dev, until) {
    await dev.loadDeck(); dev.setupDemo();
    if (until === 'welcome') return;
    await quick(dev, ['exe']); dev.skip(300);
    if (until === 'wifi') return;
    await quick(dev, ['exe']); dev.skip(1800);            // Scan for networks: the list
    await quick(dev, ['exe']); dev.skip(300);             // Home Wi-Fi: its password
    for (const ch of 'sunflower7') dev.typeChar(ch);
    await quick(dev, ['exe']); dev.skip(1500);            // joined: "Connected to Home Wi-Fi"
    await quick(dev, ['exe']); dev.skip(2500);            // EXE: the link code
    if (until === 'link') return;
    dev.skip(36000);                                      // linked on the dashboard: the passcode
  }

  const SCENES = {
    // ---- First-time setup (the Getting started page) ----
    async setup(dev, run) { // switched on for the first time: the welcome, EXE, the Wi-Fi step
      await toSetup(dev, 'welcome');
      await pause(dev, run, 3200); await dev.press('exe');
      await pause(dev, run, 1400); await keys(dev, run, ['down', 'up'], 900);
    },
    async join(dev, run) { // Setup 1/3: scan, pick the network, type its password
      await toSetup(dev, 'wifi');
      await pause(dev, run, 900); await dev.press('exe');
      await pause(dev, run, 2600); await dev.press('exe');
      await pause(dev, run, 700); await typeText(dev, run, 'sunflower7', 110);
      await pause(dev, run, 500); await dev.press('exe');
      await pause(dev, run, 2400);
    },
    async link(dev, run) { // Setup 2/3: the link code and QR, waiting for the dashboard
      await toSetup(dev, 'link');
      await pause(dev, run, 5000);
    },
    async newpass(dev, run) { // Setup 3/3: the passcode, twice, then "All set"
      await toSetup(dev, 'pass');
      await pause(dev, run, 900); await keys(dev, run, ['4', '7', '9', '1'], 330);
      await pause(dev, run, 400); await dev.press('exe');
      await pause(dev, run, 700); await keys(dev, run, ['4', '7', '9', '1'], 330);
      await pause(dev, run, 400); await dev.press('exe');
      await pause(dev, run, 3000);
    },
    async calc(dev, run) {
      dev.reset();
      await keys(dev, run, ['sqrt', '1', '4', '4', 'right', '+', '3', 'sq'], 210);
      await pause(dev, run, 500); await dev.press('exe');
      await pause(dev, run, 2600);
      await keys(dev, run, ['ac', 'sin', '3', '0', ')', '*', '4'], 200);
      await pause(dev, run, 400); await dev.press('exe');
    },
    async switch(dev, run) {
      await dev.loadDeck(); dev.reset();
      await quick(dev, ['sqrt', '1', '4', '4', 'right', '+', '3', 'sq', 'exe']);
      // the passcode typed on the calculator, then OK: the unlock animation opens onto the Deck
      await pause(dev, run, 900); await keys(dev, run, ['1', '2', '3', '4'], 300);
      await pause(dev, run, 450); await dev.press('ok');
      await pause(dev, run, 2300); await keys(dev, run, ['down', 'down', 'up', 'up'], 650);
    },
    async chat(dev, run, data) {
      const ex = example(dev, data);
      await toHome(dev, () => dev.answer(ex.a, ex.c)); await newChat(dev);
      await typeText(dev, run, ex.q); await pause(dev, run, 400); await dev.press('exe');
      await pause(dev, run, 4500);
    },
    async photo(dev, run, data) {
      const ex = example(dev, data);
      await toHome(dev, () => { dev.answer(ex.a, ex.c); dev.camera(data.photoText); }); await newChat(dev);
      await pause(dev, run, 500); await dev.press('tools');
      await pause(dev, run, 2400); await dev.press('exe');
      await pause(dev, run, 700); await typeText(dev, run, data.prompt || 'Solve this');
      await pause(dev, run, 400); await dev.press('exe');
      await pause(dev, run, 4500);
    },
    async balance(dev, run) {
      await toHome(dev); await pause(dev, run, 600); await dev.press('3'); // Balance & usage
      await pause(dev, run, 4000);
    },
    async lock(dev, run) { // the passcode typed on the calculator, OK, and the unlock animation
      await dev.loadDeck(); dev.reset();
      await pause(dev, run, 700); await keys(dev, run, ['1', '2', '3', '4'], 380);
      await pause(dev, run, 450); await dev.press('ok'); await pause(dev, run, 2600);
    },
    async chats(dev, run) {
      await toHome(dev); await quick(dev, ['1']); dev.skip(500);
      await keys(dev, run, ['down', 'down', 'down', 'down', 'up', 'up'], 1000);
    },
    async wifi(dev, run) {
      await toHome(dev); await quick(dev, ['4']); dev.skip(300); // Wi-Fi
      await pause(dev, run, 900); await dev.press('exe');
      await pause(dev, run, 2400); await keys(dev, run, ['down', 'down', 'up'], 800);
    },
    async battery(dev, run) {
      let p = 64; await toHome(dev, () => dev.battery(p, true));
      while (p < 100) { await pause(dev, run, 220); dev.battery(++p, true); }
      await pause(dev, run, 1200); dev.battery(100, false);
    },
    async update(dev, run) {
      // after the passcode the Deck checks for updates and offers it, as on the device
      await toHome(dev, () => dev.demoUpdate(true));
      await pause(dev, run, 2600); await dev.press('exe');
      await pause(dev, run, 5400);
    },
    async error404(dev, run) {
      dev.reset(); await keys(dev, run, ['4', '0', '4', '/', '0'], 200); await pause(dev, run, 400); await dev.press('exe');
    },
    async cart0(dev) { dev.reset(); await quick(dev, ['0', 'exe']); },
    async credit(dev, run, data) { // the credit section's readout (not a calculator screen)
      const L = dev.lcd;
      const target = parseCredit(data.amount || TC.credit || '£5'); let v = run.instant ? target : 0;
      const cur = (String(data.amount || TC.credit || '£').match(/^[^\d]*/) || ['£'])[0];
      const draw = () => { L.clear(); L.text(data.label || 'BALANCE', 3, 2, '5x7'); L.textR('AI', L.w - 3, 2, '4x6'); L.textC(`${cur}${(v / 100).toFixed(2)}`, 12, '9x15B', 1, 2); L.flush(); };
      draw();
      const steps = 38;
      for (let k = 1; k <= steps && v < target; k++) { await wait(run, 30); v = Math.round(target * (1 - Math.pow(1 - k / steps, 3))); draw(); }
      v = target; draw();
    },
  };

  class Runner { // plays one scene at a time on a device
    constructor(dev) { this.dev = dev; this.run = null; }
    stop() { if (this.run) { this.run.stop = true; this.run.timers.forEach(clearTimeout); } this.run = null; }
    async play(name, data = {}, { loop = false } = {}) {
      this.stop();
      const run = (this.run = { stop: false, timers: [], instant: reduced() });
      const fn = SCENES[name]; if (!fn) return;
      do {
        try { await fn(this.dev, run, data); } catch (e) { if (e === 'stop') return; throw e; }
        if (!loop || run.instant) return;
        try { await wait(run, data.pause || 3200); } catch { return; }
      } while (!run.stop);
    }
  }

  function readExamples(root) {
    const el = root.querySelector('script[data-examples]') || document.querySelector(root.dataset.examplesFrom || '_');
    try { return el ? JSON.parse(el.textContent) : []; } catch { return []; }
  }

  /* ---------------- The real thing: calculator mode + the Deck ----------------
     Calculator mode is the fx-991CW's Calculate app, drawn with the calculator's own screen data
     (casio-calc.js). The AI mode is the Deck from the firmware itself, compiled to WebAssembly
     (deck.js, loaded the first time it's needed) with a demo host: passcode 1234, nothing is sent, and
     the camera shows a placeholder. Keys go to the Deck first and to the calculator when the Deck
     doesn't use them, as on the device: in calculator mode the Deck watches the digits typed, and OK
     straight after the passcode opens it (with its unlock animation). */
  const KEYCODE = {
    0: 0x64, 1: 0x00, 2: 0x10, 3: 0x20, 4: 0x01, 5: 0x11, 6: 0x21, 7: 0x02, 8: 0x12, 9: 0x22,
    '.': 0x63, exp: 0x62, format: 0x61, exe: 0x60, '+': 0x30, '-': 0x40, '*': 0x31, '/': 0x41, del: 0x32, ac: 0x42,
    x: 0x04, frac: 0x14, sqrt: 0x24, pow: 0x34, sq: 0x44, logb: 0x54, ans: 0x03, sin: 0x13, cos: 0x23, tan: 0x33,
    '(': 0x43, ')': 0x53, settings: 0x06, back: 0x16, left: 0x26, ok: 0x36, right: 0x46, pgdn: 0x56,
    shift: 0x05, variable: 0x15, function: 0x25, catalog: 0x45, tools: 0x55, down: 0x35, home: 0x17, up: 0x37, pgup: 0x57, on: 0xff,
  };
  const KEYNAME = Object.fromEntries(Object.entries(KEYCODE).map(([k, v]) => [v, k]));
  const CALCKEY = { '-': '−', '*': '×', '/': '÷' };
  const SCREEN = { CALC: 0, LOCK: 8, UNLOCKING: 9, HOME: 11, CHAT_LIST: 13, CHAT: 14 };
  const DIGIT = new Set(['0', '1', '2', '3', '4', '5', '6', '7', '8', '9']);

  function resultText(r) {
    if (!r) return '';
    const sign = r.sign ? '−' : '';
    switch (r.k) {
      case 'dec': return r.e === undefined ? r.m : `${r.m} × 10^${r.e}`;
      case 'frac': return `${sign}${r.a}/${r.b}`;
      case 'surd': return `${sign}${r.c}√${r.r}`;
      case 'fracsurd': return `${sign}${r.c}√${r.r}/${r.b}`;
      case 'pi': return `${sign}${r.c}π`;
      case 'fracpi': return `${sign}${r.c || 1}π/${r.b}`;
      default: return '';
    }
  }

  // deck.js is fetched once; every screen gets its own Deck in it (deck_use picks which).
  let deckP = null, deckCount = 0;
  const deckEvents = [];
  function deckModule(src) {
    if (deckP) return deckP;
    deckP = new Promise((res, rej) => {
      if (window.ThinkCalcDeck) return res();
      const s = document.createElement('script'); s.src = src || TC.deckSrc; s.async = true;
      s.onload = res; s.onerror = rej; document.head.appendChild(s);
    }).then(() => window.ThinkCalcDeck({ onDeckEvent: (n, i) => deckEvents[i] && deckEvents[i](n) }))
      .then((M) => (TC.prepareDeck ? TC.prepareDeck(M).then(() => M) : M)); // (languages.js: the visitor's language)
    deckP.catch(() => { deckP = null; });
    return deckP;
  }

  class RealCalc {
    constructor(lcd, { examples = [], deckSrc = '' } = {}) {
      this.lcd = lcd; this.examples = examples; this.deckSrc = deckSrc;
      this.di = deckCount++;
      this.calc = new TC.Casio.Calculate(); this.frame = new TC.Casio.Frame();
      this.M = null; this.deckMode = false; this.off = false; this.prev = ''; this.digits = [];
      this.listeners = [];
      this.blinkT = setInterval(() => { if (!this.deckMode && !this.off && this.visible !== false) { this.calc.blink = !this.calc.blink; this.render(); } }, 500);
    }
    on(fn) { this.listeners.push(fn); }
    emit(e, d) { for (const fn of this.listeners) fn(e, d); }
    get mode() { return this.deckMode ? 'ai' : 'calc'; }
    get shift() { return !this.deckMode && this.calc.shift; }
    get D() { if (this.M) this.M._deck_use(this.di); return this.M; } // this screen's Deck
    sleep(ms) { return new Promise((r) => setTimeout(r, reduced() ? 0 : ms)); }
    loadDeck() {
      if (this.deckL) return this.deckL;
      this.deckL = deckModule(this.deckSrc).then((M) => {
        if (TC.calc) this.examples = this.examples.map((e) => ({ ...e, q: TC.calc(e.q), a: TC.calc(e.a) }));
        deckEvents[this.di] = (n) => this.emit('deck', n);
        M._deck_use(this.di);
        const ex = JSON.stringify(this.examples.map((e) => ({ q: e.q || '', a: e.a || '', c: +e.c || 0 })));
        const p = M.stringToNewUTF8(ex); M._deck_examples(p); M._free(p);
        M._deck_power_on();
        // Digits typed before the Deck arrived: it sees them now, so the passcode + OK still works.
        for (const k of this.digits) { M._deck_key(KEYCODE[k], 1); M._deck_key(KEYCODE[k], 0); }
        this.M = M; return M;
      });
      this.deckL.catch(() => { this.deckL = null; });
      return this.deckL;
    }
    async press(name) {
      const code = KEYCODE[name]; if (code === undefined) return;
      this.emit('press', name);
      if (this.off) { // switched off: only ON does anything (the device starts again in calculator mode)
        if (name === 'on') { this.off = false; this.digits = []; this.calc.key('on'); if (this.M) this.D._deck_power_on(); this.setDeck(false); this.render(); }
        return;
      }
      // SHIFT then AC in calculator mode switches off (the firmware does this, not the calculator)
      if (!this.deckMode && name === 'ac' && this.calc.shift) { this.powerOff(); return; }
      // The digits typed since the last other key (as the Deck counts them; SHIFT then a digit isn't one),
      // kept here too so a Deck that's still loading can be shown them.
      if (!this.deckMode) {
        const afterShift = this.prev === 'shift';
        if (DIGIT.has(name) && !afterShift) this.digits.push(name);
        else if (name === 'del' && !afterShift) this.digits.pop();
        else if (name !== 'ok') this.digits = [];
      }
      let M = this.D;
      if (!M && name === 'ok' && this.digits.length >= 4) { // a passcode, then OK: fetch the Deck (it's shown the digits), then OK
        try { await this.loadDeck(); } catch { return; }
        M = this.D;
      }
      if (name === 'ok') this.digits = [];
      this.prev = name;
      let used = false;
      if (M) { used = !!M._deck_key(code, 1); M._deck_key(code, 0); }
      this.setDeck(M ? !!M._deck_active() : false);
      if (!used && !this.deckMode) {
        const before = this.calc.history.length;
        this.calc.blink = true; this.calc.key(CALCKEY[name] || name);
        if (this.calc.history.length !== before || (name === 'exe' && this.calc.result)) this.emit('result', resultText(this.calc.result));
        this.emit('shift', this.calc.shift);
      }
      if (M && this.D._deck_power_off()) this.powerOff();
      this.render();
    }
    typeChar(ch) { // a typed letter, in the Deck's text fields (like the USB keyboard on the device)
      if (!this.deckMode || !this.M) return;
      if (/^[ -~]$/.test(ch)) this.D._deck_char(ch.charCodeAt(0));
      else { const M = this.D, p = M.stringToNewUTF8(ch); M._deck_text(p); M._free(p); }
      this.render();
    }
    setDeck(on) {
      if (on === this.deckMode) return;
      this.deckMode = on;
      this.emit('mode', on ? 'ai' : 'calc'); this.emit('shift', this.shift);
      clearInterval(this.tickT);
      if (on) this.tickT = setInterval(() => this.tick(), 40);
      else this.takeCalcKeys();
    }
    tick() {
      if (this.visible === false) return; // off screen: it catches up when it's back
      const M = this.D; if (!M) return;
      M._deck_tick();
      if (M._deck_power_off()) return this.powerOff();
      if (!M._deck_active()) { this.setDeck(false); this.render(); return; }
      if (M._deck_needs_redraw()) this.render();
    }
    async takeCalcKeys() { // a number sent from a chat to the calculator: typed in, a key at a time
      const M = this.D; if (!M) return;
      const n = M._deck_calc_keys(); if (!n) return;
      const p = M._deck_calc_keys_ptr(), keys = Array.from(M.HEAPU8.slice(p, p + n));
      await this.sleep(150);
      for (const c of keys) { if (this.deckMode || this.off) return; const k = KEYNAME[c]; if (k) { this.calc.key(CALCKEY[k] || k); this.render(); } await this.sleep(140); }
    }
    powerOff() { this.off = true; this.setDeck(false); this.calc.shift = false; this.emit('shift', false); this.render(); }
    render() {
      if (this.raf) return;
      this.raf = requestAnimationFrame(() => {
        this.raf = 0;
        const buf = this.lcd.buf;
        if (this.off) buf.fill(0);
        else if (this.deckMode && this.M) {
          // The Deck's 192x65 picture sits on window rows 5-69 (as on the device).
          const M = this.D, p = M._deck_draw(), H = M.HEAPU8;
          buf.fill(0, 0, 5 * 192);
          for (let y = 5; y < 70; y++) { const r = y - 5, row = p + (r >> 3) * 192, b = r & 7; for (let x = 0; x < 192; x++) buf[y * 192 + x] = (H[row + x] >> b) & 1; }
        } else buf.set(this.calc.render(this.frame).b);
        this.lcd.flush();
      });
    }
    screen() { return this.M && this.deckMode ? this.D._deck_screen() : SCREEN.CALC; }
    unlocking() { return !!(this.M && this.deckMode && this.D._deck_unlocking()); }
    // ---- for the scenes ----
    reset() { // a calculator just switched on, in calculator mode (its Deck too)
      this.calc = new TC.Casio.Calculate(); this.off = false; this.prev = ''; this.digits = [];
      if (this.M) { this.D._deck_answer(0, 0); this.D._deck_battery(87, 0); this.D._deck_demo_update(0); this.D._deck_power_on(); }
      this.setDeck(false); this.render();
    }
    setupDemo() { // a calculator straight from the box: it opens on the first-time setup
      this.calc = new TC.Casio.Calculate(); this.off = false; this.prev = ''; this.digits = [];
      this.D._deck_setup_demo(); this.setDeck(!!this.D._deck_active()); this.render();
    }
    skip(ms) { if (this.M) { this.D._deck_skip(ms); this.setDeck(!!this.D._deck_active()); this.render(); } }
    answer(text, pence = 1) { const M = this.D, p = M.stringToNewUTF8(text || ''); M._deck_answer(p, +pence || 1); M._free(p); }
    camera(text) { const w = 87, h = 65, g = photoGray(w, h, text || undefined), M = this.D, p = M._deck_camera_image(w, h); M.HEAPU8.set(g, p); }
    battery(pct, charging) { this.D._deck_battery(pct, charging ? 1 : 0); this.render(); }
    demoUpdate(on) { this.D._deck_demo_update(on ? 1 : 0); }
  }

  /* ---------------- <tc-calculator> ---------------- */
  class TCCalculator extends HTMLElement {
    connectedCallback() {
      if (this.dev) return;
      const canvas = this.querySelector('canvas[data-lcd]');
      this.lcd = new LCD(canvas, 192, 70);
      this.dev = new RealCalc(this.lcd, { examples: readExamples(this), deckSrc: this.dataset.deckSrc });
      this.live = this.querySelector('[data-live]');
      this.dev.on((e, d) => this.onDevice(e, d));
      this.addEventListener('click', (e) => { const b = e.target.closest('[data-key]'); if (!b || !this.contains(b)) return; this.dev.press(b.dataset.key); });
      this.addEventListener('keydown', (e) => this.onKey(e));
      this.addEventListener('pointerdown', () => { this.typing = false; });
      new IntersectionObserver(([en]) => { this.dev.visible = en.isIntersecting; }, { rootMargin: '200px' }).observe(this);
      // The AI mode (deck.js, ~180 KB) is fetched once the visitor reaches for the calculator, or just before the
      // hand switches to it, not with the page: loading it straight away slowed the first view on phones.
      const warm = () => this.dev.loadDeck().catch(() => {});
      for (const ev of ['pointerenter', 'pointerdown', 'focusin']) this.addEventListener(ev, warm, { once: true, passive: true });
      this.dev.render();
      if (this.dataset.boot === 'ai') this.dev.loadDeck().then(async () => { for (const k of ['1', '2', '3', '4', 'ok']) await this.dev.press(k); }).catch(() => {});
      this.hand = this.querySelector('.calc__hand');
      if (this.hand && !reduced()) this.initAttract();
    }
    /* Until the visitor touches it, a hand taps the keys so it's obvious the calculator is live. */
    initAttract() {
      const stop = () => this.stopAttract();
      for (const ev of ['pointerdown', 'keydown', 'focusin']) this.addEventListener(ev, stop);
      this.io = new IntersectionObserver(([en]) => {
        this.inView = en.isIntersecting;
        clearTimeout(this.attractT);
        if (this.inView && !this.attractDone) this.attractT = setTimeout(() => this.attract(), 1500);
      }, { threshold: 0.6 });
      this.io.observe(this);
    }
    async attract() {
      if (this.attracting || this.attractDone) return;
      this.attracting = true;
      const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
      const live = () => !this.attractDone;
      // a sum, then into the AI mode (the demo passcode, then OK), and back with f(x)
      const seqs = [['ac', '7', '*', '6', 'exe'], ['ac', '1', '2', '3', '4', 'ok', 3400, 'function']];
      for (let round = 0; round < 6 && live(); round++) {
        while (live() && !this.inView) await sleep(400);
        const seq = seqs[round % seqs.length];
        if (seq.includes('ok')) this.dev.loadDeck().catch(() => {});
        for (const step of seq) {
          if (!live()) break;
          if (typeof step === 'number') { await sleep(step); continue; }
          const k = this.querySelector(`[data-key="${CSS.escape(step)}"]`); if (!k) continue;
          this.hand.style.setProperty('--hx', `${k.offsetLeft + k.offsetWidth / 2}px`);
          this.hand.style.setProperty('--hy', `${k.offsetTop + k.offsetHeight / 2}px`);
          this.hand.classList.add('is-on');
          await sleep(560); if (!live()) break;
          this.touched = true;
          this.hand.classList.add('is-tap'); k.classList.add('is-hint');
          await this.dev.press(step);
          await sleep(150); this.hand.classList.remove('is-tap');
          await sleep(180); k.classList.remove('is-hint');
        }
        if (!live()) break;
        this.hand.classList.remove('is-on');
        this.hand.style.removeProperty('--hx'); this.hand.style.removeProperty('--hy');
        await sleep(round % 2 ? 6000 : 2200);
      }
      this.attracting = false;
      if (live()) this.stopAttract();
    }
    stopAttract() {
      if (this.attractDone) return;
      this.attractDone = true; clearTimeout(this.attractT);
      if (this.io) this.io.disconnect();
      if (this.hand) this.hand.classList.remove('is-on', 'is-tap');
      this.querySelectorAll('.is-hint').forEach((k) => k.classList.remove('is-hint'));
      // hand the visitor a clean calculator
      // (switched on afresh, so a passcode the hand was half-way through isn't left behind)
      if (this.touched) { this.dev.reset(); this.onDevice('shift', false); }
    }
    onDevice(e, d) {
      if (e === 'press') this.flashKey(d);
      if (e === 'shift') { const k = this.querySelector('[data-key="shift"]'); if (k) k.setAttribute('aria-pressed', String(!!d)); }
      if (e === 'mode') { this.dataset.mode = d; this.say(d === 'ai' ? (S().modeAi || 'AI mode') : (S().modeCalc || 'Calculator mode')); this.dispatchEvent(new CustomEvent('tc:mode', { bubbles: true, detail: d })); }
      if (e === 'result' && d) this.say((S().result || 'Result [value]').replace('[value]', d));
      if (e === 'deck' && d === 'send') this.dispatchEvent(new CustomEvent('tc:send', { bubbles: true }));
    }
    say(t) { if (!this.live) return; this.live.textContent = ''; requestAnimationFrame(() => { this.live.textContent = t; }); }
    flashKey(k) {
      const b = this.querySelector(`[data-key="${CSS.escape(k)}"]`); if (!b || reduced()) return;
      b.classList.add('is-pressed'); clearTimeout(b._t); b._t = setTimeout(() => b.classList.remove('is-pressed'), 120);
    }
    onKey(e) {
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      if (e.target.closest('a, input, textarea, select')) return; // links (the skip link) and fields keep their keys
      const k = e.key, deck = this.dev.deckMode;
      // Enter/Space on a focused key presses it, unless the visitor is typing: then Enter is EXE.
      if (e.target.closest('button') && (k === ' ' || (k === 'Enter' && !this.typing))) return;
      this.typing = k !== 'Enter';
      const map = { Enter: 'exe', Backspace: 'del', Escape: deck ? 'back' : 'ac', Delete: 'ac', ArrowUp: 'up', ArrowDown: 'down', ArrowLeft: 'left', ArrowRight: 'right', PageUp: 'pgup', PageDown: 'pgdn', Home: 'home' };
      // In the Deck, typed letters go to its text fields; digits are keys (they type digits there too).
      if (deck && k.length === 1 && !/\d/.test(k)) { e.preventDefault(); this.dev.typeChar(k); return; }
      Object.assign(map, { '=': 'exe', '*': '*', x: '*', '/': '/', '+': '+', '-': '-', '(': '(', ')': ')', '.': '.', '^': 'pow' });
      const key = map[k] || (/^\d$/.test(k) ? k : null);
      if (key) { e.preventDefault(); this.dev.press(key); }
    }
    /* The "Try asking" chips: real key presses on the Deck, to that example's chat. */
    async demoAsk(index) {
      this.stopAttract();
      if (this.asking) return; this.asking = true;
      const d = this.dev, gap = (ms) => d.sleep(ms);
      try {
        await d.loadDeck();
        if (!d.deckMode) { // the passcode, then OK, and the unlock animation plays through
          await d.press('ac'); for (const k of '1234') { await gap(140); await d.press(k); }
          await gap(220); await d.press('ok');
          for (let t = 0; t < 40 && d.unlocking(); t++) await gap(100);
          await gap(200);
        }
        if (d.screen() === SCREEN.LOCK) { for (const k of '1234') { await d.press(k); await gap(140); } await d.press('exe'); await gap(400); }
        if (d.screen() !== SCREEN.HOME) { await d.press('home'); await gap(300); }
        if (d.screen() === SCREEN.HOME) { await d.press('1'); await gap(500); }
        if (d.screen() !== SCREEN.CHAT_LIST) return;
        for (let k = 0; k < 4; k++) await d.press('pgup');
        for (let k = 0; k <= index; k++) { await gap(160); await d.press('down'); }
        await gap(250); await d.press('exe');
      } finally { this.asking = false; }
    }
  }

  /* ---------------- <tc-screen> ---------------- */
  // The chats a screen's Deck has saved: its own examples first (the scenes pick them by number),
  // then the page's others, then a few stock ones so the chat list is never empty.
  const STOCK = [
    { q: 'Solve x^2 - 5x + 6 = 0', a: 'Factorise: (x - 2)(x - 3) = 0, so x = 2 or x = 3.', c: 1 },
    { q: 'Summarise photosynthesis in two lines', a: 'Plants use light energy to turn carbon dioxide and water into glucose and oxygen. It happens in the chloroplasts.', c: 1 },
    { q: 'Main causes of WW1?', a: 'Militarism, alliances, imperialism and nationalism. The trigger was the assassination of Archduke Franz Ferdinand in 1914.', c: 1 },
    { q: 'Define kinetic energy', a: 'The energy an object has because it is moving: KE = 1/2 m v^2.', c: 1 },
  ];
  function screenExamples(el) {
    const out = [], seen = new Set();
    const add = (list) => { for (const e of list || []) if (e && e.q && !seen.has(e.q)) { seen.add(e.q); out.push(e); } };
    add(readExamples(el));
    document.querySelectorAll('script[data-examples]').forEach((s) => { try { add(JSON.parse(s.textContent)); } catch {} });
    if (out.length < 4) add(STOCK);
    return out;
  }

  class TCScreen extends HTMLElement {
    connectedCallback() {
      if (this.lcd) return;
      const canvas = this.querySelector('canvas');
      const scene = this.getAttribute('scene');
      const w = +this.getAttribute('width') || 192, h = +this.getAttribute('height') || 70;
      this.lcd = new LCD(canvas, w, h);
      // the credit readout is only drawn; every other screen is a real calculator
      this.dev = scene === 'credit' ? { lcd: this.lcd } : new RealCalc(this.lcd, { examples: screenExamples(this) });
      this.runner = new Runner(this.dev);
      this.data = Object.assign({}, this.dataset);
      if (this.data.index) this.data.index = +this.data.index;
      if (this.dev.render) { this.dev.visible = false; this.dev.render(); }
      const io = new IntersectionObserver((ents) => {
        for (const en of ents) {
          if (this.dev.render) this.dev.visible = en.isIntersecting;
          if (!scene || this.hasAttribute('manual')) continue;
          if (en.isIntersecting && !this.playing) { this.playing = true; this.runner.play(scene, this.data, { loop: this.hasAttribute('loop') }); }
          else if (!en.isIntersecting && this.playing && this.hasAttribute('loop')) { this.playing = false; this.runner.stop(); }
        }
      }, { threshold: 0.35 });
      io.observe(this);
      if (document.fonts && document.fonts.ready) document.fonts.ready.then(() => this.lcd.resize());
    }
    play(scene, data = {}, opts) { return this.runner.play(scene, Object.assign({}, this.data, data), opts); }
  }

  customElements.define('tc-calculator', TCCalculator);
  customElements.define('tc-screen', TCScreen);
  TC.LCD = LCD; TC.RealCalc = RealCalc; TC.scenes = SCENES;
})();
