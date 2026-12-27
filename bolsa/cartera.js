'use strict';
// Cuenta, cartera y avisos. Sin sesión todo queda en el navegador; con sesión, en Firestore.
const Cuenta = (() => {
  const SDK = 'https://www.gstatic.com/firebasejs/13.5.1/firebase-';
  let u = null, fb = null, corta = null, estado = window.FIREBASE ? 'cargando' : 'apagada', fallo = '';
  const datos = () => ({ fav: lee('fav', []), ops: lee('ops', []), avisos: lee('avisos', '') });
  const local = d => { guarda('fav', d.fav || []); guarda('ops', d.ops || []); guarda('avisos', d.avisos || ''); };
  const pinta = () => { if (/^#\/(cuenta|favoritas)/.test(location.hash)) ruta(); };
  const doc = () => fb.doc(fb.db, 'usuarios', u.uid);
  const sube = () => fb.setDoc(doc(), { email: u.email, ...datos() }).then(() => { fallo = ''; }).catch(e => { console.error(e); fallo = 'No se ha podido guardar en tu cuenta. Comprueba la conexión y vuelve a intentarlo.'; pinta(); });

  async function arranca() {
    if (!window.FIREBASE) return;
    try {
      const [a, b, c] = await Promise.all(['app', 'auth', 'firestore'].map(m => import(`${SDK}${m}.js`)));
      const app = a.initializeApp(window.FIREBASE);
      fb = { ...b, ...c, auth: b.getAuth(app), db: c.getFirestore(app) };
      fb.auth.languageCode = 'es';
      b.onAuthStateChanged(fb.auth, async x => {
        corta?.(); corta = null; u = x; estado = x ? 'dentro' : 'fuera';
        if (x) {
          try {
            const s = await fb.getDoc(doc()), d = s.exists() ? s.data() : null, m = datos();
            // La primera vez en este dispositivo se junta lo que hubiera; después manda la cuenta.
            if (lee('uid', '') !== x.uid) {
              const ids = new Set((d?.ops || []).map(o => o.id));
              local({ fav: [...new Set([...(d?.fav || []), ...m.fav])], ops: [...(d?.ops || []), ...m.ops.filter(o => !ids.has(o.id))], avisos: d?.avisos || '' });
              guarda('uid', x.uid); await sube();
            } else if (d) local(d); else await sube();
            corta = fb.onSnapshot(doc(), s => { if (s.exists() && !s.metadata.hasPendingWrites && JSON.stringify(datos()) !== JSON.stringify({ fav: s.data().fav, ops: s.data().ops, avisos: s.data().avisos })) { local(s.data()); pinta(); } }, console.error);
          } catch (e) { console.error(e); fallo = 'No se han podido leer los datos de tu cuenta. Recarga la página.'; }
        }
        pinta();
      });
    } catch (e) { console.error(e); estado = 'error'; pinta(); }
  }
  const entra = () => fb.signInWithPopup(fb.auth, new fb.GoogleAuthProvider()).catch(e => {
    if (/popup-closed|cancelled-popup/.test(e.code)) return;
    console.error(e); fallo = e.code === 'auth/popup-blocked' ? 'El navegador ha bloqueado la ventana de Google. Permite las ventanas emergentes y prueba otra vez.' : 'No se ha podido entrar con Google. Prueba otra vez.'; pinta();
  });
  const olvida = () => { local({}); guarda('uid', ''); };
  const sale = async () => { corta?.(); corta = null; await fb.signOut(fb.auth); olvida(); pinta(); };
  const borra = async () => {
    try { corta?.(); corta = null; await fb.deleteDoc(doc()); olvida(); await fb.deleteUser(u).catch(() => fb.signOut(fb.auth)); }
    catch (e) { console.error(e); fallo = 'No se ha podido borrar. Prueba otra vez.'; }
    pinta();
  };
  return { arranca, entra, sale, borra, datos, get u() { return u; }, get estado() { return estado; }, get fallo() { return fallo; },
    pon(k, v) { guarda(k, v); if (u) return sube(); } };
})();

// ---------- Cálculo ----------
const hoyISO = () => new Date().toLocaleDateString('sv');
const cacheTxt = {};
const texto = r => cacheTxt[r] ||= pideTxt(r).catch(e => { delete cacheTxt[r]; throw e; });
const iso = d => `${d.slice(0, 4)}-${d.slice(4, 6)}-${d.slice(6, 8)}`;
const masDias = (f, n) => new Date(Date.parse(f) + n * 864e5).toISOString().slice(0, 10);
const ultimo = (xs, f) => { let a = 0, b = xs.length; while (a < b) { const m = (a + b) >> 1; xs[m][0] <= f ? a = m + 1 : b = m; } return a ? xs[a - 1][1] : null; };
// Cierres [fecha, precio]: semanales de los años antiguos y diarios de los últimos.
async function cierresDe(t) {
  const [d, s] = await Promise.all(['d', 's'].map(i => texto(`datos/${i}/${encodeURIComponent(t)}.txt`)));
  const lee1 = (x, n) => x.trim().split('\n').map(l => { const c = l.split(','); return [masDias(iso(c[0]), n), +c[4]]; });
  const D1 = lee1(d, 0), ini = D1[0][0];
  return [...lee1(s, 4).filter(x => x[0] < ini), ...D1]; // la vela semanal lleva la fecha del lunes y el cierre del viernes
}
async function cambios() {
  const [cab, ...ls] = (await texto('datos/fx.txt')).trim().split('\n'), ms = cab.split(',').slice(1), r = {};
  ms.forEach((m, i) => { r[m] = ls.map(l => { const c = l.split(','); return [iso(c[0]), +c[i + 1]]; }); });
  return (m, f) => m === 'EUR' ? 1 : m === 'GBp' ? (ultimo(r.GBP, f) ?? r.GBP[0][1]) / 100 : r[m] ? ultimo(r[m], f) ?? r[m][0][1] : null;
}
const orden = ops => [...ops].sort((a, b) => a.f < b.f ? -1 : a.f > b.f ? 1 : a.k < b.k ? -1 : a.k > b.k ? 1 : 0); // 'c' antes que 'v'
// Acciones que quedan en el peor momento desde f: evita vender lo que no se tenía.
function disponibles(ops, t, f) {
  let n = 0, min = Infinity;
  for (const o of orden(ops.filter(o => o.t === t))) { if (o.f > f) min = Math.min(min, n); n += o.k === 'c' ? o.n : -o.n; }
  return Math.min(min, n);
}
async function calcula(ops) {
  const os = orden(ops.filter(o => porT.has(o.t))), ts = [...new Set(os.map(o => o.t))];
  const fx = await cambios(), precio = Object.fromEntries(await Promise.all(ts.map(async t => [t, await cierresDe(t)])));
  const pos = {}, serie = []; let comprado = 0, vendido = 0, i = 0;
  const aplica = o => {
    const m = porT.get(o.t).mon, e = o.n * o.p * fx(m, o.f), q = pos[o.t] ||= { n: 0, coste: 0, real: 0, ult: o.p };
    if (o.k === 'c') { q.n += o.n; q.coste += e; comprado += e; }
    else { const c = q.n ? q.coste * Math.min(1, o.n / q.n) : 0; q.real += e - c; q.coste -= c; q.n = Math.max(0, q.n - o.n); if (q.n < 1e-9) q.n = q.coste = 0; vendido += e; }
    q.ult = o.p; q.fult = o.f;
  };
  const vale = (t, f) => { const q = pos[t]; if (!q?.n) return 0; const p = f > q.fult ? ultimo(precio[t], f) ?? q.ult : q.ult; return q.n * p * fx(porT.get(t).mon, f); };
  const fechas = [...new Set([...os.map(o => o.f), ...ts.flatMap(t => precio[t].map(x => x[0]))])].filter(f => os.length && f >= os[0].f).sort();
  for (const f of fechas) {
    while (i < os.length && os[i].f <= f) aplica(os[i++]);
    const v = ts.reduce((s, t) => s + vale(t, f), 0), g = v + vendido - comprado;
    serie.push({ f, v, g, r: comprado ? g / comprado : 0, neto: comprado - vendido });
  }
  const f = fechas.at(-1), filas = ts.map(t => { const q = pos[t], v = vale(t, f); return { t, n: q.n, coste: q.coste, v, g: v - q.coste, r: q.coste ? v / q.coste - 1 : null, real: q.real }; }).sort((a, b) => b.v - a.v);
  return { serie, filas, comprado, vendido, total: serie.at(-1) };
}

// ---------- Gráfica ----------
const euro = (v, s) => (s && v > 0 ? '+' : '') + nf(v, Math.abs(v) < 1e4 ? 2 : 0) + ' €';
function graficaCartera(caja, serie) {
  const op = { modo: 'r', r: 'Todo', ...lee('gcar', {}) }, DIAS = { '1M': 31, '6M': 183, '1A': 366, '5A': 1827, Todo: 1e6 };
  const dibuja = () => {
    const desde = masDias(serie.at(-1).f, -Math.min(DIAS[op.r], 36500)), ss = serie.filter(x => x.f >= desde), W = Math.max(280, caja.clientWidth || 340), H = 240, iz = 8, de2 = 62, ar = 14, ab = 26;
    const xs = ss.length > 1 ? ss : [ss[0], ss[0]], t = xs.map(x => Date.parse(x.f)), val = x => op.modo === 'r' ? x.r * 100 : x.v;
    const todo = [...xs.map(val), ...(op.modo === 'r' ? [0] : xs.map(x => x.neto))]; let lo = Math.min(...todo), hi = Math.max(...todo); const h = (hi - lo || Math.abs(hi) || 1) * .08; lo -= h; hi += h;
    const X = i => iz + (W - iz - de2) * (t.at(-1) === t[0] ? i / (t.length - 1) : (t[i] - t[0]) / (t.at(-1) - t[0])), Y = v => ar + (H - ar - ab) * (1 - (v - lo) / (hi - lo));
    const linea = f => xs.map((x, i) => `${i ? 'L' : 'M'}${X(i).toFixed(1)} ${Y(f(x)).toFixed(1)}`).join(''), col = xs.at(-1).g >= 0 ? 'var(--verde)' : 'var(--rojo)', et = v => op.modo === 'r' ? nf(v, hi - lo < 5 ? 1 : 0) + ' %' : nf(v) + ' €';
    const marcas = [0, 1, 2, 3].map(i => lo + h + (hi - lo - 2 * h) * i / 3), fe = f => new Date(f).toLocaleDateString('es-ES', { day: 'numeric', month: 'short', year: '2-digit' });
    caja.innerHTML = `<div class="barra">${[['r', 'Rentabilidad %'], ['v', 'Valor en €']].map(([k, n]) => `<button type="button" data-m="${k}" aria-pressed="${op.modo === k}">${n}</button>`).join('')}<span></span>${Object.keys(DIAS).map(k => `<button type="button" data-r="${k}" aria-pressed="${op.r === k}">${k}</button>`).join('')}</div>
<p class="lect" aria-live="off"></p><svg width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" role="img" aria-label="Evolución de tu cartera: ${pct(serie.at(-1).r, 1)}">
${marcas.map(v => `<path d="M${iz} ${Y(v).toFixed(1)}H${W - de2}" stroke="#1d2250"/><text x="${W - de2 + 6}" y="${(Y(v) + 4).toFixed(1)}">${et(v)}</text>`).join('')}
${op.modo === 'r' ? `<path d="M${iz} ${Y(0).toFixed(1)}H${W - de2}" stroke="var(--suave)" stroke-dasharray="3 4"/>` : `<path d="${linea(x => x.neto)}" fill="none" stroke="var(--suave)" stroke-width="1.5" stroke-dasharray="4 4"/>`}
<path d="${linea(val)}" fill="none" stroke="${col}" stroke-width="2.4" stroke-linejoin="round"/><g class="cur" hidden><path stroke="var(--suave)"/><circle r="4.5" fill="#fff"/></g>
<text x="${iz}" y="${H - 6}">${fe(xs[0].f)}</text><text x="${W - de2}" y="${H - 6}" text-anchor="end">${fe(xs.at(-1).f)}</text></svg>
${op.modo === 'v' ? '<p class="nota pie2">Línea discontinua: lo que has puesto menos lo que has retirado.</p>' : ''}`;
    const L = caja.querySelector('.lect'), S1 = caja.querySelector('svg'), C1 = caja.querySelector('.cur');
    const dice = x => { L.innerHTML = `${fe(x.f)} · <b>${euro(x.v)}</b> · <b class="${signo(x.g)}">${euro(x.g, 1)} (${pct(x.r, 1)})</b>`; }; dice(xs.at(-1));
    S1.onpointermove = S1.onpointerdown = e => {
      const px = (e.clientX - S1.getBoundingClientRect().left); let k = 0; xs.forEach((_, i) => { if (Math.abs(X(i) - px) < Math.abs(X(k) - px)) k = i; });
      C1.removeAttribute('hidden'); C1.firstChild.setAttribute('d', `M${X(k)} ${ar}V${H - ab}`); C1.lastChild.setAttribute('cx', X(k)); C1.lastChild.setAttribute('cy', Y(val(xs[k]))); dice(xs[k]);
    };
    S1.onpointerleave = () => { C1.setAttribute('hidden', ''); dice(xs.at(-1)); };
  };
  caja.onclick = e => { const s = e.target.closest('button')?.dataset; if (!s) return; if (s.m) op.modo = s.m; if (s.r) op.r = s.r; guarda('gcar', op); dibuja(); };
  dibuja();
}

// ---------- Página «Mi cuenta» ----------
let turno = 0;
function cuenta(par) {
  const { fav, ops, avisos } = Cuenta.datos(), n = ++turno, u = Cuenta.u, E = Cuenta.estado;
  const xs = fav.map(t => porT.get(t)).filter(Boolean), nueva = porT.get((par.get('t') || '').toUpperCase());
  document.title = 'Mi cuenta · CuevasRadar';
  V.innerHTML = `<h1>${u ? `Hola, ${esc((u.displayName || u.email).split(' ')[0])}` : 'Mi cuenta'}</h1>
<div class="sesion">${u ? `<p class="nota">${esc(u.email)}. Tu cartera se guarda en tu cuenta y la ves en cualquier dispositivo.</p><button class="btn" id="sale">Salir</button>`
    : E === 'fuera' ? '<p class="nota">Entra para ver tu cartera en todos tus dispositivos y recibir avisos por correo.</p><button class="btn p" id="entra">Entrar con Google</button>'
    : E === 'cargando' ? '<p class="nota">Comprobando tu sesión…</p>' : `<p class="nota">${E === 'error' ? 'No se ha podido conectar con el inicio de sesión. Recarga la página.' : 'Tu cartera y tus favoritas se guardan solo en este navegador.'}</p>`}</div>
${Cuenta.fallo ? `<p class="aviso" role="alert">${esc(Cuenta.fallo)}</p>` : ''}
<h2>Mi cartera</h2><div id="res">${ops.length ? '<p class="nota">Calculando…</p>' : '<p>Aún no has apuntado nada. Añade tu primera compra y verás aquí cuánto ganas o pierdes.</p>'}</div>
<details id="alta" ${nueva || !ops.length ? 'open' : ''}><summary class="btn">Añadir compra o venta</summary><form id="fop" autocomplete="off">
<fieldset><legend class="oculto">Tipo</legend><label><input type="radio" name="k" value="c" checked><span>Compra</span></label><label><input type="radio" name="k" value="v"><span>Venta</span></label></fieldset>
<label class="ancha">Empresa<input name="t" list="lt" required placeholder="Escribe el nombre o el ticker" autocapitalize="off" value="${nueva ? esc(`${nueva.nom} (${nueva.t})`) : ''}"></label><datalist id="lt">${D.map(x => `<option value="${esc(`${x.nom} (${x.t})`)}">`).join('')}</datalist>
<label>Fecha<input name="f" type="date" required min="2006-01-01" max="${hoyISO()}" value="${hoyISO()}"></label>
<label>Acciones<input name="n" inputmode="decimal" required placeholder="10"></label>
<label>Precio por acción<span id="mon"></span><input name="p" inputmode="decimal" required placeholder="Se rellena solo"></label>
<p class="nota ancha" id="ayu">El precio sale del cierre de ese día. Cámbialo si pagaste otro.</p><p class="aviso ancha" id="mal" role="alert" hidden></p>
<button class="btn p ancha">Guardar</button></form></details>
${ops.length ? `<details><summary class="btn">Ver operaciones (${ops.length})</summary><ul class="ops">${orden(ops).reverse().map(o => `<li><span>${o.k === 'c' ? 'Compra' : 'Venta'} de <b>${esc(o.t)}</b><small>${new Date(o.f).toLocaleDateString('es-ES')} · ${nf(o.n, Number.isInteger(o.n) ? 0 : 4)} × ${esc(dinero(o.p, porT.get(o.t)?.mon))}</small></span><button class="btn" data-id="${esc(o.id)}" aria-label="Borrar ${o.k === 'c' ? 'compra' : 'venta'} de ${esc(o.t)}">Borrar</button></li>`).join('')}</ul></details>` : ''}
<h2>Favoritas</h2>${xs.length ? reja(xs) : '<p>Aún no hay ninguna. Busca una empresa y pulsa «Añadir a favoritas».</p>'}
${E === 'apagada' ? '' : `<h2>Avisos por correo</h2>${u ? `<label class="avi">Cuando una empresa entre en «Momento óptimo»<select id="avi"><option value="">No avisarme</option><option value="fav">Avisarme solo de mis favoritas</option><option value="todas">Avisarme de todas</option></select></label><p class="nota">Como mucho un correo al día, tras el cierre de Nueva York, a ${esc(u.email)}.</p>` : '<p>Entra con Google para activarlos.</p>'}`}
${u ? '<p style="margin-top:2.4rem"><button class="btn" id="borra">Borrar mi cuenta y mis datos</button></p><p class="nota">Se guardan tu correo, tus favoritas y tus operaciones en Firebase, de Google. El administrador de la web puede acceder a ellos para mantener el servicio.</p>' : ''}`;
  if (u) {
    $('#sale').onclick = Cuenta.sale; $('#avi').value = avisos; $('#avi').onchange = e => Cuenta.pon('avisos', e.target.value);
    $('#borra').onclick = () => confirm('Se borrarán tu cartera, tus favoritas y tus avisos. No se puede deshacer.') && Cuenta.borra();
  } else if ($('#entra')) $('#entra').onclick = Cuenta.entra;
  V.querySelector('.ops')?.addEventListener('click', e => {
    const id = e.target.dataset.id; if (!id) return;
    const o = ops.find(o => o.id === id), resto = ops.filter(o => o.id !== id);
    if (o.k === 'c' && disponibles(resto, o.t, '0') < -1e-9) return alert('Hay una venta que depende de esta compra. Borra antes la venta.');
    if (confirm(`¿Borrar esta ${o.k === 'c' ? 'compra' : 'venta'} de ${o.t}?`)) { Cuenta.pon('ops', resto); ruta(); }
  });
  formulario(ops);
  if (ops.length) calcula(ops).then(r => { if (n === turno && $('#res')) resumen(r, ops); }).catch(e => { console.error(e); if (n === turno && $('#res')) $('#res').innerHTML = '<p class="aviso">No se han podido cargar los precios. Recarga la página.</p>'; });
}

function resumen(r, ops) {
  const T = r.total, fuera = [...new Set(ops.map(o => o.t).filter(t => !porT.has(t)))];
  $('#res').innerHTML = T ? `<dl class="cuatro"><div><dt>Valor hoy</dt><dd>${euro(T.v)}</dd></div><div><dt>Ganancia total</dt><dd class="${signo(T.g)}">${euro(T.g, 1)}</dd></div><div><dt>Rentabilidad</dt><dd class="${signo(T.g)}">${pct(T.r, 1)}</dd></div><div><dt>Comprado</dt><dd>${euro(r.comprado)}</dd></div></dl>
<div class="gcar"></div><ul class="pos">${r.filas.map(q => { const x = porT.get(q.t); return `<li><a href="${url(q.t)}"><span><b>${esc(x.nom)}</b><small>${q.n ? `${nf(q.n, Number.isInteger(q.n) ? 0 : 4)} acciones${q.real ? ` · ya cobrado ${euro(q.real, 1)}` : ''}` : 'Vendida'}</small></span><span class="der">${q.n ? euro(q.v) : euro(q.real, 1)}<small class="${signo(q.n ? q.g : q.real)}">${q.n ? `${euro(q.g, 1)} (${pct(q.r, 1)})` : 'resultado de la venta'}</small></span></a></li>`; }).join('')}</ul>
<p class="nota">En euros, al cambio de cada día. La rentabilidad es lo ganado, incluidas las ventas, entre todo lo comprado. No cuenta dividendos ni comisiones.</p>` : '';
  if (fuera.length) $('#res').insertAdjacentHTML('beforeend', `<p class="aviso">Sin precio en la web, no entran en el cálculo: ${esc(fuera.join(', '))}.</p>`);
  if (T) graficaCartera($('.gcar'), r.serie);
}

function formulario(ops) {
  const F = $('#fop'), c = F.elements, mal = $('#mal'); let tocado = false, cierre = null, vez = 0;
  const num1 = s => { s = s.trim().replace(/\s/g, ''); if (s.includes(',')) s = s.replace(/\./g, '').replace(',', '.'); return /^\d*\.?\d+$|^\d+\.$/.test(s) ? +s : NaN; };
  const cual = () => { const v = c.t.value.trim(), m = v.match(/\(([^()]+)\)$/); return porT.get((m ? m[1] : v).toUpperCase()) || (v.length > 2 ? encuentra(v)[0] : null); };
  const rellena = async () => {
    const x = cual(), f = c.f.value, k = ++vez; cierre = null; $('#mon').textContent = x ? ` (${x.mon === 'GBp' ? 'peniques' : x.mon})` : '';
    if (!x || !f) return;
    try { const p = ultimo(await cierresDe(x.t), f); if (k !== vez) return; cierre = p; if (p && !tocado) c.p.value = String(p).replace('.', ','); } catch {}
  };
  c.t.onchange = () => { const x = cual(); if (x) c.t.value = `${x.nom} (${x.t})`; tocado = false; c.p.value = ''; rellena(); };
  c.f.onchange = rellena; c.p.oninput = () => { tocado = c.p.value !== ''; };
  F.onsubmit = e => {
    e.preventDefault();
    const x = cual(), n = num1(c.n.value), p = num1(c.p.value), f = c.f.value, k = c.k.value, di = s => { mal.textContent = s; mal.hidden = false; };
    if (!x) return di('No encuentro esa empresa. Elige una de la lista.');
    if (!(n > 0)) return di('Escribe cuántas acciones son.');
    if (!(p > 0)) return di('Escribe el precio por acción.');
    if (f > hoyISO()) return di('La fecha no puede ser futura.');
    if (k === 'v' && n > disponibles(ops, x.t, f) + 1e-9) return di(`En esa fecha solo tienes ${nf(Math.max(0, disponibles(ops, x.t, f)), 4).replace(/,?0+$/, '') || 0} acciones de ${x.nom} para vender.`);
    if (cierre && (p / cierre > 1.6 || p / cierre < .6) && !confirm(`Ese día cerró a ${dinero(cierre, x.mon)}, muy lejos de lo que has puesto. Si después dividió sus acciones (split), usa el precio y el número de acciones de ahora. ¿Guardar igualmente?`)) return;
    Cuenta.pon('ops', [...ops, { id: Date.now().toString(36) + Math.random().toString(36).slice(2, 7), t: x.t, k, f, n, p }]);
    if (location.hash !== '#/cuenta') location.hash = '#/cuenta'; else ruta();
  };
  rellena();
}
