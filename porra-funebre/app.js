"use strict";
const $ = s => document.querySelector(s);
const ANIO = 365.2425 * 864e5;
let gente = [], tabla, prensa = { actualizado: null, noticias: {} }, plazo = 1;

const esc = s => String(s).replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
const num = (n, d) => n.toLocaleString("es-ES", { minimumFractionDigits: d, maximumFractionDigits: d });
const pct = p => num(p * 100, p < 0.01 ? 2 : p < 0.995 ? 1 : 0) + " %";
const fecha = (iso, op) => new Date(iso).toLocaleDateString("es-ES", op || { day: "numeric", month: "long", year: "numeric" });
const edad = (p, hoy = new Date()) => {
  const [a, m, d] = p.nacimiento.split("-").map(Number);
  const ya = hoy.getMonth() + 1 > m || (hoy.getMonth() + 1 === m && hoy.getDate() >= d);
  return hoy.getFullYear() - a - (ya ? 0 : 1);
};
const edadExacta = p => (Date.now() - new Date(p.nacimiento + "T00:00")) / ANIO;
const q = (sexo, x) => tabla[sexo][Math.max(0, Math.min(x - tabla.desde, tabla[sexo].length - 1))];

// Probabilidad de fallecer entre la edad a y a + n: se acumula el riesgo de cada año cumplido
function riesgo(sexo, a, n) {
  let h = 0;
  for (let x = a; x < a + n - 1e-9;) {
    const fin = Math.min(Math.floor(x) + 1, a + n);
    h -= Math.log(1 - q(sexo, Math.floor(x))) * (fin - x);
    x = fin;
  }
  return 1 - Math.exp(-h);
}
function esperanza(p) {
  const a = edadExacta(p), t = tabla["e" + p.sexo], i = Math.min(Math.floor(a) - tabla.desde, t.length - 2), f = a % 1;
  return t[i] * (1 - f) + t[i + 1] * f;
}
const prob = (p, n = plazo) => riesgo(p.sexo, edadExacta(p), n);
const vivos = () => gente.filter(p => !p.fallecido);

function vela(p) {
  const alto = p.fallecido ? 5 : 5 + 41 * (1 - prob(p)), y = 74 - alto;
  return `<svg class="vela" viewBox="0 0 34 76" aria-hidden="true"><defs><linearGradient id="c-${p.id}" x1="0" x2="1"><stop stop-color="#fffaf0"/><stop offset="1" stop-color="#d9b98c"/></linearGradient></defs>
  <ellipse cx="17" cy="73" rx="15" ry="3" fill="rgba(255,255,255,.25)"/>
  <rect class="cera" x="9" y="${y}" width="16" height="${alto}" rx="3" fill="url(#c-${p.id})"/>
  <g class="fuego" style="transform:translateY(${y}px)"><path d="M17 0v-5" stroke="#3a2a20" stroke-width="1.6"/>
  ${p.fallecido ? "" : `<g class="llama"><path d="M17-23c7 9 6 14 0 19c-6-5-7-10 0-19" fill="#ff9d4d"/><path d="M17-15c3.4 5 3 8 0 10.500c-3-2.500-3.400-5.500 0-10.500" fill="#fff0b8"/></g>`}</g></svg>`;
}

function pintaResumen() {
  const v = vivos(), alguno = 1 - v.reduce((s, p) => s * (1 - prob(p)), 1);
  const cuando = plazo === 1 ? "los próximos 12 meses" : `los próximos ${plazo} años`;
  $("#resumen").innerHTML = `Hay un <b>${pct(alguno)}</b> de probabilidad de que en ${cuando} nos deje al menos uno de estos ${v.length} famosos.`;
}

function pintaLista() {
  const orden = [...vivos().sort((a, b) => prob(b) - prob(a)), ...gente.filter(p => p.fallecido)];
  $("#lista").innerHTML = orden.map(p => `<li><button type="button" class="fila" data-id="${esc(p.id)}">${vela(p)}
    <span><strong>${esc(p.nombre)}</strong><small>${esc(p.conocido)}</small><small>${p.fallecido ? "Falleció el " + fecha(p.fallecido) : edad(p) + " años"}</small></span>
    <span class="pct">${p.fallecido ? "D. E. P." : pct(prob(p))}</span></button></li>`).join("");
}

