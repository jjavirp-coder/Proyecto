"""Rotación entre sectores: cuánto mejor o peor va cada sector que el resto, ahora y en el tramo anterior.

De cada sector se toma la empresa mediana, para que una sola grande no lo mueva todo, y se le resta la mediana de todas.
Mide precios, no dinero que entra o sale.
"""
import statistics

TRAMOS = {"1": 21, "3": 63}  # meses: sesiones de bolsa
MINIMO = 10  # empresas por sector


def cambios(cierres, n):
    """(tramo anterior, tramo actual), cada uno de n sesiones"""
    if len(cierres) <= 2 * n:
        return None
    a, b, c = cierres[-1 - 2 * n], cierres[-1 - n], cierres[-1]
    return b / a - 1, c / b - 1


def de(empresas, series):
    """{meses: {sector: [anterior, actual]}}, en diferencia con la empresa mediana de la web"""
    sale = {}
    for meses, n in TRAMOS.items():
        grupos, todas = {}, []
        for e in empresas:
            x = None if e.get("viejo") or e.get("dud") or e["t"] not in series else cambios(series[e["t"]], n)
            if x:
                todas.append(x)
                if e.get("sec"):
                    grupos.setdefault(e["sec"], []).append(x)
        if not todas:
            continue
        base = [statistics.median(x[i] for x in todas) for i in (0, 1)]
        sale[meses] = {k: [round(statistics.median(x[i] for x in g) - base[i], 4) for i in (0, 1)] for k, g in sorted(grupos.items()) if len(g) >= MINIMO}
    return sale
