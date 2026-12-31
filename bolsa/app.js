'use strict';
const $ = s => document.querySelector(s), V = $('#vista');
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
const nf = (v, d = 0) => v.toLocaleString('es-ES', { minimumFractionDigits: d, maximumFractionDigits: d, useGrouping: 'always' });
const pct = (v, s) => v == null ? '–' : (s && v > 0 ? '+' : '') + nf(v * 100, 1) + ' %';
const veces = v => v == null ? '–' : nf(v, 1) + '×';
const dinero = (v, m) => v == null ? '–' : m === 'GBp' ? nf(v, 1) + ' peniques' : nf(v, 2) + ' ' + ({ USD: '$', EUR: '€' }[m] || m || '');
const grande = (v, m) => v == null ? '–' : (v >= 1e12 ? nf(v / 1e12, 2) + ' bill.' : v >= 1e9 ? nf(v / 1e9, 1) + ' mil M' : nf(v / 1e6) + ' M') + ' ' + ({ USD: '$', EUR: '€', GBp: '£' }[m] || m || '');
const llano = s => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

const ESTADO = {
  optimo: ['Óptima', 'Cumple al menos el 85 % de los factores que se le pueden medir.'],
  vigilar: ['Intermedia', 'Pasa el filtro de negocio, pero no todos los de precio: abajo ves cuáles fallan.'],
  esperar: ['Falla en precio', 'Pasa el filtro de negocio, pero cumple menos del 40 % de los factores de precio.'],
  no: ['Negocio flojo', 'Sus cuentas cumplen menos del 70 % de los factores.'],
  sin: ['Faltan datos', 'No hay suficientes datos fiables para valorarla.'],
};
const SECTOR = { Technology: 'Tecnología', Healthcare: 'Salud', 'Financial Services': 'Finanzas', 'Consumer Cyclical': 'Consumo cíclico', 'Consumer Defensive': 'Consumo básico', Industrials: 'Industria', Energy: 'Energía', Utilities: 'Eléctricas, gas y agua', 'Real Estate': 'Inmobiliario', 'Basic Materials': 'Materiales', 'Communication Services': 'Comunicación' };
const SENAL = {
  ventas: ['Ventas del último trimestre', 'Crecen un 8 % o más frente a hace un año', v => pct(v, 1)],
  ventas3: ['Ventas a varios años', 'Crecen un 8 % anual o más', v => pct(v, 1)],
  bpa3: ['Beneficio por acción a varios años', 'Crece un 8 % anual o más', v => pct(v, 1)],
  mop: ['Margen operativo', '15 % o más', v => pct(v)],
  mneto: ['Margen neto', '10 % o más', v => pct(v)],
  roe: ['Rentabilidad del capital (ROE)', '15 % o más', v => pct(v)],
  fcf: ['Caja libre sobre ventas', '10 % o más', v => pct(v)],
  deuda: ['Deuda neta / EBITDA', '2,5 veces o menos; negativo es caja neta', veces],
  vsec: ['Ventas de su sector', 'La mediana de su sector crece un 8 % o más frente a hace un año', v => pct(v, 1)],
  perh: ['PER frente a su mediana histórica', '1× o menos: cotiza más barata de lo habitual en ella', v => nf(v, 2) + '×'],
  per5: ['PER por debajo de su media de 5 años', 'Menos de 1×: por debajo de su media', v => nf(v, 2) + '×'],
  peg: ['PEG: PER entre crecimiento del beneficio', '1,5 o menos', v => nf(v, 2)],
  pot: ['Potencial según analistas', '10 % o más, con 5 analistas como mínimo', v => pct(v, 1)],
  caida: ['Caída desde su máximo anual', 'Entre el 5 % y el 50 %: rebajada, no hundida', v => pct(v)],
  m200: ['Distancia a la media de 200 días', 'Entre −30 % y +10 %', v => pct(v, 1)],
  rsi: ['RSI de 14 días', '60 o menos: no está recalentada', v => nf(v)],
  mes: ['Último mes', 'Ha dejado de caer', v => pct(v, 1)],
};
// Bolsa en la que cotiza cada acción, según el sufijo de su ticker (sin sufijo, EE. UU.): bandera, país y mercado.
const BOLSA = { '': ['🇺🇸', 'EE. UU.', 'NYSE o Nasdaq'], TO: ['🇨🇦', 'Canadá', 'Toronto'], MC: ['🇪🇸', 'España', 'Madrid'], L: ['🇬🇧', 'Reino Unido', 'Londres'], PA: ['🇫🇷', 'Francia', 'París'], DE: ['🇩🇪', 'Alemania', 'Xetra'], AS: ['🇳🇱', 'Países Bajos', 'Ámsterdam'], SW: ['🇨🇭', 'Suiza', 'Zúrich'], MI: ['🇮🇹', 'Italia', 'Milán'], ST: ['🇸🇪', 'Suecia', 'Estocolmo'], LS: ['🇵🇹', 'Portugal', 'Lisboa'], BR: ['🇧🇪', 'Bélgica', 'Bruselas'], CO: ['🇩🇰', 'Dinamarca', 'Copenhague'] };
const bolsaDe = t => { const s = t.includes('.') ? t.split('.').pop() : ''; return BOLSA[s] || ['', s, s]; };
const bandera = t => `<span aria-hidden="true">${bolsaDe(t)[0]}</span>`;
const sello = t => `<span class="bol" title="Bolsa: ${esc(bolsaDe(t)[2])}"><span class="oculto">Cotiza en </span>${bandera(t)} ${esc(bolsaDe(t)[1])}</span>`;
// Nombres por los que la gente busca y que Yahoo no usa.
const ALIAS = { 'ITX.MC': 'inditex zara', 'FTK.DE': 'degiro flatex ftk', GOOGL: 'google youtube', GOOG: 'google', META: 'facebook instagram whatsapp', 'MC.PA': 'lvmh louis vuitton', 'IAG.MC': 'iberia vueling', 'CIE.MC': 'cie automotive', 'MTS.MC': 'arcelor', 'RMS.PA': 'hermes', 'VOW3.DE': 'vw', 'BRK-B': 'buffett', 'NOVO-B.CO': 'ozempic', 'ABI.BR': 'budweiser', 'NTGY.MC': 'gas natural', 'RED.MC': 'red electrica ree' };
let D = [], IND = [], SECT = {}, EUR = {}, porT = new Map(), G = null;

let memoria = {};
const lee = (k, x) => { try { return JSON.parse(localStorage.getItem('bolsa-' + k)) ?? memoria[k] ?? x; } catch { return memoria[k] ?? x; } };
const guarda = (k, v) => { memoria[k] = v; try { localStorage.setItem('bolsa-' + k, JSON.stringify(v)); } catch {} };
const leeLocal = lee;
const favs = () => lee('fav', []);

// La dirección visible de cada empresa es t/TICKER/, para que al pasarla se vea cuál es (la página la crea compartir.py).
const RAIZ = new URL('.', location.href.split('#')[0]).href;
document.querySelectorAll('link[rel*=icon]').forEach(l => { l.href = l.href; }); // fija la dirección completa antes de cambiarla
const enlace = t => `${RAIZ}t/${encodeURIComponent(t)}/`;
const actual = () => { if (location.hash) return location.hash; const m = location.href.startsWith(RAIZ + 't/') && location.pathname.match(/\/t\/([^/]+)\/$/); return m ? '#/t/' + m[1] : '#/'; };
const url = t => '#/t/' + encodeURIComponent(t);
const st = e => `<span class="st ${e}">${ESTADO[e][0]}</span>`;
const si = x => x.c[0] + x.m[0], de = x => x.c[1] + x.m[1];
const signo = v => v == null ? '' : v >= 0 ? 'sube' : 'baja';
// GOOG y GOOGL son la misma empresa: solo se enseña una.
const unicas = xs => { const v = new Set(); return xs.filter(x => { const k = llano(x.nom); return !v.has(k) && v.add(k); }); };