function pintaGrafica() {
  const caja = $("#grafica"), W = Math.max(300, caja.clientWidth), ancho = W > 600;
  const H = ancho ? 440 : 380, iz = 42, de = 20, ar = 26, ab = 40, R = ancho ? 19 : 15;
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
  for (const [sx, c] of [["H", "h"], ["M", "m"]]) {
    const pts = [];
    for (let a = x0; a <= x1; a += .5) {
      const y = riesgo(sx, a, plazo);
      if (y > y1) break;
      pts.push(`${X(a).toFixed(1)},${Y(y).toFixed(1)}`);
    }
    s += `<polyline class="curva ${c}" points="${pts.join(" ")}"/>`;
  }
  // Cada disco se coloca en el hueco libre más cercano a su punto real
  const puestos = [], giros = [-120, -90, -150, 180, -60, 150, 60, 90, 30, 120, 0];
  const libre = (cx, cy) => cx >= iz + R && cx <= W - R && cy >= R + 2 && cy <= H - ab - R - 2 &&
    !puestos.some(o => Math.hypot(o.cx - cx, o.cy - cy) < 2 * R + 3) &&
    !v.some(o => Math.hypot(X(o.a) - cx, Y(o.y) - cy) < R + 5);
  v.sort((a, b) => a.a - b.a).forEach(d => {
    const px = X(d.a), py = Y(d.y);
    let cx = px, cy = py;
    busca: for (let r = R + 10; r < H; r += 6) for (const g of giros) {
      const tx = px + r * Math.cos(g * Math.PI / 180), ty = py + r * Math.sin(g * Math.PI / 180);
      if (libre(tx, ty)) { cx = tx; cy = ty; break busca; }
    }
    puestos.push({ ...d, px, py, cx, cy });
  });
  const ini = n => n.split(" ").map(t => t[0]).filter((_, i, l) => i === 0 || i === l.length - 1).join("");
  s += puestos.map(o => `<line class="tallo" x1="${o.px}" y1="${o.py}" x2="${o.cx}" y2="${o.cy}"/>`).join("");
  s += puestos.map(o => `<g class="pica ${o.p.sexo === "H" ? "h" : "m"}" role="button" tabindex="0" data-id="${esc(o.p.id)}" aria-label="${esc(o.p.nombre)}, ${edad(o.p)} años, ${pct(o.y)}"><title>${esc(o.p.nombre)} · ${edad(o.p)} años · ${pct(o.y)}</title>
    <circle class="punto" cx="${o.px}" cy="${o.py}" r="4"/><circle class="disco" cx="${o.cx}" cy="${o.cy}" r="${R}"/><text x="${o.cx}" y="${o.cy + 4}">${esc(ini(o.p.nombre))}</text></g>`).join("");
  caja.innerHTML = `<svg viewBox="0 0 ${W} ${H}" role="group" aria-label="Probabilidad de fallecer según la edad">${s}</svg>`;
}

function buscadores(p) {
  const t = encodeURIComponent(p.busca), web = [
    ["Google Noticias", `https://news.google.com/search?q=${t}&hl=es&gl=ES&ceid=ES:es`],
    ["Google", `https://www.google.com/search?q=${t}`],
    ["Bing Noticias", `https://www.bing.com/news/search?q=${t}`],
    ["DuckDuckGo", `https://duckduckgo.com/?q=${t}&iar=news&ia=news`],
    ["Yahoo", `https://news.search.yahoo.com/search?p=${t}`]];
  return web.map(([n, u]) => `<a href="${esc(u)}" target="_blank" rel="noopener noreferrer">${n}</a>`).join("");
}

