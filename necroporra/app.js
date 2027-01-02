"use strict";
const $ = s => document.querySelector(s);
const ANIO = 365.2425 * 864e5;
const plazo = 1; // solo se juega a un año vista
let gente = [], apuestas = [], tabla, prensa = { actualizado: null, noticias: {} }, jugador = "";

const esc = s => String(s).replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
const num = (n, d) => n.toLocaleString("es-ES", { minimumFractionDigits: d, maximumFractionDigits: d });
const pct = p => p >= 0.995 ? "> 99 %" : num(p * 100, p < 0.01 ? 2 : 1) + " %";
const fecha = (iso, op) => new Date(iso).toLocaleDateString("es-ES", op || { day: "numeric", month: "long", year: "numeric" });
const edad = (p, hoy = new Date()) => {
  const [a, m, d] = p.nacimiento.split("-").map(Number);
  const ya = hoy.getMonth() + 1 > m || (hoy.getMonth() + 1 === m && hoy.getDate() >= d);
  return hoy.getFullYear() - a - (ya ? 0 : 1);
};
const edadExacta = (p, t = Date.now()) => (t - new Date(p.nacimiento + "T00:00")) / ANIO;
const q = (sexo, x) => tabla[sexo][Math.max(0, Math.min(x - tabla.desde, tabla[sexo].length - 1))];

// Probabilidad de fallecer entre la edad a y a + n: se acumula el riesgo de cada año cumplido
function riesgo(sexo, a, n, factor = 1) {
  let h = 0;
  for (let x = a; x < a + n - 1e-9;) {
    const fin = Math.min(Math.floor(x) + 1, a + n);
    h -= Math.log(1 - q(sexo, Math.floor(x))) * (fin - x);
    x = fin;
  }
  return 1 - Math.exp(-h * factor);
}
function esperanza(p) {
  const a = edadExacta(p), t = tabla["e" + p.sexo], i = Math.min(Math.floor(a) - tabla.desde, t.length - 2), f = a % 1;
  return t[i] * (1 - f) + t[i + 1] * f;
}
// Una enfermedad grave confirmada (campo "avisos" de personas.json) multiplica el riesgo desde su fecha
const avisos = (p, t = Date.now()) => (p.avisos || []).filter(v => new Date(v.fecha + "T00:00") <= t);
const prob = (p, n = plazo, t = Date.now()) => riesgo(p.sexo, edadExacta(p, t), n, avisos(p, t).reduce((f, v) => f * v.factor, 1));
// Jugadores que llevan a este famoso
const quien = p => apuestas.filter(a => a.famosos.includes(p.id)).map(a => a.jugador);
const elegidos = () => jugador ? gente.filter(p => quien(p).includes(jugador)) : gente;
const vivos = () => elegidos().filter(p => !p.fallecido);

const ini = n => n.split(" ").map(t => t[0]).filter((_, i, l) => i === 0 || i === l.length - 1).join("");
// Con "foto" en personas.json sale la foto; si no, las iniciales
const cara = (p, clase = "") => p.foto ? `<img class="medalla foto ${clase}" src="${esc(p.foto)}" alt="" width="96" height="96">`
  : `<span class="medalla ${clase}" aria-hidden="true">${esc(ini(p.nombre))}</span>`;
// Lo mismo para los jugadores: "foto" en apuestas.json o su inicial
const caraJ = (j, clase = "mini") => { const a = apuestas.find(x => x.jugador === j); return a && a.foto ? `<img class="medalla foto ${clase}" src="${esc(a.foto)}" alt="" width="42" height="42">` : `<span class="medalla jug-i ${clase}" aria-hidden="true">${esc(ini(j))}</span>`; };
function vela(p) {
  const alto = p.fallecido ? 5 : 5 + 41 * (1 - prob(p)), y = 74 - alto;
  return `<svg class="vela" viewBox="0 0 34 76" aria-hidden="true"><defs><linearGradient id="c-${p.id}" x1="0" x2="1"><stop stop-color="#fffaf0"/><stop offset="1" stop-color="#d9b98c"/></linearGradient></defs>
  <ellipse cx="17" cy="73" rx="15" ry="3" fill="rgba(255,255,255,.25)"/>
  <rect class="cera" x="9" y="${y}" width="16" height="${alto}" rx="3" fill="url(#c-${p.id})"/>
  <g class="fuego" style="transform:translateY(${y}px)"><path d="M17 0v-5" stroke="#3a2a20" stroke-width="1.6"/>
  ${p.fallecido ? "" : `<g class="llama"><path d="M17-23c7 9 6 14 0 19c-6-5-7-10 0-19" fill="#ff9d4d"/><path d="M17-15c3.4 5 3 8 0 10.500c-3-2.500-3.400-5.500 0-10.500" fill="#fff0b8"/></g>`}</g></svg>`;
}