// Un tramo por factor: encendido si se cumple, apagado si no.
let nr = 0;
function rueda(x, T = 64) {
  const n = de(x), k = si(x), id = 'r' + ++nr, R = 27, hueco = .09, P = a => [32 + R * Math.sin(a), 32 - R * Math.cos(a)].map(v => v.toFixed(1)).join(' ');
  const ok = [...x.sc, ...x.sm].filter(s => s.ok != null).map(s => s.ok);
  return `<svg class="rueda" width="${T}" height="${T}" viewBox="0 0 64 64" role="img" aria-label="Cumple ${k} de ${n} factores"><defs><linearGradient id="${id}" gradientUnits="userSpaceOnUse" x1="5" y1="59" x2="59" y2="5"><stop stop-color="#29e0ff"/><stop offset=".55" stop-color="#9d6bff"/><stop offset="1" stop-color="#ff4fb8"/></linearGradient></defs>
${ok.map((o, i) => { const a = i / n * 2 * Math.PI + hueco / 2, b = (i + 1) / n * 2 * Math.PI - hueco / 2; return `<path d="M${P(a)}A${R} ${R} 0 0 1 ${P(b)}" fill="none" stroke="${o ? `url(#${id})` : '#30376f'}" stroke-width="6"/>`; }).join('')}
<text x="32" y="34" text-anchor="middle" font-size="19">${k}</text><text x="32" y="45" text-anchor="middle" font-size="10" style="fill:var(--suave);font-weight:500">de ${n}</text></svg>`;
}
function chispa(c, W = 110, H = 34) {
  if (!c || c.length < 2) return '';
  const a = Math.min(...c), b = Math.max(...c) - a || 1, col = c.at(-1) >= c[0] ? 'var(--verde)' : 'var(--rojo)';
  return `<svg class="chispa" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" aria-hidden="true"><path d="M${c.map((v, i) => (i / (c.length - 1) * W).toFixed(1) + ' ' + (H - 3 - (v - a) / b * (H - 6)).toFixed(1)).join('L')}" fill="none" stroke="${col}" stroke-width="2" stroke-linejoin="round"/></svg>`;
}
const barato = x => x.perq != null && x.perh ? `PER ${veces(x.per)}, su mediana ${veces(x.perh)}` : x.per ? `PER ${veces(x.per)}` : notaSec(x);
const notaSec = x => SECTOR[x.sec] || x.sec || '';
// ---------- Señales de precio: solo informan, no cuentan para «Óptima» ----------
const SENALP = {
  f: ['Con fuerza', 'El precio está por encima de sus medias de 10 y 40 semanas, y la de 10 sube.'],
  v: ['Volumen alto', 'En las últimas cuatro semanas ha subido alguna con un volumen un 50 % mayor de lo normal.'],
  ds: ['Doble suelo', 'Tras caer, ha rebotado dos veces en un precio parecido y ha cerrado por encima del pico de en medio.'],
  ta: ['Taza con asa', 'Cayó en forma de taza, volvió al mismo nivel, descansó un poco (el asa) y ha cerrado por encima.'],
  tf: ['Taza en formación', 'Tiene la forma de taza y el asa, pero todavía no ha roto.'],
};
const susSenales = x => x.pa ? [x.pa.f && 'f', x.pa.v && 'v', x.pa.p?.k].filter(Boolean) : [];
const chips = x => susSenales(x).map(k => `<span class="chip">${SENALP[k][0]}</span>`).join('');
function bloqueSenales(x) {
  const ks = susSenales(x), p = x.pa?.p;
  return `<h2>Señales del precio</h2><div class="per">${ks.length ? `<ul class="sep">${ks.map(k => `<li><b>${SENALP[k][0]}</b> ${SENALP[k][1]}${p && k === p.k ? `${k === 'tf' ? ` Rompería con un cierre semanal por encima de ${esc(dinero(p.n, x.mon))}.` : ` Lo rompió en la semana del ${new Date(p.r).toLocaleDateString('es-ES', { day: 'numeric', month: 'long' })}, al pasar de ${esc(dinero(p.n, x.mon))}.`} <button type="button" class="enl" id="verpat">Verlo en la gráfica</button>` : ''}</li>`).join('')}</ul>` : '<p>Ahora mismo no hay ninguna: ni fuerza, ni volumen alto, ni doble suelo o taza con asa recientes.</p>'}
<p class="nota">Solo informan y no cuentan para «Óptima». Probadas con los precios desde 2006, estas señales no dieron mejor resultado que la media en los tres meses siguientes, y las tazas quedaron algo peor. <a href="#/metodo">Más información</a></p></div>`;
}

const carta = x => `<a class="carta ${x.e}" href="${url(x.t)}">${sello(x.t)}${rueda(x)}<span><span class="tk">${esc(x.t)}</span><span class="nm">${esc(x.nom)}</span>${st(x.e)}</span>
<span class="der">${esc(dinero(x.p, x.mon))}<small class="${signo(x.d1)}">${pct(x.d1, 1)}</small></span>${chips(x) ? `<span class="chs">${chips(x)}</span>` : ''}<span class="pie"><span>${esc(barato(x))}</span>${chispa(x.sp)}</span></a>`;
const reja = xs => `<div class="reja">${xs.map(carta).join('')}</div>`;

const CORTO = { Technology: 'Tecnología', Healthcare: 'Salud', 'Financial Services': 'Finanzas', 'Consumer Cyclical': 'C. cíclico', 'Consumer Defensive': 'C. básico', Industrials: 'Industria', Energy: 'Energía', Utilities: 'Servicios', 'Real Estate': 'Inmob.', 'Basic Materials': 'Materiales', 'Communication Services': 'Comunic.' };
const nomSec = k => SECTOR[k] || k;
const irSec = k => '#/?s=' + encodeURIComponent(k);
// Capitalización en euros, para comparar empresas que cotizan en monedas distintas. En Londres viene en libras aunque el precio sea en peniques.
const capE = x => x.cap && x.mon ? x.cap * (x.mon === 'EUR' ? 1 : EUR[x.mon === 'GBp' ? 'GBP' : x.mon] || 0) : 0;
const RC = 200, RR = 158, punto = (a, r) => [RC + r * Math.sin(a), RC - r * Math.cos(a)];
const arco = (a, b, r) => { const p = [punto(a, r), punto(b, r)].map(q => q.map(v => v.toFixed(1)).join(' ')); return `M${p[0]}A${r} ${r} 0 0 1 ${p[1]}`; };
const fondoRadar = `<defs><radialGradient id="rg"><stop stop-color="#1ff0b5" stop-opacity=".28"/><stop offset=".45" stop-color="#29e0ff" stop-opacity=".08"/><stop offset="1" stop-color="#9d6bff" stop-opacity=".07"/></radialGradient></defs>
<circle cx="200" cy="200" r="${RR}" fill="url(#rg)"/>${[.33, .66, 1].map(f => `<circle cx="200" cy="200" r="${RR * f}" fill="none" stroke="#3a4390"/>`).join('')}`;
const falta = x => 1 - (si(x) + (x.c[2] + x.m[2]) / 200) / (de(x) + 1);
const leyenda = extra => `<p class="ley">${['optimo', 'vigilar', 'esperar', 'no'].map(e => `<span class="${e}"><i></i>${ESTADO[e][0]}</span>`).join('')}</p>${extra}`;

// ---------- Rotación: el sector frente al resto, ahora y en el tramo anterior ----------
let tramo = '1';
const TRAMO = { 1: ['1 mes', 'último mes', 'mes anterior', .01], 3: ['3 meses', 'últimos 3 meses', '3 meses anteriores', .02] };
const puntos = v => (v > 0 ? '+' : '') + nf(v * 100, 1);
function giro(k) { // [estado, texto, clase]
  const v = SECT[tramo]?.[k], u = TRAMO[tramo][3];
  if (!v) return null;
  return v[1] >= u ? (v[0] >= u ? ['fuerte', 'Sigue fuerte', 'sube'] : ['gana', 'Gana fuerza', 'sube']) : v[1] <= -u ? (v[0] <= -u ? ['debil', 'Sigue débil', 'baja'] : ['pierde', 'Pierde fuerza', 'baja']) : ['igual', 'Como el resto', ''];
}
const enumera = xs => new Intl.ListFormat('es').format(xs);
function rotacion() {
  const T = SECT[tramo], [, ahora, antes] = TRAMO[tramo];
  if (!T) return '';
  const ks = Object.keys(T).sort((a, b) => T[b][1] - T[a][1]), de = e => ks.filter(k => giro(k)[0] === e).map(k => k === 'Utilities' ? 'Eléctricas y gas' : nomSec(k));
  const tope = Math.max(.02, ...Object.values(T).flat().map(Math.abs)), X = v => (50 + v / tope * 46).toFixed(1);
  const g = de('gana'), p = de('pierde').reverse(), f = de('fuerte');
  const frase = [g.length && `Gana${g.length > 1 ? 'n' : ''} fuerza: <b class="sube">${esc(enumera(g))}</b>.`, p.length && `Pierde${p.length > 1 ? 'n' : ''} fuerza: <b class="baja">${esc(enumera(p))}</b>.`, f.length && `Sigue${f.length > 1 ? 'n' : ''} fuerte${f.length > 1 ? 's' : ''}: ${esc(enumera(f))}.`].filter(Boolean).join(' ');
  return `<h2>¿Está rotando el mercado?</h2><div class="ran2" role="group" aria-label="Periodo">${Object.entries(TRAMO).map(([k, t]) => `<button class="btn" type="button" data-tr="${k}" aria-pressed="${k === tramo}">${t[0]}</button>`).join('')}</div>
<p class="rfra" aria-live="polite">${g.length || p.length ? '' : 'No se ve un cambio claro entre sectores. '}${frase}</p>
<p class="ley rley"><span><i class="ant"></i>${antes[0].toUpperCase() + antes.slice(1)}</span><span><i class="aho"></i>${ahora[0].toUpperCase() + ahora.slice(1)}</span></p>
<ul class="rot">${ks.map(k => { const [a, b] = T[k], [, txt, cl] = giro(k); return `<li><a href="${irSec(k)}"><b>${esc(nomSec(k))}</b><span class="${cl}">${txt}</span><strong class="${cl}">${puntos(b)}</strong>
<span class="pis" role="img" aria-label="${antes}: ${puntos(a)} puntos; ${ahora}: ${puntos(b)} puntos"><i class="lin ${b >= a ? 'sube' : 'baja'}" style="left:${Math.min(X(a), X(b))}%;width:${Math.abs(X(a) - X(b)).toFixed(1)}%"></i><i class="ant" style="left:${X(a)}%"></i><i class="aho ${b >= a ? 'sube' : 'baja'}" style="left:${X(b)}%"></i></span></a></li>`; }).join('')}</ul>
<p class="nota">Puntos porcentuales por encima o por debajo de la empresa mediana de la web; la raya del centro es ir igual que el resto. Compara precios: no mide el dinero que entra o sale, ni dice qué hará el sector después.</p>`;
}