function pintaFicha(p, cuantas = 10) {
  const todas = (prensa.noticias[p.id] || []).filter(n => /^https:\/\//.test(n.u));
  const lista = todas.slice(0, cuantas).map(n => `<li><a href="${esc(n.u)}" target="_blank" rel="noopener noreferrer"><span>${esc(n.t)}</span><small>${n.m ? esc(n.m) + ", " : ""}${fecha(n.f, { day: "numeric", month: "short", year: "numeric" })}</small></a></li>`).join("");
  const anios = esperanza(p);
  $("#ficha").innerHTML = `<div class="dentro"><div class="arriba"><div><h2 id="f-nombre">${esc(p.nombre)}</h2><p>${esc(p.conocido)}</p>
    <p class="nota">Nació el ${fecha(p.nacimiento + "T12:00")}. ${p.fallecido ? "Falleció el " + fecha(p.fallecido) + "." : "Tiene " + edad(p) + " años."}</p></div>
    <button type="button" class="cerrar" aria-label="Cerrar">×</button></div>
    ${p.fallecido ? "" : `<dl class="cifras">${[1, 5, 10].map(n => `<div><dt>${n === 1 ? "En 1 año" : `En ${n} años`}</dt><dd>${pct(prob(p, n))}</dd></div>`).join("")}</dl>
    <p>A su edad, la media es vivir ${num(anios, 1)} años más.</p>`}
    <h2 class="ficha-t">Noticias</h2>
    ${prensa.actualizado && todas.length ? `<p class="nota">Recogidas el ${fecha(prensa.actualizado, { day: "numeric", month: "long", hour: "2-digit", minute: "2-digit" })}.</p>` : ""}
    <div class="buscadores">${buscadores(p)}</div>
    ${lista ? `<ul class="noticias">${lista}</ul>` : "<p>Aún no hay titulares guardados. Búscalos con los botones de arriba.</p>"}
    ${todas.length > cuantas ? `<button type="button" class="mas">Ver ${todas.length - cuantas} más</button>` : ""}</div>`;
  $("#ficha .cerrar").onclick = () => $("#ficha").close();
  const mas = $("#ficha .mas");
  if (mas) mas.onclick = () => { const y = $("#ficha").scrollTop; pintaFicha(p, 999); $("#ficha").scrollTop = y; };
}
function abre(id) {
  const p = gente.find(g => g.id === id), d = $("#ficha");
  if (!p) return;
  pintaFicha(p);
  if (!d.open) d.showModal();
  d.scrollTop = 0;
  history.replaceState(null, "", "#" + id);
}
const pinta = () => { pintaResumen(); pintaGrafica(); pintaLista(); };

document.addEventListener("click", e => {
  const b = e.target.closest("[data-plazo]"), f = e.target.closest("[data-id]");
  if (b) {
    plazo = +b.dataset.plazo;
    document.querySelectorAll("[data-plazo]").forEach(x => x.setAttribute("aria-pressed", x === b));
    if (gente.length) pinta();
  } else if (f) abre(f.dataset.id);
  else if (e.target === $("#ficha")) $("#ficha").close();
});
document.addEventListener("keydown", e => {
  const g = e.target.closest && e.target.closest(".pica");
  if (g && (e.key === "Enter" || e.key === " ")) { e.preventDefault(); abre(g.dataset.id); }
});
$("#ficha").addEventListener("close", () => history.replaceState(null, "", location.pathname));

const trae = u => fetch(u, { cache: "no-cache" }).then(r => { if (!r.ok) throw Error(u); return r.json(); });
Promise.all([trae("personas.json"), trae("mortalidad.json"), trae("noticias.json").catch(() => prensa)]).then(([g, t, n]) => {
  gente = g; tabla = t; prensa = n;
  pinta();
  let w = innerWidth;
  addEventListener("resize", () => { if (innerWidth !== w) { w = innerWidth; pintaGrafica(); } });
  if (location.hash) abre(decodeURIComponent(location.hash.slice(1)));
}).catch(() => { $("#resumen").textContent = "No se han podido cargar los datos. Recarga la página."; });
