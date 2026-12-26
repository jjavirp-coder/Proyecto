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
  optimo: ['Momento óptimo', 'Buen negocio y el precio acompaña, según los criterios de la web.'],
  vigilar: ['A vigilar', 'Buen negocio, pero el precio solo cumple a medias.'],
  esperar: ['Mejor esperar', 'Buen negocio, pero ahora parece caro, muy subido o en plena caída.'],
  no: ['No llega en calidad', 'Sus cuentas no alcanzan el mínimo, así que no se recomienda aunque parezca barata.'],
  sin: ['Faltan datos', 'No hay suficientes datos fiables para ponerle nota.'],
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
  perh: ['PER frente a su propia mediana', 'Por debajo de 1× cotiza más barata de lo habitual en ella', v => nf(v, 2) + '×'],
  peg: ['PEG: PER entre crecimiento del beneficio', '2 o menos', v => nf(v, 2)],
  pot: ['Potencial según analistas', '10 % o más, con 5 analistas como mínimo', v => pct(v, 1)],
  caida: ['Caída desde su máximo anual', 'Entre el 8 % y el 35 %: rebajada, no hundida', v => pct(v)],
  m200: ['Distancia a la media de 200 días', 'Entre −15 % y +8 %', v => pct(v, 1)],
  rsi: ['RSI de 14 días', '60 o menos: no está recalentada', v => nf(v)],
  mes: ['Último mes', 'Ha dejado de caer', v => pct(v, 1)],
};
// Nombres por los que la gente busca y que Yahoo no usa.
const ALIAS = { 'ITX.MC': 'inditex zara', 'FTK.DE': 'degiro flatex', GOOGL: 'google youtube', GOOG: 'google', META: 'facebook instagram whatsapp', 'MC.PA': 'lvmh louis vuitton', 'IAG.MC': 'iberia vueling', 'CIE.MC': 'cie automotive', 'MTS.MC': 'arcelor', 'RMS.PA': 'hermes', 'VOW3.DE': 'vw', 'BRK-B': 'buffett', 'NOVO-B.CO': 'ozempic', 'ABI.BR': 'budweiser', 'NTGY.MC': 'gas natural', 'RED.MC': 'red electrica ree' };
let D = [], HIST = null, porT = new Map();

let memoria = [];
const favs = () => { try { return JSON.parse(localStorage.getItem('bolsa-fav')) || []; } catch { return memoria; } };
const guardaFavs = f => { memoria = f; try { localStorage.setItem('bolsa-fav', JSON.stringify(f)); } catch {} };

const st = e => `<span class="st ${e}">${ESTADO[e][0]}</span>`;
const url = t => '#/t/' + encodeURIComponent(t);
const notas = x => `Calidad ${x.c ?? '–'} · Momento ${x.m ?? '–'}`;
// Los dos motivos de precio con mejor nota.
const motivos = x => [...x.sm].filter(s => s.ok).sort((a, b) => b.n - a.n).slice(0, 2).map(s => `${SENAL[s.k][0]}: ${SENAL[s.k][2](s.v)}`).join(' · ');
const fila = (x, m) => `<li><a class="fila" href="${url(x.t)}"><span class="tk">${esc(x.t)}</span><span class="der">${esc(dinero(x.p, x.mon))}</span>
<span class="nm">${esc(x.nom)}</span><span class="der">${st(x.e)}</span><span class="pq">${notas(x)}${m ? '<br>' + esc(motivos(x)) : ''}</span></a></li>`;
const lista = (xs, m) => `<ul class="lista">${xs.map(x => fila(x, m)).join('')}</ul>`;
const orden = (a, b) => (b.c + b.m) - (a.c + a.m);
// GOOG y GOOGL son la misma empresa: solo se recomienda una.
const unicas = xs => { const v = new Set(); return xs.filter(x => { const k = llano(x.nom); return !v.has(k) && v.add(k); }); };

