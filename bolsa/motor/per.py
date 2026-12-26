"""PER histórico: beneficio por acción de los últimos 12 meses (TTM) tal como se conocía en cada fecha.

1. Resultados trimestrales publicados, con su fecha real: BPA ajustado, muchos años.
2. Si no hay, cuentas anuales, pasadas a la moneda de cotización y a la proporción del ADR.
"""
from datetime import timedelta


def por_anos(pers):
    """[[año, mínimo, media, máximo]] con los días en que hay PER."""
    a = {}
    for f, p in pers:
        a.setdefault(f.year, []).append(p)
    return [[y, round(min(v), 1), round(sum(v) / len(v), 1), round(max(v), 1)] for y, v in sorted(a.items())]


def bpa_trimestral(filas):
    """filas: [(fecha de publicación, bpa)] en cualquier orden. Suma 4 trimestres (o 2 semestres)."""
    f = sorted({d: v for d, v in filas if v is not None and v == v}.items())
    res = []
    # Solo se suman semestres si la empresa publica así; si no, un hueco daría medio beneficio.
    ult = f[-13:]
    saltos = sorted((b[0] - a[0]).days for a, b in zip(ult, ult[1:]))
    semestral = bool(saltos) and saltos[len(saltos) // 2] > 150
    for i in range(len(f)):
        for n, lo, hi in ((2, 150, 215),) if semestral else ((4, 240, 310),):
            t = f[max(0, i - n + 1): i + 1]
            if len(t) < n or not lo <= (t[-1][0] - t[0][0]).days <= hi:
                continue
            res.append((f[i][0], round(sum(v for _, v in t), 4)))
            break
    return res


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


def serie_per(bpa, fechas, cierres, tope=150):
    """PER de cada día con dato; solo beneficios positivos y PER por debajo del tope."""
    sale, j = [], -1
    for f, c in zip(fechas, cierres):
        while j + 1 < len(bpa) and bpa[j + 1][0] <= f:
            j += 1
        if j >= 0 and bpa[j][1] > 0 and (f - bpa[j][0]).days < 420:
            p = c / bpa[j][1]
            if p < tope:
                sale.append((f, p))
    return sale
