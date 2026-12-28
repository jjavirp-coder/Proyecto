"""Señales de precio, con velas semanales: fuerza, volumen, doble suelo y taza con asa.

Son informativas: no cuentan para «Óptima». Probadas en diciembre de 2026 con los precios desde 2006,
ninguna mejoró a la media de las empresas en los tres meses siguientes.
"""
K = 3        # semanas a cada lado para dar por bueno un suelo
VIGE = 8     # semanas que se enseña un patrón desde que rompe


def velas(txt):
    r = []
    for l in txt.split("\n"):
        if l:
            f, _, h, n, c, v = l.split(",")
            r.append((f"{f[:4]}-{f[4:6]}-{f[6:8]}", float(h), float(n), float(c), float(v)))
    return r


def media(v, i, n):
    return sum(v[i - n + 1:i + 1]) / n


def doble_suelo(h, l, c, desde):
    """Dos suelos parecidos (±4 %) tras una caída del 15 %, y un cierre por encima del pico de en medio."""
    n = len(c)
    suelos = [i for i in range(max(K, desde - 60), n - K) if l[i] == min(l[i - K:i + K + 1])]
    for j in range(len(suelos) - 1, 0, -1):
        b = suelos[j]
        for a in reversed(suelos[max(0, j - 6):j]):
            if not 4 <= b - a <= 26 or abs(l[b] / l[a] - 1) > .04 or min(l[a:b + 1]) < min(l[a], l[b]) * .97:
                continue
            pico = max(range(a, b + 1), key=lambda i: h[i])
            p = h[pico]
            if not a < pico < b or p < max(l[a], l[b]) * 1.08 or max(h[max(0, a - 26):a + 1]) < l[a] * 1.15:
                continue
            for t in range(b + 1, min(n, b + 13)):
                if l[t] < l[b] * .98:
                    break
                if c[t] > p:
                    if t >= desde and t >= b + K:
                        ini = next((i for i in range(a - 1, max(-1, a - 27), -1) if h[i] >= p), None)
                        return {"k": "ds", "n": p, "r": t, "x": ([(ini, "n", p)] if ini is not None else []) + [(a, "l"), (pico, "h"), (b, "l"), (t, "c")]}
                    break
    return None


def taza(h, l, c, desde):
    """Caída redondeada del 12 al 40 %, vuelta al mismo nivel, un descanso corto (el asa) y cierre por encima."""
    n = len(c)
    altos = [i for i in range(max(K, desde - 70), n - 1) if h[i] == max(h[i - K:i + 2])]
    for r in reversed(altos):
        for a in reversed([x for x in altos if 7 <= r - x <= 52]):
            if abs(h[r] / h[a] - 1) > .05 or max(h[a + 1:r]) > max(h[a], h[r]) * 1.01:
                continue
            q = min(range(a, r + 1), key=lambda i: l[i])
            if not .12 <= 1 - l[q] / h[a] <= .4 or not .2 <= (q - a) / (r - a) <= .8:
                continue
            for t in range(r + 2, min(n, r + 8)):
                f = min(l[r + 1:t + 1])
                if f < (l[q] + h[r]) / 2 or 1 - f / h[r] > .15:
                    break
                if c[t] > h[r]:
                    asa = min(range(r + 1, t), key=lambda i: l[i])
                    if t >= desde and 1 - l[asa] / h[r] >= .03:
                        return {"k": "ta", "n": h[r], "r": t, "x": [(a, "h"), (q, "l"), (r, "h"), (asa, "l"), (t, "c")]}
                    break
    return None


def de(semanas, dias):
    """{'f': 1 si tiene fuerza, 'v': 1 si ha subido con mucho volumen, 'p': patrón con sus puntos}, solo lo que haya."""
    S, D = velas(semanas), velas(dias)
    n = len(S)
    if n < 60:
        return {}
    f, h, l, c, v = map(list, zip(*S))
    sal = {}
    if c[-1] > media(c, n - 1, 10) > media(c, n - 5, 10) and c[-1] > media(c, n - 1, 40):
        sal["f"] = 1
    if any(c[i] > c[i - 1] and v[i] > 1.5 * media(v, i - 1, 10) > 0 for i in range(n - 4, n)):
        sal["v"] = 1
    hay = [p for p in (doble_suelo(h, l, c, n - VIGE), taza(h, l, c, n - VIGE)) if p and c[-1] >= p["n"] * .97]
    if hay:
        p = max(hay, key=lambda x: x["r"])

        def punto(i, que, precio=None):
            # El día exacto dentro de la semana, si hay velas diarias.
            hasta = f[i + 1] if i + 1 < n else "9999"
            ds = [d for d in D if f[i] <= d[0] < hasta]
            if que == "l":
                return [min(ds, key=lambda d: d[2])[0] if ds else f[i], l[i]]
            if que == "c":
                return [ds[-1][0] if ds else f[i], c[i]]
            return [max(ds, key=lambda d: d[1])[0] if ds else f[i], precio or h[i]]
        x = [punto(*q) for q in p["x"]]
        sal["p"] = {"k": p["k"], "n": p["n"], "r": x[-1][0], "x": x}
    return sal