function mapa() {
  const W = 720, H = 480, L = 44, B = 40, x = v => L + v / 100 * (W - L - 14), y = v => 14 + (1 - v / 100) * (H - B - 14);
  const xs = D.filter(d => d.c != null && d.m != null).sort((a, b) => (a.e === 'optimo') - (b.e === 'optimo'));
  return `<svg class="mapa" viewBox="0 0 ${W} ${H}" role="group" aria-label="Mapa de calidad y momento de ${xs.length} empresas">
<rect x="${x(75)}" y="${y(100)}" width="${x(100) - x(75)}" height="${y(75) - y(100)}" fill="var(--zona)"/>
<path d="M${x(75)} ${y(0)}V${y(100)}M${x(0)} ${y(75)}H${x(100)}" stroke="var(--linea)" fill="none"/>
${xs.map(d => `<a href="${url(d.t)}" ${d.e === 'optimo' ? '' : 'tabindex="-1"'} aria-label="${esc(d.nom)}, ${notas(d)}"><circle class="${d.e}" cx="${x(d.c).toFixed(1)}" cy="${y(d.m).toFixed(1)}" r="${d.e === 'optimo' ? 8 : 5}" fill="currentColor" fill-opacity="${d.e === 'no' ? .3 : .75}"/><title>${esc(d.t)} · ${notas(d)}</title></a>`).join('')}
<text x="${x(100)}" y="${H - 12}" text-anchor="end" style="font-size:18px">Mejor negocio →</text>
<text transform="translate(26 ${y(100)}) rotate(-90)" text-anchor="end" style="font-size:18px">Mejor precio →</text></svg>
<div class="leyenda">${['optimo', 'vigilar', 'esperar', 'no'].map(e => `<span class="${e}"><i></i>${ESTADO[e][0]}</span>`).join('')}</div>`;
}

function inicio() {
  const op = unicas(D.filter(x => x.e === 'optimo').sort(orden));
  const vi = unicas(D.filter(x => x.e === 'vigilar').sort(orden)).slice(0, 5);
  V.innerHTML = `<h1>Buenas empresas en buen momento</h1>
<p class="lead">${op.length ? `Hoy ${op.length === 1 ? 'pasa el filtro 1 empresa' : `pasan el filtro ${op.length} empresas`} de ${D.length}` : `Hoy ninguna de las ${D.length} empresas pasa el filtro`}. Primero se mira el negocio y después el precio.</p>
${op.length ? lista(op.slice(0, 10), 1) : '<p class="nota">Cuando ninguna cumple, lo sensato es no forzar la lista.</p>'}
${op.length > 10 ? `<p style="margin-top:1rem"><a href="#/lista?e=optimo">Ver las ${op.length}</a></p>` : ''}
<h2>El mapa de hoy</h2>${mapa()}
${vi.length ? `<h2>Cerca de entrar</h2>${lista(vi)}` : ''}`;
}

function senales(tit, nota, ss) {
  return `<section><h2>${tit}</h2><p><span class="nota-g">${nota ?? '–'}</span> de 100</p><ul class="sen">${ss.map(s => {
    const [n, crit, f] = SENAL[s.k];
    const i = s.ok == null ? ['–', 'no', 'Sin dato'] : s.ok ? ['✓', 'optimo', 'Cumple'] : ['✕', 'esperar', 'No cumple'];
    return `<li><span class="${i[1]}" role="img" aria-label="${i[2]}">${i[0]}</span><span>${n}</span><b>${s.v == null ? 'Sin dato' : f(s.v)}</b><small>${crit}</small></li>`;
  }).join('')}</ul></section>`;
}

function grafico(h, mon) {
  const [ini, c] = h, W = 720, H = 260, mn = Math.min(...c), mx = Math.max(...c), r = mx - mn || 1;
  const x = i => 6 + i / (c.length - 1) * (W - 12), y = v => 34 + (1 - (v - mn) / r) * (H - 74);
  const pts = c.map((v, i) => x(i).toFixed(1) + ' ' + y(v).toFixed(1)).join('L');
  return `<svg class="mapa" viewBox="0 0 ${W} ${H}" role="img" aria-label="Precio semanal: mínimo ${esc(dinero(mn, mon))}, máximo ${esc(dinero(mx, mon))}">
<path d="M${pts}" fill="none" stroke="var(--optimo)" stroke-width="3" stroke-linejoin="round"/><circle cx="${x(c.length - 1)}" cy="${y(c.at(-1))}" r="5" fill="var(--optimo)"/>
<text x="10" y="22" style="font-size:18px">Máx. ${esc(dinero(mx, mon))} · Mín. ${esc(dinero(mn, mon))}</text>
<text x="10" y="${H - 10}" style="font-size:18px">${new Date(ini).toLocaleDateString('es-ES', { month: 'short', year: 'numeric' })}</text><text x="${W - 10}" y="${H - 10}" text-anchor="end" style="font-size:18px">Último cierre</text></svg>`;
}