function radar() {
  const ks = Object.keys(CORTO), seg = 2 * Math.PI / ks.length, pts = [];
  ks.forEach((k, s) => {
    D.filter(x => x.sec === k && de(x) >= 10).forEach((x, i) => { // cerca del centro = más factores; el ángulo solo separa los puntos
      const [a, b] = punto((s + .08 + .84 * ((i * .618) % 1)) * seg, 12 + Math.min(1, falta(x) / .85) * (RR - 16));
      pts.push([x, a, b]);
    });
  });
  pts.sort((a, b) => (a[0].e === 'optimo') - (b[0].e === 'optimo'));
  return `<div class="radar giro"><svg viewBox="0 0 400 400" role="group" aria-label="Radar de empresas por sectores: cuanto más cerca del centro, más factores cumplen">${fondoRadar}
${ks.map((k, i) => { const [a, b] = punto(i * seg, RR); return `<path d="M200 200L${a.toFixed(1)} ${b.toFixed(1)}" stroke="#272d63"/>`; }).join('')}
<g pointer-events="none">${pts.map(([x, a, b]) => `<g class="${x.e}"><circle class="p" cx="${a.toFixed(1)}" cy="${b.toFixed(1)}" r="${x.e === 'optimo' ? 4.5 : 2.6}" fill-opacity="${x.e === 'optimo' ? 1 : x.e === 'no' ? .4 : .75}"/></g>`).join('')}</g>
${ks.map((k, i) => { const m = (i + .5) * seg, [a, b] = punto(m, RR + 21), g = giro(k), fl = g?.[2] === 'sube' ? ' ▲' : g?.[2] === 'baja' ? ' ▼' : '';
    return `<a class="sec ${g?.[2] || ''}" href="${irSec(k)}" aria-label="${esc(nomSec(k))}${g ? ': ' + g[1].toLowerCase() : ''}. Ampliar"><path class="cu" d="M200 200L${arco(i * seg, (i + 1) * seg, 199).slice(1)}Z"/>${g ? `<path class="aro" d="${arco((i + .04) * seg, (i + .96) * seg, RR + 6)}"/>` : ''}
<text x="${a.toFixed(1)}" y="${(b + 4).toFixed(1)}" text-anchor="middle" transform="rotate(${((m * 180 / Math.PI) + (Math.cos(m) < -.1 ? 180 : 0)).toFixed(1)} ${a.toFixed(1)} ${b.toFixed(1)})">${CORTO[k]}${fl}</text></a>`; }).join('')}</svg></div>
${leyenda(`<p class="nota rnota">Toca un sector para ampliarlo.${SECT[tramo] ? ` ▲ y aro verde: va mejor que el resto en ${tramo === '1' ? 'el último mes' : 'los últimos 3 meses'}. ▼ y rojo: peor.` : ''}</p>`)}`;
}

// ---------- Un sector ampliado: todo el círculo para él y el tamaño según lo que vale en bolsa ----------
const grupo = k => unicas(D.filter(x => x.sec === k)).sort((a, b) => capE(b) - capE(a));
let vistos = [];
function radarSector(k) {
  const xs = grupo(k).filter(x => de(x) >= 10), mx = capE(xs[0]) || 1, puesto = new Map([...xs].sort((a, b) => falta(a) - falta(b)).map((x, i) => [x, i])); // por orden: así llenan todo el círculo
  vistos = xs.map((x, i) => { const [a, b] = punto(i * 2.39996 + .6, 16 + Math.sqrt(puesto.get(x) / xs.length) * (RR - 30)); return { x, a, b, r: 3 + 12 * Math.sqrt(capE(x) / mx) }; });
  // Nombre de las diez mayores, donde quepa sin pisar otro nombre ni otra de las grandes.
  const cajas = [], choca = c => cajas.some(d => c[0] < d[2] && c[2] > d[0] && c[1] < d[3] && c[3] > d[1]), noms = [];
  vistos.slice(0, 10).forEach(p => cajas.push([p.a - p.r, p.b - p.r, p.a + p.r, p.b + p.r]));
  vistos.slice(0, 10).forEach((p, i) => {
    const w = p.x.t.length * 7.6 + 4, h = 13, op = [[p.a - w / 2, p.b - p.r - h - 1], [p.a - w / 2, p.b + p.r + 1], [p.a + p.r + 1, p.b - h / 2], [p.a - p.r - w - 1, p.b - h / 2]];
    const q = op.find(([l, t]) => l > 38 && l + w < 362 && t > 38 && t + h < 362 && !choca([l, t, l + w, t + h]));
    if (q) { cajas.push([q[0], q[1], q[0] + w, q[1] + h]); noms.push(`<text class="tkr" x="${(q[0] + w / 2).toFixed(1)}" y="${(q[1] + 10.5).toFixed(1)}" text-anchor="middle">${esc(p.x.t)}</text>`); }
  });
  return `<div class="radar zoom"><svg viewBox="36 36 328 328" role="img" aria-label="${esc(nomSec(k))}: ${xs.length} empresas. Cuanto más cerca del centro, más factores cumplen; cuanto más grande, más vale en bolsa. Las mayores están en la lista de abajo.">${fondoRadar}
${[...vistos].map((p, i) => [p, i]).sort((m, n) => n[0].r - m[0].r).map(([p, i]) => `<g class="${p.x.e}"><circle class="p" data-i="${i}" cx="${p.a.toFixed(1)}" cy="${p.b.toFixed(1)}" r="${p.r.toFixed(1)}" fill-opacity="${p.x.e === 'no' ? .45 : .8}"/></g>`).join('')}${noms.join('')}</svg></div>
<div id="pun" aria-live="polite"><p class="nota">Toca un punto para ver qué empresa es.</p></div>${leyenda('<p class="nota rnota">Más cerca del centro: más factores que las demás del sector. Más grande: vale más en bolsa.</p>')}`;
}
function lideres(k) {
  const xs = grupo(k).filter(x => capE(x) > 0), mx = capE(xs[0] || {}) || 1, mes = x => x.sm.find(s => s.k === 'mes')?.v;
  return `<h2>Líderes de ${esc(nomSec(k))} por capitalización</h2><ol class="lid">${xs.slice(0, 10).map((x, i) => `<li class="${x.e}"><a href="${url(x.t)}"><span class="pos">${i + 1}</span><span class="qn"><b>${bandera(x.t)} ${esc(x.t)}</b><small>${esc(x.nom)}</small></span><span class="cp"><b>${grande(capE(x), 'EUR')}</b><small>${st(x.e)}</small></span><span class="bar"><i style="width:${(capE(x) / mx * 100).toFixed(1)}%"></i></span><small class="me">Último mes <span class="${signo(mes(x))}">${pct(mes(x), 1)}</span> · ${si(x)} de ${de(x)} factores</small></a></li>`).join('')}</ol>
<p class="nota">Lo que vale cada una en bolsa, pasado a euros para poder compararlas. Solo cuentan las empresas que están en la web.</p><p style="margin-top:1rem"><a class="btn" href="#/lista?s=${encodeURIComponent(k)}">Ver las ${D.filter(x => x.sec === k).length} de ${esc(nomSec(k))}</a></p>`;
}
const sectorDe = q => { const k = new URLSearchParams(q).get('s'); return CORTO[k] ? k : ''; };
function pintaRadar(k) {
  const g = k && giro(k);
  $('#rad').innerHTML = k ? `<div class="zcab"><a class="btn" href="#/">← Todos</a><div><b>${esc(nomSec(k))}</b>${g ? `<span class="${g[2]}">${g[1]} (${puntos(SECT[tramo][k][1])} puntos en ${TRAMO[tramo][0]})</span>` : ''}</div></div>${radarSector(k)}` : radar();
  $('#lid').innerHTML = k ? lideres(k) : '';
  const v = $('#rad .zoom svg');
  if (v) v.onclick = e => { // el punto más cercano al dedo
    const c = v.getBoundingClientRect(), a = 36 + (e.clientX - c.left) / c.width * 328, b = 36 + (e.clientY - c.top) / c.height * 328;
    const [d, p, i] = vistos.map((p, i) => [Math.hypot(p.a - a, p.b - b) - p.r, p, i]).sort((m, n) => m[0] - n[0])[0] || [99];
    if (d > 22) return;
    v.querySelectorAll('.p').forEach(o => o.classList.toggle('sel', +o.dataset.i === i));
    $('#pun').innerHTML = `<a class="${p.x.e}" href="${url(p.x.t)}"><span><b>${bandera(p.x.t)} ${esc(p.x.t)}</b> ${esc(p.x.nom)}<small>${st(p.x.e)} · ${si(p.x)} de ${de(p.x)} · ${grande(capE(p.x), 'EUR')}</small></span><span class="ver">Ver ficha</span></a>`;
  };
}
function pintaRotacion(k) {
  $('#rota').innerHTML = rotacion();
  $('#rota').querySelectorAll('[data-tr]').forEach(b => b.onclick = () => { tramo = b.dataset.tr; pintaRadar(k); pintaRotacion(k); $(`#rota [data-tr="${tramo}"]`).focus({ preventScroll: true }); });
}

