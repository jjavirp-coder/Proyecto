'use strict';
// Cuenta, cartera y avisos. Sin sesión todo queda en el navegador; con sesión, en Firestore.
const Cuenta = (() => {
  const SDK = 'https://www.gstatic.com/firebasejs/13.5.1/firebase-';
  let u = null, fb = null, corta = null, estado = window.FIREBASE ? 'cargando' : 'apagada', fallo = '', nota = '', jefe = false, bien = false, leido = false; // leido: ya se sabe qué hay en la cuenta, así que se puede escribir sin pisarla
  // Huella del correo del administrador. Solo decide si se enseña el enlace: quien da el permiso de verdad son las reglas de Firestore.
  const JEFE = 'a4777224d4bcf6beeb00032fee6b73957af403cffcdbc5a014495c5ce7524eb5';
  const esJefe = async c => [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode((c || '').toLowerCase())))].map(b => b.toString(16).padStart(2, '0')).join('') === JEFE;
  const datos = () => ({ fav: lee('fav', []), per: lee('per', {}), ops: lee('ops', []), avisos: lee('avisos', '') });
  const local = d => { guarda('fav', d.fav || []); guarda('per', d.per || {}); guarda('ops', d.ops || []); guarda('avisos', d.avisos || ''); };
  const huella = d => JSON.stringify([d.fav || [], Object.entries(d.per || {}).sort(), (d.ops || []).map(o => o.id), d.avisos || '']);
  // solo = se refresca por su cuenta: entonces no se toca un resumen de importación a medias.
  const pinta = solo => { if (solo === true && ($('#rdg')?.innerHTML || $('.edi'))) return; if (/^#\/(cuenta|favoritas|admin)/.test(location.hash)) ruta(); };
  const doc = () => fb.doc(fb.db, 'usuarios', u.uid);
  const sube = () => fb.setDoc(doc(), { email: u.email, verificado: u.emailVerified, ...datos() }).then(() => { fallo = ''; bien = true; }).catch(e => { console.error(e); fallo = 'No se ha podido guardar en tu cuenta. Comprueba la conexión y vuelve a intentarlo.'; pinta(); });
  const ERR = {
    'auth/email-already-in-use': 'Ya hay una cuenta con ese correo. Prueba a entrar.', 'auth/invalid-email': 'Ese correo no es válido.',
    'auth/weak-password': 'Usa una contraseña de 8 caracteres o más.', 'auth/password-does-not-meet-requirements': 'Usa una contraseña más larga, con letras y números.',
    'auth/invalid-credential': 'El correo o la contraseña no son correctos.', 'auth/wrong-password': 'El correo o la contraseña no son correctos.', 'auth/user-not-found': 'El correo o la contraseña no son correctos.',
    'auth/too-many-requests': 'Demasiados intentos. Espera unos minutos.', 'auth/network-request-failed': 'No hay conexión. Prueba otra vez.',
    'auth/popup-closed-by-user': 'Has cerrado la ventana de Google sin terminar.', 'auth/cancelled-popup-request': 'Has cerrado la ventana de Google sin terminar.', 'auth/popup-blocked': 'El navegador ha bloqueado la ventana de Google. Permite las ventanas emergentes y prueba otra vez.',
    'auth/operation-not-allowed': 'Esta forma de entrar todavía no está activada.', 'auth/user-mismatch': 'Elige la misma cuenta de Google con la que entraste.',
  };
  const dice = e => { console.warn(e.code || e); return ERR[e.code] || 'Algo ha fallado. Prueba otra vez.'; };

  // Visitas. Sin permiso se suma la visita y no se guarda nada en el dispositivo. Con permiso, un código al azar distingue a quien vuelve.
  // No cuenta el administrador. Un documento por dispositivo y día; los que empiezan por ceros son visitas sin permiso.
  let contada = false, espera = null;
  const azar = n => [...crypto.getRandomValues(new Uint8Array(n))].map(b => b.toString(16).padStart(2, '0')).join('');
  const apunta = (d, v, n, r) => fb.setDoc(fb.doc(fb.db, 'visitas', `${d}_${v}`), { d, v, n, r });
  const valeContar = () => fb && !lee('novis', false) && !navigator.webdriver && !navigator.globalPrivacyControl && /github\.io$/.test(location.hostname);
  function anonima() { clearTimeout(espera); if (contada || !valeContar()) return; contada = true; apunta(hoyISO(), '00000000' + azar(4), 1, true).catch(e => console.warn('visita', e.code)); }
  async function visita() {
    if (jefe) guarda('novis', true);
    const si = lee('cookies', ''); if (si !== 'si') { quita('vis'); pideCookies(); }
    if (contada || !valeContar()) return;
    // Aún sin respuesta: se le da un rato para contestar antes de contarla como anónima.
    if (!si) { clearTimeout(espera); espera = setTimeout(anonima, 2e4); document.addEventListener('visibilitychange', () => { if (document.hidden) anonima(); }, { once: true }); return; }
    if (si === 'no') return anonima();
    clearTimeout(espera); contada = true;
    const d = hoyISO(), t = Date.now(); let a = lee('vis', {});
    if (a.ini && masDias(a.ini, 390) < d) a = {}; // el código caduca a los trece meses
    if (a.d === d && t - a.u < 18e5) return guarda('vis', { ...a, u: t }); // la misma visita: menos de media hora
    const v = a.v || azar(8), n = Math.min(200, a.d === d ? a.n + 1 : 1), ini = a.ini || d;
    try { await apunta(d, v, n, d !== ini); guarda('vis', { v, ini, d, n, u: t }); } catch (e) { console.warn('visita', e.code); }
  }
  // r === false solo el primer día de cada dispositivo: contarlos da los visitantes distintos de siempre.
  const visitas = async desde => {
    const c = fb.collection(fb.db, 'visitas'), [t, u, l] = await Promise.all([fb.getAggregateFromServer(c, { n: fb.sum('n') }), fb.getCountFromServer(fb.query(c, fb.where('r', '==', false))), fb.getDocs(fb.query(c, fb.where('d', '>=', desde)))]);
    return { total: t.data().n || 0, distintos: u.data().count, docs: l.docs.map(x => x.data()) };
  };

  async function arranca() {
    pideCookies();
    if (!window.FIREBASE) return;
    try {
      const [a, b, c] = await Promise.all(['app', 'auth', 'firestore'].map(m => import(`${SDK}${m}.js`)));
      const app = a.initializeApp(window.FIREBASE);
      fb = { ...b, ...c, auth: b.getAuth(app), db: c.getFirestore(app) };
      fb.auth.languageCode = 'es';
      b.onAuthStateChanged(fb.auth, async x => {
        corta?.(); corta = null; jefe = !!x && await esJefe(x.email).catch(() => false); visita(); u = x; estado = x ? 'dentro' : 'fuera'; fallo = ''; bien = leido = false;
        if (x) {
          try {
            const s = await fb.getDoc(doc()), d = s.exists() ? s.data() : null, m = datos(); leido = true;
            // La primera vez en este dispositivo se junta lo que hubiera; después manda la cuenta.
            if (lee('uid', '') !== x.uid) {
              const ids = new Set((d?.ops || []).map(o => o.id));
              local({ fav: [...new Set([...(d?.fav || []), ...m.fav])], per: { ...m.per, ...d?.per }, ops: [...(d?.ops || []), ...m.ops.filter(o => !ids.has(o.id))], avisos: d ? d.avisos || '' : 'fav' });
              guarda('uid', x.uid); await sube();
            } else { if (d) { local(d); bien = true; } if (d?.verificado !== x.emailVerified) await sube(); }
            corta = fb.onSnapshot(doc(), s => { if (s.exists() && !s.metadata.hasPendingWrites && huella(datos()) !== huella(s.data())) { local(s.data()); pinta(true); } }, console.error);
          } catch (e) { console.error(e); fallo = 'No se han podido leer los datos de tu cuenta. Lo que ves está guardado solo en este dispositivo. Recarga la página.'; }
        }
        pinta(!!x);
      });
    } catch (e) { console.error(e); estado = 'error'; pinta(true); }
  }
  // Devuelven el texto del error, o nada si va bien.
  const entra = (c, k) => fb.signInWithEmailAndPassword(fb.auth, c, k).then(() => {}, dice);
  const crea = (c, k, nom) => fb.createUserWithEmailAndPassword(fb.auth, c, k).then(async r => { await fb.updateProfile(r.user, { displayName: nom }).catch(console.error); pinta(); await fb.sendEmailVerification(r.user).catch(console.error); }, dice);
  // Sin nada asíncrono antes de abrir la ventana: si no, Safari la bloquea.
  const google = () => { const g = new fb.GoogleAuthProvider(); g.setCustomParameters({ prompt: 'select_account' }); return fb.signInWithPopup(fb.auth, g).then(() => {}, dice); };
  const conClave = () => !!u?.providerData.some(p => p.providerId === 'password');
  const recupera = c => fb.sendPasswordResetEmail(fb.auth, c).then(() => {}, dice);
  const reenvia = () => fb.sendEmailVerification(u).then(() => { nota = 'Correo enviado. Mira también en spam.'; }, e => { nota = dice(e); }).then(pinta);
  const comprueba = async () => {
    try { await fb.reload(u); if (u.emailVerified) { await fb.getIdToken(u, true); if (leido) await sube(); nota = ''; } else nota = 'Todavía no consta. Abre el enlace del correo y vuelve a pulsar.'; } catch (e) { nota = dice(e); }
    pinta();
  };
  const usuarios = async () => (await fb.getDocs(fb.collection(fb.db, 'usuarios'))).docs.map(d => d.data());
  const olvida = () => { local({}); guarda('uid', ''); nota = ''; };
  const sale = async () => { corta?.(); corta = null; const ok = bien; await fb.signOut(fb.auth); if (ok) olvida(); pinta(); }; // si no llegó a guardarse en la cuenta, se queda en el dispositivo
  const borra = async k => {
    try { await (conClave() ? fb.reauthenticateWithCredential(u, fb.EmailAuthProvider.credential(u.email, k)) : fb.reauthenticateWithPopup(u, new fb.GoogleAuthProvider())); } catch (e) { return dice(e); }
    try { corta?.(); corta = null; await fb.deleteDoc(doc()); olvida(); await fb.deleteUser(u); } catch (e) { return dice(e); }
    pinta();
  };
  return { arranca, visita, visitas, google, conClave, entra, crea, recupera, reenvia, comprueba, sale, borra, datos, usuarios, get jefe() { return jefe; }, get u() { return u; }, get estado() { return estado; }, get fallo() { return fallo; }, get nota() { return nota; },
    pon(k, v) { guarda(k, v); if (!u) return; if (leido) return sube(); guarda('uid', ''); /* al volver a entrar se junta con lo de la cuenta */ } };
})();