function ficha(t) {
  const x = porT.get(t.toUpperCase());
  if (!x) { V.innerHTML = `<h1>${esc(t)} no está en la lista</h1><p class="lead">La web analiza ${D.length} empresas grandes de EE. UU. y Europa. Prueba con el nombre o con el sufijo del mercado, como ITX.MC.</p>`; return; }
  document.title = `${x.t} · CuevasRadar`;
  const fav = favs().includes(x.t);
  const pares = unicas(D.filter(d => d.sec && d.sec === x.sec && d.nom !== x.nom && d.c != null && d.m != null).sort(orden)).slice(0, 4);
  V.innerHTML = `<div class="ficha-c"><div><h1>${esc(x.nom)}</h1><p class="nota">${esc([x.t, SECTOR[x.sec] || x.sec].filter(Boolean).join(' · '))}</p></div>
<button class="btn" id="fav" aria-pressed="${fav}">${fav ? '★ En favoritas' : '☆ Añadir a favoritas'}</button></div>
<p class="precio">${esc(dinero(x.p, x.mon))} <span style="font-size:1rem">${pct(x.d1, 1)} en el día · ${pct(x.a1, 1)} en un año</span></p>
<p class="nota">Cierre del ${new Date(x.f).toLocaleDateString('es-ES')}</p>
<div class="vered ${x.e}"><strong>${ESTADO[x.e][0]}</strong><p>${ESTADO[x.e][1]}</p></div>
<div id="graf"></div>
<div class="dos">${senales('Calidad del negocio', x.c, x.sc)}${senales('Momento del precio', x.m, x.sm)}</div>
<h2>Datos clave</h2><dl>${[['Capitalización', grande(x.cap, x.mon)], ['PER', veces(x.per)], ['PER previsto', veces(x.perf)], ['PER mediano propio', veces(x.perh)], ['Precio objetivo', dinero(x.obj, x.mon)], ['Analistas', x.an || '–'], ['Máximo anual', dinero(x.max, x.mon)], ['Mínimo anual', dinero(x.min, x.mon)]].map(([a, b]) => `<div><dt>${a}</dt><dd>${esc(b)}</dd></div>`).join('')}</dl>
${pares.length ? `<h2>Las mejores de su sector</h2>${lista(pares)}` : ''}`;
  $('#fav').onclick = e => {
    const f = favs(), on = !f.includes(x.t);
    guardaFavs(on ? [...f, x.t] : f.filter(k => k !== x.t));
    e.target.setAttribute('aria-pressed', on); e.target.textContent = on ? '★ En favoritas' : '☆ Añadir a favoritas';
  };
  (HIST ||= fetch('datos/historico.json').then(r => r.json())).then(h => { const g = $('#graf'); if (g && h[x.t] && location.hash === url(x.t)) g.innerHTML = grafico(h[x.t], x.mon); }).catch(() => { HIST = null; });
}

function todas(par) {
  const secs = [...new Set(D.map(x => x.sec).filter(Boolean))].sort((a, b) => (SECTOR[a] || a).localeCompare(SECTOR[b] || b));
  V.innerHTML = `<h1>Todas las empresas</h1><div class="filtros">
<label>Estado<select id="fe"><option value="">Todos</option>${Object.keys(ESTADO).map(e => `<option value="${e}">${ESTADO[e][0]}</option>`).join('')}</select></label>
<label>Sector<select id="fs"><option value="">Todos</option>${secs.map(s => `<option value="${esc(s)}">${esc(SECTOR[s] || s)}</option>`).join('')}</select></label>
<label>Ordenar por<select id="fo"><option value="t">Nota conjunta</option><option value="c">Calidad</option><option value="m">Momento</option><option value="a1">Subida en un año</option></select></label></div>
<p class="nota" id="n" aria-live="polite"></p><div id="r"></div>`;
  $('#fe').value = par.get('e') || '';
  let tope = 50;
  const pinta = () => {
    const e = $('#fe').value, s = $('#fs').value, o = $('#fo').value, val = x => o === 't' ? (x.c == null || x.m == null ? -1 : x.c + x.m) : x[o] ?? -9;
    const xs = D.filter(x => (!e || x.e === e) && (!s || x.sec === s)).sort((a, b) => val(b) - val(a));
    $('#n').textContent = xs.length === 1 ? '1 empresa' : `${xs.length} empresas`;
    $('#r').innerHTML = (xs.length ? lista(xs.slice(0, tope)) : '<p>Ninguna cumple esos filtros.</p>') + (xs.length > tope ? '<p style="margin-top:1rem"><button class="btn" id="mas">Ver más</button></p>' : '');
    if ($('#mas')) $('#mas').onclick = () => { tope += 50; pinta(); };
  };
  V.querySelectorAll('select').forEach(s => s.onchange = () => { tope = 50; pinta(); });
  pinta();
}