function inicio(k = '') {
  const op = unicas(D.filter(x => x.e === 'optimo')), vi = unicas(D.filter(x => x.e === 'vigilar')).slice(0, 6);
  V.innerHTML = `<div class="cinta">${IND.map(i => `<div>${esc(i.nom)}<b>${nf(i.p, i.p < 10 ? 4 : 0)} <span class="${signo(i.d1)}" style="font-size:.85rem">${pct(i.d1, 1)}</span></b>${chispa(i.sp, 128, 26)}</div>`).join('')}</div>
<div class="hero"><div><h1>Las acciones, <em>por sus números</em></h1>
<p class="lema">Si estas empresas quiebran, solo nos quedan las cuevas.</p>
<p class="lead">${op.length ? `El radar mira ${D.length} empresas. Hoy ${op.length === 1 ? 'hay 1' : `hay ${op.length}`} que cumplen casi todos los factores.` : `Hoy ninguna de las ${D.length} empresas pasa el filtro.`} Cuanto más cerca del centro, más factores cumplen.</p>
<a class="btn p" href="#/lista?e=optimo">Ver todas las óptimas</a></div><div id="rad"></div></div><div id="lid"></div><div id="rota"></div>
${op.length ? `<h2>Las que más factores cumplen</h2>${reja(op.slice(0, 12))}` : ''}${vi.length ? `<h2>Pasan en negocio y se quedan a medias en precio</h2>${reja(vi)}` : ''}`;
  pintaRadar(k); pintaRotacion(k);
}

// Evolución de cada factor de negocio, un valor por año: verde si mejora frente al anterior, rojo si empeora.
const mesCorto = f => new Date(f + '-15').toLocaleDateString('es-ES', { month: 'short', year: '2-digit' });
function barras(k, s) {
  const an = 13, sep = 4, H = 34, W = s.length * (an + sep) - sep, v = s.map(a => a[1]), hi = Math.max(0, ...v), lo = Math.min(0, ...v), Y = x => (hi - x) / (hi - lo || 1) * H;
  const cambio = v.map((x, i) => !i || Math.abs(x - v[i - 1]) <= .01 * Math.abs(v[i - 1]) ? 0 : x > v[i - 1] ? 1 : -1), ult = s.length - 1;
  const lee = ['ventas3', 'bpa3'].includes(k) ? (x => k === 'bpa3' ? nf(x, 2) : grande(x, '').trim()) : x => pct(x);
  return `<span class="evo"><svg width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(s.map(([f, x]) => `${mesCorto(f)}: ${lee(x)}`).join('; '))}">${v.map((x, i) => { const a = Math.min(Y(x), Y(0)), h = Math.max(2, Math.abs(Y(x) - Y(0))); return `<rect x="${i * (an + sep)}" y="${Math.min(a, H - h).toFixed(1)}" width="${an}" height="${h.toFixed(1)}" rx="2" class="${['ig', 'sb', 'bj'].at(cambio[i])}"/>`; }).join('')}</svg><span aria-hidden="true">${mesCorto(s[0][0])} – ${mesCorto(s[ult][0])}</span></span>`;
}
function pintaEvo(x) {
  fetch(`${RAIZ}datos/h/${encodeURIComponent(x.t)}.json`, { cache: 'no-cache' }).then(r => r.ok ? r.json() : {}).catch(() => ({})).then(h => {
    if (actual() !== url(x.t)) return;
    let hay = 0;
    for (const [k, s] of Object.entries(h)) { const li = V.querySelector(`.sen li[data-k="${k}"]`); if (li) { li.classList.add('con'); li.insertAdjacentHTML('beforeend', barras(k, s)); hay = 1; } }
    if (hay) V.querySelector('.sen').insertAdjacentHTML('beforebegin', '<p class="nota evon"><i class="sb"></i>Mejora frente al año anterior <i class="bj"></i>Empeora. Cada barra son doce meses; la cifra es el dato más reciente.</p>');
  });
}

function senales(tit, n, ss) {
  return `<section><h2>${tit}: ${n[0]} de ${n[1]}</h2><ul class="sen">${ss.map(s => {
    const [nom, crit, f] = SENAL[s.k], i = s.ok == null ? ['–', 'no', 'Sin dato'] : s.ok ? ['✓', 'optimo', 'Cumple'] : ['✕', 'esperar', 'No cumple'];
    return `<li data-k="${s.k}"><i class="${i[1]}" role="img" aria-label="${i[2]}">${i[0]}</i><span>${nom}</span><b>${s.v == null ? 'Sin dato' : f(s.v)}</b><small>${crit}</small></li>`;
  }).join('')}</ul></section>`;
}

const pideTxt = r => fetch(RAIZ + r).then(q => { if (!q.ok) throw q.status; return q.text(); });
const velas = s => s.trim().split('\n').map(l => { const [d, o, h, w, c, v] = l.split(','); return { t: Date.UTC(+d.slice(0, 4), d.slice(4, 6) - 1, +d.slice(6)), o: +o, h: +h, l: +w, c: +c, v: +v }; });
// Velas que ocupa cada horizonte según el intervalo. El horizonte nunca cambia el intervalo: así la media de 200 es siempre la misma.
const RANGO = { '1M': { d: 21, s: 5, m: 1 }, '6M': { d: 126, s: 26, m: 6 }, '1A': { d: 252, s: 52, m: 12 }, '2A': { d: 504, s: 104, m: 24 }, '5A': { d: 1260, s: 261, m: 60 }, '10A': { d: 2520, s: 522, m: 120 }, 'Máx': { d: 0, s: 0, m: 0 } };
const CAPA = [['ma20', 'Media 20', '#ffd447'], ['ma50', 'Media 50', '#29e0ff'], ['ma200', 'Media 200', '#c77dff'], ['bol', 'Bollinger', '#7f8cff'], ['vol', 'Volumen', '#1ff0b5'], ['rsi', 'RSI', '#c77dff'], ['macd', 'MACD', '#29e0ff'], ['per', 'PER', '#ff9d5c'], ['res', 'Resultados', '#f1f3ff'], ['pat', 'Patrón', '#ffffff']];

// PER de cada vela con el último beneficio ya publicado. `d`: milisegundos de la fecha de la vela a la de su cierre.
function conPer(vs, e, d = 0) {
  const f = e.map(a => [Date.parse(a[0]), a[1]]); let j = -1;
  return vs.map(v => { const t = v.t + d; while (j + 1 < f.length && f[j + 1][0] <= t) j++; const p = j >= 0 && f[j][1] > 0 && t - f[j][0] < 420 * 864e5 ? v.c / f[j][1] : null; return { ...v, per: p && p < 150 ? p : null }; });
}