const numero = s => { s = String(s).trim().replace(/\s/g, ''); if (s.includes(',')) s = s.replace(/\./g, '').replace(',', '.'); return /^\d*\.?\d+$|^\d+\.$/.test(s) ? +s : NaN; };

// ---------- Seguimiento ----------
const alcanza = (x, l) => l != null && x.per != null && x.per <= l;
const campoPer = x => {
  const l = Cuenta.datos().per[x.t];
  return `<label class="lper">Avisarme si el PER baja a<input data-per="${esc(x.t)}" inputmode="decimal" placeholder="${x.perh ? nf(x.perh * .9, 0) : '15'}" value="${l == null ? '' : String(l).replace('.', ',')}"></label><p class="nota eper" role="status">${textoPer(x, l)}</p>`;
};
const textoPer = (x, l) => x.per == null ? 'Ahora no tiene PER: pierde dinero o falta el dato. Avisará cuando lo tenga y cumpla.' : l == null ? '' : alcanza(x, l) ? `<b class="sube">Ya está: hoy tiene ${veces(x.per)}.</b>` : `Hoy tiene ${veces(x.per)}. Le falta bajar un ${nf((1 - l / x.per) * 100, 0)} %.`;
document.addEventListener('change', e => {
  const t = e.target.dataset?.per; if (!t) return;
  const x = porT.get(t), v = e.target.value.trim(), n = numero(v), p = { ...Cuenta.datos().per }, sal = e.target.closest('label').nextElementSibling;
  if (v && !(n > 0 && n < 1000)) { sal.textContent = 'Escribe un número, por ejemplo 15 o 12,5.'; return; }
  if (v) p[t] = n; else delete p[t];
  Cuenta.pon('per', p); sal.innerHTML = (v ? 'Guardado. ' : 'Aviso quitado. ') + textoPer(x, v ? n : null);
});
function sigue(t, si) {
  const { fav, per } = Cuenta.datos();
  if (!si && per[t] != null) { const p = { ...per }; delete p[t]; guarda('per', p); }
  Cuenta.pon('fav', si ? [...new Set([...fav, t])] : fav.filter(k => k !== t));
}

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
// Sin fecha de compra (sf), la operación cuenta desde el día en que se apuntó y al precio de mercado de ese día.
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
  // o.c: euros por unidad de moneda que se pagaron de verdad, si se sabe (compras juntadas o coste puesto a mano).
  const aplica = o => {
    const m = porT.get(o.t).mon, e = o.n * o.p * (o.c || fx(m, o.f)), q = pos[o.t] ||= { n: 0, coste: 0, propio: 0, real: 0, ult: o.p };
    if (o.k === 'c') { q.n += o.n; q.coste += e; q.propio += o.n * o.p; comprado += e; }
    else { const c = q.n ? q.coste * Math.min(1, o.n / q.n) : 0; q.real += e - c; q.coste -= c; q.propio *= q.n ? 1 - Math.min(1, o.n / q.n) : 0; q.n = Math.max(0, q.n - o.n); if (q.n < 1e-9) q.n = q.coste = q.propio = 0; vendido += e; }
    q.ult = o.p; q.fult = o.sf ? '' : o.f;
  };
  const vale = (t, f) => { const q = pos[t]; if (!q?.n) return 0; const p = f > q.fult ? ultimo(precio[t], f) ?? q.ult : q.ult; return q.n * p * fx(porT.get(t).mon, f); };
  const fechas = [...new Set([...os.map(o => o.f), ...ts.flatMap(t => precio[t].map(x => x[0]))])].filter(f => os.length && f >= os[0].f).sort();
  for (const f of fechas) {
    while (i < os.length && os[i].f <= f) aplica(os[i++]);
    const v = ts.reduce((s, t) => s + vale(t, f), 0), g = v + vendido - comprado;
    serie.push({ f, v, g, r: comprado ? g / comprado : 0, neto: comprado - vendido });
  }
  const f = fechas.at(-1), filas = ts.map(t => { const q = pos[t], v = vale(t, f); return { t, n: q.n, medio: q.n ? q.propio / q.n : null, coste: q.coste, v, g: v - q.coste, r: q.coste ? v / q.coste - 1 : null, real: q.real }; }).sort((a, b) => b.v - a.v);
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
  const { fav, per, ops, avisos } = Cuenta.datos(), n = ++turno, u = Cuenta.u, E = Cuenta.estado;
  const xs = fav.map(t => porT.get(t)).filter(Boolean).sort((a, b) => alcanza(b, per[b.t]) - alcanza(a, per[a.t])), nueva = porT.get((par.get('t') || '').toUpperCase());
  document.title = 'Mi cuenta · CuevasRadar';
  V.innerHTML = `<h1>${u?.displayName ? `Hola, ${esc(u.displayName)}` : 'Mi cuenta'}</h1>
<div class="sesion">${u ? `<p class="nota">${esc(u.email)}. Tus datos se guardan en tu cuenta y los ves en cualquier dispositivo.</p>${Cuenta.jefe ? '<a class="btn" href="#/admin">Administrar</a> ' : ''}<button class="btn" id="sale">Salir</button>`
    : E === 'fuera' ? `<p class="nota">Con una cuenta ves tu cartera en todos tus dispositivos y recibes los avisos por correo.</p>