function favoritas() {
  const xs = favs().map(t => porT.get(t)).filter(Boolean);
  V.innerHTML = `<h1>Tus favoritas</h1><p class="lead">Se guardan solo en este navegador.</p>${xs.length ? lista(xs, 1) : '<p>Aún no hay ninguna. Busca una empresa y pulsa «Añadir a favoritas».</p>'}`;
}

function metodo() {
  const l = ks => `<ul>${ks.map(k => `<li><b>${SENAL[k][0]}.</b> ${SENAL[k][1]}.</li>`).join('')}</ul>`, K = Object.keys(SENAL);
  V.innerHTML = `<div class="txt"><h1>Cómo se decide</h1><p class="lead">Cada empresa lleva dos notas de 0 a 100. Es «Momento óptimo» solo si llega a 75 en las dos, cumple alguna señal de valoración (PER propio o PEG) y no ha caído más de un 5 % en el último mes.</p>
<h2>Calidad del negocio</h2>${l(K.slice(0, 8))}<h2>Momento del precio</h2>${l(K.slice(8))}
<h2>Qué debes saber</h2><p>Cada señal suma de forma gradual y todas pesan lo mismo. Si falta un dato o es absurdo, no cuenta ni a favor ni en contra; con menos de cinco señales no hay nota. En bancos y aseguradoras no se miran la deuda ni la caja libre.</p>
<p>Los umbrales son una elección razonable, no una fórmula probada: no se ha comprobado con datos pasados que estas señales ganen al mercado. Una acción en «Momento óptimo» puede bajar.</p>
<p>Cuidado con las cíclicas, como memorias, mineras o petroleras: suelen parecer más baratas justo cuando sus beneficios están en el pico.</p>
<p>Los datos se actualizan de lunes a viernes tras el cierre de Nueva York. No son cotizaciones en directo.</p></div>`;
}

function ruta(ev) {
  const [r, q] = location.hash.slice(2).split('?');
  document.title = 'CuevasRadar: calidad y momento de cada acción';
  if (r.startsWith('t/')) ficha(decodeURIComponent(r.slice(2)));
  else ({ lista: () => todas(new URLSearchParams(q)), favoritas, metodo }[r] || inicio)();
  if (ev) { scrollTo(0, 0); V.focus({ preventScroll: true }); }
}

// Buscador
const Q = $('#q'), S = $('#sug'); let sel = -1, res = [];
const cierra = () => { S.hidden = true; Q.setAttribute('aria-expanded', 'false'); Q.removeAttribute('aria-activedescendant'); };
const ve = t => { Q.value = ''; Q.blur(); cierra(); location.hash = url(t); };
function busca() {
  const q = llano(Q.value.trim()); sel = -1;
  if (!q) return cierra();
  const p = x => { const t = llano(x.t), n = llano(x.nom + ' ' + (ALIAS[x.t] || '')); return t === q ? 0 : t.startsWith(q) ? 1 : n.startsWith(q) ? 2 : n.includes(' ' + q) ? 3 : n.includes(q) && q.length > 2 ? 4 : 9; };
  res = D.map(x => [p(x), x]).filter(a => a[0] < 9).sort((a, b) => a[0] - b[0]).slice(0, 8).map(a => a[1]);
  S.innerHTML = res.length ? res.map((x, i) => `<li role="option" id="s${i}" data-i="${i}" aria-selected="false"><span class="tk">${esc(x.t)}</span><span class="nm">${esc(x.nom)}</span>${st(x.e)}</li>`).join('') : '<li>No está entre las empresas analizadas</li>';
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

fetch('datos/empresas.json', { cache: 'no-cache' }).then(r => { if (!r.ok) throw r.status; return r.json(); }).then(j => {
  D = j.empresas; porT = new Map(D.map(x => [x.t, x]));
  $('#fecha').textContent = 'Datos actualizados el ' + new Date(j.fecha).toLocaleString('es-ES', { dateStyle: 'long', timeStyle: 'short' }) + '.';
  addEventListener('hashchange', ruta); ruta();
}).catch(e => { console.error(e); V.innerHTML = '<h1>No se han podido cargar los datos</h1><p class="lead">Recarga la página en un momento.</p>'; });