function montaGrafico(x) {
  const op = { tipo: 'velas', log: false, vol: true, ma50: true, per: !!x.perh, res: true, pat: true, ...lee('graf', {}) };
  if (!x.perh) op.per = false;
  const caja = $('#graf'), b = (a, v, t, on, est = '') => `<button type="button" data-${a}="${v}" aria-pressed="${!!on}" ${est}>${t}</button>`;
  caja.innerHTML = `<div class="barra" role="toolbar" aria-label="Periodo y velas">${Object.keys(RANGO).map(r => b('r', r, r)).join('')}<span></span>${b('i', 'd', 'Día')}${b('i', 's', 'Semana')}${b('i', 'm', 'Mes')}</div>
<div class="barra" role="toolbar" aria-label="Tipo de gráfico e indicadores"><select aria-label="Tipo de gráfico"><option value="velas">Velas</option><option value="huecas">Velas huecas</option><option value="barras">Barras</option><option value="linea">Línea</option><option value="area">Área</option></select>${CAPA.filter(c => c[0] === 'per' ? x.perh : c[0] === 'pat' ? x.pa?.p : true).map(c => b('c', c[0], c[1], op[c[0]], `style="--c:${c[2]}"`)).join('')}${b('c', 'log', 'Escala log', op.log)}</div>
<div class="lienzo"></div><div class="barra" role="toolbar" aria-label="Herramientas"><button type="button" data-z=".7" aria-label="Acercar">+</button><button type="button" data-z="1.43" aria-label="Alejar">−</button><span></span>${b('h', 'linea', 'Dibujar línea')}<button type="button" data-h="borra">Borrar líneas</button>${caja.requestFullscreen ? '<button type="button" data-h="todo">Pantalla completa</button>' : ''}</div>`;
  const corto = v => nf(v, v < 10 ? 2 : v < 1000 ? 1 : 0), claveL = 'lin-' + x.t;
  G = new Velas(caja.querySelector('.lienzo'), { precio: v => dinero(v, x.mon), corto, alDibujar: l => guarda(claveL, l) });
  const g = G; g.lineas = lee(claveL, []); g.pon({ ...op, mediana: x.perh });
  if (x.pa?.p) g.patron({ curva: x.pa.p.k !== 'ds', n: x.pa.p.n, txt: SENALP[x.pa.p.k][0], x: x.pa.p.x.map(([f, p]) => [Date.parse(f), p]) });
  pideRes(x.t).then(rs => { if (g === G) g.marcas(rs.map(r => ({ t: r.t, c: r.q[2], s: r.tipo[0], txt: r.anios ? `Año cerrado el ${new Date(r.f).toLocaleDateString('es-ES')}: BPA ${nf(r.bpa, 2)}${r.dif == null ? '' : ` · ${pct(r.dif, 1)}`}` : r.est == null ? `BPA ${nf(r.bpa, 2)}, sin previsión` : `BPA ${nf(r.bpa, 2)} · previsto ${nf(r.est, 2)}${r.dif == null ? '' : ` · ${pct(r.dif, 1)}`}` }))); });
  caja.querySelector('select').value = op.tipo;
  const cache = {}; let int = 'd', ran = '1A', bpa;
  // Las velas diarias van en dos ficheros: `d`, las de los últimos años, y `v`, las anteriores, que solo se piden si hacen falta (`dv`).
  const trozo = i => pideTxt(`datos/${i}/${encodeURIComponent(x.t)}.txt`);
  const carga = i => cache[i] ||= Promise.all([i === 'dv' ? Promise.all([trozo('v'), trozo('d')]).then(a => a.join('')) : trozo(i), bpa ||= fetch(`${RAIZ}datos/e/${encodeURIComponent(x.t)}.json`).then(r => r.json()).catch(() => [])]).then(([t, e]) => {
    return conPer(velas(t), e);
  }).catch(e => { delete cache[i]; throw e; });
  const marca = (a, v) => caja.querySelectorAll(`[data-${a}]`).forEach(q => q.setAttribute('aria-pressed', q.dataset[a] === v));
  const muestra = async (i, n, r) => {
    int = i; ran = r; marca('i', i); marca('r', r);
    try { const d = await carga(i === 'd' && (cache.dv || r && (!n || n > 700)) ? 'dv' : i); if (g !== G || int !== i || ran !== r) return; g.datos(d).ver(n || d.length); }
    catch (e) { console.error(e); if (g === G) caja.querySelector('.lienzo').innerHTML = '<p class="nota" style="padding:1rem">No se ha podido cargar el gráfico. Recarga la página.</p>'; }
  };
  caja.onclick = e => {
    const q = e.target.closest('button'), s = q?.dataset; if (!s) return;
    if (s.r) muestra(int, RANGO[s.r][int], s.r);
    else if (s.i) { const r = ran || '1A'; muestra(s.i, RANGO[r][s.i], r); }
    else if (s.c) { op[s.c] = !op[s.c]; q.setAttribute('aria-pressed', op[s.c]); g.pon({ [s.c]: op[s.c] }); guarda('graf', op); }
    else if (s.z) g.amplia(+s.z, g._pw());
    else if (s.h === 'linea') { const on = !g.modo; g.dibujar(on); q.setAttribute('aria-pressed', on); q.textContent = on ? 'Toca dos puntos' : 'Dibujar línea'; }
    else if (s.h === 'borra') g.borraLineas();
    else if (s.h === 'todo') document.fullscreenElement ? document.exitFullscreen() : caja.requestFullscreen();
  };
  caja.querySelector('select').onchange = e => { op.tipo = e.target.value; g.pon({ tipo: op.tipo }); guarda('graf', op); };
  // Acerca la gráfica al patrón, con algo de margen antes.
  g.alPatron = () => muestra('d', Math.min(500, Math.max(60, Math.round((Date.parse(x.f) - Date.parse(x.pa.p.x[0][0])) / 864e5 * .69 * 1.35))), '');
  muestra('d', RANGO['1A'].d, '1A');
}

// ---------- Resultados publicados: beneficio por acción (BPA) real frente al previsto ----------
const NOTA = { si: ['✓', 'Supera', '#1ff0b5'], igual: ['=', 'En línea', '#ffd447'], no: ['✕', 'No llega', '#ff6b8a'], nada: ['–', 'Sin previsión', '#a3abd6'] };
const resT = {};
function pideRes(t) {
  return resT[t] ||= fetch(`${RAIZ}datos/r/${encodeURIComponent(t)}.json`, { cache: 'no-cache' }).then(r => r.ok ? r.json() : []).catch(() => []).then(l => l.map(([f, bpa, est, anual], i) => {
    if (anual === 2) { // solo hay cuentas anuales: se compara con el año anterior
      const p = l[i - 1], ant = p && Date.parse(f) - Date.parse(p[0]) < 400 * 864e5 ? p[1] : null, d = ant ? (bpa - ant) / Math.abs(ant) : null;
      return { f, t: Date.parse(f), bpa, est: ant, anios: true, tipo: 'Año', dif: d, q: d == null ? NOTA.nada : d > .01 ? ['▲', 'Sube', NOTA.si[2]] : d < -.01 ? ['▼', 'Baja', NOTA.no[2]] : ['=', 'Igual', NOTA.igual[2]] };
    }
    const a = l[i - 1] || l[i + 1], sem = a && Math.abs(Date.parse(f) - Date.parse(a[0])) > 150 * 864e5; // hay empresas que publican cada seis meses
    const d = est == null ? null : bpa - est, margen = est == null ? 0 : Math.max(.005, Math.abs(est) * .01);
    return { f, t: Date.parse(f), bpa, est, tipo: anual ? 'Año completo' : sem ? 'Semestre' : 'Trimestre', dif: d == null || Math.abs(est) < .02 ? null : d / Math.abs(est), q: NOTA[d == null ? 'nada' : Math.abs(d) <= margen + 1e-9 ? 'igual' : d > 0 ? 'si' : 'no'] };
  }));
}
function pintaRes(x) {
  pideRes(x.t).then(rs => {
    const caja = $('#resu'); if (!caja || actual() !== url(x.t)) return;
    if (rs[0]?.anios) {
      caja.innerHTML = `<h2>Resultados</h2><div class="per"><p>La fuente de datos no da los trimestres ni las previsiones de esta empresa. Este es su beneficio de cada año.</p>
<table class="tres2"><thead><tr><th>Cierre del año</th><th>BPA</th><th>Frente al año anterior</th></tr></thead><tbody>${rs.slice(-10).reverse().map(r => `<tr><td>${new Date(r.f).toLocaleDateString('es-ES', { month: 'short', year: 'numeric' })}</td><td><b>${nf(r.bpa, 2)}</b></td><td style="color:${r.q[2]}">${r.dif == null ? '–' : `<b>${r.q[0]} ${Math.abs(r.dif) > 3 ? 'más del 300 %' : pct(r.dif, 1)}</b>`}</td></tr>`).join('')}</tbody></table>
<p class="nota">BPA: beneficio por acción, en la moneda de sus cuentas. En la gráfica, <b>A</b> marca el día en que cerró cada año, no el día en que se publicó. Verde, gana más que el año anterior; rojo, gana menos.</p></div>`;
      return;
    }
    if (!rs.length || Date.now() - rs[rs.length - 1].t > 400 * 864e5) { caja.innerHTML = `<h2>Resultados</h2><p class="nota">${rs.length ? `La fuente de datos no da los resultados de esta empresa desde ${mesDe(rs[rs.length - 1].f)}.` : 'La fuente de datos no da los resultados de esta empresa.'}</p>`; return; }
    const u = rs.slice(-8).reverse(), con = u.filter(r => r.est != null), si = con.filter(r => r.q === NOTA.si).length, ig = con.filter(r => r.q === NOTA.igual).length;
    const fila = r => `<tr><td>${new Date(r.f).toLocaleDateString('es-ES', { day: 'numeric', month: 'short', year: 'numeric' })}<small>${r.tipo}</small></td><td>${r.est == null ? '–' : nf(r.est, 2)}</td><td><b>${nf(r.bpa, 2)}</b></td><td style="color:${r.q[2]}"><b>${r.q[0]} ${r.dif == null ? '' : Math.abs(r.dif) > 3 ? (r.dif > 0 ? 'más de +300 %' : 'más de −300 %') : pct(r.dif, 1)}</b><small>${r.q[1]}</small></td></tr>`;
    const tabla = l => l.map(fila).join('');
    caja.innerHTML = `<h2>Resultados</h2><div class="per">${con.length ? `<p>Ha superado lo previsto en <b>${si} de las ${con.length}</b> últimas publicaciones${ig ? ` y ha quedado en línea en ${ig}` : ''}.</p>` : '<p>No hay previsiones de analistas para compararlos.</p>'}
<table class="tres2"><thead><tr><th>Publicado</th><th>Previsto</th><th>Real</th><th>Resultado</th></tr></thead><tbody>${tabla(u)}</tbody></table>${rs.length > 8 ? '<button type="button" class="enl" id="masres">Ver anteriores</button>' : ''}
<p class="nota">Beneficio por acción (BPA) frente a la media de los analistas. En la gráfica: ${[...new Set(rs.map(r => r.tipo))].map(t => `<b>${t[0]}</b>, ${t.toLowerCase()}`).join('; ')}. Verde, supera lo previsto; amarillo, en línea; rojo, no llega. Aunque se publique el año completo, se compara solo el último periodo.</p></div>`;
    if ($('#masres')) $('#masres').onclick = e => { caja.querySelector('tbody').innerHTML = tabla(rs.slice().reverse().slice(0, 40)); e.target.remove(); };
  });
}