<div class="gog"><button class="btn" id="google"><img src="https://www.gstatic.com/firebasejs/ui/2.0.0/images/auth/google.svg" width="22" height="22" alt="">Continuar con Google</button><p class="aviso" id="gmal" role="alert" hidden></p></div>
<p class="osep">o con tu correo</p><form id="fses">
<label id="lnom" hidden>Usuario<input name="u" autocomplete="nickname" minlength="2" maxlength="30" disabled required></label><label>Correo<input name="c" type="email" autocomplete="email" required></label><label>Contraseña<input name="k" type="password" autocomplete="current-password" minlength="8" required></label>
<p class="aviso" role="alert" hidden></p><button class="btn p" id="envia">Entrar</button> <button type="button" class="btn" id="modo">Crear cuenta nueva</button><p><button type="button" class="enl" id="olvido">He olvidado la contraseña</button></p></form>`
    : E === 'cargando' ? '<p class="nota">Comprobando tu sesión…</p>' : `<p class="nota">${E === 'error' ? 'No se ha podido conectar con las cuentas. Recarga la página.' : 'Tu cartera y tus favoritas se guardan solo en este navegador.'}</p>`}</div>
${u && !u.emailVerified ? `<div class="aviso"><p>Confirma tu correo para recibir avisos: te hemos mandado un enlace.</p>${Cuenta.nota ? `<p role="status"><b>${esc(Cuenta.nota)}</b></p>` : ''}<p><button class="btn" id="ya">Ya lo he confirmado</button> <button class="btn" id="otra">Enviar otra vez</button></p></div>` : ''}
${Cuenta.fallo ? `<p class="aviso" role="alert">${esc(Cuenta.fallo)}</p>` : ''}
<h2>Mi cartera</h2><div id="res">${ops.length ? '<p class="nota">Calculando…</p>' : '<p>Aún no has apuntado nada. Añade tu primera compra y verás aquí cuánto ganas o pierdes.</p>'}</div>
<details id="alta" ${nueva || !ops.length ? 'open' : ''}><summary class="btn">Añadir o importar</summary><form id="fop" autocomplete="off">
<fieldset><legend class="oculto">Tipo</legend><label><input type="radio" name="k" value="c" checked><span>Compra</span></label><label><input type="radio" name="k" value="v"><span>Venta</span></label><label><input type="radio" name="k" value="d"><span>DEGIRO</span></label></fieldset>
<label class="ancha">Empresa<input name="t" list="lt" required placeholder="Escribe el nombre o el ticker" autocapitalize="off" value="${nueva ? esc(`${nueva.nom} (${nueva.t})`) : ''}"></label><datalist id="lt">${D.map(x => `<option value="${esc(`${x.nom} (${x.t})`)}">`).join('')}</datalist>
<label><span class="et"><span id="qp">Precio medio de compra</span><span id="mon"></span></span><input name="p" inputmode="decimal" required placeholder="125,50"></label>
<label><span class="et">Número de acciones</span><input name="n" inputmode="decimal" required placeholder="10"></label>
<details class="ancha"><summary class="enl">Añadir la fecha (opcional)</summary><input name="f" type="date" min="2006-01-01" max="${hoyISO()}" aria-label="Fecha"><p class="nota">Con la fecha, la gráfica empieza ese día y usa el cambio de moneda de entonces. Sin ella, empieza hoy.</p></details><p class="aviso ancha" id="mal" role="alert" hidden></p>
<button class="btn p ancha">Guardar</button></form>${Degiro.html}</details>
${ops.length ? `<details><summary class="btn">Ver operaciones (${ops.length})</summary><ul class="ops">${orden(ops).reverse().map(o => `<li><span>${o.k === 'c' ? 'Compra' : 'Venta'} de <b>${esc(o.t)}</b><small>${o.sf ? 'Apuntada el ' : ''}${new Date(o.f).toLocaleDateString('es-ES')} · ${nf(o.n, Number.isInteger(o.n) ? 0 : 4)} × ${esc(dinero(o.p, porT.get(o.t)?.mon))}</small></span><button class="btn" data-id="${esc(o.id)}" aria-label="Borrar ${o.k === 'c' ? 'compra' : 'venta'} de ${esc(o.t)}">Borrar</button></li>`).join('')}</ul></details>` : ''}
<h2>Mis favoritas</h2>${xs.length ? `<ul class="seg">${xs.map(x => `<li class="${alcanza(x, per[x.t]) ? 'ya' : ''}"><div><a href="${url(x.t)}"><b>${esc(x.nom)}</b><span class="est ${x.e}">${st(x.e)}</span><small>${bandera(x.t)} ${esc(bolsaDe(x.t)[1])} · ${esc(x.t)} · ${esc(dinero(x.p, x.mon))} · PER ${veces(x.per)}${x.perh ? `, su mediana ${veces(x.perh)}` : ''}</small></a><button class="btn" data-quita="${esc(x.t)}" aria-label="Quitar de favoritas ${esc(x.nom)}">Quitar</button></div>${campoPer(x)}</li>`).join('')}</ul>` : '<p>Aún no tienes ninguna. Busca una empresa y pulsa «☆ Favorita».</p>'}
<div class="avi"><h3>Avisos por correo</h3>${u ? `<fieldset><legend class="oculto">De qué empresas quieres avisos</legend>${[['fav', 'Favoritas'], ['todas', 'Todas'], ['', 'Ninguno']].map(([v, t]) => `<label><input type="radio" name="avi" value="${v}" ${v === avisos ? 'checked' : ''}><span>${t}</span></label>`).join('')}</fieldset><p id="tavi" role="status"></p><p class="nota">Como mucho un correo por noche a ${esc(u.email)}, tras el cierre de Nueva York.</p>` : E === 'fuera' ? '<p>Entra en tu cuenta para recibir un correo cuando una favorita pase a «Óptima» o baje al PER que le pongas.</p>' : '<p>De momento, los avisos de PER salen en esta página.</p>'}</div>
${u ? `<details style="margin-top:2.4rem"><summary class="btn">Borrar mi cuenta</summary><form id="fbor"><p>Se borran tu cartera, tu lista y tus avisos. No se puede deshacer.</p>${Cuenta.conClave() ? '<label>Tu contraseña<input name="k" type="password" autocomplete="current-password" required></label>' : '<p class="nota">Google te pedirá que confirmes que eres tú.</p>'}<p class="aviso" role="alert" hidden></p><button class="btn">Borrar para siempre</button></form></details><p class="nota">Se guardan tu usuario, tu correo, tu lista y tus operaciones en Firebase, de Google. El administrador de la web puede acceder a ellos para mantener el servicio, pero no ve tu contraseña.</p>` : ''}`;
  const di = (f, t) => { const a = f.querySelector('[role=alert]'); a.textContent = t || ''; a.hidden = !t; };
  if (u) {
    $('#sale').onclick = Cuenta.sale; 
    const T = { fav: 'Te escribimos cuando una de tus favoritas pase a «Óptima» o baje al PER que le hayas puesto.', todas: 'Te escribimos cuando cualquier empresa de la web pase a «Óptima», y cuando una favorita baje al PER que le hayas puesto.', '': 'No recibirás ningún correo.' };
    $('#tavi').textContent = T[avisos] || T[''];
    V.querySelectorAll('[name=avi]').forEach(r => r.onchange = () => { $('#tavi').textContent = T[r.value]; Cuenta.pon('avisos', r.value); });
    if ($('#ya')) { $('#ya').onclick = Cuenta.comprueba; $('#otra').onclick = Cuenta.reenvia; }
    $('#fbor').onsubmit = async e => { e.preventDefault(); const f = e.target; di(f, await Cuenta.borra(f.elements.k?.value)); };
  } else if ($('#fses')) {
    $('#google').onclick = async e => { const b = e.currentTarget, m = $('#gmal'); m.hidden = true; b.disabled = true; const t = await Cuenta.google(); b.disabled = false; m.textContent = t || ''; m.hidden = !t; };
    const f = $('#fses'), c = f.elements; let alta = false;
    $('#modo').onclick = () => {
      alta = !alta; di(f); $('#lnom').hidden = c.u.disabled = !alta; $('#olvido').hidden = alta;
      $('#envia').textContent = alta ? 'Crear cuenta' : 'Entrar'; $('#modo').textContent = alta ? 'Ya tengo cuenta' : 'Crear cuenta nueva';
      c.k.autocomplete = alta ? 'new-password' : 'current-password'; (alta ? c.u : c.c).focus();
    };
    f.onsubmit = async e => {
      e.preventDefault(); const bs = f.querySelectorAll('button'), nom = c.u.value.trim(); di(f);
      if (alta && nom.length < 2) return di(f, 'Escribe un nombre de usuario.');
      bs.forEach(x => x.disabled = true);
      const t = await (alta ? Cuenta.crea(c.c.value.trim(), c.k.value, nom) : Cuenta.entra(c.c.value.trim(), c.k.value)); bs.forEach(x => x.disabled = false); if (t) di(f, t);
    };
    $('#olvido').onclick = async () => { const c = f.elements.c; if (!c.value || !c.checkValidity()) { di(f, 'Escribe tu correo arriba y vuelve a pulsar.'); return c.focus(); } di(f, await Cuenta.recupera(c.value.trim()) || 'Si hay una cuenta con ese correo, te llegará un enlace para cambiar la contraseña.'); };
  }
  V.querySelector('.seg')?.addEventListener('click', e => { const t = e.target.dataset.quita; if (t) { sigue(t, false); ruta(); } });
  V.querySelector('.ops')?.addEventListener('click', e => {
    const id = e.target.dataset.id; if (!id) return;
    const o = ops.find(o => o.id === id), resto = ops.filter(o => o.id !== id);
    if (o.k === 'c' && disponibles(resto, o.t, '0') < -1e-9) return alert('Hay una venta que depende de esta compra. Borra antes la venta.');
    if (confirm(`¿Borrar esta ${o.k === 'c' ? 'compra' : 'venta'} de ${o.t}?`)) { Cuenta.pon('ops', resto); ruta(); }
  });
  formulario(ops); Degiro.monta();
  if (ops.length) calcula(ops).then(r => { if (n === turno && $('#res')) resumen(r, ops); }).catch(e => { console.error(e); if (n === turno && $('#res')) $('#res').innerHTML = '<p class="aviso">No se han podido cargar los precios. Recarga la página.</p>'; });
}

