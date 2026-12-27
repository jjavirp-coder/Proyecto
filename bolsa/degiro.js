'use strict';
// Importa el CSV de «Transacciones» de DEGIRO. Todo se lee en el navegador: el archivo no se envía a ningún sitio.
const Degiro = (() => {
  const plano = s => llano(String(s)).replace(/[^a-z0-9 ]/g, ' ').replace(/\s+/g, ' ').trim();
  // ---------- Lectura ----------
  function filasCSV(txt) {
    txt = txt.replace(/^\ufeff/, ''); const cab = txt.split(/\r?\n/).find(l => /isin/i.test(l)) || '';
    const sep = [',', ';', '\t'].map(c => [cab.split(c).length, c]).sort((a, b) => b[0] - a[0])[0][1], filas = [];
    let f = [], c = '', com = false;
    for (let i = 0; i < txt.length; i++) {
      const q = txt[i];
      if (com) { if (q === '"') { if (txt[i + 1] === '"') { c += q; i++; } else com = false; } else c += q; }
      else if (q === '"') com = true;
      else if (q === sep) { f.push(c.trim()); c = ''; }
      else if (q === '\n') { f.push(c.trim()); filas.push(f); f = []; c = ''; }
      else if (q !== '\r') c += q;
    }
    if (c || f.length) { f.push(c.trim()); filas.push(f); }
    return filas;
  }
  // Lecturas posibles de un número: «1.234,50», «1,234.50», «2.000» (dos o dos mil).
  function lecturas(s) {
    s = String(s ?? '').replace(/[\s']/g, ''); if (!/^-?[\d.,]*\d[\d.,]*$/.test(s)) return [];
    const p = s.lastIndexOf('.'), k = s.lastIndexOf(','), miles = t => +t.replace(/[.,]/g, '');
    if (p < 0 && k < 0) return [+s];
    if (p >= 0 && k >= 0) return [p > k ? +s.replace(/,/g, '') : +s.replace(/\./g, '').replace(',', '.')];
    const sg = p >= 0 ? '.' : ','; if (s.split(sg).length > 2) return [miles(s)];
    return /^-?\d{1,3}[.,]\d{3}$/.test(s) ? [+s.replace(',', '.'), miles(s)] : [+s.replace(',', '.')];
  }
  const divisa = s => /^[A-Z]{3}$/i.test(s || '') ? s : '';
  // Importe y divisa de una columna: DEGIRO pone la divisa al lado, sin título.
  const conDivisa = (f, i) => i < 0 ? [[], ''] : divisa(f[i]) ? [lecturas(f[i + 1]), f[i]] : [lecturas(f[i]), divisa(f[i + 1])];
  function fecha(s) { const m = String(s).match(/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{4})/); return m ? `${m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}` : (String(s).match(/^\d{4}-\d{2}-\d{2}/) || [null])[0]; }

  function lee(txt) {
    const fs = filasCSV(txt), h = fs.findIndex(f => f.some(c => /^isin$|^(codigo|code) isin$/.test(plano(c))));
    if (h < 0) throw 'Este archivo no parece el de Transacciones de DEGIRO. Expórtalo en formato CSV.';
    const cab = fs[h].map(plano), col = re => cab.findIndex(c => re.test(c));
    const C = { f: col(/^(fecha|date|datum|data)\b/), h: col(/^(hora|time|tijd|heure|ora|uhr)/), nom: col(/^(producto|product|produkt|produit|prodotto|produto)/), isin: col(/isin/), n: col(/^(numero|cantidad|quantity|number|aantal|anzahl|quantit|quantidade)/), p: col(/^(precio|price|koers|kurs|cours|prezzo|preco)/), v: col(/^(valor local|local value|lokale waarde|wert in lokal|montant devise|valore locale)/), id: col(/^(id orden|order id|id ordine|id ordre|orden id|id da ordem)/) };
    if (C.f < 0 || C.n < 0 || C.p < 0 || C.nom < 0) throw 'A este archivo le faltan columnas. Tiene que ser el de «Transacciones», no el de «Cartera» ni el de «Estado de cuenta».';
    const xs = []; let mal = 0; const veces = {};
    for (const f of fs.slice(h + 1)) {
      if (f.length < 4 || !f[C.isin]) continue;
      const dia = fecha(f[C.f]), ns = lecturas(f[C.n]), [ps, mon] = conDivisa(f, C.p), [vs] = conDivisa(f, C.v);
      if (!dia || !ns.length || !ps.length || !mon || !ns[0]) { mal++; continue; }
      // El importe dice qué lectura de los números es la buena.
      let n = ns[0], p = ps[0];
      if (vs.length) { let hay = false; for (const a of ns) for (const b of ps) for (const v of vs) if (!hay && Math.abs(Math.abs(a * b) - Math.abs(v)) <= Math.max(.02, Math.abs(v) * .02)) { n = a; p = b; hay = true; } if (!hay && !(/^gbx$/i.test(mon))) { mal++; continue; } }
      // El identificador sale de la propia fila: importar dos veces no duplica nada.
      const base = [f[C.id < 0 ? C.isin : C.id] || f.slice().reverse().find(c => /^[0-9a-f-]{30,}$/i.test(c)) || '', dia, f[C.h] || '', f[C.isin], n, p].join('|'), k = veces[base] = (veces[base] || 0) + 1;
      xs.push({ id: 'dg' + corto(base + '|' + k), orden: f.some(c => /^[0-9a-f]{8}-[0-9a-f-]{20,}$/i.test(c)), f: dia, nom: f[C.nom], isin: f[C.isin].toUpperCase(), n, p, mon: /^gbx$/i.test(mon) ? 'GBp' : mon.toUpperCase() });
    }
    if (!xs.length) throw 'No hay ninguna compra ni venta en el archivo. Revisa las fechas que pusiste al exportar.';
    return { xs, mal };
  }
  function corto(s) { let a = 0xdeadbeef, b = 0x41c6ce57; for (let i = 0; i < s.length; i++) { const c = s.charCodeAt(i); a = Math.imul(a ^ c, 2654435761); b = Math.imul(b ^ c, 1597334677); } return (a >>> 0).toString(36) + (b >>> 0).toString(36); }

  // ---------- Qué empresa es ----------
  const SOBRA = new Set('inc incorporated corp corporation co company ltd limited plc sa s a ag nv n v se spa oyj ab asa kgaa the de del la el los and y common stock comm ord ordinary shares share reg registered adr ads sponsored cl class new com st npv holding holdings group grupo'.split(' '));
  const PAIS = { US: 'United States', ES: 'Spain', DE: 'Germany', FR: 'France', NL: 'Netherlands', GB: 'United Kingdom', CA: 'Canada', CH: 'Switzerland', IT: 'Italy', IE: 'Ireland', DK: 'Denmark', SE: 'Sweden', BE: 'Belgium', PT: 'Portugal' };
  const ABREV = { intl: 'international', mfg: 'manufacturing', natl: 'national', svcs: 'services', tech: 'technologies', inds: 'industries', fincl: 'financial', cons: 'consolidated' };
  const trozos = s => plano(s).split(' ').filter(t => t && !SOBRA.has(t)).map(t => ABREV[t] || t);
  const igual = (a, b) => a === b || (a.length >= 4 && b.startsWith(a)); // DEGIRO corta los nombres largos
  function empresa(q) {
    if (/\b(rts|rights|derechos?|warrants?|etf|ucits|turbo|bonos?)\b/.test(plano(q.nom))) return null;
    const a = trozos(q.nom), clase = plano(q.nom).match(/\b(?:class|cl) ([abc])\b/)?.[1];
    if (!a.length) return null;
    let mejor = null, nota = 0;
    for (const x of D) {
      const b = trozos(x.nom), m = a.filter(t => b.some(z => igual(t, z))).length; if (!m || !igual(a[0], b[0] || '')) continue;
      let v = 2 * m / (a.length + b.length); if (v < .5) continue;
      if (x.mon === q.mon) v += .12; if (PAIS[q.isin.slice(0, 2)] === x.pais) v += .08;
      if (clase && x.t === { a: 'GOOGL', c: 'GOOG' }[clase]) v += .1;
      if (clase && x.t.endsWith('-' + clase.toUpperCase())) v += .1;
      if (v > nota) { nota = v; mejor = x; }
    }
    return mejor;
  }

  // ---------- A la divisa y a los splits de la web ----------
  const SPLITS = [1.5, ...Array.from({ length: 49 }, (_, i) => i + 2)];
  // Los precios de la web ya están ajustados por splits: si aquel día se pagó 4 veces más, son 4 veces más acciones.
  function ajusta(q, x, cierres, fx) {
    let { n, p } = q, split = 0;
    if (q.mon !== x.mon) { const a = fx(q.mon, q.f), b = fx(x.mon, q.f); if (!a || !b) return null; p = p * a / b; }
    const c = ultimo(cierres, q.f);
    if (c && p > 0) {
      const r = p / c;
      if (r > 1.35 || r < .74) {
        const s = r > 1 ? r : 1 / r, k = SPLITS.reduce((a, b) => Math.abs(b / s - 1) < Math.abs(a / s - 1) ? b : a);
        if (Math.abs(k / s - 1) > (k > 4 ? .08 : .12)) return null;
        split = r > 1 ? k : 1 / k;
        n = r > 1 ? n * k : n / k; p = r > 1 ? p / k : p * k;
      }
    }
    return { id: q.id, t: x.t, k: n > 0 ? 'c' : 'v', f: q.f, n: +Math.abs(n).toFixed(6), p: +p.toFixed(6), orden: q.orden, split };
  }
  // DEGIRO apunta un split como venta de lo viejo y compra de lo nuevo el mismo día, sin orden: no es una operación.
  function sinSplits(os) {
    const fuera = new Set();
    for (const v of os) if (v.k === 'v' && !v.orden) { const c = os.find(c => c.k === 'c' && !c.orden && !fuera.has(c.id) && c.f === v.f && c.t === v.t && Math.abs(c.n / v.n - 1) < .02); if (c) fuera.add(c.id).add(v.id); }
    return os.filter(o => !fuera.has(o.id));
  }
  // Devuelve un grupo por producto: { isin, nom, x, ops, sobran } o { ..., x: null } si no está en la web.
  async function prepara(xs, elegidas = {}) {
    const fx = await cambios(), g = new Map();
    xs.forEach(q => { if (!g.has(q.isin)) g.set(q.isin, []); g.get(q.isin).push(q); });
    return Promise.all([...g].map(async ([isin, qs]) => {
      const nom = qs[0].nom, x = isin in elegidas ? porT.get(elegidas[isin]) || null : empresa(qs[0]), r = { isin, nom, x, total: qs.length, ops: [], raras: 0 };
      if (!x) return r;
      const cs = await cierresDe(x.t), os = qs.map(q => ajusta(q, x, cs, fx));
      r.raras = os.filter(o => !o).length;
      if (r.raras > qs.length / 2) { r.duda = x; r.x = null; return r; } // los precios no son los suyos: es otra empresa
      r.ops = sinSplits(os.filter(Boolean));
      // Una venta sin su compra daría una ganancia falsa: no se importa.
      let hay = 0; const todas = orden(r.ops); r.ops = todas.filter(o => { const d = o.k === 'c' ? o.n : -o.n; if (hay + d < -.01) return false; hay += d; return true; }); r.faltan = todas.length - r.ops.length;
      r.splits = [...new Set(r.ops.map(o => o.split).filter(Boolean))];
      r.quedan = r.ops.reduce((s, o) => s + (o.k === 'c' ? o.n : -o.n), 0);
      return r;
    }));
  }

  // ---------- Pantalla ----------
  const html = `<div id="imp" class="imp" hidden><h3>Importar de DEGIRO</h3><ol><li>En DEGIRO entra en <b>Buzón → Transacciones</b>.</li><li>Como fecha de inicio pon una muy antigua, por ejemplo <b>01/01/2015</b>, y como final la de hoy. Así entra todo.</li><li>Pulsa exportar y elige <b>CSV</b>.</li><li>Súbelo aquí. Antes de guardar verás un resumen.</li></ol>
<label class="btn p" for="fdg">Elegir el archivo CSV</label><input type="file" id="fdg" class="oculto" accept=".csv,text/csv,text/plain,text/comma-separated-values,application/vnd.ms-excel"><p class="nota">El archivo se lee en tu dispositivo y no se envía. Solo se guardan las compras y ventas.</p><div id="rdg" role="status"></div></div>`;
  const cuantas = (n, a, b) => `${n} ${n === 1 ? a : b}`;
  function monta() {
    const inp = $('#fdg'), R = $('#rdg'); if (!inp) return;
    let xs, mal, gs, eleg = lee0(), fuera = new Set(leeLocal('isinfuera', [])), conVendidas = true;
    const pinta = () => {
      const ya = new Set(Cuenta.datos().ops.map(o => o.id)), con = gs.filter(g => g.x), tiene = g => g.quedan > 1e-4, si = con.filter(tiene).sort((a, b) => b.quedan * b.x.p - a.quedan * a.x.p), no = gs.filter(g => !g.x);
      const vendidas = con.filter(g => !tiene(g) && g.ops.length), sueltas = con.filter(g => !tiene(g)).reduce((s, g) => s + g.faltan, 0), entran = [...si.filter(g => !fuera.has(g.isin)), ...(conVendidas ? vendidas : [])], nuevas = entran.flatMap(g => g.ops).filter(o => !ya.has(o.id));
      const mano = [...new Set(Cuenta.datos().ops.filter(o => !o.id.startsWith('dg') && entran.some(g => g.x.t === o.t)).map(o => porT.get(o.t).nom))];
      const campo = g => `<label>Es esta empresa<input data-isin="${esc(g.isin)}" list="lt" autocapitalize="off" placeholder="Nombre o ticker" value="${g.x ? esc(`${g.x.nom} (${g.x.t})`) : ''}"></label>`;
      R.innerHTML = `<h3>Revisa antes de guardar</h3>${si.length ? `<ul class="usu">${si.map(g => fuera.has(g.isin) ? `<li class="no"><b>${esc(g.x.nom)}</b><span>No se importa</span><button type="button" class="enl" data-fuera="${esc(g.isin)}">Volver a incluir</button></li>` : `<li><b>${esc(g.x.nom)}</b><span>${nf(g.quedan, Number.isInteger(+g.quedan.toFixed(4)) ? 0 : 4)} ${Math.abs(g.quedan - 1) < 1e-6 ? 'acción' : 'acciones'}</span><small>En DEGIRO: ${esc(g.nom)} · ${['c', 'v'].map(k => [g.ops.filter(o => o.k === k).length, k]).filter(a => a[0]).map(([n, k]) => k === 'c' ? cuantas(n, 'compra', 'compras') : cuantas(n, 'venta', 'ventas')).join(', ') || 'nada que importar'}</small>${g.splits.length ? `<small>Compras antiguas ajustadas por split (${g.splits.map(k => k > 1 ? `×${nf(k, k % 1 ? 1 : 0)}` : `÷${nf(1 / k, 0)}`).join(', ')}): cambian las acciones y el precio, no lo que pagaste.</small>` : ''}${g.faltan ? `<small class="pend">${cuantas(g.faltan, 'venta no se importa', 'ventas no se importan')} porque falta la compra. Exporta desde una fecha anterior.</small>` : ''}${g.raras ? `<small class="pend">${cuantas(g.raras, 'operación no cuadra', 'operaciones no cuadran')} con el precio de ese día y no se importa${g.raras > 1 ? 'n' : ''}.</small>` : ''}<div class="acc2"><details><summary class="enl">No es esta empresa</summary>${campo(g)}</details><button type="button" class="enl qui" data-fuera="${esc(g.isin)}" aria-label="No importar ${esc(g.x.nom)}">Quitar</button></div></li>`).join('')}</ul>` : ''}
${vendidas.length ? `<label class="cambia"><input type="checkbox" id="dgv" ${conVendidas ? 'checked' : ''}><span>Sumar a mi ganancia total lo de ${cuantas(vendidas.length, 'empresa que ya vendí', 'empresas que ya vendí')}. No ${vendidas.length === 1 ? 'saldrá' : 'saldrán'} en la lista.</span></label>` : ''}
${sueltas ? `<p class="nota">${cuantas(sueltas, 'venta no se importa', 'ventas no se importan')} porque falta la compra. Exporta desde una fecha anterior.</p>` : ''}
${no.length ? `<details class="fuera" ${con.length ? '' : 'open'}><summary class="enl">${cuantas(no.length, 'producto se queda fuera', 'productos se quedan fuera')}</summary><p class="nota">Son ETF, fondos o empresas que la web no analiza, así que no tiene su precio. Si alguna sí está, escribe cuál es.</p><ul class="usu">${no.map(g => `<li><b>${esc(g.nom)}</b><span class="pend">${esc(g.isin)}</span>${campo(g)}</li>`).join('')}</ul></details>` : ''}
${mal ? `<p class="nota">${cuantas(mal, 'línea no se ha podido leer', 'líneas no se han podido leer')}.</p>` : ''}
${mano.length ? `<label class="cambia"><input type="checkbox" id="dgm" checked><span>Quitar lo que apunté a mano de ${esc(mano.join(', '))} y dejar lo de DEGIRO. Si no, se contaría dos veces.</span></label>` : ''}
<p class="aviso" role="alert" hidden></p>${nuevas.length ? `<button class="btn p" id="dgs">Guardar ${cuantas(nuevas.length, 'operación', 'operaciones')}</button>` : entran.length ? '<p><b>Ya lo tenías todo importado.</b> No hay operaciones nuevas.</p>' : ''}`;
      R.querySelectorAll('[data-fuera]').forEach(b => b.onclick = () => { const k = b.dataset.fuera; fuera.has(k) ? fuera.delete(k) : fuera.add(k); guarda('isinfuera', [...fuera]); pinta(); });
      if ($('#dgv')) $('#dgv').onchange = e => { conVendidas = e.target.checked; pinta(); };
      R.querySelectorAll('[data-isin]').forEach(i => i.onchange = async () => {
        const v = i.value.trim(), m = v.match(/\(([^()]+)\)$/), x = porT.get((m ? m[1] : v).toUpperCase()) || (v.length > 2 ? encuentra(v)[0] : null);
        eleg[i.dataset.isin] = x ? x.t : ''; guarda('isin', eleg); gs = await prepara(xs, eleg); const g = gs.find(g => g.isin === i.dataset.isin); pinta();
        if (x && !g.x) avisa(`Los precios de ${g.nom} no coinciden con los de ${x.nom}: parece otra empresa.`);
      });
      if ($('#dgs')) $('#dgs').onclick = () => {
        const quita = $('#dgm')?.checked, ts = new Set(entran.map(g => g.x.t)), quedan = Cuenta.datos().ops.filter(o => !(quita && !o.id.startsWith('dg') && ts.has(o.t)));
        const hay = new Set(quedan.map(o => o.id)), todo = [...quedan, ...nuevas.filter(o => !hay.has(o.id)).map(({ orden, split, ...o }) => o)];
        if (todo.length > 2000) return avisa('Son más de 2.000 operaciones y no caben en tu cuenta.');
        Cuenta.pon('ops', todo); ruta(); scrollTo(0, 0);
      };
    };
    const avisa = t => { const a = R.querySelector('[role=alert]'); a.textContent = t; a.hidden = false; a.scrollIntoView({ block: 'center' }); };
    inp.onchange = async () => {
      const f = inp.files[0]; if (!f) return; R.innerHTML = '<p class="nota">Leyendo…</p>';
      try {
        const b = await f.arrayBuffer(), u = new TextDecoder().decode(b);
        if (/^(PK|%PDF)/.test(u)) throw 'Ese archivo es un Excel o un PDF. Al exportar en DEGIRO elige CSV.';
        ({ xs, mal } = lee(u.includes('\ufffd') ? new TextDecoder('windows-1252').decode(b) : u));
        gs = await prepara(xs, eleg); if ($('#rdg') === R) pinta();
      } catch (e) { console.error(e); R.innerHTML = `<p class="aviso" role="alert">${esc(typeof e === 'string' ? e : 'No se ha podido leer el archivo. Comprueba la conexión y prueba otra vez.')}</p>`; }
      inp.value = '';
    };
  }
  const lee0 = () => leeLocal('isin', {});
  return { html, monta, lee, prepara, empresa };
})();