function bloquePer(x) {
  if (!x.perh || !x.per) return `<h2>PER histórico</h2><p class="nota">${x.per ? `PER actual: ${veces(x.per)}. ` : ''}No hay suficientes años de beneficios fiables para comparar.</p>`;
  const q = Math.round(x.perq * 100), r = x.perr;
  return `<h2>PER histórico</h2><div class="per"><p>${x.per <= x.perh ? `Hoy cotiza <b>más barata</b> que el ${q} % del tiempo` : `Hoy cotiza <b>más cara</b> que el ${100 - q} % del tiempo`}${r ? `, de ${mesDe(r[2][0])} a ${mesDe(r[3][0])}` : ` en los últimos ${x.pera} años`}.</p>
<div id="gper"><p class="nota">Cargando la gráfica…</p></div></div>`;
}
const mesDe = f => new Date(f).toLocaleDateString('es-ES', { month: 'short', year: 'numeric' });
function pintaPer(x) {
  if (!x.perh || !x.per) return;
  const n = encodeURIComponent(x.t), vivo = () => actual() === url(x.t) && $('#gper');
  Promise.all([pideTxt(`datos/s/${n}.txt`), fetch(`${RAIZ}datos/e/${n}.json`).then(r => { if (!r.ok) throw r.status; return r.json(); })]).then(([t, e]) => {
    const caja = vivo(); if (!caja) return;
    let d = conPer(velas(t), e, 4 * 864e5).map(v => [v.t + 4 * 864e5, v.per]);
    d = d.slice(Math.max(0, d.findIndex(v => v[1])));
    d[d.length - 1] = [Date.parse(x.f), x.per];
    graficaPer(caja, d, x);
  }).catch(e => { console.error(e); if (vivo()) $('#gper').innerHTML = '<p class="nota">No se ha podido cargar la gráfica. Recarga la página.</p>'; });
}
// Línea del PER con todo el histórico: verde por debajo de su mediana, rosa por encima.
function graficaPer(caja, d, x) {
  const W = Math.max(260, Math.round(caja.clientWidth)), H = 220, R = 36, B = 24, T = 12, val = d.filter(v => v[1]), ord = val.map(v => v[1]).sort((a, b) => a - b), md = x.perh;
  // Los extremos salen de los cierres semanales; si el cálculo diario tiene uno mayor, manda ese.
  let mn = val.reduce((a, b) => b[1] < a[1] ? b : a), mx = val.reduce((a, b) => b[1] > a[1] ? b : a);
  if (x.perr) { const [a, b] = x.perr.map(v => [Date.parse(v[0]), v[1]]); if (a[1] <= mn[1]) mn = a; if (b[1] >= mx[1]) mx = b; }
  const p98 = ord[Math.floor((ord.length - 1) * .98)], tope = Math.max(p98 * 1.3, md * 1.3, x.per < 150 ? x.per * 1.1 : 0), corta = mx[1] > tope * 1.1, hi = corta ? tope : Math.max(mx[1], md) * 1.05, lo = Math.max(0, Math.min(mn[1], md) - (hi - mn[1]) * .08);
  const t0 = d[0][0], t1 = d[d.length - 1][0], X = t => (t - t0) / (t1 - t0 || 1) * (W - R), Y = v => T + (hi - v) / (hi - lo) * (H - T - B), ym = Y(md);
  let linea = '', area = '', tramo = [], huecos = false;
  const cierra = () => { if (tramo.length) { const l = tramo.map(v => `${X(v[0]).toFixed(1)} ${Y(v[1]).toFixed(1)}`).join('L'); linea += `M${l}`; area += `M${X(tramo[0][0]).toFixed(1)} ${ym}L${l}L${X(tramo[tramo.length - 1][0]).toFixed(1)} ${ym}Z`; } tramo = []; };
  d.forEach(v => { if (v[1]) tramo.push(v); else { huecos = true; cierra(); } }); cierra();
  const paso = [1, 2, 5, 10, 20, 25, 50].find(p => (hi - lo) / p <= 5) || 50, ys = []; for (let v = Math.ceil(lo / paso) * paso; v <= hi; v += paso) ys.push(v);
  const a0 = new Date(t0).getFullYear() + 1, a1 = new Date(t1).getFullYear(), pa = Math.max(1, Math.ceil((a1 - a0 + 1) / Math.floor((W - R) / 52))), as = []; for (let a = a1; a >= a0; a -= pa) as.push(a);
  const xa = a => X(Date.UTC(a, 0, 1)), hoyX = X(t1), hoyY = Y(x.per);
  caja.innerHTML = `<p class="gl" aria-live="off"></p><svg width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" role="img" aria-label="PER desde ${mesDe(t0)}: mínimo ${veces(mn[1])}, mediana ${veces(md)}, máximo ${veces(mx[1])}, hoy ${veces(x.per)}">
<defs><clipPath id="pcara"><rect x="0" y="${T}" width="${W}" height="${Math.max(0, ym - T)}"/></clipPath><clipPath id="pbar"><rect x="0" y="${ym}" width="${W}" height="${Math.max(0, H - B - ym)}"/></clipPath></defs>
${ys.map(v => `<line x1="0" x2="${W - R}" y1="${Y(v)}" y2="${Y(v)}" class="rej"/><text x="${W}" y="${Y(v) + 4}" text-anchor="end">${v}×</text>`).join('')}
${as.map(a => `<text x="${xa(a)}" y="${H - 5}" text-anchor="${xa(a) < 16 ? 'start' : 'middle'}">${a}</text>`).join('')}
<g clip-path="url(#pcara)" class="cara"><path d="${area}"/><path d="${linea}" class="l"/></g><g clip-path="url(#pbar)" class="bar"><path d="${area}"/><path d="${linea}" class="l"/></g>
<line x1="0" x2="${W - R}" y1="${ym}" y2="${ym}" class="med"/><g class="cur" hidden><line y1="${T}" y2="${H - B}"/></g><circle class="pt" r="5" cx="${hoyX}" cy="${hoyY}"/></svg>
<p class="ley"><span class="v">Más barata que su mediana</span><span class="r">Más cara</span></p>
<div class="tres"><span>Mínimo<b>${veces(mn[1])}</b>${mesDe(mn[0])}</span><span>Mediana<b>${veces(md)}</b>en ${x.pera} años</span><span>Máximo<b>${veces(mx[1])}</b>${mesDe(mx[0])}</span></div>
<p class="nota">${x.fte === 'trimestral' ? 'Cierre de cada semana entre el beneficio por acción de doce meses que ya se había publicado.' : 'Se usan las cuentas anuales, así que es menos preciso.'}${huecos ? ' Los huecos son épocas con pérdidas, con beneficio casi nulo o sin datos.' : ''}${corta ? ` Los picos por encima de ${nf(hi, 0)}× se salen de la gráfica.` : ''}</p>`;
  const svg = caja.querySelector('svg'), gl = caja.querySelector('.gl'), cur = caja.querySelector('.cur'), pt = caja.querySelector('.pt');
  const pon = v => {
    const fin = v === d[d.length - 1], cx = X(v[0]);
    gl.innerHTML = `${fin ? 'Hoy' : new Date(v[0]).toLocaleDateString('es-ES', { day: 'numeric', month: 'short', year: 'numeric' })}: <b class="${v[1] <= md ? 'sube' : 'cara'}">PER ${veces(v[1])}</b>`;
    pt.setAttribute('cx', cx); pt.setAttribute('cy', Math.max(T, Y(v[1]))); cur.toggleAttribute('hidden', fin); cur.setAttribute('transform', `translate(${cx} 0)`);
  };
  const ve = e => { const b = svg.getBoundingClientRect(), t = t0 + (e.clientX - b.left) / (W - R) * (t1 - t0); pon(val.reduce((a, c) => Math.abs(c[0] - t) < Math.abs(a[0] - t) ? c : a)); };
  svg.onpointerdown = svg.onpointermove = ve; svg.onpointerleave = () => pon(d[d.length - 1]);
  pon(d[d.length - 1]);
}