// ---------- Aviso de cookies ----------
const quita = k => { delete memoria[k]; try { localStorage.removeItem('bolsa-' + k); } catch {} };
function pideCookies() {
  const c = $('#cook'), falta = !lee('cookies', '') && !lee('novis', false);
  if (!falta || c) { if (!falta) c?.remove(); return; }
  document.body.insertAdjacentHTML('beforeend', `<section id="cook" role="region" aria-label="Aviso de cookies"><p><b>¿Nos dejas contar tus visitas?</b> Guardaríamos en tu dispositivo un código anónimo para saber cuánta gente vuelve. Sin publicidad. <a href="#/metodo">Más información</a></p><div><button type="button" class="btn" data-c="no">Rechazar</button><button type="button" class="btn" data-c="si">Aceptar</button></div></section>`);
  $('#cook').onclick = e => { const v = e.target.dataset.c; if (v) eligeCookies(v); };
}
function eligeCookies(v) { guarda('cookies', v); if (v === 'no') quita('vis'); $('#cook')?.remove(); Cuenta.visita(); }

// ---------- Estadística de visitas ----------
async function verVisitas(n, cuantos) {
  const vivo = () => n === turno && $('#vis'), hoy = hoyISO(), dias = Array.from({ length: cuantos }, (_, i) => masDias(hoy, i - cuantos + 1));
  try {
    const { total, distintos, docs } = await Cuenta.visitas(dias[0]); if (!vivo()) return;
    const por = Object.fromEntries(dias.map(d => [d, { d, v: 0, nuevos: 0, vuelven: 0 }])), quien = {};
    docs.forEach(x => { const p = por[x.d]; if (!p) return; p.v += x.n; if (x.v.startsWith('00000000')) return; x.r ? p.vuelven++ : p.nuevos++; const q = quien[x.v] ||= { n: 0, r: false }; q.n += x.n; q.r ||= x.r; });
    const xs = dias.map(d => por[d]), h = por[hoy], qs = Object.values(quien), rep = qs.filter(q => q.r || q.n > 1).length, caja = l => `<dl>${l.map(([a, b]) => `<div><dt>${a}</dt><dd>${b}</dd></div>`).join('')}</dl>`;
    $('#vis').innerHTML = `${caja([['Visitas totales', nf(total, 0)], ['Visitantes distintos', nf(distintos, 0)], ['Visitas hoy', h.v], ['Distintos hoy', h.nuevos + h.vuelven]])}
<div class="ran2" role="group" aria-label="Periodo">${[7, 30, 90].map(k => `<button type="button" class="btn" data-k="${k}" aria-pressed="${k === cuantos}">${k} días</button>`).join('')}</div>
<p>En ${cuantos} días: <b>${nf(xs.reduce((s, p) => s + p.v, 0), 0)}</b> visitas. Entre quienes aceptan cookies, <b>${nf(qs.length, 0)}</b> visitantes distintos. Han repetido <b>${nf(rep, 0)}</b>${qs.length ? ` (${pct(rep / qs.length, 0).replace('+', '')})` : ''}.</p>
<div class="gvis"><h3>Visitas al día</h3><div id="gv1"></div></div><div class="gvis"><h3>Visitantes distintos al día</h3><div id="gv2"></div></div>
<p class="nota">Las visitas se cuentan todas. Los distintos y los que repiten, solo entre quienes aceptan el aviso de cookies. Cada visitante es un dispositivo: el móvil y el ordenador cuentan como dos. Volver antes de media hora no suma otra visita. Las tuyas no se cuentan.</p>`;
    barras($('#gv1'), xs, [['v', 'Visitas', '#29e0ff']]); barras($('#gv2'), xs, [['nuevos', 'Nuevos', '#29e0ff'], ['vuelven', 'Repiten', '#ff4fb8']]);
    $('#vis').querySelectorAll('[data-k]').forEach(b => b.onclick = () => verVisitas(n, +b.dataset.k));
  } catch (e) { console.error(e); if (vivo()) $('#vis').innerHTML = `<p class="aviso">${e.code === 'permission-denied' ? 'Firebase aún no deja guardar ni ver las visitas. Publica las reglas nuevas en Firestore, espera un minuto y recarga.' : 'No se han podido cargar las visitas. Recarga la página.'}</p>`; }
}
function barras(caja, xs, series) {
  const W = Math.max(260, Math.round(caja.clientWidth)), H = 170, R = 30, B = 22, T = 8, sum = p => series.reduce((s, [k]) => s + p[k], 0), mx = Math.max(1, ...xs.map(sum)), paso = [1, 2, 5, 10, 20, 50, 100, 200, 500, 1000, 5000, 1e4].find(p => mx / p <= 4) || 1e5, hi = Math.ceil(mx / paso) * paso, ew = (W - R) / xs.length, g = Math.min(3, ew * .25), y = v => T + (H - T - B) * (1 - v / hi);
  const dia = (d, o = { day: 'numeric', month: 'short' }) => new Date(d + 'T12:00').toLocaleDateString('es-ES', o), marcas = xs.length > 7 ? [0, Math.floor((xs.length - 1) / 2), xs.length - 1] : xs.map((_, i) => i);
  caja.innerHTML = `<p class="gl"></p><svg width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" role="img" aria-label="${series.map(s => s[1]).join(' y ')} por día, ${xs.length} días. Máximo ${mx}.">${Array.from({ length: hi / paso + 1 }, (_, i) => i * paso).map(v => `<line class="rej" x1="0" x2="${W - R}" y1="${y(v)}" y2="${y(v)}"/><text x="${W}" y="${y(v) + 4}" text-anchor="end">${nf(v, 0)}</text>`).join('')}
${xs.map((p, i) => { let a = 0; return `<g data-i="${i}">${series.map(([k, , c]) => { const v = p[k]; if (!v) return ''; const y1 = y(a + v), h = y(a) - y1; a += v; return `<rect x="${(i * ew + g / 2).toFixed(1)}" y="${y1.toFixed(1)}" width="${(ew - g).toFixed(1)}" height="${Math.max(1, h - (a > v ? 1.5 : 0)).toFixed(1)}" rx="${Math.min(3, ew / 4).toFixed(1)}" fill="${c}"/>`; }).join('')}</g>`; }).join('')}
${marcas.map(i => `<text x="${i * ew + ew / 2}" y="${H - 4}" text-anchor="${xs.length <= 7 ? 'middle' : i === 0 ? 'start' : i === xs.length - 1 ? 'end' : 'middle'}">${xs.length <= 7 ? dia(xs[i].d, { weekday: 'short' }) : dia(xs[i].d)}</text>`).join('')}</svg>${series.length > 1 ? `<p class="ley">${series.map(([, t, c]) => `<span style="--c:${c}">${t}</span>`).join('')}</p>` : ''}`;
  const svg = caja.querySelector('svg'), gl = caja.querySelector('.gl'), pon = i => { const p = xs[i]; gl.innerHTML = `${i === xs.length - 1 ? 'Hoy' : dia(p.d, { weekday: 'short', day: 'numeric', month: 'short' })}: <b>${nf(sum(p), 0)}</b>${series.length > 1 ? ` (${series.map(([k, t]) => `${p[k]} ${t.toLowerCase()}`).join(', ')})` : ''}`; svg.querySelectorAll('g').forEach(q => q.classList.toggle('sel', +q.dataset.i === i)); };
  svg.onpointerdown = svg.onpointermove = e => pon(Math.max(0, Math.min(xs.length - 1, Math.floor((e.clientX - svg.getBoundingClientRect().left) / ew)))); svg.onpointerleave = () => pon(xs.length - 1); pon(xs.length - 1);
}

