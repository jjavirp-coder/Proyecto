/* Velas.js — librería propia de gráficos bursátiles. Sin dependencias, sobre canvas.
 *
 *   const g = new Velas(elemento, { precio: v => v.toFixed(2) + ' €' });
 *   g.datos([{ t, o, h, l, c, v, per }, …]);        // t en milisegundos, de antiguo a reciente
 *   g.pon({ tipo: 'velas', log: true, ma20: true, rsi: true });
 *   g.marcas([{ t, c, s, txt }, …]);              // señales bajo las velas: color, letra y texto al tocarlas
 *   g.patron({ curva, n, txt, x: [[t, precio], …] });  // figura dibujada sobre el precio; `n`, nivel que rompe
 *   g.ver(120);                                     // últimas 120 velas; g.ver() las muestra todas
 *
 * tipo: velas | huecas | barras | linea | area
 * capas: ma20, ma50, ma200, bol        paneles: vol, rsi, macd, per
 * Gestos: arrastrar mueve; pellizcar o Ctrl+rueda amplía; mantener pulsado muestra la cruz.
 * Teclado: ← → mueve, + − amplía, Inicio/Fin salta. g.dibujar(true) activa las líneas de tendencia.
 */
(function (global) {
  'use strict';
  const COLOR = { fondo: '#0a0c1d', reja: '#1b2044', texto: '#a3abd6', sube: '#1ff0b5', baja: '#ff4f8f', acento: '#29e0ff', cruz: '#c9d0ff',
    ma20: '#ffd447', ma50: '#29e0ff', ma200: '#c77dff', bol: '#7f8cff', per: '#ff9d5c', dibujo: '#ffd447' };
  const MES = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];
  const lim = (v, a, b) => Math.max(a, Math.min(b, v));

  const calc = {
    sma(c, n) { let s = 0; return c.map((v, i) => { s += v; if (i >= n) s -= c[i - n]; return i >= n - 1 ? s / n : null; }); },
    ema(c, n) { const k = 2 / (n + 1); let e = null, s = 0, j = 0; return c.map(v => { if (v == null) return null; if (e == null) { s += v; if (++j < n) return null; return e = s / n; } return e = v * k + e * (1 - k); }); },
    bol(c, n = 20, d = 2) { const m = calc.sma(c, n); return m.map((x, i) => { if (x == null) return null; let s = 0; for (let j = i - n + 1; j <= i; j++) s += (c[j] - x) ** 2; const z = d * Math.sqrt(s / n); return [x - z, x + z]; }); },
    rsi(c, n = 14) { let u = 0, d = 0; return c.map((v, i) => { if (!i) return null; const x = v - c[i - 1], a = Math.max(x, 0), b = Math.max(-x, 0); if (i <= n) { u += a / n; d += b / n; if (i < n) return null; } else { u = (u * (n - 1) + a) / n; d = (d * (n - 1) + b) / n; } return d ? 100 - 100 / (1 + u / d) : 100; }); },
    macd(c) { const a = calc.ema(c, 12), b = calc.ema(c, 26), m = c.map((_, i) => b[i] == null ? null : a[i] - b[i]), s = calc.ema(m, 9); return { m, s, h: m.map((v, i) => s[i] == null ? null : v - s[i]) }; },
  };
  const pasos = (a, b, n) => { const r = (b - a) / n || 1, e = 10 ** Math.floor(Math.log10(r)), k = r / e, p = (k < 1.5 ? 1 : k < 3.5 ? 2 : k < 7.5 ? 5 : 10) * e, o = []; for (let v = Math.ceil(a / p) * p; v <= b + p * 1e-6; v += p) o.push(v); return o; };

  class Velas {
    constructor(el, op = {}) {
      this.el = el; this.precio = op.precio || (v => v.toFixed(2)); this.corto = op.corto || this.precio;
      this.col = { ...COLOR, ...op.colores }; this.fuente = op.fuente || 'Poppins, system-ui, sans-serif';
      this.o = { tipo: 'velas', vol: true }; this.d = []; this.fin = 0; this.n = 100; this.cruz = null; this.lineas = []; this.medio = null; this.alDibujar = op.alDibujar;
      this.cv = document.createElement('canvas'); this.cv.tabIndex = 0; this.cv.setAttribute('role', 'img');
      this.cv.style.cssText = 'display:block;width:100%;height:100%;touch-action:pan-y;cursor:crosshair;user-select:none;-webkit-user-select:none;-webkit-touch-callout:none';
      el.append(this.cv); this.x = this.cv.getContext('2d');
      this.obs = new ResizeObserver(() => this.mide()); this.obs.observe(el);
      document.fonts?.ready.then(() => this.pinta()); this._gestos(); this.mide();
    }
    destruye() { this.obs.disconnect(); cancelAnimationFrame(this.raf); this.cv.remove(); }
    mide() { const r = this.el.getBoundingClientRect(), k = Math.min(global.devicePixelRatio || 1, 3); this.W = r.width; this.H = r.height; this.cv.width = r.width * k; this.cv.height = r.height * k; this.k = k; this._ya(); }
    datos(d) {
      this.d = d; const c = d.map(b => b.c);
      this.i = { ma20: calc.sma(c, 20), ma50: calc.sma(c, 50), ma200: calc.sma(c, 200), bol: calc.bol(c), rsi: calc.rsi(c), macd: calc.macd(c), per: d.map(b => b.per ?? null) };
      this.cruz = null; this._situa(); return this.ver(Math.min(this.n, d.length));
    }
    marcas(m) { this.mk = m; this._situa(); this.pinta(); return this; }
    patron(p) { this.pat = p; this.pinta(); return this; }
    // Cada marca, en su vela: el mismo día (o la siguiente sesión) en diario; la vela que la contiene en semanal y mensual.
    _situa() {
      const d = this.d; this.ms = []; if (!d.length || !this.mk) return;
      const largo = d.length > 1 && (d[d.length - 1].t - d[0].t) / (d.length - 1) > 4 * 864e5; let i = 0;
      for (const m of this.mk) { if (m.t < d[0].t) continue; while (i < d.length && d[i].t < m.t) i++; const j = i < d.length && d[i].t === m.t ? i : largo ? i - 1 : i; if (j >= 0 && j < d.length) this.ms.push({ ...m, i: j }); }
    }
    pon(o) { Object.assign(this.o, o); this.pinta(); return this; }
    ver(n) { this.n = lim(n || this.d.length, 8, Math.max(8, this.d.length)); this.fin = this.d.length; this.pinta(); return this; }
    amplia(f, px = this.W / 2) {
      const a = this._ini() + px / this._pw() * this.n, n = lim(this.n * f, 8, Math.max(8, this.d.length));
      this.fin = a + (this.fin - a) * n / this.n; this.n = n; this._borde(); this.pinta();
    }
    mueve(b) { this.fin += b; this._borde(); this.pinta(); }
    dibujar(si) { this.modo = si; this.medio = null; this.pinta(); }
    borraLineas() { this.lineas = []; this.medio = null; this.alDibujar?.(this.lineas); this.pinta(); }
    _borde() { this.fin = lim(this.fin, Math.min(this.n, this.d.length), this.d.length + this.n * .15); }
    _ini() { return this.fin - this.n; }
    _pw() { return this.W - this.eje; }
    get eje() { return this.W < 500 ? 58 : 72; }
    pinta() { if (this.raf) return; this.raf = requestAnimationFrame(() => { this.raf = 0; this._ya(); }); }

    _ya() {
      const { x, W, H, d, col, o } = this; if (!W || !H) return;
      x.setTransform(this.k, 0, 0, this.k, 0, 0); x.fillStyle = col.fondo; x.fillRect(0, 0, W, H);
      if (!d.length) return;
      const pw = this._pw(), a = this._ini(), bw = pw / this.n, X = i => (i - a + .5) * bw;
      const i0 = Math.max(0, Math.floor(a)), i1 = Math.min(d.length - 1, Math.ceil(this.fin)), f = 11; this.X = X; this.bw = bw;
      const txt = (s, px, py, c, al = 'left', pe = 500) => { x.font = `${pe} ${f}px ${this.fuente}`; x.textAlign = al; x.textBaseline = 'middle'; x.fillStyle = c; x.fillText(s, px, py); };
      const pan = ['rsi', 'macd', 'per'].filter(p => o[p]), ph = pan.length ? Math.min(110, (H - 24) * .5 / pan.length) : 0, mh = H - 24 - ph * pan.length;

      // Escala del precio
      let lo = Infinity, hi = -Infinity; const usa = v => { if (v != null) { if (v < lo) lo = v; if (v > hi) hi = v; } };
      const cie = o.tipo === 'linea' || o.tipo === 'area';
      for (let i = i0; i <= i1; i++) { usa(cie ? d[i].c : d[i].l); usa(cie ? d[i].c : d[i].h); for (const m of ['ma20', 'ma50', 'ma200']) if (o[m]) usa(this.i[m][i]); if (o.bol && this.i.bol[i]) this.i.bol[i].forEach(usa); }
      if (hi === lo) { hi *= 1.01; lo *= .99; }
      const L = o.log && lo > 0, tr = L ? Math.log : v => v, top = 34, bot = mh - (o.vol ? mh * .2 : 14), t0 = tr(lo), t1 = tr(hi);
      const Y = v => bot - (tr(v) - t0) / (t1 - t0) * (bot - top), iY = p => { const v = t0 + (bot - p) / (bot - top) * (t1 - t0); return L ? Math.exp(v) : v; }; this.iY = iY;

      // Rejilla y ejes
      x.lineWidth = 1; x.strokeStyle = col.reja; let ultimoY = 1e9;
      for (const v of pasos(lo, hi, Math.max(3, mh / 60))) { const y = Math.round(Y(v)) + .5; if (ultimoY - y < 20) continue; ultimoY = y; x.beginPath(); x.moveTo(0, y); x.lineTo(pw, y); x.stroke(); if (Math.abs(y - Y(d[d.length - 1].c)) > 17) txt(this.corto(v), W - 6, y, col.texto, 'right'); }
      let px0 = -99;
      for (let i = Math.max(1, i0); i <= i1; i++) {
        const A = new Date(d[i - 1].t), B = new Date(d[i].t), ny = A.getUTCFullYear() !== B.getUTCFullYear(), nm = A.getUTCMonth() !== B.getUTCMonth(), dias = (d[i1].t - d[i0].t) / 864e5;
        if (!(ny || dias < 1100 && nm || dias < 70) || (dias > 1100 && B.getUTCFullYear() % Math.ceil(dias / 365 / (pw / 48)))) continue;
        const p = X(i); if (p - px0 < 46 || p > pw - 16 || p < 18) continue; px0 = p;
        x.strokeStyle = col.reja; x.beginPath(); x.moveTo(p, 0); x.lineTo(p, H - 22); x.stroke();
        txt(ny ? B.getUTCFullYear() : nm ? MES[B.getUTCMonth()] : B.getUTCDate() + ' ' + MES[B.getUTCMonth()], p, H - 11, ny ? '#fff' : col.texto, 'center');
      }

      x.save(); x.beginPath(); x.rect(0, 0, pw, H - 22); x.clip();
      const linea = (ar, YY, c, g = 1.6) => { x.beginPath(); let on = 0; for (let i = Math.max(0, i0 - 1); i <= Math.min(d.length - 1, i1 + 1); i++) { const v = ar(i); if (v == null) { on = 0; continue; } on ? x.lineTo(X(i), YY(v)) : x.moveTo(X(i), YY(v)); on = 1; } x.strokeStyle = c; x.lineWidth = g; x.lineJoin = 'round'; x.stroke(); };
      if (o.vol) { let vm = 0; for (let i = i0; i <= i1; i++) vm = Math.max(vm, d[i].v || 0); if (vm) for (let i = i0; i <= i1; i++) { const h = (d[i].v || 0) / vm * mh * .16; x.fillStyle = (d[i].c >= d[i].o ? col.sube : col.baja) + '40'; x.fillRect(X(i) - bw * .36, mh - h, Math.max(1, bw * .72), h); } }
      if (o.bol) { const B = this.i.bol; x.beginPath(); let p = []; for (let i = i0; i <= i1; i++) if (B[i]) p.push(i); p.forEach((i, j) => j ? x.lineTo(X(i), Y(B[i][1])) : x.moveTo(X(i), Y(B[i][1]))); p.reverse().forEach(i => x.lineTo(X(i), Y(B[i][0]))); x.fillStyle = col.bol + '1c'; x.fill(); linea(i => B[i]?.[0], Y, col.bol, 1); linea(i => B[i]?.[1], Y, col.bol, 1); }

      // Con más velas que sitio, se dibujan juntas las que caen en el mismo hueco: apertura de la primera, cierre de la última y sus extremos.
      const j1 = bw < 1 ? Math.ceil(2 / bw) : 1, junta = i => { const g = d.slice(i, i + j1); return { o: g[0].o, c: g[g.length - 1].c, h: Math.max(...g.map(b => b.h)), l: Math.min(...g.map(b => b.l)) }; };
      if (cie) {
        if (o.tipo === 'area') { const g = x.createLinearGradient(0, top, 0, mh); g.addColorStop(0, col.acento + '66'); g.addColorStop(1, col.acento + '00'); x.beginPath(); x.moveTo(X(i0), mh); for (let i = i0; i <= i1; i++) x.lineTo(X(i), Y(d[i].c)); x.lineTo(X(i1), mh); x.fillStyle = g; x.fill(); }
        x.shadowColor = col.acento; x.shadowBlur = 10; linea(i => d[i].c, Y, col.acento, 2.2); x.shadowBlur = 0;
      } else for (let i = i0 - i0 % j1; i <= i1; i += j1) {
        const b = j1 > 1 ? junta(i) : d[i], up = b.c >= b.o, p = Math.round(X(i + (j1 - 1) / 2)) + .5, w = Math.max(1, Math.floor(bw * j1 * .7)), y1 = Y(Math.max(b.o, b.c)), y2 = Y(Math.min(b.o, b.c));
        x.strokeStyle = x.fillStyle = up ? col.sube : col.baja; x.lineWidth = 1;
        if (o.tipo === 'barras') { x.lineWidth = bw > 8 ? 2 : 1; x.beginPath(); x.moveTo(p, Y(b.h)); x.lineTo(p, Y(b.l)); x.moveTo(p - w / 2, Y(b.o)); x.lineTo(p, Y(b.o)); x.moveTo(p, Y(b.c)); x.lineTo(p + w / 2, Y(b.c)); x.stroke(); continue; }
        x.beginPath(); x.moveTo(p, Y(b.h)); x.lineTo(p, y1); x.moveTo(p, y2); x.lineTo(p, Y(b.l)); x.stroke();
        if (o.tipo === 'huecas' && up && w > 3) x.strokeRect(p - w / 2, y1, w, Math.max(1, y2 - y1)); else x.fillRect(p - w / 2, y1, w, Math.max(1, y2 - y1));
      }
      for (const m of ['ma20', 'ma50', 'ma200']) if (o[m]) linea(i => this.i[m][i], Y, col[m]);

      // Marcas: con letra si caben; si no, un punto
      if (o.res && this.ms?.length) {
        const vis = this.ms.filter(m => m.i >= i0 && m.i <= i1), hueco = pw / Math.max(1, vis.length), r = hueco >= 21 ? 8 : hueco >= 10 ? 4 : 2.5, y = mh - 11;
        for (const m of vis) { x.fillStyle = m.c; x.strokeStyle = col.fondo; x.lineWidth = r > 4 ? 2 : 1; x.beginPath(); x.arc(X(m.i), y, r, 0, 7); x.stroke(); x.fill(); if (r === 8) txt(m.s, X(m.i), y + .5, '#050615', 'center', 700); }
      }

      // Líneas de tendencia: guardadas por fecha y precio, valen en cualquier intervalo
      const deT = t => { let lo = 0, hi = d.length - 1; if (t <= d[0].t) return 0; while (lo < hi) { const m = (lo + hi + 1) >> 1; d[m].t <= t ? lo = m : hi = m - 1; } return lo; };
      const raya = (p, q) => { x.strokeStyle = col.dibujo; x.lineWidth = 2; x.beginPath(); x.moveTo(p[0], p[1]); x.lineTo(q[0], q[1]); x.stroke(); };
      const pt = l => [X(deT(l[0])), Y(l[1])];
      if (o.pat && this.pat && this.pat.x[this.pat.x.length - 1][0] > d[0].t) {
        const q = this.pat, P = q.x.map(pt), z = P[P.length - 1]; x.save(); x.lineJoin = 'round';
        x.strokeStyle = '#fff'; x.setLineDash([5, 5]); x.lineWidth = 1; x.globalAlpha = .7; x.beginPath(); x.moveTo(P[0][0], Y(q.n)); x.lineTo(z[0], Y(q.n)); x.stroke(); x.setLineDash([]); x.globalAlpha = 1;
        x.beginPath(); x.moveTo(...P[0]);
        for (let i = 1; i < P.length; i++) { const [a0, b0] = P[i - 1], [a1, b1] = P[i]; if (q.curva && i < 3) for (let k = 1; k <= 16; k++) { const w = k / 16; x.lineTo(a0 + (a1 - a0) * w, b0 + (b1 - b0) * (i === 1 ? Math.sin(w * Math.PI / 2) : 1 - Math.cos(w * Math.PI / 2))); } else x.lineTo(a1, b1); }
        x.strokeStyle = col.fondo; x.lineWidth = 6; x.stroke(); x.strokeStyle = '#fff'; x.lineWidth = 2.5; x.stroke();
        x.fillStyle = '#fff'; for (const p of P.slice(0, -1)) { x.beginPath(); x.arc(p[0], p[1], 3, 0, 7); x.fill(); }
        x.font = `700 ${f}px ${this.fuente}`; const w = x.measureText(q.txt).width + 14, bx = lim((P[0][0] + z[0]) / 2 - w / 2, 4, pw - w - 4), alto = Math.min(...P.map(p => p[1])), by = alto - 30 > top ? alto - 30 : lim(Math.max(...P.map(p => p[1])) + 10, top, bot - 44);
        x.beginPath(); x.roundRect(bx, by, w, 20, 6); x.fill(); txt(q.txt, bx + 7, by + 10.5, '#050615', 'left', 700); x.restore();
      }
      this.lineas.forEach(l => raya(pt(l[0]), pt(l[1])));
      if (this.medio) { const p = pt(this.medio); x.fillStyle = col.dibujo; x.beginPath(); x.arc(p[0], p[1], 5, 0, 7); x.fill(); if (this.cruz) raya(p, [this.cruz.x, this.cruz.y]); }
      x.restore();

      // Paneles inferiores
      const cur = this.cruz ? lim(Math.round(a + this.cruz.x / bw - .5), 0, d.length - 1) : null, sel = cur ?? d.length - 1;
      pan.forEach((p, j) => {
        const y0 = mh + j * ph, y9 = y0 + ph; x.strokeStyle = '#333b73'; x.lineWidth = 1; x.beginPath(); x.moveTo(0, y0 + .5); x.lineTo(W, y0 + .5); x.stroke();
        let a0 = Infinity, a1 = -Infinity; const u = v => { if (v != null) { a0 = Math.min(a0, v); a1 = Math.max(a1, v); } }, M = this.i.macd;
        if (p === 'rsi') { a0 = 10; a1 = 90; } else for (let i = i0; i <= i1; i++) p === 'per' ? u(this.i.per[i]) : (u(M.m[i]), u(M.s[i]), u(M.h[i]), u(0));
        if (p === 'per' && o.mediana) u(o.mediana);
        if (a0 === Infinity) { txt('PER: sin datos en este tramo', 8, y0 + 14, col.texto); return; } if (a0 === a1) { a0 -= 1; a1 += 1; }
        const yy = v => y9 - 6 - (v - a0) / (a1 - a0) * (ph - 28); x.save(); x.beginPath(); x.rect(0, y0, pw, ph); x.clip();
        const hor = (v, c) => { x.setLineDash([4, 4]); x.strokeStyle = c; x.lineWidth = 1; x.beginPath(); x.moveTo(0, yy(v)); x.lineTo(pw, yy(v)); x.stroke(); x.setLineDash([]); };
        let r = '';
        const n = (v, k = 1) => v == null ? '–' : v.toLocaleString('es-ES', { minimumFractionDigits: k, maximumFractionDigits: k });
        if (p === 'rsi') { hor(70, col.baja); hor(30, col.sube); linea(i => this.i.rsi[i], yy, col.ma200); r = 'RSI 14  ' + n(this.i.rsi[sel]); }
        if (p === 'macd') { for (let i = i0; i <= i1; i++) if (M.h[i] != null) { x.fillStyle = (M.h[i] >= 0 ? col.sube : col.baja) + '88'; const q = yy(M.h[i]), z = yy(0); x.fillRect(X(i) - bw * .36, Math.min(q, z), Math.max(1, bw * .72), Math.abs(q - z)); } linea(i => M.m[i], yy, col.ma50); linea(i => M.s[i], yy, col.ma20); r = 'MACD 12-26-9  ' + n(M.m[sel], 2) + ' / ' + n(M.s[sel], 2); }
        if (p === 'per') { if (o.mediana) hor(o.mediana, '#fff'); linea(i => this.i.per[i], yy, col.per, 2); r = 'PER  ' + n(this.i.per[sel]) + '×' + (o.mediana ? '  ·  mediana ' + n(o.mediana) + '×' : ''); }
        x.restore(); x.fillStyle = col.fondo + 'cc'; x.font = `500 ${f}px ${this.fuente}`; x.fillRect(4, y0 + 4, x.measureText(r).width + 8, 18); txt(r, 8, y0 + 13, '#fff');
        (p === 'rsi' ? [30, 70] : pasos(a0, a1, 2)).forEach(v => { const q = yy(v); if (q > y0 + 8 && q < y9 - 2) txt(n(v, Math.abs(a1 - a0) < 4 ? 1 : 0), W - 6, q, col.texto, 'right'); });
      });

      // Último precio y cruz
      const etq = (y, s, c, t = '#050615') => { x.fillStyle = c; x.beginPath(); x.roundRect(pw + 1, y - 10, this.eje - 2, 20, 5); x.fill(); txt(s, W - 6, y, t, 'right', 600); };
      const u = d[d.length - 1], yu = Y(u.c), cu = u.c >= u.o ? col.sube : col.baja;
      if (yu > 0 && yu < mh) { x.setLineDash([2, 4]); x.strokeStyle = cu; x.beginPath(); x.moveTo(0, yu); x.lineTo(pw, yu); x.stroke(); x.setLineDash([]); etq(yu, this.corto(u.c), cu); }
      if (cur != null) {
        const p = X(cur), y = this.cruz.y; x.strokeStyle = col.cruz + 'aa'; x.setLineDash([3, 3]); x.lineWidth = 1; x.beginPath(); x.moveTo(p, 0); x.lineTo(p, H - 22); if (y < mh) { x.moveTo(0, y); x.lineTo(pw, y); } x.stroke(); x.setLineDash([]);
        if (y < mh) etq(y, this.corto(iY(y)), col.cruz);
        const D = new Date(d[cur].t), s = D.getUTCDate() + ' ' + MES[D.getUTCMonth()] + ' ' + D.getUTCFullYear(), w = 86, q = lim(p, w / 2, pw - w / 2);
        x.fillStyle = col.cruz; x.beginPath(); x.roundRect(q - w / 2, H - 21, w, 20, 5); x.fill(); txt(s, q, H - 11, '#050615', 'center', 600);
      }
      const b = d[sel], v = sel ? b.c / d[sel - 1].c - 1 : 0, cc = v >= 0 ? col.sube : col.baja, ley = W < 500 ? [['A', b.o], ['Mx', b.h], ['Mn', b.l], ['C', b.c]] : [['Apertura', b.o], ['Máx', b.h], ['Mín', b.l], ['Cierre', b.c]];
      x.fillStyle = col.fondo + 'cc'; x.fillRect(0, 0, pw, 24); let q = 8;
      const cifra = z => z.toLocaleString('es-ES', { maximumFractionDigits: z < 10 ? 3 : z < 1000 ? 2 : 0 });
      for (const [k, z] of ley) { txt(k, q, 13, col.texto); q += x.measureText(k).width + 4; txt(cifra(z), q, 13, cc); q += x.measureText(cifra(z)).width + 9; }
      if (q < pw - 40) txt((v >= 0 ? '+' : '−') + Math.abs(v * 100).toLocaleString('es-ES', { maximumFractionDigits: 1, minimumFractionDigits: 1 }) + ' %', q, 13, cc);
      if (o.res && cur != null && this.ms?.length) {
        const m = this.ms.reduce((a, c) => Math.abs(c.i - cur) < Math.abs(a.i - cur) ? c : a);
        if (Math.abs(m.i - cur) * bw <= 9) { x.font = `600 ${f}px ${this.fuente}`; const w = Math.min(pw - 8, x.measureText(m.txt).width + 16), q = lim(X(m.i) - w / 2, 4, pw - w - 4), y = mh - 46; x.fillStyle = m.c; x.beginPath(); x.roundRect(q, y, w, 22, 6); x.fill(); txt(m.txt, q + 8, y + 11.5, '#050615', 'left', 600); }
      }
      this.cv.setAttribute('aria-label', `Gráfico de precio, ${i1 - i0 + 1} velas visibles. Mínimo ${this.precio(lo)}, máximo ${this.precio(hi)}, último ${this.precio(u.c)}.`);
    }

    _gestos() {
      const c = this.cv, P = new Map(); let reloj = 0, fija = false, movido = 0, sep = 0;
      const en = e => { const r = c.getBoundingClientRect(); return { x: lim(e.clientX - r.left, 0, this._pw()), y: e.clientY - r.top }; };
      const abre = () => { const [a, b] = [...P.values()]; return [Math.abs(a.x - b.x) || 1, (a.x + b.x) / 2]; };
      c.addEventListener('pointerdown', e => {
        P.set(e.pointerId, en(e)); try { c.setPointerCapture(e.pointerId); } catch {} movido = 0;
        if (P.size === 2) { clearTimeout(reloj); fija = false; this.cruz = null; sep = abre()[0]; }
        else if (e.pointerType !== 'mouse') { const p = en(e); fija = false; reloj = setTimeout(() => { fija = true; this.cruz = p; this.pinta(); }, 280); }
      });
      c.addEventListener('pointermove', e => {
        const p = en(e), a = P.get(e.pointerId);
        if (!a) { if (e.pointerType === 'mouse') { this.cruz = p; this.pinta(); } return; }
        if (P.size === 2) { P.set(e.pointerId, p); const [s, m] = abre(); this.amplia(lim(sep / s, .5, 2), m); sep = s; movido = 99; return; }
        movido += Math.abs(p.x - a.x) + Math.abs(p.y - a.y); if (movido > 6) clearTimeout(reloj);
        if (fija) this.cruz = p; else if (movido > 6) { this.mueve((a.x - p.x) / this.bw); if (e.pointerType === 'mouse') this.cruz = p; }
        P.set(e.pointerId, p); this.pinta();
      });
      const suelta = e => {
        const p = P.get(e.pointerId); P.delete(e.pointerId); clearTimeout(reloj);
        if (e.type === 'pointerup' && p && movido <= 6 && !fija && this.d.length) {
          if (this.modo && this.iY) {
            const q = [this.d[lim(Math.round(this._ini() + p.x / this.bw - .5), 0, this.d.length - 1)].t, this.iY(p.y)];
            if (this.medio) { this.lineas.push([this.medio, q]); this.medio = null; this.alDibujar?.(this.lineas); } else this.medio = q;
          } else if (e.pointerType !== 'mouse') this.cruz = this.cruz ? null : p;
        }
        this.pinta();
      };
      c.addEventListener('pointerup', suelta); c.addEventListener('pointercancel', suelta);
      c.addEventListener('pointerleave', e => { if (e.pointerType === 'mouse' && !P.size) { this.cruz = null; this.pinta(); } });
      c.addEventListener('contextmenu', e => P.size && e.preventDefault());
      c.addEventListener('wheel', e => { // sin Ctrl ni foco, la rueda sigue moviendo la página
        const lado = Math.abs(e.deltaX) > Math.abs(e.deltaY); if (!lado && !e.ctrlKey && document.activeElement !== c) return;
        e.preventDefault(); lado ? this.mueve(e.deltaX / this.bw) : this.amplia(Math.exp(lim(e.deltaY, -60, 60) / 300), en(e).x);
      }, { passive: false });
      c.addEventListener('keydown', e => {
        const f = { ArrowLeft: () => this.mueve(-this.n * .1), ArrowRight: () => this.mueve(this.n * .1), '+': () => this.amplia(.8, this._pw()), '-': () => this.amplia(1.25, this._pw()), Home: () => { this.fin = 0; this.mueve(0); }, End: () => { this.fin = this.d.length; this.pinta(); } }[e.key];
        if (f) { e.preventDefault(); f(); }
      });
    }
  }
  Velas.calculos = calc; global.Velas = Velas;
})(typeof window !== 'undefined' ? window : globalThis);