function ficha(t) {
  const x = porT.get(t.toUpperCase());
  if (!x) { V.innerHTML = `<h1>${esc(t)} no está en el radar</h1><p class="lead">Se analizan ${D.length} empresas de EE. UU., Canadá y Europa. Prueba con el nombre o con el sufijo del mercado, como ITX.MC.</p>`; return; }
  document.title = `${x.t} · CuevasRadar`;
  const fav = favs().includes(x.t), pares = unicas(D.filter(d => d.sec && d.sec === x.sec && d.nom !== x.nom)).slice(0, 3);
  V.innerHTML = `<div class="fcab">${rueda(x, 92)}<div><h1>${esc(x.nom)}</h1><p class="nota">${esc([x.t, notaSec(x)].filter(Boolean).join(' · '))}</p><p class="nota">${bandera(x.t)} Bolsa: ${esc(bolsaDe(x.t)[1])} (${esc(bolsaDe(x.t)[2])})</p></div><button class="btn pasa" id="pasa" aria-label="Compartir ${esc(x.t)}" title="Compartir"><svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="18" cy="5" r="3"/><circle cx="6" cy="12" r="3"/><circle cx="18" cy="19" r="3"/><path d="M8.6 13.5l6.8 4M15.4 6.5l-6.8 4"/></svg></button></div><p class="nota copiado" id="copiado" role="status"></p>
<div class="fpre"><b>${esc(dinero(x.p, x.mon))}</b><span class="${signo(x.d1)}">${pct(x.d1, 1)} en el día</span><span class="${signo(x.a1)}">${pct(x.a1, 1)} en un año</span></div>
<p class="nota">Cierre del ${new Date(x.f).toLocaleDateString('es-ES')}${x.res && x.res >= new Date().toISOString().slice(0, 10) ? ` · Próximos resultados: ${new Date(x.res).toLocaleDateString('es-ES')}` : ''}</p>
<div class="vered ${x.e}"><strong>${ESTADO[x.e][0]}</strong><p>${x.dud ? 'El precio no coincide con otras fuentes: en revisión.' : x.viejo ? 'No llegan datos nuevos: se enseña lo último guardado y no se puntúa hasta que se actualice.' : ESTADO[x.e][1]}</p></div>
<div id="graf" class="graf"></div>
<p style="margin-top:.9rem"><button class="btn" id="fav" aria-pressed="${fav}">${fav ? '★ Favorita' : '☆ Favorita'}</button> <a class="btn" href="#/cuenta?t=${encodeURIComponent(x.t)}">Añadir a mi cartera</a></p><div id="lper">${fav ? campoPer(x) : ''}</div>
${bloqueSenales(x)}
<div id="resu"></div>
${bloquePer(x)}
<div class="dos">${senales('Negocio', x.c, x.sc)}${senales('Precio', x.m, x.sm)}</div>
<h2>Datos clave</h2><dl>${[['Capitalización', grande(x.cap, x.mon)], ['PER', veces(x.per)], ['PER medio de 5 años', veces(x.per5)], ['PER previsto', veces(x.perf)], ['Precio objetivo', dinero(x.obj, x.mon)], ['Analistas', x.an || '–'], ['Máximo anual', dinero(x.max, x.mon)], ['Mínimo anual', dinero(x.min, x.mon)]].map(([a, b]) => `<div><dt>${a}</dt><dd>${esc(b)}</dd></div>`).join('')}</dl>
${pares.length ? `<h2>Las que más cumplen en su sector</h2>${reja(pares)}` : ''}`;
  $('#fav').onclick = e => {
    const on = !favs().includes(x.t); sigue(x.t, on);
    e.target.setAttribute('aria-pressed', on); e.target.textContent = on ? '★ Favorita' : '☆ Favorita'; $('#lper').innerHTML = on ? campoPer(x) : '';
  };
  $('#pasa').onclick = async () => {
    const b = $('#copiado');
    try { if (navigator.share) return await navigator.share({ title: `${x.t} · ${x.nom}`, url: enlace(x.t) }); await navigator.clipboard.writeText(enlace(x.t)); b.textContent = 'Enlace copiado'; setTimeout(() => { b.textContent = ''; }, 2500); }
    catch (err) { if (err.name !== 'AbortError') prompt('Copia este enlace:', enlace(x.t)); }
  };
  montaGrafico(x); pintaRes(x); pintaPer(x); pintaEvo(x);
  if ($('#verpat')) $('#verpat').onclick = () => { const g = $('#graf'), p = g.querySelector('[data-c=pat]'); if (p.getAttribute('aria-pressed') !== 'true') p.click(); G.alPatron(); g.scrollIntoView({ block: 'center', behavior: 'smooth' }); };
}

function todas(par) {
  const secs = [...new Set(D.map(x => x.sec).filter(Boolean))].sort((a, b) => (SECTOR[a] || a).localeCompare(SECTOR[b] || b));
  V.innerHTML = `<h1>Todas las empresas</h1><div class="filtros">
<label>Mínimo de factores: <b id="fv"></b><input type="range" id="fm" min="0" max="17" value="0"></label>
<label>Estado<select id="fe"><option value="">Todos</option>${Object.keys(ESTADO).map(e => `<option value="${e}">${ESTADO[e][0]}</option>`).join('')}</select></label>
<label>PER<select id="fp"><option value="">Cualquiera</option><option value="1">Por debajo de su media</option><option value="2">Por debajo y su sector vende más</option></select></label>
<label>Señal del precio<select id="fq"><option value="">Cualquiera</option>${Object.entries(SENALP).map(([k, s]) => `<option value="${k}">${s[0]}</option>`).join('')}</select></label>
<label>Sector<select id="fs"><option value="">Todos</option>${secs.map(s => `<option value="${esc(s)}">${esc(SECTOR[s] || s)}</option>`).join('')}</select></label>
<label>Ordenar por<select id="fo"><option value="">Factores cumplidos</option><option value="perq">Más baratas frente a su PER histórico</option><option value="a1">Subida en un año</option><option value="caida">Caída en un año</option></select></label></div>
<p class="nota" id="n" aria-live="polite" style="margin-bottom:.8rem"></p><div id="r"></div>`;
  $('#fe').value = ESTADO[par.get('e')] ? par.get('e') : ''; $('#fs').value = secs.includes(par.get('s')) ? par.get('s') : '';
  let tope = 30;
  const pinta = () => {
    const e = $('#fe').value, s = $('#fs').value, o = $('#fo').value, p = $('#fp').value, q = $('#fq').value, mn = +$('#fm').value; $('#fv').textContent = mn;
    let xs = D.filter(x => (!e || x.e === e) && (!s || x.sec === s) && si(x) >= mn && (!q || susSenales(x).includes(q)) && (!p || x.sm.some(k => k.k === 'per5' && k.ok)) && (p !== '2' || x.sc.some(k => k.k === 'vsec' && k.ok)));
    if (o) xs = xs.sort((a, b) => o === 'caida' ? a.a1 - b.a1 : (b[o] ?? -9) - (a[o] ?? -9));
    $('#n').textContent = xs.length === 1 ? '1 empresa' : `${xs.length} empresas`;
    $('#r').innerHTML = (xs.length ? reja(xs.slice(0, tope)) : '<p>Ninguna cumple esos filtros.</p>') + (xs.length > tope ? '<p style="margin-top:1rem"><button class="btn" id="mas">Ver más</button></p>' : '');
    if ($('#mas')) $('#mas').onclick = () => { tope += 30; pinta(); };
  };
  V.querySelectorAll('select,input').forEach(s => s.oninput = () => { tope = 30; pinta(); });
  pinta();
}