// ---------- Página «Administrar» (solo el administrador) ----------
function admin() {
  document.title = 'Administrar · CuevasRadar';
  const E = Cuenta.estado, n = ++turno;
  if (!Cuenta.jefe) { V.innerHTML = `<h1>Administrar</h1><p class="nota">${E === 'cargando' ? 'Comprobando tu sesión…' : 'Esta página es solo para el administrador.'}</p>${E === 'cargando' ? '' : '<p style="margin-top:1rem"><a class="btn" href="#/cuenta">Ir a Mi cuenta</a></p>'}`; return; }
  const cuantas = f => D.filter(f).length, sin = D.filter(x => x.e === 'sin'), fac = x => [...x.sc, ...x.sm], caja = xs => `<dl>${xs.map(([a, b]) => `<div><dt>${a}</dt><dd>${b}</dd></div>`).join('')}</dl>`;
  const AV = { '': 'ninguno', fav: 'solo favoritas', todas: 'todas' };
  V.innerHTML = `<h1>Administrar</h1><h2>Usuarios</h2><div id="usu"><p class="nota">Cargando…</p></div>
<h2>Visitas</h2><div id="vis"><p class="nota">Cargando…</p></div>
<h2>Datos de bolsa</h2><p class="nota">${esc($('#fecha').textContent)}</p>${caja([['Empresas', D.length], ['Óptimas', cuantas(x => x.e === 'optimo')], ['Con todos los datos', cuantas(x => fac(x).every(s => s.v != null))], ['Sin puntuar', sin.length]])}
<details style="margin-top:1rem"><summary class="btn">Ver las que no se puntúan</summary><ul class="ops">${sin.map(x => `<li><a href="${url(x.t)}"><b>${esc(x.t)}</b> ${esc(x.nom)}</a></li>`).join('') || '<li>Ninguna</li>'}</ul></details>
<h2>Accesos</h2><p class="acc"><a class="btn" href="https://console.firebase.google.com/project/${window.FIREBASE.projectId}/authentication/users" target="_blank" rel="noopener">Cuentas en Firebase</a> <a class="btn" href="https://console.firebase.google.com/project/${window.FIREBASE.projectId}/firestore" target="_blank" rel="noopener">Datos en Firebase</a> <a class="btn" href="https://github.com/jjavirp-coder/Proyecto/actions" target="_blank" rel="noopener">Actualizaciones y correos</a></p>`;
  verVisitas(n, 30);
  Cuenta.usuarios().then(us => {
    if (n !== turno || !$('#usu')) return;
    us.sort((a, b) => a.email.localeCompare(b.email));
    const per = d => Object.keys(d.per || {}).length;
    $('#usu').innerHTML = `${caja([['Registrados', us.length], ['Correo confirmado', us.filter(d => d.verificado).length], ['Piden avisos', us.filter(d => d.avisos).length], ['Con cartera', us.filter(d => d.ops?.length).length]])}
${us.length > 6 ? '<label class="fil">Buscar por correo<input type="search" id="fu" autocomplete="off"></label>' : ''}<ul class="usu">${us.map(d => `<li data-c="${esc(d.email.toLowerCase())}"><b>${esc(d.email)}</b><span class="${d.verificado ? 'sube' : 'pend'}">${d.verificado ? 'Confirmado' : 'Sin confirmar'}</span>
<small>Avisos: ${AV[d.avisos || ''] || 'ninguno'}<br>Favoritas: ${d.fav?.length || 0} · Con PER puesto: ${per(d)} · Operaciones apuntadas: ${d.ops?.length || 0}</small></li>`).join('')}</ul>`;
    if ($('#fu')) $('#fu').oninput = e => { const q = e.target.value.trim().toLowerCase(); V.querySelectorAll('.usu li').forEach(li => { li.hidden = !li.dataset.c.includes(q); }); };
  }).catch(e => { console.error(e); if (n === turno && $('#usu')) $('#usu').innerHTML = `<p class="aviso">${e.code === 'permission-denied' ? 'Firebase no te deja ver los usuarios. Publica las reglas nuevas en Firestore, espera un minuto y recarga.' : 'No se han podido cargar los usuarios. Recarga la página.'}</p>`; });
}

