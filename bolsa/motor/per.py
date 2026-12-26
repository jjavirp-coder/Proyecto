"""PER histórico: beneficio por acción de los últimos 12 meses (TTM) tal como se conocía en cada fecha.

EE. UU.: cuentas oficiales de la SEC (públicas y sin clave). Resto: cuentas anuales de Yahoo,
pasadas a la moneda de cotización y a la proporción del ADR.
"""
import json, threading, time, urllib.request
from datetime import date, timedelta

AGENTE = "CuevasRadar jjavirp-coder@users.noreply.github.com"
_turno, _ultimo = threading.Lock(), [0.0]


def sec(url):
    with _turno:  # la SEC admite 10 peticiones por segundo; vamos a 6
        time.sleep(max(0, _ultimo[0] + 0.17 - time.time()))
        _ultimo[0] = time.time()
    with urllib.request.urlopen(urllib.request.Request(url, headers={"User-Agent": AGENTE}), timeout=30) as r:
        return json.load(r)


def codigos():
    return {v["ticker"]: v["cik_str"] for v in sec("https://www.sec.gov/files/company_tickers.json").values()}


def ttm(hechos, splits):
    """hechos: apuntes XBRL de BPA; splits: [(fecha, proporción)]. Devuelve [(publicado, bpa_ttm)]."""
    per = {}
    for h in hechos:
        if not h.get("start") or h.get("val") is None:
            continue
        i, f, p = (date.fromisoformat(h[k]) for k in ("start", "end", "filed"))
        if (i, f) not in per or p < per[i, f][0]:  # la primera versión: lo que se sabía entonces
            per[i, f] = (p, float(h["val"]))
    for k, (p, v) in per.items():
        for dia, prop in splits:
            if dia > p:
                v /= prop
        per[k] = (p, v)
    dur = lambda k: (k[1] - k[0]).days
    anual = {k: v for k, v in per.items() if 345 <= dur(k) <= 385}
    sale = {f: v for (_, f), v in anual.items()}
    cerca = lambda a, b, d=12: abs((a - b).days) <= d
    for (i, f), (p, v) in per.items():
        if not 75 <= dur((i, f)) <= 290:
            continue
        previo = next((x for (_, b), (_, x) in anual.items() if cerca(b, i - timedelta(1), 6)), None)
        antes = next((x for (a, b), (_, x) in per.items()
                      if cerca(a, i - timedelta(365)) and cerca(b, f - timedelta(365)) and b < i), None)
        if previo is not None and antes is not None and f not in sale:
            sale[f] = (p, previo + v - antes)
    res = []
    for f in sorted(sale):
        p, v = sale[f]
        if (p - f).days > 200:  # publicado muy tarde: comparativa de otro informe
            p = f + timedelta(75)
        if res and p <= res[-1][0]:
            continue
        res.append((p, round(v, 4)))
    return res


def bpa_sec(cik, splits):
    for concepto in ("EarningsPerShareDiluted", "EarningsPerShareBasicAndDiluted", "EarningsPerShareBasic"):
        try:
            d = sec(f"https://data.sec.gov/api/xbrl/companyconcept/CIK{cik:010d}/us-gaap/{concepto}.json")
        except Exception:
            continue
        h = d.get("units", {}).get("USD/shares")
        if h:
            r = ttm(h, splits)
            if len(r) >= 6 and (date.today() - r[-1][0]).days < 250:
                return r
    return []


PROPORCIONES = [1, 2, 3, 4, 5, 6, 8, 10, 20, 25, .5, 1 / 3, .25, .2, .1]


def bpa_yahoo(info, cuentas, cambio):
    """cambio(de, a, fecha) -> tipo de cambio o None."""
    if cuentas is None or cuentas.empty or "Diluted EPS" not in cuentas.index or "Net Income" not in cuentas.index:
        return []
    mon, fin = info.get("currency"), info.get("financialCurrency")
    try:
        acc = info["marketCap"] / (info["currentPrice"] / (100 if mon == "GBp" else 1))
    except (KeyError, TypeError, ZeroDivisionError):
        return []
    filas = [(c.date(), float(cuentas.at["Diluted EPS", c]), float(cuentas.at["Net Income", c])) for c in sorted(cuentas.columns)]
    filas = [x for x in filas if x[1] == x[1] and x[2] == x[2] and x[1] and x[2]]
    if not filas or not mon or not fin:
        return []
    bruta = filas[-1][2] / acc / filas[-1][1]
    if bruta <= 0:
        return []
    prop = min(PROPORCIONES, key=lambda r: abs(bruta / r - 1))
    if abs(bruta / prop - 1) > .3:
        return []
    res = []
    for f, e, b in filas:
        e *= prop
        x = cambio(fin, mon, f)
        if x and .5 <= e / (b / acc) <= 2:  # fuera de ahí suele ser un split sin ajustar
            res.append((f + timedelta(75), round(e * x, 4)))
    return res


def serie_per(bpa, fechas, cierres):
    """PER de cada día con dato; solo beneficios positivos y PER por debajo de 150."""
    sale, j = [], -1
    for f, c in zip(fechas, cierres):
        while j + 1 < len(bpa) and bpa[j + 1][0] <= f:
            j += 1
        if j >= 0 and bpa[j][1] > 0 and (f - bpa[j][0]).days < 420:
            p = c / bpa[j][1]
            if p < 150:
                sale.append((f, p))
    return sale
