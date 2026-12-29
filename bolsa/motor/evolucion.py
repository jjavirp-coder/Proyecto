"""Evolución de los factores de negocio, para las barras pequeñas de cada ficha.

Un valor por ejercicio, hasta seis. Solo años seguidos: si falta uno, se enseña desde el hueco en adelante.
"""
from datetime import date

N = 6


def junta(c, concepto):
    """{cierre: valor} de Yahoo y, delante, los años más viejos de la SEC si en los comunes dicen lo mismo."""
    y, s = c.get("yahoo", {}).get(concepto, {}), c.get("sec", {}).get(concepto, {})
    if not y:
        return dict(s)
    comun = [(v, w) for f, v in y.items() for g, w in s.items() if abs((f - g).days) <= 45]
    if not comun or any(abs(v - w) > .05 * abs(v) for v, w in comun):
        return dict(y)
    primero = min(y)
    return {**{g: w for g, w in s.items() if (primero - g).days > 45}, **y}


def seguidos(serie, hoy):
    """Los últimos ejercicios sin huecos: [[aaaa-mm, valor]]. Vacío si son menos de tres o son viejos."""
    f = sorted(serie)
    if not f or (hoy - f[-1]).days > 600:
        return []
    r = [f[-1]]
    for x in reversed(f[:-1]):
        if len(r) == N or not 330 <= (r[-1] - x).days <= 400:
            break
        r.append(x)
    return [[f"{x:%Y-%m}", float(f"{serie[x]:.4g}")] for x in reversed(r)] if len(r) >= 3 else []


def cociente(a, b, lo=-5, hi=1):
    r = {}
    for f, v in a.items():
        g = min(b, key=lambda g: abs((f - g).days), default=None)
        if g and abs((f - g).days) <= 45 and b[g] > 0 and lo <= v / b[g] <= hi:
            r[f] = v / b[g]
    return r


def anual(bpa):
    """BPA de doce meses hoy, hace un año, hace dos… (bpa: [(fecha, valor)], ya ajustado por splits)."""
    if not bpa:
        return {}
    fin, r = bpa[-1][0], {}
    for i in range(N):
        f, v = min(bpa, key=lambda x: abs((fin - x[0]).days - 365.25 * i))
        if abs((fin - f).days - 365.25 * i) > 32:
            break
        r[f] = v
    return r


def bpa_cuentas(c):
    """BPA de las cuentas anuales de Yahoo, si va a la par del beneficio (si no, hay un split sin ajustar)."""
    y = c.get("yahoo", {})
    e, b = y.get("Diluted EPS", {}), y.get("Net Income", {})
    acc = [b[f] / v for f, v in e.items() if v and b.get(f)]
    return dict(e) if acc and min(acc) > 0 and max(acc) < 1.8 * min(acc) else {}


def de(c, bpa, hoy_vale, hoy=None):
    """{factor: [[aaaa-mm, valor], …]}, solo los que tienen historia. hoy_vale: {factor: valor publicado}."""
    hoy = hoy or date.today()
    sec = c.get("sec", {})
    ventas, neto = junta(c, "Total Revenue"), junta(c, "Net Income")
    caja, inv = sec.get("Operating Cash Flow", {}), sec.get("Capex", {})
    sale = {
        "ventas3": ventas,
        "bpa3": anual(bpa),
        "mop": cociente(sec.get("Operating Income", {}), sec.get("Total Revenue", {})),
        "mneto": cociente(neto, ventas),
        "roe": cociente(sec.get("Net Income", {}), sec.get("Equity", {}), hi=1.5),
        "fcf": cociente({f: v - inv[f] for f, v in caja.items() if f in inv}, sec.get("Total Revenue", {})),
    }
    sale = {k: s for k, v in sale.items() if (s := seguidos(v, hoy))}
    if "bpa3" not in sale and (s := seguidos(bpa_cuentas(c), hoy)):
        sale["bpa3"] = s
    # Sin valor de hoy no hay con qué comparar; y si el margen operativo no se parece, es que se mide de otra forma.
    for k in ("mop", "mneto", "roe", "fcf"):
        if k in sale and (hoy_vale.get(k) is None or k == "mop" and abs(sale[k][-1][1] - hoy_vale[k]) > .15):
            del sale[k]
    return sale