// Editar una posición: acciones que se tienen y precio medio.
function edita(b, q) {
  const li = b.parentNode, x = porT.get(q.t), abierto = li.querySelector('.edi'), suyas = () => Cuenta.datos().ops.filter(o => o.t === q.t), os = suyas(), txt = v => String(+v.toFixed(4)).replace('.', ',');
  V.querySelectorAll('.edi').forEach(f => { f.previousElementSibling.setAttribute('aria-expanded', false); f.remove(); });
  if (abierto) return;
  b.setAttribute('aria-expanded', true);
  const n0 = txt(q.n), p0 = txt(q.medio), e0 = q.coste.toFixed(2).replace('.', ',');
  b.insertAdjacentHTML('afterend', `<form class="edi" autocomplete="off"><label>Acciones que tengo<input name="n" inputmode="decimal" required value="${n0}"></label><label>Precio medio (${esc({ USD: 'dólares', EUR: 'euros', GBp: 'peniques', CAD: 'dólares can.', CHF: 'francos' }[x.mon] || x.mon)})<input name="p" inputmode="decimal" required value="${p0}"></label>${x.mon === 'EUR' ? '' : `<label class="ancho2">Total que pagaste por ellas, en euros<input name="e" inputmode="decimal" required value="${e0}"></label><p class="nota">Depende del cambio de moneda de cuando compraste. Para que cuadre con tu bróker, pon aquí su valor en euros menos la ganancia.</p>`}
${os.length > 1 ? `<p class="nota">Tienes ${os.length} operaciones de esta empresa. Si cambias algo, quedarán juntas en una sola compra${os.some(o => o.k === 'v') ? ' y dejará de contar lo ganado en sus ventas' : ''}.</p>` : ''}<p class="aviso" role="alert" hidden></p><button class="btn p">Guardar</button><div class="bots"><a class="btn" href="${url(q.t)}">Ver ficha</a><button type="button" class="btn borra">Eliminar</button></div></form>`);
  const f = li.querySelector('.edi'), di = t => { const a = f.querySelector('[role=alert]'); a.textContent = t; a.hidden = false; };
  f.onsubmit = e => {
    e.preventDefault(); const vn = f.elements.n.value.trim(), vp = f.elements.p.value.trim(), n = numero(vn), p = numero(vp), ve = f.elements.e?.value.trim() ?? e0, eu = numero(ve);
    if (!(n > 0)) return di('Escribe cuántas acciones tienes. Si ya no tienes ninguna, pulsa Eliminar.');
    if (!(p > 0)) return di('Escribe el precio medio por acción.');
    if (!(eu > 0)) return di('Escribe cuántos euros pagaste en total.');
    if (vn !== n0 || vp !== p0 || ve !== e0) {
      const o = orden(suyas()).find(o => o.k === 'c'), una = suyas().length === 1;
      // Lo que no se ha tocado conserva todos sus decimales.
      const nn = vn === n0 ? q.n : n, np = vp === p0 ? q.medio : p, c = ve !== e0 ? eu / (nn * np) : q.coste / (q.n * q.medio);
      if (x.mon !== 'EUR') { const hoyC = q.v / (q.n * x.p); if (ve !== e0 && (c > hoyC * 2 || c < hoyC / 2)) return di('Ese total en euros no cuadra con las acciones y el precio medio. Revísalo.'); }
      const nueva = { ...o, n: nn, p: np, ...(x.mon === 'EUR' ? {} : { c: +c.toPrecision(8) }), ...(una ? {} : { id: Date.now().toString(36) + Math.random().toString(36).slice(2, 7) }) };
      Cuenta.pon('ops', [...Cuenta.datos().ops.filter(o => o.t !== q.t), nueva]);
    }
    f.remove(); ruta();
  };
  f.querySelector('.borra').onclick = () => {
    const n = suyas().length;
    if (confirm(`¿Eliminar ${x.nom} de tu cartera? Se ${n === 1 ? 'borra su operación' : `borran sus ${n} operaciones`}. En tu bróker no cambia nada.`)) { Cuenta.pon('ops', Cuenta.datos().ops.filter(o => o.t !== q.t)); f.remove(); ruta(); }
  };
}

