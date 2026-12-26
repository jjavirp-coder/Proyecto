"""Descarga datos de Yahoo Finance, puntúa cada empresa y escribe bolsa/datos/*.json.

Dos notas de 0 a 100: CALIDAD (el negocio) y MOMENTO (el precio de hoy).
Un dato que falta o es absurdo no puntúa: nunca cuenta como cero.
"""
import json, math, sys, time
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timezone
from pathlib import Path

RAIZ = Path(__file__).resolve().parent
DATOS = RAIZ.parent / "datos"
CORTE_CALIDAD, CORTE_MOMENTO, CORTE_VIGILAR = 75, 75, 55


def num(v, lo=-math.inf, hi=math.inf):
    """Número finito dentro de un rango creíble, o None."""
    try:
        v = float(v)
    except (TypeError, ValueError):
        return None
    return v if math.isfinite(v) and lo <= v <= hi else None


def rampa(v, malo, bueno):
    return max(0.0, min(1.0, (v - malo) / (bueno - malo)))


def senal(clave, v, ok, nota):
    if v is None:
        return {"k": clave, "v": None, "ok": None, "n": None}
    return {"k": clave, "v": round(v, 4), "ok": bool(ok(v)), "n": round(nota(v), 3)}


def nota_total(senales, minimo):
    ns = [s["n"] for s in senales if s["n"] is not None]
    return round(100 * sum(ns) / len(ns)) if len(ns) >= minimo else None


def rsi(cierres, n=14):
    if len(cierres) < n * 5:
        return None
    d = [b - a for a, b in zip(cierres, cierres[1:])]
    sube = sum(max(x, 0) for x in d[:n]) / n
    baja = sum(max(-x, 0) for x in d[:n]) / n
    for x in d[n:]:
        sube = (sube * (n - 1) + max(x, 0)) / n
        baja = (baja * (n - 1) + max(-x, 0)) / n
    return 100.0 if baja == 0 else 100 - 100 / (1 + sube / baja)


def cagr(serie):
    """serie: [(año, valor)] de más antiguo a más reciente."""
    if len(serie) < 3 or serie[0][1] <= 0 or serie[-1][1] <= 0:
        return None
    anos = serie[-1][0] - serie[0][0]
    return (serie[-1][1] / serie[0][1]) ** (1 / anos) - 1 if anos > 1.9 else None


