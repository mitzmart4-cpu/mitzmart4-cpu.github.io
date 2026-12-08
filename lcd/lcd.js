/* ThinkCalc LCD engine.
   - LCD: a 1-bit framebuffer drawn like a real reflective dot-matrix screen,
     using the calculator's own pixel fonts (lcd-fonts.js).
   - Device: the calculator's behaviour: a working scientific calculator, the
     passcode screen, and the AI mode with scripted example conversations.
   - <tc-calculator>: the clickable calculator. <tc-screen>: a screen that plays
     a named scene (used by the story, feature tiles, credit, 404, empty cart).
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
      if ('ResizeObserver' in window) new ResizeObserver(() => this.resize()).observe(canvas);
    }
    colors() {
      const cs = getComputedStyle(this.canvas);
      return { bg: cs.getPropertyValue('--c-lcd-bg').trim() || '#C3CCB1', ink: cs.getPropertyValue('--c-lcd-ink').trim() || '#16211A' };
    }
    resize() {
      const r = this.canvas.getBoundingClientRect();
      if (!r.width) return;
      const dpr = Math.min(window.devicePixelRatio || 1, 2.5);
      const scale = Math.max(2, Math.round((r.width * dpr) / this.w));
      if (scale === this.scale) return;
      this.scale = scale;
      this.canvas.width = this.w * scale; this.canvas.height = this.h * scale;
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
      if (!this.scale) return;
      const { ctx, w, h, scale: s } = this;
      const c = this.colors();
      if (!this.ghost || this.ghostKey !== c.bg + c.ink) {
        const g = document.createElement('canvas'); g.width = w * s; g.height = h * s;
        const gx = g.getContext('2d');
        const grad = gx.createLinearGradient(0, 0, 0, h * s);
        grad.addColorStop(0, c.bg); grad.addColorStop(1, shade(c.bg, -0.06));
        gx.fillStyle = grad; gx.fillRect(0, 0, w * s, h * s);
        gx.globalAlpha = 0.07; gx.fillStyle = c.ink;
        const d = s * 0.84;
        for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) gx.fillRect(x * s + (s - d) / 2, y * s + (s - d) / 2, d, d);
        this.ghost = g; this.ghostKey = c.bg + c.ink;
      }
      ctx.globalAlpha = 1; ctx.drawImage(this.ghost, 0, 0);
      const d = s * 0.86, o = (s - d) / 2, sh = Math.max(1, s * 0.28);
      ctx.fillStyle = c.ink;
      ctx.globalAlpha = 0.16; // pixel shadow on the backplane
      for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (this.buf[y * w + x]) ctx.fillRect(x * s + o + sh, y * s + o + sh, d, d);
      ctx.globalAlpha = 0.94;
      for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (this.buf[y * w + x]) ctx.fillRect(x * s + o, y * s + o, d, d);
      ctx.globalAlpha = 1;
    }
  }
  function shade(hex, amt) {
    const m = /^#?([\da-f]{2})([\da-f]{2})([\da-f]{2})$/i.exec(hex); if (!m) return hex;
    const f = (v) => Math.max(0, Math.min(255, Math.round(parseInt(v, 16) * (1 + amt))));
    return `rgb(${f(m[1])},${f(m[2])},${f(m[3])})`;
  }

  /* ---------------- Photo for the camera scenes (drawn + dithered) ---------------- */
  function photoBits(w, h, text = '3x - 7 = 11', jitter = 0) {
    const c = document.createElement('canvas'); c.width = w * 3; c.height = h * 3;
    const g = c.getContext('2d');
    const grd = g.createLinearGradient(0, 0, c.width, c.height); grd.addColorStop(0, '#d8d8d8'); grd.addColorStop(1, '#8a8a8a');
    g.fillStyle = grd; g.fillRect(0, 0, c.width, c.height);
    g.save(); g.translate(c.width * 0.08 + jitter, c.height * 0.12); g.rotate(-0.06);
    g.fillStyle = '#f4f4f0'; g.fillRect(0, 0, c.width * 0.86, c.height * 0.82);
    g.strokeStyle = 'rgba(70,90,160,.45)'; g.lineWidth = 2;
    for (let y = c.height * 0.18; y < c.height * 0.8; y += c.height * 0.16) { g.beginPath(); g.moveTo(0, y); g.lineTo(c.width * 0.86, y); g.stroke(); }
    g.fillStyle = '#111'; g.font = `600 ${Math.round(c.height * 0.2)}px "Segoe Print","Bradley Hand","Comic Sans MS",cursive`;
    g.fillText(norm(text), c.width * 0.06, c.height * 0.44);
    g.font = `${Math.round(c.height * 0.12)}px "Segoe Print","Bradley Hand",cursive`;
    g.fillText('Q4.', c.width * 0.06, c.height * 0.2);
    g.restore();
    const src = g.getImageData(0, 0, c.width, c.height).data;
    const lum = new Float32Array(w * h);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      let sum = 0;
      for (let j = 0; j < 3; j++) for (let i = 0; i < 3; i++) { const k = ((y * 3 + j) * c.width + (x * 3 + i)) * 4; sum += src[k] * 0.3 + src[k + 1] * 0.59 + src[k + 2] * 0.11; }
      lum[y * w + x] = sum / 9 / 255;
    }
    const out = new Uint8Array(w * h); // Floyd–Steinberg, ink = dark
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const i = y * w + x, old = lum[i], nv = old < 0.55 ? 0 : 1, err = old - nv;
      out[i] = nv ? 0 : 1;
      if (x + 1 < w) lum[i + 1] += err * 7 / 16;
      if (y + 1 < h) { if (x) lum[i + w - 1] += err * 3 / 16; lum[i + w] += err * 5 / 16; if (x + 1 < w) lum[i + w + 1] += err / 16; }
    }
    return out;
  }

  /* ---------------- Calculator maths ---------------- */
  const D2R = Math.PI / 180;
  const FUNCS = {
    'sin(': (x) => Math.sin(x * D2R), 'cos(': (x) => Math.cos(x * D2R), 'tan(': (x) => { const r = Math.tan(x * D2R); if (Math.abs(r) > 1e15) throw 'math'; return r; },
    'sin⁻¹(': (x) => Math.asin(x) / D2R, 'cos⁻¹(': (x) => Math.acos(x) / D2R, 'tan⁻¹(': (x) => Math.atan(x) / D2R,
    'log(': Math.log10, 'ln(': Math.log, '√(': Math.sqrt, '∛(': Math.cbrt, '10^(': (x) => 10 ** x, 'e^(': Math.exp,
  };
  function evaluate(tokens, ans) {
    let i = 0;
    const peek = () => tokens[i], next = () => tokens[i++];
    const startsPrimary = (t) => t != null && (/^[\d.]$/.test(t) || t === '(' || t === 'π' || t === 'e' || t === 'Ans' || FUNCS[t]);
    function number() {
      let s = ''; while (/^[\d.]$/.test(peek() || '')) s += next();
      if ((s.match(/\./g) || []).length > 1 || s === '.') throw 'syntax';
      let v = parseFloat(s);
      if (peek() === 'E') { next(); let sign = 1; if (peek() === '-') { next(); sign = -1; } let e = ''; while (/^\d$/.test(peek() || '')) e += next(); if (!e) throw 'syntax'; v *= 10 ** (sign * +e); }
      return v;
    }
    function primary() {
      const t = peek();
      if (t == null) throw 'syntax';
      if (/^[\d.]$/.test(t)) return number();
      if (t === 'π') { next(); return Math.PI; }
      if (t === 'e') { next(); return Math.E; }
      if (t === 'Ans') { next(); return ans; }
      if (t === '(' || FUNCS[t]) {
        next(); const v = expr();
        if (peek() === ')') next(); else if (peek() != null) throw 'syntax';
        return FUNCS[t] ? FUNCS[t](v) : v;
      }
      throw 'syntax';
    }
    function postfix() {
      let v = primary();
      for (;;) {
        const t = peek();
        if (t === '²') { next(); v = v * v; } else if (t === '³') { next(); v = v * v * v; }
        else if (t === '⁻¹') { next(); if (v === 0) throw 'math'; v = 1 / v; } else if (t === '%') { next(); v = v / 100; } else break;
      }
      return v;
    }
    function power() { const b = postfix(); if (peek() === '^(') { next(); const e = expr(); if (peek() === ')') next(); return b ** e; } return b; }
    function unary() { if (peek() === '-') { next(); return -unary(); } if (peek() === '+') { next(); return unary(); } return power(); }
    function term() {
      let v = unary();
      for (;;) {
        const t = peek();
        if (t === '×') { next(); v *= unary(); } else if (t === '÷') { next(); const d = unary(); if (d === 0) throw 'math'; v /= d; }
        else if (startsPrimary(t)) { v *= unary(); } else break;
      }
      return v;
    }
    function expr() { let v = term(); for (;;) { const t = peek(); if (t === '+') { next(); v += term(); } else if (t === '-') { next(); v -= term(); } else break; } return v; }
    const v = expr();
    if (i < tokens.length) throw 'syntax';
    if (!isFinite(v) || Number.isNaN(v)) throw 'math';
    return v;
  }
  function fmt(v) {
    if (Math.abs(v) < 1e-12) return '0';
    const a = Math.abs(v);
    if (a >= 1e10 || a < 1e-9) { const [m, e] = v.toExponential(8).split('e'); return `${parseFloat(m)}E${parseInt(e, 10)}`; }
    let s = parseFloat(v.toPrecision(10)).toString();
    if (s.length > 12) s = parseFloat(v.toPrecision(8)).toString();
    return s;
  }

  /* ---------------- Device (the calculator's behaviour) ---------------- */
  const KEY_TOKENS = { '*': '×', '/': '÷', '-': '-', '+': '+', '(': '(', ')': ')', '.': '.', pi: 'π', e: 'e', ans: 'Ans', exp: 'E', sq: '²', inv: '⁻¹', '%': '%', pow: '^(',
    sin: 'sin(', cos: 'cos(', tan: 'tan(', log: 'log(', ln: 'ln(', sqrt: '√(' };
  const SHIFT_TOKENS = { sin: 'sin⁻¹(', cos: 'cos⁻¹(', tan: 'tan⁻¹(', log: '10^(', ln: 'e^(', sqrt: '∛(', sq: '³' };
  const SHOW = { '^(': '^(', 'E': 'E' };

  class Device {
    constructor(lcd, opts = {}) {
      this.lcd = lcd; this.opts = opts;
      this.examples = opts.examples || [];
      this.ai = TC.aiName || 'ChatGPT';
      this.balance = parseCredit(TC.credit || '£5');
      this.currency = (String(TC.credit || '£').match(/^[^\d]*/) || ['£'])[0] || '£';
      this.listeners = [];
      this.reset();
    }
    on(fn) { this.listeners.push(fn); }
    emit(e, d) { for (const f of this.listeners) f(e, d); }
    reset() {
      this.mode = 'calc'; this.shift = false;
      this.calc = { tokens: [], result: null, error: null, ans: 0, done: false };
      this.list = { sel: 1 };
      this.chat = { log: [], input: '', busy: false, scroll: null };
      this.camera = null; this.lock = { n: 0 };
      this.render();
    }
    money(p) { return p < 100 ? `${p}p` : `${this.currency}${(p / 100).toFixed(2)}`; }
    bal() { return `${this.currency}${(this.balance / 100).toFixed(2)}`; }

    /* -- input -- */
    async press(key, { fromUser = false } = {}) {
      this.emit('press', key);
      if (this.mode === 'lock') return;
      if (this.mode === 'chat' && this.chat.busy && !['ac', 'shift', 'ok'].includes(key)) return;
      if (key === 'shift') { this.shift = !this.shift; this.emit('shift', this.shift); this.render(); return; }
      if (this.shift && key === 'ok') { this.shift = false; this.emit('shift', false); return this.toggleMode(); }
      const shifted = this.shift; if (shifted) { this.shift = false; this.emit('shift', false); }
      if (this.mode === 'calc') return this.calcKey(key, shifted);
      if (this.mode === 'list') return this.listKey(key);
      if (this.mode === 'chat') return this.chatKey(key, fromUser);
    }
    async toggleMode() {
      if (this.mode === 'calc') {
        this.mode = 'lock'; this.lock.n = 0; this.render();
        for (let k = 1; k <= 4; k++) { await this.sleep(reduced() ? 0 : 140); this.lock.n = k; this.render(); }
        await this.sleep(reduced() ? 0 : 220);
        this.mode = this.chat.log.length ? 'chat' : 'list'; this.render();
        this.emit('mode', 'ai');
      } else {
        this.mode = 'calc'; this.render(); this.emit('mode', 'calc');
      }
    }
    calcKey(key, shifted) {
      const c = this.calc;
      if (key === 'ac') { c.tokens = []; c.result = null; c.error = null; c.done = false; return this.render(); }
      if (c.error) { if (key === 'left' || key === 'right' || key === 'del') { c.error = null; return this.render(); } return; }
      if (key === 'del') { if (c.done) { c.done = false; c.result = null; } c.tokens.pop(); return this.render(); }
      if (key === '=' || key === 'ok') {
        if (!c.tokens.length) return;
        try { const v = evaluate(c.tokens, c.ans); c.ans = v; c.result = fmt(v); c.done = true; this.emit('result', c.result); }
        catch (e) { c.error = e === 'math' ? (S().mathError || 'Math ERROR') : (S().syntaxError || 'Syntax ERROR'); c.result = null; }
        return this.render();
      }
      const tok = (shifted && SHIFT_TOKENS[key]) || KEY_TOKENS[key] || (/^\d$/.test(key) ? key : null);
      if (!tok) return;
      if (c.done) { // a new entry after a result: operators continue from Ans
        c.done = false; c.result = null;
        c.tokens = ['+', '-', '×', '÷', '²', '³', '⁻¹', '^(', '%'].includes(tok) ? ['Ans'] : [];
      }
      if (c.tokens.length < 60) c.tokens.push(tok);
      this.render();
    }
    listKey(key) {
      const n = this.examples.length + 1;
      if (key === 'up') this.list.sel = (this.list.sel - 1 + n) % n;
      else if (key === 'down') this.list.sel = (this.list.sel + 1) % n;
      else if (/^[1-9]$/.test(key) && +key < n) { this.list.sel = +key; return this.ask(+key - 1); }
      else if (key === 'ok' || key === '=') { return this.list.sel === 0 ? this.openChat() : this.ask(this.list.sel - 1); }
      else if (key === 'ac') { /* stays */ }
      this.render();
    }
    openChat() { this.chat.log = []; this.chat.input = ''; this.mode = 'chat'; this.render(); }
    chatKey(key, fromUser) {
      const ch = this.chat;
      if (key === 'ac') { ch.cancel = true; ch.busy = false; ch.log = []; ch.input = ''; this.mode = 'list'; return this.render(); }
      if (key === 'up') { ch.scroll = Math.max(0, (ch.scroll ?? this.maxScroll()) - 1); return this.render(); }
      if (key === 'down') { const m = this.maxScroll(); ch.scroll = Math.min(m, (ch.scroll ?? m) + 1); if (ch.scroll === m) ch.scroll = null; return this.render(); }
      if (key === 'del') { ch.input = ch.input.slice(0, -1); return this.render(); }
      if (key === '=' || key === 'ok') { if (ch.input.trim()) return this.send(ch.input.trim()); return; }
      const t = key.length === 1 ? key : (KEY_TOKENS[key] || '');
      if (t && ch.input.length < 90) { ch.input += t === '×' ? '*' : t; this.render(); }
    }
    typeChar(ch) { if (this.mode === 'chat' && !this.chat.busy && this.chat.input.length < 90) { this.chat.input += ch; this.render(); } }

    /* -- AI mode -- */
    async ask(index, { photo = false } = {}) {
      const ex = this.examples[index]; if (!ex) return;
      this.mode = 'chat'; this.chat.log = []; this.chat.input = ''; this.chat.scroll = null;
      const q = photo ? `(photo) ${ex.q}` : ex.q;
      if (!photo && !reduced()) { // type the question into the box first
        for (const ch of q) { if (this.chat.cancel) return; this.chat.input += ch; this.render(); await this.sleep(16 + Math.random() * 24); }
        await this.sleep(240);
      }
      return this.reply(q, ex.a, ex.c);
    }
    async send(text) {
      const idx = this.examples.findIndex((e) => e.q.toLowerCase() === text.toLowerCase());
      return this.reply(text, idx >= 0 ? this.examples[idx].a : (S().reply || 'This is a demo.'), idx >= 0 ? this.examples[idx].c : 0);
    }
    async reply(q, answer, costPence) {
      const ch = this.chat; ch.cancel = false; ch.busy = true; ch.input = ''; ch.scroll = null;
      ch.log.push({ who: 'me', text: q });
      const entry = { who: 'ai', text: '' }; ch.log.push(entry);
      this.render();
      if (!reduced()) { for (let k = 0; k < 6; k++) { if (ch.cancel) return; ch.thinking = k % 4; this.render(); await this.sleep(150); } }
      ch.thinking = null;
      if (reduced()) entry.text = answer;
      else {
        const parts = answer.split(/(\s+)/);
        for (const p of parts) { if (ch.cancel) return; entry.text += p; this.render(); await this.sleep(p.trim() ? 22 + Math.min(60, p.length * 5) : 0); }
      }
      const cost = Math.max(0, Math.round(+costPence || 0));
      if (cost) { this.balance = Math.max(0, this.balance - cost); ch.log.push({ who: 'cost', text: (S().left || '[cost] · [balance] left').replace('[cost]', `-${this.money(cost)}`).replace('[balance]', this.bal()) }); }
      ch.busy = false; this.render();
      this.emit('answer', answer);
    }
    sleep(ms) { return new Promise((r) => setTimeout(r, ms)); }

    /* -- rendering -- */
    chatLines() {
      const L = this.lcd, out = [];
      this.chat.log.forEach((e, i) => {
        if (e.who === 'me') { if (i) out.push({ t: '' }); for (const l of L.wrap(e.text, L.w - 6)) out.push({ t: l, inv: true }); out.push({ t: '' }); }
        else if (e.who === 'ai') { const lines = L.wrap(e.text, L.w - 6); for (const l of lines) out.push({ t: l }); }
        else out.push({ t: e.text, small: true });
      });
      return out;
    }
    maxScroll() { return Math.max(0, this.chatLines().length - 5); }
    render() {
      const L = this.lcd; L.clear();
      const m = this.mode;
      if (m === 'calc') this.drawCalc();
      else if (m === 'lock') this.drawLock();
      else if (m === 'list') this.drawList();
      else if (m === 'chat') this.drawChat();
      else if (m === 'custom' && this.customDraw) this.customDraw(L);
      L.flush();
      this.emit('render', m);
    }
    drawCalc() {
      const L = this.lcd, c = this.calc;
      // icon strip
      if (this.shift) { L.fill(1, 0, 7, 8); L.text('S', 2, 1, '5x7', 0); }
      L.text('D', 12, 1, '5x7'); L.text('Math', 20, 1, '4x6');
      L.rect(L.w - 12, 1, 9, 6); L.fill(L.w - 3, 3, 1, 2); L.fill(L.w - 10, 3, 6, 2);
      // expression (shows the tail when it is long)
      let s = c.tokens.map((t) => SHOW[t] || t).join('');
      const maxW = L.w - 4;
      let shown = s; while (L.measure(shown) > maxW) shown = shown.slice(1);
      const ex = L.text(shown, 2, 13);
      if (!c.done && !c.error) L.vline(ex + 1, 12, 10);
      if (c.error) { L.text(c.error, 2, 34); L.text('[AC] Cancel', 2, 48, '5x7'); L.text('[<][>] Goto', 2, 58, '5x7'); }
      else if (c.result != null) L.textR(c.result, L.w - 3, 50, '9x15B');
      else if (!c.tokens.length) L.textR('0', L.w - 3, 50, '9x15B');
    }
    drawLock() {
      const L = this.lcd; L.titleBar('ThinkCalc');
      L.textC(S().passcode || 'Enter passcode', 18);
      for (let k = 0; k < 4; k++) { const x = 60 + k * 19; L.rect(x, 32, 14, 16); if (k < this.lock.n) L.fill(x + 4, 37, 6, 6); }
      L.footer('EXE: open', 'AC: back');
    }
    drawList() {
      const L = this.lcd; L.titleBar(this.ai, this.bal());
      const items = [S().newChat || '+ New chat', ...this.examples.map((e, i) => `${i + 1} ${e.q}`)];
      const vis = 5, sel = this.list.sel, top = Math.max(0, Math.min(sel - 2, items.length - vis));
      for (let k = 0; k < vis && top + k < items.length; k++) {
        const idx = top + k, y = 11 + k * 10; let t = items[idx];
        while (L.measure(t) > L.w - 8) t = t.slice(0, -2) + '.';
        if (idx === sel) { L.fill(0, y, L.w - 4, 10); L.text(t, 2, y + 1, '6x10', 0); } else L.text(t, 2, y + 1);
      }
      if (items.length > vis) { const h = Math.max(6, Math.round(50 * vis / items.length)); const y = 11 + Math.round((50 - h) * top / (items.length - vis)); L.vline(L.w - 2, y, h); }
      L.footer(S().pick || 'OK: ask', S().back || 'AC: back');
    }
    drawChat() {
      const L = this.lcd, ch = this.chat; L.titleBar(this.ai, this.bal());
      const lines = this.chatLines(), vis = 5;
      const top = ch.scroll ?? Math.max(0, lines.length - vis);
      for (let k = 0; k < vis && top + k < lines.length; k++) {
        const ln = lines[top + k], y = 11 + k * 10;
        if (ln.inv) { L.fill(0, y, L.w - 4, 10); L.text(ln.t, 2, y + 1, '6x10', 0); }
        else if (ln.small) L.textR(ln.t, L.w - 5, y + 2, '4x6');
        else L.text(ln.t, 2, y + 1);
      }
      if (ch.thinking != null) { const y = 11 + Math.min(lines.length - top, vis - 1) * 10; for (let d = 0; d < 3; d++) if (d <= ch.thinking - 1 || ch.thinking === 0 && d === 0) L.fill(4 + d * 6, y + 5, 3, 3); }
      if (lines.length > vis) { const h = Math.max(5, Math.round(50 * vis / lines.length)); const y = 11 + Math.round((50 - h) * top / Math.max(1, lines.length - vis)); L.vline(L.w - 2, y, h); }
      // input line
      L.hline(0, L.h - 11, L.w);
      let inp = ch.input; while (L.measure(inp) > L.w - 30) inp = inp.slice(1);
      const x = L.text(inp, 1, L.h - 9);
      if (!ch.busy) L.vline(x + 1, L.h - 10, 10);
      L.textR('Abc', L.w - 1, L.h - 9);
    }
  }
  function parseCredit(s) { const n = parseFloat(String(s).replace(/[^\d.]/g, '')); return Math.round((isNaN(n) ? 5 : n) * 100); }

  /* ---------------- Scenes (for <tc-screen> and the story) ---------------- */
  const wait = (run, ms) => new Promise((res, rej) => { if (run.stop) return rej('stop'); const t = setTimeout(() => run.stop ? rej('stop') : res(), run.instant ? 0 : ms); run.timers.push(t); });
  async function pressSeq(dev, run, keys, gap = 170) { for (const k of keys) { await wait(run, gap); await dev.press(k); } }

  const SCENES = {
    async calc(dev, run) {
      dev.mode = 'calc'; dev.calc = { tokens: [], result: null, error: null, ans: 0, done: false }; dev.render();
      await pressSeq(dev, run, ['sqrt', '1', '4', '4', ')', '+', '3', 'sq'], 210);
      await wait(run, 500); await dev.press('=');
      await wait(run, 2600);
      await pressSeq(dev, run, ['ac', 'sin', '3', '0', ')', '*', '4'], 200);
      await wait(run, 400); await dev.press('=');
    },
    async switch(dev, run) {
      if (dev.mode !== 'calc') { dev.mode = 'calc'; dev.calc = { tokens: ['√(', '1', '4', '4', ')', '+', '3', '²'], result: '21', done: true, error: null, ans: 21 }; dev.render(); }
      await wait(run, 700); await dev.press('shift'); await wait(run, 450);
      dev.chat.log = []; await dev.press('ok');
      dev.list.sel = 1; dev.render();
      for (let k = 0; k < 3; k++) { await wait(run, 650); await dev.press('down'); }
    },
    async chat(dev, run, data) {
      dev.mode = 'list'; dev.list.sel = (data.index || 0) + 1; dev.render();
      await wait(run, 500);
      if (run.instant) { dev.chat.log = []; await dev.reply(dev.examples[data.index || 0]?.q || '', dev.examples[data.index || 0]?.a || '', dev.examples[data.index || 0]?.c); return; }
      await dev.ask(data.index || 0);
    },
    async photo(dev, run, data) {
      const L = dev.lcd, W = 96, H = L.h;
      dev.mode = 'custom';
      let bits = photoBits(W, H, data.photoText), flash = false, snapped = false;
      dev.customDraw = () => {
        L.blit(bits, W, H, 0, 0); L.vline(W, 0, H);
        L.text('Camera', W + 6, 2); L.hline(W + 4, 12, L.w - W - 4);
        if (!snapped) { L.text('EXE: snap', W + 6, 18); L.text('AC:  back', W + 6, 29); L.text('Fill the', W + 6, 45, '5x7'); L.text('frame.', W + 6, 54, '5x7'); }
        else { L.text('Photo', W + 6, 18); L.text('taken', W + 6, 29); L.text('Sending...', W + 6, 49, '5x7'); }
        if (flash) L.fill(0, 0, W, H, 2);
      };
      dev.render();
      if (!run.instant) for (let k = 0; k < 7; k++) { await wait(run, 260); bits = photoBits(W, H, data.photoText, (k % 3 - 1) * 2); dev.render(); }
      snapped = true; flash = true; dev.render(); await wait(run, 90); flash = false; dev.render();
      await wait(run, 900);
      dev.mode = 'chat'; dev.customDraw = null;
      const ex = dev.examples[data.index || 0] || { q: 'Solve this', a: '' };
      dev.chat.log = [];
      await dev.reply(`(photo) ${data.prompt || ex.q}`, ex.a, ex.c);
    },
    async balance(dev, run) {
      const L = dev.lcd; dev.mode = 'custom';
      let shown = dev.balance + 6;
      dev.customDraw = () => { L.titleBar('Balance & usage'); L.textC(`${dev.currency}${(shown / 100).toFixed(2)}`, 20, '9x15B'); L.textC('Last answer: 1p', 40, '5x7'); L.footer('Top up: thinkcalc', ''); };
      dev.render();
      while (!run.instant && shown > dev.balance) { await wait(run, 700); shown -= 1; dev.render(); }
      shown = dev.balance; dev.render();
    },
    async lock(dev, run) {
      dev.mode = 'lock'; dev.lock.n = 0; dev.render();
      for (;;) { for (let k = 1; k <= 4; k++) { await wait(run, 380); dev.lock.n = k; dev.render(); } if (run.instant) return; await wait(run, 1400); dev.lock.n = 0; dev.render(); }
    },
    async chats(dev, run) {
      const L = dev.lcd; dev.mode = 'custom'; let sel = 0;
      const items = ['+ New chat', 'Quadratics homework', 'Photosynthesis notes', 'Causes of WW1', 'Spanish: preterite'];
      dev.customDraw = () => { L.titleBar(dev.ai, dev.bal()); items.forEach((t, k) => { const y = 11 + k * 10; if (k === sel) { L.fill(0, y, L.w - 4, 10); L.text(t, 2, y + 1, '6x10', 0); } else L.text(t, 2, y + 1); }); L.footer('OK: open', 'DEL: delete'); };
      dev.render();
      for (;;) { if (run.instant) return; await wait(run, 1100); sel = (sel + 1) % items.length; dev.render(); }
    },
    async wifi(dev, run) {
      const L = dev.lcd; dev.mode = 'custom'; let k = 0;
      dev.customDraw = () => { L.titleBar('Wi-Fi'); L.text('Connected to', 2, 14); L.text('"Phone hotspot"', 2, 26); const bars = run.instant ? 4 : (k % 5); for (let i = 0; i < 4; i++) { const h = 3 + i * 3; if (i < bars) L.fill(150 + i * 7, 40 - h, 5, h); else L.rect(150 + i * 7, 40 - h, 5, h); } L.text('or any home Wi-Fi', 2, 44, '5x7'); L.footer('EXE: OK'); };
      dev.render();
      for (;;) { if (run.instant) return; await wait(run, 420); k++; dev.render(); }
    },
    async battery(dev, run) {
      const L = dev.lcd; dev.mode = 'custom'; let p = 72;
      dev.customDraw = () => { L.titleBar('Battery'); L.rect(40, 18, 100, 28); L.fill(140, 26, 4, 12); L.fill(43, 21, Math.round(94 * p / 100), 22); L.textC(`${p}%`, 50, '6x10'); L.footer('USB-C: charging'); };
      dev.render();
      for (;;) { if (run.instant) { p = 100; dev.render(); return; } await wait(run, 260); p = p >= 100 ? 72 : p + 1; dev.render(); }
    },
    async update(dev, run) {
      const L = dev.lcd; dev.mode = 'custom'; let p = 0;
      dev.customDraw = () => { L.titleBar('Updates'); if (p < 100) { L.text('Installing update', 2, 16); L.rect(2, 30, L.w - 4, 10); L.fill(4, 32, Math.round((L.w - 8) * p / 100), 6); L.text(`${p}%`, 2, 46, '5x7'); } else { L.text('Up to date.', 2, 16); L.text('New features arrive', 2, 30); L.text('over Wi-Fi.', 2, 40); } L.footer(p < 100 ? 'Please wait...' : 'EXE: OK'); };
      dev.render();
      for (;;) { if (run.instant) { p = 100; dev.render(); return; } await wait(run, 70); p += 1; dev.render(); if (p >= 100) { await wait(run, 2600); p = 0; } }
    },
    async error404(dev, run) {
      const L = dev.lcd; dev.mode = 'custom'; let blink = true;
      dev.customDraw = () => { L.text('404÷0', 2, 13); L.text(S().mathError || 'Math ERROR', 2, 32); L.text('[AC] Cancel', 2, 48, '5x7'); L.text('[<][>] Goto', 2, 58, '5x7'); if (blink) L.vline(L.measure('404÷0') + 3, 12, 10); };
      dev.render();
      for (;;) { if (run.instant) return; await wait(run, 530); blink = !blink; dev.render(); }
    },
    async cart0(dev, run) {
      const L = dev.lcd; dev.mode = 'custom';
      dev.customDraw = () => { L.text('cart', 2, 13); L.textR('0', L.w - 3, 50, '9x15B'); L.text('D', 12, 1, '5x7'); };
      dev.render();
    },
    async credit(dev, run, data) {
      const L = dev.lcd; dev.mode = 'custom';
      const target = parseCredit(data.amount || TC.credit || '£5'); let v = run.instant ? target : 0;
      const cur = (String(data.amount || TC.credit || '£').match(/^[^\d]*/) || ['£'])[0];
      dev.customDraw = () => { L.text(data.label || 'BALANCE', 3, 2, '5x7'); L.textR(dev.ai.toUpperCase(), L.w - 3, 2, '4x6'); L.textC(`${cur}${(v / 100).toFixed(2)}`, 12, '9x15B', 1, 2); };
      dev.render();
      const steps = 38;
      for (let k = 1; k <= steps && v < target; k++) { await wait(run, 30); v = Math.round(target * (1 - Math.pow(1 - k / steps, 3))); dev.render(); }
      v = target; dev.render();
    },
  };

  class Runner { // plays one scene at a time on a device
    constructor(dev) { this.dev = dev; this.run = null; }
    stop() { if (this.run) { this.run.stop = true; this.run.timers.forEach(clearTimeout); this.dev.chat.cancel = true; } this.run = null; }
    async play(name, data = {}, { loop = false } = {}) {
      this.stop();
      const run = (this.run = { stop: false, timers: [], instant: reduced() });
      const fn = SCENES[name]; if (!fn) return;
      do {
        this.dev.chat.cancel = false;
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

  /* ---------------- <tc-calculator> ---------------- */
  class TCCalculator extends HTMLElement {
    connectedCallback() {
      if (this.dev) return;
      const canvas = this.querySelector('canvas[data-lcd]');
      this.lcd = new LCD(canvas);
      this.dev = new Device(this.lcd, { examples: readExamples(this) });
      this.runner = new Runner(this.dev);
      this.live = this.querySelector('[data-live]');
      this.dev.on((e, d) => this.onDevice(e, d));
      this.addEventListener('click', (e) => { const b = e.target.closest('[data-key]'); if (!b || !this.contains(b)) return; this.runner.stop(); this.dev.press(b.dataset.key, { fromUser: true }); });
      this.addEventListener('keydown', (e) => this.onKey(e));
      if (this.dataset.boot === 'ai') { this.dev.mode = 'list'; this.dataset.mode = 'ai'; }
      this.dev.render();
      if (document.fonts && document.fonts.ready) document.fonts.ready.then(() => this.lcd.resize());
    }
    onDevice(e, d) {
      if (e === 'press') this.flashKey(d);
      if (e === 'shift') { const k = this.querySelector('[data-key="shift"]'); if (k) k.setAttribute('aria-pressed', String(d)); }
      if (e === 'mode') { this.dataset.mode = d === 'ai' ? 'ai' : 'calc'; this.say(d === 'ai' ? (S().modeAi || '[ai] mode').replace('[ai]', this.dev.ai) : (S().modeCalc || 'Calculator mode')); this.dispatchEvent(new CustomEvent('tc:mode', { bubbles: true, detail: d })); }
      if (e === 'result') this.say((S().result || 'Result [value]').replace('[value]', d));
      if (e === 'answer') this.say(d);
    }
    say(t) { if (!this.live) return; this.live.textContent = ''; requestAnimationFrame(() => { this.live.textContent = t; }); }
    flashKey(k) {
      const b = this.querySelector(`[data-key="${CSS.escape(k)}"]`); if (!b || reduced()) return;
      b.classList.add('is-pressed'); clearTimeout(b._t); b._t = setTimeout(() => b.classList.remove('is-pressed'), 120);
    }
    onKey(e) {
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      if (e.target.closest('a, input, textarea, select')) return; // links (the skip link) and fields keep their keys
      const k = e.key, inChat = this.dev.mode === 'chat';
      const map = { Enter: '=', '=': '=', Backspace: 'del', Escape: 'ac', Delete: 'ac', ArrowUp: 'up', ArrowDown: 'down', ArrowLeft: 'left', ArrowRight: 'right', '*': '*', x: '*', '/': '/', '+': '+', '-': '-', '(': '(', ')': ')', '.': '.', '^': 'pow', '%': '%' };
      if (inChat && k.length === 1 && !/[\d]/.test(k)) { e.preventDefault(); this.dev.typeChar(k); return; }
      if (e.target.closest('button') && (k === 'Enter' || k === ' ')) return; // let buttons activate normally
      const key = map[k] || (/^\d$/.test(k) ? k : null);
      if (key) { e.preventDefault(); this.runner.stop(); this.dev.press(key, { fromUser: true }); }
    }
    async demoAsk(index) { // used by the "Try asking" chips
      this.runner.stop();
      const d = this.dev; d.chat.cancel = true; d.chat.busy = false;
      if (d.mode === 'calc') { await d.press('shift'); await d.sleep(reduced() ? 0 : 260); await d.press('ok'); }
      d.mode = 'list'; d.list.sel = index + 1; d.render(); await d.sleep(reduced() ? 0 : 350);
      d.chat.cancel = false;
      return d.ask(index);
    }
  }

  /* ---------------- <tc-screen> ---------------- */
  class TCScreen extends HTMLElement {
    connectedCallback() {
      if (this.lcd) return;
      const canvas = this.querySelector('canvas');
      const w = +this.getAttribute('width') || 192, h = +this.getAttribute('height') || 71;
      this.lcd = new LCD(canvas, w, h);
      this.dev = new Device(this.lcd, { examples: readExamples(this) });
      this.runner = new Runner(this.dev);
      this.data = Object.assign({}, this.dataset);
      if (this.data.index) this.data.index = +this.data.index;
      this.dev.mode = 'custom'; this.dev.customDraw = () => {}; this.dev.render();
      const scene = this.getAttribute('scene');
      if (scene && !this.hasAttribute('manual')) {
        const io = new IntersectionObserver((ents) => {
          for (const en of ents) {
            if (en.isIntersecting && !this.playing) { this.playing = true; this.runner.play(scene, this.data, { loop: this.hasAttribute('loop') }); }
            else if (!en.isIntersecting && this.playing && this.hasAttribute('loop')) { this.playing = false; this.runner.stop(); }
          }
        }, { threshold: 0.35 });
        io.observe(this);
      }
      if (document.fonts && document.fonts.ready) document.fonts.ready.then(() => this.lcd.resize());
    }
    play(scene, data = {}, opts) { return this.runner.play(scene, Object.assign({}, this.data, data), opts); }
  }

  customElements.define('tc-calculator', TCCalculator);
  customElements.define('tc-screen', TCScreen);
  TC.LCD = LCD; TC.Device = Device; TC.scenes = SCENES; TC.evaluate = evaluate;
})();