function resumen(r, ops) {
  const T = r.total, fuera = [...new Set(ops.map(o => o.t).filter(t => !porT.has(t)))];
  // Las vendidas del todo no salen en la lista, pero su resultado sigue en la ganancia total.
  const hoy = r.filas.filter(q => q.n > 1e-4), idas = r.filas.filter(q => !(q.n > 1e-4)), real = idas.reduce((s, q) => s + q.real, 0);
  $('#res').innerHTML = T ? `<dl class="cuatro"><div><dt>Valor hoy</dt><dd>${euro(T.v)}</dd></div><div><dt>Ganancia total</dt><dd class="${signo(T.g)}">${euro(T.g, 1)}</dd></div><div><dt>Rentabilidad</dt><dd class="${signo(T.g)}">${pct(T.r, 1)}</dd></div><div><dt>Comprado</dt><dd>${euro(r.comprado)}</dd></div></dl>
<div class="gcar"></div><ul class="pos">${hoy.map(q => { const x = porT.get(q.t); return `<li><button type="button" class="fila" data-t="${esc(q.t)}" aria-expanded="false"><span><b>${esc(x.nom)}</b><span class="est ${x.e}">${st(x.e)}</span><small>${bandera(x.t)} ${esc(bolsaDe(x.t)[1])} · ${nf(q.n, Number.isInteger(q.n) ? 0 : 4)} acciones<br>Compra media ${esc(dinero(q.medio, x.mon))} · hoy ${esc(dinero(x.p, x.mon))}${q.real ? `<br>Ganado en ventas ${euro(q.real, 1)}` : ''}</small></span><span class="der">${euro(q.v)}<small class="${signo(q.g)}">${euro(q.g, 1)} (${pct(q.r, 1)})</small></span><span class="lapiz" aria-hidden="true">✎</span><span class="oculto">Editar</span></button></li>`; }).join('')}</ul>
${idas.length ? `<p class="nota">La ganancia total incluye ${euro(real, 1)} de ${idas.length === 1 ? 'una empresa que ya vendiste' : `${idas.length} empresas que ya vendiste`}.</p>` : ''}<p class="nota">En euros${ops.some(o => o.sf && porT.get(o.t)?.mon !== 'EUR') ? '. En las compras sin fecha se usa el cambio de moneda del día en que las apuntaste' : ', al cambio de cada día'}. La rentabilidad es lo ganado, incluidas las ventas, entre todo lo comprado. No cuenta dividendos ni comisiones.</p><p class="nota">El estado de cada empresa resume qué factores cumple hoy. No indica que debas comprar, vender ni mantener.</p>` : '';
  if (fuera.length) $('#res').insertAdjacentHTML('beforeend', `<p class="aviso">Sin precio en la web, no entran en el cálculo: ${esc(fuera.join(', '))}.</p>`);
  if (!T) return;
  $('#res').querySelectorAll('.fila').forEach(b => b.onclick = () => edita(b, hoy.find(q => q.t === b.dataset.t)));
  if (r.serie.length > 1) graficaCartera($('.gcar'), r.serie);
  else $('.gcar').outerHTML = '<p class="nota">La gráfica empieza hoy: irá creciendo con cada cierre de la bolsa.</p>';
}