def historicos(info, cuentas, fechas, cierres):
    """Crecimiento anual de ventas y BPA, y PER mediano de sus propios años fiscales."""
    ventas, bpa, pers = [], [], []
    if cuentas is None or cuentas.empty:
        return None, None, None
    acciones = num(info.get("impliedSharesOutstanding"), 1) or num(info.get("sharesOutstanding"), 1)
    misma_moneda = info.get("currency") and info.get("currency") == info.get("financialCurrency")

    def fila(nombre, col):
        return num(cuentas.at[nombre, col]) if nombre in cuentas.index else None

    for col in sorted(cuentas.columns):
        v, e, b = fila("Total Revenue", col), fila("Diluted EPS", col), fila("Net Income", col)
        ano = col.year + col.month / 12
        if v and v > 0:
            ventas.append((ano, v))
        # Si el BPA no casa con beneficio/acciones actuales suele ser un split sin ajustar.
        if e is None or not b or not acciones:
            continue
        if not 0.6 <= e / (b / acciones) <= 1.7:
            continue
        bpa.append((ano, e))
        if misma_moneda and e > 0:
            fin = col.to_pydatetime().date()
            tramo = [c for f, c in zip(fechas, cierres) if 0 <= (fin - f).days < 365]
            if len(tramo) > 150:
                p = sum(tramo) / len(tramo) / e
                if 0 < p < 120:
                    pers.append(p)
    pers.sort()
    n = len(pers)
    mediana = None if n < 3 else (pers[n // 2] if n % 2 else (pers[n // 2 - 1] + pers[n // 2]) / 2)
    return cagr(ventas), cagr(bpa), mediana


def analizar(ticker, info, cuentas, fechas, cierres):
    precio = cierres[-1]
    ventas3, bpa3, per_hist = historicos(info, cuentas, fechas, cierres)
    ventas3, bpa3 = num(ventas3, -0.9, 3), num(bpa3, -0.9, 3)
    financiera = info.get("sector") == "Financial Services"

    ingresos = num(info.get("totalRevenue"), 1)
    fcf, ebitda = num(info.get("freeCashflow")), num(info.get("ebitda"), 1)
    deuda, caja = num(info.get("totalDebt"), 0), num(info.get("totalCash"), 0)
    m_fcf = None if financiera or fcf is None or not ingresos else num(fcf / ingresos, -5, 1)
    deuda_e = None if financiera or not ebitda or deuda is None or caja is None else num((deuda - caja) / ebitda, -50, 50)
    pct = lambda v: v >= 0.10

    calidad = [
        senal("ventas", num(info.get("revenueGrowth"), -0.9, 3), lambda v: v >= .08, lambda v: rampa(v, -.02, .15)),
        senal("ventas3", ventas3, lambda v: v >= .08, lambda v: rampa(v, 0, .15)),
        senal("bpa3", bpa3, lambda v: v >= .08, lambda v: rampa(v, 0, .15)),
        senal("mop", num(info.get("operatingMargins"), -5, 1), lambda v: v >= .15, lambda v: rampa(v, .03, .25)),
        senal("mneto", num(info.get("profitMargins"), -5, 1), pct, lambda v: rampa(v, 0, .18)),
        # Un ROE >150% suele venir de un patrimonio casi nulo: no dice nada.
        senal("roe", num(info.get("returnOnEquity"), -5, 1.5), lambda v: v >= .15, lambda v: rampa(v, .03, .25)),
        senal("fcf", m_fcf, pct, lambda v: rampa(v, 0, .20)),
        senal("deuda", deuda_e, lambda v: v <= 2.5, lambda v: rampa(v, 5, 1)),
    ]

    per = num(info.get("trailingPE"), 0.1, 1000)
    # Yahoo a veces deja ratios viejos: se comprueba con el precio de hoy.
    p_info = num(info.get("currentPrice"), 0) or num(info.get("regularMarketPrice"), 0)
    coherente = bool(p_info) and abs(p_info / precio - 1) < 0.12
    if not coherente:
        per = None
    ano = cierres[-252:]
    maximo, minimo = max(ano), min(ano)
    caida = 1 - precio / maximo
    m200 = sum(cierres[-200:]) / 200 if len(cierres) >= 200 else None
    d200 = precio / m200 - 1 if m200 else None
    analistas = num(info.get("numberOfAnalystOpinions"), 0) or 0
    objetivo = num(info.get("targetMedianPrice"), 0.0001) if analistas >= 5 and coherente else None
    potencial = num(objetivo / precio - 1, -0.9, 2) if objetivo else None
    # Yahoo ya no da el PEG: se calcula con el crecimiento anual del BPA.
    peg = num(per / (bpa3 * 100), 0.02, 50) if per and bpa3 and bpa3 > 0.01 else None
    mes = precio / cierres[-22] - 1 if len(cierres) > 22 else None
    r = rsi(cierres[-400:])

    momento = [
        senal("perh", per / per_hist if per and per_hist else None, lambda v: v <= 1, lambda v: rampa(v, 1.4, .8)),
        senal("peg", peg, lambda v: v <= 2, lambda v: rampa(v, 3.5, 1.2)),
        senal("pot", potencial, lambda v: v >= .10, lambda v: rampa(v, 0, .25)),
        # Rebaja sana: ni en máximos ni hundida.
        senal("caida", caida, lambda v: .08 <= v <= .35, lambda v: rampa(v, 0, .15) if v <= .35 else rampa(v, .6, .35)),
        senal("m200", d200, lambda v: -.15 <= v <= .08, lambda v: rampa(v, .3, .05) if v >= -.15 else rampa(v, -.4, -.15)),
        senal("rsi", r, lambda v: v <= 60, lambda v: rampa(v, 78, 50)),
        senal("mes", mes, lambda v: v >= 0, lambda v: rampa(v, -.10, .02)),
    ]
    c, m = nota_total(calidad, 5), nota_total(momento, 5)
    if c is None or m is None:
        estado = "sin"
    elif c < CORTE_CALIDAD:
        estado = "no"
    else:
        # Además de la nota: precio razonable demostrado y que no siga cayendo con fuerza.
        barata = any(s["ok"] for s in momento if s["k"] in ("perh", "peg"))
        frenada = mes is not None and mes > -0.05
        estado = "optimo" if m >= CORTE_MOMENTO and barata and frenada else "vigilar" if m >= CORTE_VIGILAR else "esperar"
    red = lambda v, d=4: None if v is None else round(v, d)
    return {
        "t": ticker, "nom": info.get("longName") or info.get("shortName") or ticker,
        "sec": info.get("sector"), "pais": info.get("country"), "mon": info.get("currency"),
        "p": red(precio), "d1": red(precio / cierres[-2] - 1), "a1": red(precio / ano[0] - 1),
        "max": red(maximo), "min": red(minimo), "cap": num(info.get("marketCap"), 0),
        "per": red(per, 1), "perf": red(num(info.get("forwardPE"), .1, 1000), 1) if coherente else None,
        "perh": red(per_hist, 1), "obj": red(objetivo), "an": int(analistas),
        "f": str(fechas[-1]), "c": c, "m": m, "e": estado, "sc": calidad, "sm": momento,
    }


def main():
    import yfinance as yf
    tickers = [x.strip() for x in (RAIZ / "empresas.txt").read_text().splitlines() if x.strip() and x[0] != "#"]
    if len(sys.argv) > 1:
        tickers = tickers[: int(sys.argv[1])]
    series = {}
    for i in range(0, len(tickers), 100):
        lote = tickers[i:i + 100]
        df = yf.download(lote, period="5y", auto_adjust=False, group_by="ticker", threads=4, progress=False)
        for t in lote:
            try:
                s = df[t]["Close"].dropna()
            except KeyError:
                continue
            if len(s) > 60:
                series[t] = ([d.date() for d in s.index], [float(x) for x in s])
        time.sleep(2)
    print("con precios:", len(series), "de", len(tickers))
    hoy = datetime.now(timezone.utc)

    def una(t):
        fechas, cierres = series[t]
        if (hoy.date() - fechas[-1]).days > 7:
            return t, None, "precio antiguo"
        for intento in range(3):
            try:
                y = yf.Ticker(t)
                info = y.info
                if not info or not info.get("quoteType"):
                    raise ValueError("ficha vacía")
                time.sleep(.3)
                return t, analizar(t, info, y.income_stmt, fechas, cierres), None
            except Exception as ex:
                error = f"{type(ex).__name__}: {ex}"[:120]
                time.sleep(5 * (intento + 1))
        return t, None, error

    with ThreadPoolExecutor(4) as pool:
        res = list(pool.map(una, series))
    empresas = [e for _, e, _ in res if e]
    for t, e, err in res:
        if not e:
            print("fuera", t, err)
    print("sin precios:", [t for t in tickers if t not in series])
    if len(empresas) < .6 * len(tickers):
        sys.exit(f"Solo {len(empresas)} de {len(tickers)}: se conservan los datos anteriores")
    empresas.sort(key=lambda e: -(e["cap"] or 0) if e["mon"] == "USD" else 0)
    DATOS.mkdir(exist_ok=True)
    js = lambda o: json.dumps(o, ensure_ascii=False, separators=(",", ":"), allow_nan=False)
    (DATOS / "empresas.json").write_text(js({"fecha": hoy.isoformat(timespec="minutes"), "empresas": empresas}))
    # Un cierre por semana, dos años: suficiente para el gráfico y ligero en el móvil.
    hist = {}
    for e in empresas:
        f, c = series[e["t"]]
        f, c = f[-505:], c[-505:]
        idx = list(range(len(c) - 1, -1, -5))[::-1]
        hist[e["t"]] = [str(f[idx[0]]), [float(f"{c[i]:.5g}") for i in idx]]
    (DATOS / "historico.json").write_text(js(hist))
    print("guardadas:", len(empresas), {k: sum(e["e"] == k for e in empresas) for k in ("optimo", "vigilar", "esperar", "no", "sin")})


if __name__ == "__main__":
    main()