function metodo() {
  const l = ks => `<ul>${ks.map(k => `<li><b>${SENAL[k][0]}.</b> ${SENAL[k][1]}.</li>`).join('')}</ul>`, K = Object.keys(SENAL);
  V.innerHTML = `<div class="txt"><h1>Cómo funciona</h1><p class="lead">Hay 17 factores. Cada uno se cumple o no.</p>
<h2>Cuándo sale «Óptima»</h2><ul><li>Cumple al menos el 85 % de los factores que se le pueden medir: 15 de 17, o 12 de 14.</li><li>Cumple al menos el 70 % de los factores de negocio y el 55 % de los de precio.</li><li>Está barata por PER (frente a su mediana o a su media de 5 años) o por PEG.</li><li>No ha caído más de un 10 % en el último mes.</li></ul>
<h2>Negocio</h2>${l(K.slice(0, 9))}<h2>Precio</h2>${l(K.slice(9))}
<h2>El PER histórico</h2><p>Se divide el precio de cada día entre el beneficio por acción de los doce meses anteriores que ya se conocía ese día. Se compara el PER de hoy con la mediana de hasta diez años.</p>
<h2>Rotación entre sectores</h2><p>De cada sector se toma la subida de su empresa mediana y se le resta la de la empresa mediana de toda la web. Se hace para el último mes y para el anterior, o para los últimos tres meses y los tres anteriores. «Gana fuerza» es que ahora va mejor que el resto y antes no; «Pierde fuerza», lo contrario. A un mes cuenta a partir de 1 punto de diferencia, y a tres meses, de 2. Solo describe lo que ya ha pasado.</p>
<h2>Avisos por correo</h2><p>Se mandan una vez al día, de noche y con precios de cierre. Para avisar de que una empresa pasa a «Óptima», su caída del último mes tiene que ser menor del 9 %, algo más exigente que en la web, y no se repite la misma en 14 días.</p>
<h2>Señales del precio</h2><p>Se calculan con velas semanales, solo informan y <b>no cuentan para «Óptima»</b>.</p><ul>${Object.values(SENALP).map(s => `<li><b>${s[0]}.</b> ${s[1]}</li>`).join('')}</ul><p>Se han probado con los precios desde 2006 de las empresas que hoy están en la web: en los tres meses siguientes, la acción quedó por encima de la media entre el 44 y el 47 % de las veces. Es decir, por sí solas no han servido para acertar. De las tazas en formación, el 58 % llegó a romper en las siete semanas siguientes. La taza clásica sale tras una subida; aquí también se marcan las que salen tras una caída. Un patrón que ya ha roto se enseña durante ocho semanas desde que rompe, y desaparece si el precio vuelve a caer por debajo.</p>
<p>Los precios de cada empresa se guardan en una base de datos propia. Cada noche, de lunes a viernes, un programa añade los nuevos y busca estas señales con reglas fijas, siempre las mismas. No interviene ninguna inteligencia artificial.</p>
<details><summary class="btn">Ver las reglas exactas</summary><ul style="margin-top:1rem">
<li><b>Con fuerza.</b> El último cierre semanal está por encima de las medias de 10 y 40 semanas, y la de 10 está más alta que hace cuatro semanas.</li>
<li><b>Volumen alto.</b> En las últimas cuatro semanas, alguna cerró al alza con más de 1,5 veces el volumen medio de las diez anteriores.</li>
<li><b>Doble suelo.</b> Tras caer desde un máximo al menos un 15 % más alto que el primer suelo, hay dos suelos que se diferencian un 4 % como mucho, separados entre 4 y 26 semanas. El pico de en medio está al menos un 8 % por encima. Rompe si una semana cierra por encima de ese pico en las doce siguientes al segundo suelo.</li>
<li><b>Taza con asa.</b> La taza dura entre 7 y 52 semanas, cae entre un 12 y un 40 % y vuelve a un nivel que se diferencia un 5 % como mucho del inicial, con el fondo hacia el centro. El asa baja entre un 3 y un 15 %, sin pasar de la mitad de la taza. Rompe si una semana cierra por encima del borde derecho en las siete siguientes.</li>
<li><b>Taza en formación.</b> Lo mismo, pero sin romper todavía y con el precio a menos de un 7 % del borde.</li>
<li><b>Cuándo desaparece.</b> A las ocho semanas de romper, o antes si el precio cae más de un 3 % por debajo del nivel que rompió.</li></ul></details>
<h2>Qué debes saber</h2><p>Si falta un dato, ese factor no entra en el total: por eso unas empresas salen sobre 17 y otras sobre 14. En bancos y aseguradoras no se miran la deuda ni la caja libre.</p>
<p>Los umbrales son una elección razonable, no una fórmula probada: no se ha comprobado que ganen al mercado. Una acción «Óptima» puede bajar.</p>\n<p><b>No es una recomendación.</b> «Óptima» solo quiere decir que hoy cumple casi todos los factores de esta página. La web no conoce tu situación y no te dice que compres, vendas o mantengas nada. Su autor, Javier Rodríguez Pérez, puede tener acciones de las empresas que aparecen.</p>
<p>Cuidado con las cíclicas, como memorias, mineras o petroleras: suelen parecer más baratas justo cuando sus beneficios están en el pico.</p>
<p>Los datos se actualizan de lunes a viernes tras el cierre de Nueva York. No son cotizaciones en directo.</p>
<h2>Privacidad y cookies</h2><p><b>Responsable:</b> Javier Rodríguez Pérez. Contacto: <a href="mailto:cuevasradar@gmail.com">cuevasradar@gmail.com</a>.</p><ul><li><b>Necesarias.</b> Tu sesión, tu cartera, tus favoritas y tus preferencias se guardan en tu dispositivo para que la web funcione. No necesitan permiso.</li><li><b>Estadística, solo si aceptas.</b> Un código al azar que caduca a los trece meses y sirve para saber cuánta gente vuelve. No lleva tu nombre ni tu IP, no se cruza con tu cuenta ni se comparte con anunciantes. Si no aceptas, solo se suma una visita, sin guardar nada en tu dispositivo.</li><li><b>Tu cuenta.</b> Si te registras, tu correo, tu cartera y tus favoritas se guardan en Firebase, de Google, para enseñártelos y mandarte los avisos que pidas. Se usan porque tú lo pides al registrarte y se guardan mientras tengas la cuenta. Puedes borrarlo todo desde «Mi cuenta».</li><li><b>Tus derechos.</b> Escribe a ese correo para ver, corregir, borrar o llevarte tus datos, o para oponerte a su uso. Si crees que no se han respetado, puedes reclamar ante la <a href="https://www.aepd.es" target="_blank" rel="noopener">Agencia Española de Protección de Datos</a>.</li></ul><p id="ecook" role="status"></p><p class="acc" style="margin-top:.8rem"><button class="btn" data-c="no">Rechazar estadística</button><button class="btn" data-c="si">Aceptar estadística</button></p></div>`;
  const pon = () => { const c = lee('cookies', ''); $('#ecook').textContent = c === 'si' ? 'Ahora mismo: aceptada.' : c === 'no' ? 'Ahora mismo: rechazada.' : 'Ahora mismo: sin elegir.'; };
  V.querySelectorAll('.acc [data-c]').forEach(b => b.onclick = () => { eligeCookies(b.dataset.c); pon(); }); pon();
}

function ruta(ev) {
  const h = actual(), [r, q] = h.slice(2).split('?'), k = r ? '' : sectorDe(q), tk = r.startsWith('t/') && decodeURIComponent(r.slice(2)).toUpperCase();
  history.replaceState(history.state, '', tk && porT.has(tk) ? enlace(tk) : RAIZ + (h === '#/' ? '' : h));
  if (ev && !r && $('#rad')) { // de la portada a un sector o al revés: solo cambia el radar, sin perder el sitio
    pintaRadar(k); pintaRotacion(k);
    const a = $('#rad'), t = a.getBoundingClientRect().top;
    if (t < 110 || t > innerHeight * .5) scrollTo({ top: scrollY + t - 120, behavior: matchMedia('(prefers-reduced-motion:reduce)').matches ? 'auto' : 'smooth' });
    a.querySelector('a')?.focus({ preventScroll: true });
    return;
  }
  G?.destruye(); G = null;
  document.title = 'CuevasRadar: radar de acciones por factores';
  document.querySelectorAll('nav a').forEach(a => a.hash === '#/' + r || (!r && a.hash === '#/') ? a.setAttribute('aria-current', 'page') : a.removeAttribute('aria-current'));
  if (r.startsWith('t/')) ficha(decodeURIComponent(r.slice(2)));
  else ({ lista: () => todas(new URLSearchParams(q)), cuenta: () => cuenta(new URLSearchParams(q)), favoritas: () => cuenta(new URLSearchParams()), admin, metodo }[r] || (() => inicio(k)))();
  if (ev) { scrollTo(0, 0); V.focus({ preventScroll: true }); }
}

// Buscador
const Q = $('#q'), S = $('#sug'); let sel = -1, res = [];
const cierra = () => { S.hidden = true; Q.setAttribute('aria-expanded', 'false'); Q.removeAttribute('aria-activedescendant'); };
const ve = t => { Q.value = ''; Q.blur(); cierra(); location.hash = url(t); };
function encuentra(txt) {
  const q = llano(txt.trim());
  const p = x => { const t = llano(x.t), n = llano(x.nom + ' ' + (ALIAS[x.t] || '')); return t === q ? 0 : t.startsWith(q) ? 1 : n.startsWith(q) ? 2 : n.includes(' ' + q) ? 3 : n.includes(q) && q.length > 2 ? 4 : 9; };
  return D.map(x => [p(x), x]).filter(a => a[0] < 9).sort((a, b) => a[0] - b[0]).slice(0, 8).map(a => a[1]);
}
function busca() {
  const q = llano(Q.value.trim()); sel = -1;
  if (!q) return cierra();
  res = encuentra(Q.value);
  S.innerHTML = res.length ? res.map((x, i) => `<li role="option" id="s${i}" data-i="${i}" aria-selected="false"><span class="tk"><span role="img" aria-label="${esc(bolsaDe(x.t)[1])}">${bolsaDe(x.t)[0]}</span> ${esc(x.t)}</span><span class="nm">${esc(x.nom)}</span>${st(x.e)}</li>`).join('') : '<li>No está en el radar</li>';
  S.hidden = false; Q.setAttribute('aria-expanded', 'true');
}
Q.oninput = busca; Q.onfocus = busca;
Q.onkeydown = e => {
  if (e.key === 'Escape') return cierra();
  if (!/^Arrow(Up|Down)$/.test(e.key) || !res.length || S.hidden) return;
  e.preventDefault(); sel = (sel + (e.key === 'ArrowDown' ? 1 : -1) + res.length) % res.length;
  [...S.children].forEach((li, i) => li.setAttribute('aria-selected', i === sel)); Q.setAttribute('aria-activedescendant', 's' + sel);
};
S.onpointerdown = e => e.preventDefault();
S.onclick = e => { const li = e.target.closest('[data-i]'); if (li) ve(res[li.dataset.i].t); };
Q.onblur = cierra;
$('.busca').onsubmit = e => { e.preventDefault(); busca(); const x = res[Math.max(sel, 0)]; if (Q.value.trim() && x) ve(x.t); };

fetch(RAIZ + 'datos/empresas.json', { cache: 'no-cache' }).then(r => { if (!r.ok) throw r.status; return r.json(); }).then(j => {
  D = j.empresas; IND = j.indices || []; SECT = j.sectores || {}; EUR = j.eur || {}; porT = new Map(D.map(x => [x.t, x]));
  $('#fecha').textContent = 'Datos actualizados el ' + new Date(j.fecha).toLocaleString('es-ES', { dateStyle: 'long', timeStyle: 'short' }) + '.';
  let vista;
  const cambia = e => { if (location.href !== vista) { ruta(e); vista = location.href; } };
  // Un enlace a la página en la que ya estás no cambia la dirección: al menos sube al principio.
  addEventListener('click', e => { const l = e.target.closest?.('a[href^="#/"]'); if (l && l.href === location.href && !e.defaultPrevented && !e.ctrlKey && !e.metaKey && !e.shiftKey) { e.preventDefault(); scrollTo(0, 0); V.focus({ preventScroll: true }); } });
  addEventListener('hashchange', cambia); addEventListener('popstate', cambia); ruta(); vista = location.href; Cuenta.arranca();
}).catch(e => { console.error(e); V.innerHTML = '<h1>No se han podido cargar los datos</h1><p class="lead">Recarga la página en un momento.</p>'; });