function formulario(ops) {
  const F = $('#fop'), c = F.elements, mal = $('#mal'); let cierre = null, vez = 0;
  const cual = () => { const v = c.t.value.trim(), m = v.match(/\(([^()]+)\)$/); return porT.get((m ? m[1] : v).toUpperCase()) || (v.length > 2 ? encuentra(v)[0] : null); };
  const pon = async () => {
    const x = cual(), f = c.f.value, k = ++vez; cierre = null;
    $('#qp').textContent = c.k.value === 'c' ? 'Precio medio de compra' : 'Precio de venta';
    $('#mon').textContent = x ? `, en ${{ EUR: 'euros', USD: 'dólares', GBp: 'peniques', CAD: 'dólares canadienses', CHF: 'francos suizos', DKK: 'coronas danesas', SEK: 'coronas suecas' }[x.mon] || x.mon}` : '';
    if (x && f) try { const p = ultimo(await cierresDe(x.t), f); if (k === vez) { cierre = p; if (p && !c.p.value) c.p.value = String(p).replace('.', ','); } } catch {}
  };
  c.t.onchange = () => { const x = cual(); if (x) c.t.value = `${x.nom} (${x.t})`; pon(); };
  c.f.onchange = pon; F.querySelectorAll('[name=k]').forEach(r => r.onchange = () => { const d = r.value === 'd'; F.classList.toggle('dg', d); $('#imp').hidden = !d; if (!d) pon(); });
  F.onsubmit = e => {
    e.preventDefault();
    const x = cual(), n = numero(c.n.value), p = numero(c.p.value), sf = !c.f.value, f = c.f.value || hoyISO(), k = c.k.value, di = s => { mal.textContent = s; mal.hidden = false; };
    if (!x) return di('No encuentro esa empresa. Elige una de la lista.');
    if (!(p > 0)) return di('Escribe el precio por acción.');
    if (!(n > 0)) return di('Escribe cuántas acciones son.');
    if (f > hoyISO()) return di('La fecha no puede ser futura.');
    const hay = Math.max(0, disponibles(ops, x.t, f));
    if (k === 'v' && n > hay + 1e-9) return di(`${sf ? 'Solo' : 'En esa fecha solo'} tienes ${hay.toLocaleString('es-ES', { maximumFractionDigits: 4 })} acciones de ${x.nom} para vender.`);
    if (cierre && (p / cierre > 1.6 || p / cierre < .6) && !confirm(`Ese día cerró a ${dinero(cierre, x.mon)}, muy lejos de lo que has puesto. Si después dividió sus acciones (split), usa el precio y el número de acciones de ahora. ¿Guardar igualmente?`)) return;
    Cuenta.pon('ops', [...ops, { id: Date.now().toString(36) + Math.random().toString(36).slice(2, 7), t: x.t, k, f, n, p, ...(sf && { sf: true }) }]);
    if (actual() !== '#/cuenta') location.hash = '#/cuenta'; else ruta();
  };
  pon();
}