// El orden cuenta: 10 puntos por el primero de la lista y 1 por el décimo
const puntos = (a, p) => { const i = a.famosos.indexOf(p.id); return i < 0 ? 0 : Math.max(0, 10 - i); };
const acertado = (a, p) => p.fallecido && p.fallecido >= a.fecha;
const marcador = a => gente.reduce((s, p) => s + (acertado(a, p) ? puntos(a, p) : 0), 0);
const esperados = (a, t) => marcador(a) + gente.reduce((s, p) => s + (p.fallecido ? 0 : puntos(a, p) * prob(p, plazo, t)), 0);

// Se juega la porra 100.000 veces con las probabilidades de cada famoso y se cuenta quién acaba con más puntos.
// Los famosos repetidos puntúan a la vez para todos los que los llevan; los empates se reparten.
let carrera = null;
function ranking() {
  if (carrera) return carrera;
  const N = 1e5, n = apuestas.length, base = apuestas.map(marcador), gana = new Float64Array(n);
  const f = gente.filter(p => !p.fallecido).map(p => ({ y: prob(p), q: apuestas.map((a, i) => [i, puntos(a, p)]).filter(x => x[1]) })).filter(x => x.q.length);
  let semilla = 20270102, nadie = 0;
  const azar = () => { semilla = semilla + 0x6D2B79F5 | 0; let t = Math.imul(semilla ^ semilla >>> 15, 1 | semilla); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
  const s = new Float64Array(n);
  for (let k = 0; k < N; k++) {
    for (let i = 0; i < n; i++) s[i] = base[i];
    for (const x of f) if (azar() < x.y) for (const [i, v] of x.q) s[i] += v;
    let max = 0, c = 0;
    for (let i = 0; i < n; i++) if (s[i] > max) { max = s[i]; c = 1; } else if (s[i] === max) c++;
    if (!max) { nadie++; continue; }
    for (let i = 0; i < n; i++) if (s[i] === max) gana[i] += 1 / c;
  }
  carrera = apuestas.map((a, i) => ({ j: a.jugador, y: gana[i] / N, e: esperados(a) })).sort((a, b) => b.y - a.y);
  carrera.nadie = nadie / N;
  return carrera;
}
const pctE = y => y < .005 ? "< 1 %" : num(y * 100, 0) + " %";
const barra = (datos, nombre, valor, parte, activo, img = "") => `<button type="button" class="barra${img ? " conimg" : ""}" ${datos} ${activo === undefined ? "" : `aria-pressed="${activo}"`}>${img}<span>${esc(nombre)}</span><b>${valor}</b><i style="width:${Math.max(parte * 100, .6).toFixed(1)}%"></i></button>`;

function pintaResumen() {
  const r = ranking(), yo = r.find(x => x.j === jugador);
  $("#resumen").innerHTML = yo ? `${esc(yo.j)} tiene un <b>${pctE(yo.y)}</b> de probabilidad de ganar la porra en los próximos 12 meses.`
    : `${esc(r[0].j)} es el favorito: <b>${pctE(r[0].y)}</b> de probabilidad de ganar la porra en los próximos 12 meses.`;
  $("#filtro").innerHTML = ["", ...apuestas.map(a => a.jugador)].map(j => `<button type="button" data-jugador="${esc(j)}" aria-pressed="${j === jugador}">${esc(j) || "Todos"}</button>`).join("");
  $("#podio").innerHTML = [r[1], r[0], r[2]].map((x, i) => `<button type="button" data-jugador="${esc(x.j)}" class="p${[2, 1, 3][i]}">${caraJ(x.j)}<strong>${esc(x.j)}</strong><b>${pctE(x.y)}</b><i>${[2, 1, 3][i]}</i></button>`).join("");
  $("#carrera").innerHTML = r.slice(3).map(x => `<li>${barra(`data-jugador="${esc(x.j)}"`, x.j, pctE(x.y), x.y / r[0].y, x.j === jugador, caraJ(x.j))}</li>`).join("");
}

// El famoso con más probabilidad, quién lo lleva y los cuatro siguientes
function pintaFavorito() {
  const [f, ...resto] = vivos().sort((a, b) => prob(b) - prob(a)).slice(0, 5);
  if (!f) { $("#favorito").innerHTML = ""; return; }
  const quienes = p => quien(p).map(j => `<em>${esc(j)}</em>`).join("");
  $("#favorito").innerHTML = `<button type="button" class="gordo" data-id="${esc(f.id)}">${cara(f)}<span class="txt"><strong>${esc(f.nombre)}</strong><small>${edad(f)} años</small><b>${pct(prob(f))}</b></span></button>
    <p class="lleva">${quien(f).length === 1 ? "Lo lleva" : "Lo llevan"} ${quienes(f)}</p>
    <ol start="2">${resto.map(p => `<li><button type="button" data-id="${esc(p.id)}">${cara(p, "mini")}<span class="txt"><strong>${esc(p.nombre)}</strong><span class="lleva">${quienes(p)}</span></span><b>${pct(prob(p))}</b></button></li>`).join("")}</ol>`;
}

function pintaRepetidos() {
  const v = vivos().map(p => ({ p, q: quien(p) })).filter(x => x.q.length > 1).sort((a, b) => b.q.length - a.q.length || prob(b.p) - prob(a.p));
  $("#repetidos").innerHTML = v.map(({ p, q }) => `<li><button type="button" data-id="${esc(p.id)}">${cara(p, "mini")}<span class="txt"><strong>${esc(p.nombre)}</strong><small>${esc(q.join(", "))}</small></span><span class="fichas" aria-label="${q.length} de ${apuestas.length} jugadores">${apuestas.map((_, i) => `<i class="${i < q.length ? "si" : ""}"></i>`).join("")}</span></button></li>`).join("") || `<li class="nota">Nadie más lleva a sus famosos.</li>`;
}

// Clasificación real: solo puntos ya conseguidos. Los empatados comparten puesto
function pintaClasificacion() {
  const t = apuestas.map(a => ({ j: a.jugador, n: marcador(a), de: gente.filter(p => acertado(a, p) && puntos(a, p)).sort((x, y) => puntos(a, y) - puntos(a, x)).map(p => `${p.nombre} (${puntos(a, p)})`) })).sort((x, y) => y.n - x.n);
  const hay = t[0].n > 0, lideres = t.filter(x => x.n === t[0].n).map(x => x.j);
  $("#clasif-frase").innerHTML = hay ? `${lideres.length > 1 ? "Empatan en cabeza" : "Va ganando"} <b>${esc(lideres.join(" y "))}</b> con ${t[0].n} ${t[0].n === 1 ? "punto" : "puntos"}.`
    : "Todavía no ha puntuado nadie. Aquí saldrá quién va ganando.";
  $("#clasif").innerHTML = hay ? t.map(x => `<li class="${x.n === t[0].n ? "lider" : ""}"><button type="button" data-jugador="${esc(x.j)}"><i>${t.findIndex(y => y.n === x.n) + 1}</i>${caraJ(x.j)}<span class="txt"><strong>${esc(x.j)}</strong>${x.de.length ? `<small>${esc(x.de.join(", "))}</small>` : ""}</span><b>${x.n}</b></button></li>`).join("") : "";
}

function pintaMedios() {
  const m = prensa.medios || {}, v = vivos().filter(p => m[p.id] && m[p.id].n).sort((a, b) => m[b.id].n - m[a.id].n).slice(0, 12);
  const tope = Math.max(1, ...v.map(p => m[p.id].n));
  $("#medios").innerHTML = v.map(p => `<li>${barra(`data-id="${esc(p.id)}"`, p.nombre, (m[p.id].tope ? "+" : "") + m[p.id].n, m[p.id].n / tope)}</li>`).join("") || `<li class="nota">Aún no hay recuento de esta semana.</li>`;
}

function pintaLista() {
  const orden = [...vivos().sort((a, b) => prob(b) - prob(a)), ...elegidos().filter(p => p.fallecido)];
  $("#lista").innerHTML = orden.map(p => `<li><button type="button" class="fila" data-id="${esc(p.id)}">${vela(p)}
    <span><strong>${esc(p.nombre)}</strong><small>${esc(p.conocido)}</small><small>${p.fallecido ? "Falleció el " + fecha(p.fallecido) : edad(p) + " años"}${quien(p).length ? " · Apuesta de " + esc(quien(p).join(", ")) : ""}</small></span>
    <span class="pct">${p.fallecido ? "D. E. P." : pct(prob(p))}</span></button></li>`).join("");
}

function pintaGrafica() {
  const caja = $("#grafica"), W = Math.max(300, caja.clientWidth), ancho = W > 600;
  const H = ancho ? 440 : 380, iz = 42, de = 20, ar = 26, ab = 40, R = ancho ? 22 : 18;
  const v = vivos().map(p => ({ p, a: edadExacta(p), y: prob(p) }));
  const x0 = Math.min(30, Math.floor(Math.min(...v.map(d => d.a)) / 10) * 10);
  const x1 = Math.max(105, Math.ceil(Math.max(...v.map(d => d.a)) + 2));
  const tope = Math.max(...v.map(d => d.y));
  const paso = tope > .5 ? .25 : tope > .2 ? .1 : .05;
  const y1 = Math.min(1, Math.ceil(tope * 1.12 / paso) * paso);
  const X = a => iz + (a - x0) / (x1 - x0) * (W - iz - de), Y = y => H - ab - y / y1 * (H - ar - ab);
  let s = "";
  for (let y = 0; y <= y1 + 1e-9; y += paso) s += `<line class="rejilla" x1="${iz}" x2="${W - de}" y1="${Y(y)}" y2="${Y(y)}"/><text x="${iz - 8}" y="${Y(y) + 4}" text-anchor="end">${Math.round(y * 100)} %</text>`;
  for (let a = Math.ceil(x0 / 10) * 10; a <= x1; a += 10) s += `<text x="${X(a)}" y="${H - ab + 19}" text-anchor="middle">${a}</text>`;
  s += `<text x="${(iz + W - de) / 2}" y="${H - 3}" text-anchor="middle">Edad (años)</text>`;
  const pts = [];
  for (let a = x0; a <= x1; a += .5) {
    const y = (riesgo("H", a, plazo) + riesgo("M", a, plazo)) / 2;
    if (y > y1) break;
    pts.push(`${X(a).toFixed(1)},${Y(y).toFixed(1)}`);
  }
  s += `<polyline class="curva" points="${pts.join(" ")}"/>`;
  // Cada disco se coloca en el hueco libre más cercano a su punto real
  const conNombre = new Set([...v].sort((a, b) => b.y - a.y).slice(0, v.length > 14 ? 8 : 14).map(d => d.p.id));
  const puestos = [], giros = [-120, -90, -150, 180, -60, 150, 60, 90, 30, 120, 0];
  const libre = (cx, cy) => cx >= iz + R && cx <= W - R && cy >= R + 2 && cy <= H - ab - R - 2 &&
    !puestos.some(o => o.disco && Math.hypot(o.cx - cx, o.cy - cy) < 2 * R + 3) &&
    !v.some(o => Math.hypot(X(o.a) - cx, Y(o.y) - cy) < R + 5);
  v.sort((a, b) => a.a - b.a).forEach(d => {
    const px = X(d.a), py = Y(d.y);
    let cx = px, cy = py;
    const disco = conNombre.has(d.p.id);
    if (disco) busca: for (let r = R + 10; r < H; r += 6) for (const g of giros) {
      const tx = px + r * Math.cos(g * Math.PI / 180), ty = py + r * Math.sin(g * Math.PI / 180);
      if (libre(tx, ty)) { cx = tx; cy = ty; break busca; }
    }
    puestos.push({ ...d, px, py, cx, cy, disco });
  });
  s += puestos.filter(o => o.disco).map(o => `<line class="tallo" x1="${o.px}" y1="${o.py}" x2="${o.cx}" y2="${o.cy}"/>`).join("");
  s += puestos.map(o => `<g class="pica" role="button" tabindex="0" data-id="${esc(o.p.id)}" aria-label="${esc(o.p.nombre)}, ${edad(o.p)} años, ${pct(o.y)}"><title>${esc(o.p.nombre)} · ${edad(o.p)} años · ${pct(o.y)}</title>
    <circle class="toque" cx="${o.px}" cy="${o.py}" r="11"/><circle class="punto" cx="${o.px}" cy="${o.py}" r="${o.disco ? 4 : 5}"/>${o.disco ? `${o.p.foto ? `<clipPath id="r-${esc(o.p.id)}"><circle cx="${o.cx}" cy="${o.cy}" r="${R}"/></clipPath><image href="${esc(o.p.foto)}" x="${o.cx - R}" y="${o.cy - R}" width="${2 * R}" height="${2 * R}" clip-path="url(#r-${esc(o.p.id)})"/>` : ""}<circle class="disco${o.p.foto ? " confoto" : ""}" cx="${o.cx}" cy="${o.cy}" r="${R}"/><text x="${o.cx}" y="${o.cy + 4}">${esc(ini(o.p.nombre))}</text>` : ""}</g>`).join("");
  caja.innerHTML = `<svg viewBox="0 0 ${W} ${H}" role="group" aria-label="Probabilidad de fallecer según la edad">${s}</svg>`;
}

// Evolución: lo ya ocurrido en línea continua, lo que marca la tabla de aquí en adelante a trazos
function evolucion(valor, titulo, marcas = [], texto) {
  const di = texto || pct;
  const W = 340, H = 170, iz = 44, de = 12, ar = 14, ab = 26, hoy = Date.now(), t0 = hoy - ANIO, t1 = hoy + ANIO;
  const ts = [...Array(105).keys()].map(i => t0 + (t1 - t0) * i / 104), ys = ts.map(valor);
  let lo = Math.min(...ys), hi = Math.max(...ys);
  const aire = Math.max((hi - lo) * .2, hi * .05, 1e-5);
  lo = Math.max(0, lo - aire); hi = texto ? hi + aire : Math.min(1, hi + aire);
  const X = t => iz + (t - t0) / (t1 - t0) * (W - iz - de), Y = y => H - ab - (y - lo) / (hi - lo) * (H - ar - ab);
  const linea = f => ts.map((t, i) => f(t) ? `${X(t).toFixed(1)},${Y(ys[i]).toFixed(1)}` : "").filter(Boolean);
  const aqui = `${X(hoy)},${Y(valor(hoy))}`, mes = t => fecha(t, { month: "short", year: "numeric" });
  return `<svg class="evo" viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(titulo)}: hace un año ${di(ys[0])}, hoy ${di(valor(hoy))}, dentro de un año ${di(ys[104])}">
    ${[lo, (lo + hi) / 2, hi].map(y => `<line class="rejilla" x1="${iz}" x2="${W - de}" y1="${Y(y)}" y2="${Y(y)}"/><text x="${iz - 6}" y="${Y(y) + 4}" text-anchor="end">${texto ? num(y, 1) : num(y * 100, hi < .01 ? 2 : 1) + " %"}</text>`).join("")}
    ${marcas.map(t => `<line class="marca" x1="${X(t)}" x2="${X(t)}" y1="${ar}" y2="${H - ab}"/>`).join("")}
    <polyline class="antes" points="${[...linea(t => t < hoy), aqui].join(" ")}"/><polyline class="luego" points="${[aqui, ...linea(t => t > hoy)].join(" ")}"/>
    <circle cx="${X(hoy)}" cy="${Y(valor(hoy))}" r="5"/>
    <text x="${iz}" y="${H - 6}">${mes(t0)}</text><text x="${X(hoy)}" y="${H - 6}" text-anchor="middle">Hoy</text><text x="${W - de}" y="${H - 6}" text-anchor="end">${mes(t1)}</text></svg>`;
}

function pintaJugadores() {
  $("#jugadores").classList.toggle("dos", !jugador);
  const datos = apuestas.filter(a => !jugador || a.jugador === jugador).map(a => {
    const suyos = a.famosos.map(id => gente.find(p => p.id === id)).filter(Boolean);
    return { ...a, suyos, a, r: ranking().find(x => x.j === a.jugador) };
  }).sort((a, b) => marcador(b.a) - marcador(a.a) || b.r.y - a.r.y);
  $("#jugadores").innerHTML = datos.map(d => `<li class="cristal"><div class="arriba">${caraJ(d.jugador)}<div class="quien"><h3>${esc(d.jugador)}</h3>
    <p class="nota">${d.suyos.length + (d.pendientes || []).length} famosos desde el ${fecha(d.fecha + "T12:00")}</p></div><p class="puntos"><b>${marcador(d.a)}</b> ${marcador(d.a) === 1 ? "punto" : "puntos"}</p></div>
    <p class="gana"><b>${pctE(d.r.y)}</b> de ganar la porra. Puntos esperados en un año: <b>${num(d.r.e, 1)}</b></p>
    <ol class="apuesta">${d.suyos.map(p => `<li><button type="button" data-id="${esc(p.id)}"><span>${esc(p.nombre)}<small>${puntos(d.a, p)} ${puntos(d.a, p) === 1 ? "punto" : "puntos"}</small></span><b>${p.fallecido ? "D. E. P." : pct(prob(p))}</b></button></li>`).join("")}${(d.pendientes || []).map(n => `<li class="falta"><span>${esc(n)}</span><small>Falta su edad</small></li>`).join("")}</ol>
    ${!jugador ? "" : `<details open><summary>Ver evolución</summary><p class="nota">Puntos esperados en un año, según la fecha.</p>${evolucion(t => esperados(d.a, t), "Puntos esperados de " + d.jugador, [], y => num(y, 1))}</details>`}</li>`).join("");
}

const SALUD = /hospital|ingresad|operad[oa]|operación de|intervenid[oa]|cirug|enferm|c[aá]ncer|tumor|infarto|ictus|estado de salud|salud de|cuidados intensivos|\bUCI\b|surgery|illness|cancer|stroke|heart attack|health scare|pneumonia|neumon/i;

function buscadores(p) {
  const t = encodeURIComponent(p.busca), web = [
    ["Google Noticias", `https://news.google.com/search?q=${t}&hl=es&gl=ES&ceid=ES:es`],
    ["Ver fotos", `https://www.google.com/search?udm=2&q=${encodeURIComponent(p.nombre + " " + p.conocido)}`],
    ["Google", `https://www.google.com/search?q=${t}`],
    ["Bing Noticias", `https://www.bing.com/news/search?q=${t}`],
    ["DuckDuckGo", `https://duckduckgo.com/?q=${t}&iar=news&ia=news`],
    ["X.com", `https://x.com/search?q=${encodeURIComponent(`"${p.nombre}"`)}&f=live`],
    ["Yahoo", `https://news.search.yahoo.com/search?p=${t}`]];
  return web.map(([n, u]) => `<a href="${esc(u)}" target="_blank" rel="noopener noreferrer">${n}</a>`).join("");
}

function pintaFicha(p, cuantas = 10, salud = false) {
  const buenas = (prensa.noticias[p.id] || []).filter(n => /^https:\/\//.test(n.u));
  const deSalud = buenas.filter(n => SALUD.test(n.t)), todas = salud ? deSalud : buenas;
  const lista = todas.slice(0, cuantas).map(n => `<li><a href="${esc(n.u)}" target="_blank" rel="noopener noreferrer"><span>${esc(n.t)}</span><small>${n.m ? esc(n.m) + ", " : ""}${fecha(n.f, { day: "numeric", month: "short", year: "numeric" })}</small></a></li>`).join("");
  const anios = esperanza(p), semana = (prensa.medios || {})[p.id];
  $("#ficha").innerHTML = `<div class="dentro"><div class="arriba">${cara(p)}<div class="quien"><h2 id="f-nombre">${esc(p.nombre)}</h2><p>${esc(p.conocido)}</p>
    <p class="nota">Nació el ${fecha(p.nacimiento + "T12:00")}. ${p.fallecido ? "Falleció el " + fecha(p.fallecido) + "." : "Tiene " + edad(p) + " años."}</p></div>
    <button type="button" class="cerrar" aria-label="Cerrar">×</button></div>
    ${p.fallecido ? "" : `<dl class="cifras"><div><dt>En un año</dt><dd>${pct(prob(p))}</dd></div><div><dt>De media</dt><dd>${num(anios, 1)} <small>años más</small></dd></div>${semana ? `<div><dt>Esta semana</dt><dd>${semana.tope ? "+" : ""}${semana.n} <small>${semana.n === 1 ? "titular" : "titulares"}</small></dd></div>` : ""}</dl>
    <h2 class="ficha-t">Evolución</h2><p class="nota">Probabilidad de fallecer en un año, según la fecha.</p>
    ${evolucion(t => prob(p, plazo, t), "Evolución de " + p.nombre, avisos(p).map(v => +new Date(v.fecha + "T00:00")))}
    ${avisos(p).map(v => `<p class="aviso"><b>${fecha(v.fecha + "T12:00")}:</b> ${esc(v.motivo)}. El riesgo se multiplica por ${num(v.factor, v.factor % 1 ? 1 : 0)}. <a href="${esc(v.fuente)}" target="_blank" rel="noopener noreferrer">Ver fuente</a></p>`).join("") || `<p class="nota">Sin enfermedades graves confirmadas que cambien la cuenta.</p>`}`}
    <h2 class="ficha-t">Noticias</h2>
    ${prensa.actualizado && todas.length ? `<p class="nota">Recogidas el ${fecha(prensa.actualizado, { day: "numeric", month: "long", hour: "2-digit", minute: "2-digit" })}.</p>` : ""}
    <div class="buscadores">${buscadores(p)}</div>
    ${deSalud.length ? `<button type="button" class="filtro" aria-pressed="${salud}">Solo salud (${deSalud.length})</button>` : ""}
    ${lista ? `<ul class="noticias">${lista}</ul>` : "<p>Aún no hay titulares guardados. Búscalos con los botones de arriba.</p>"}
    ${todas.length > cuantas ? `<button type="button" class="mas">Ver ${todas.length - cuantas} más</button>` : ""}</div>`;
  $("#ficha .cerrar").onclick = () => $("#ficha").close();
  const mas = $("#ficha .mas");
  if (mas) mas.onclick = () => { const y = $("#ficha").scrollTop; pintaFicha(p, 999, salud); $("#ficha").scrollTop = y; };
}
document.addEventListener("click", e => {
  const b = e.target.closest(".filtro");
  if (!b) return;
  const d = $("#ficha"), y = d.scrollTop;
  pintaFicha(gente.find(g => "#" + g.id === location.hash), 10, b.getAttribute("aria-pressed") !== "true");
  d.scrollTop = y;
});
function abre(id) {
  const p = gente.find(g => g.id === id), d = $("#ficha");
  if (!p) return;
  pintaFicha(p);
  if (!d.open) d.showModal();
  d.scrollTop = 0;
  history.replaceState(null, "", "#" + id);
}
const pinta = () => { pintaResumen(); pintaClasificacion(); pintaFavorito(); pintaGrafica(); pintaRepetidos(); pintaMedios(); pintaJugadores(); pintaLista(); };

document.addEventListener("click", e => {
  const f = e.target.closest("[data-id]"), j = e.target.closest("[data-jugador]");
  if (j) { jugador = j.dataset.jugador; const zona = j.closest("#carrera") ? "#carrera" : "#filtro"; pinta(); const n = $(`${zona} [data-jugador="${CSS.escape(jugador)}"]`); if (n) n.focus({ preventScroll: true }); }
  else if (f) abre(f.dataset.id);
  else if (e.target === $("#ficha")) $("#ficha").close();
});
document.addEventListener("keydown", e => {
  const g = e.target.closest && e.target.closest(".pica");
  if (g && (e.key === "Enter" || e.key === " ")) { e.preventDefault(); abre(g.dataset.id); }
});
$("#ficha").addEventListener("close", () => history.replaceState(null, "", location.pathname));

const trae = u => fetch(u, { cache: "no-cache" }).then(r => { if (!r.ok) throw Error(u); return r.json(); });
Promise.all([trae("personas.json"), trae("mortalidad.json"), trae("noticias.json").catch(() => prensa), trae("apuestas.json")]).then(([g, t, n, a]) => {
  gente = g; tabla = t; prensa = n; apuestas = a;
  pinta();
  let w = innerWidth;
  addEventListener("resize", () => { if (innerWidth !== w) { w = innerWidth; pintaGrafica(); } });
  if (location.hash) abre(decodeURIComponent(location.hash.slice(1)));
}).catch(() => { $("#resumen").textContent = "No se han podido cargar los datos. Recarga la página."; });
