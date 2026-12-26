"""Descarga datos de Yahoo Finance, puntúa cada empresa y escribe bolsa/datos/*.json.

16 factores: 8 del NEGOCIO y 8 del PRECIO. Cada uno se cumple o no.
Un dato que falta o es absurdo no entra en el total: nunca cuenta como fallo.
"""
import json, math, statistics, sys, time
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timedelta, timezone
from pathlib import Path

import contraste, per as mper

RAIZ = Path(__file__).resolve().parent
DATOS = RAIZ.parent / "datos"
MIN_CUMPLIDOS = .85  # parte de los factores evaluados que hay que cumplir para recomendar
INDICES = {"^GSPC": "S&P 500", "^IXIC": "Nasdaq", "^IBEX": "IBEX 35", "^STOXX50E": "Euro Stoxx 50", "BTC-USD": "Bitcoin", "EURUSD=X": "Euro/dólar"}
DIVISAS = ["EUR", "GBP", "CHF", "DKK", "SEK", "TWD", "CNY", "JPY", "BRL", "INR", "CAD", "HKD", "KRW", "NOK", "AUD"]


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


def cuenta(senales):
    """[cumplidos, evaluados, media gradual para desempatar]"""
    ev = [s for s in senales if s["ok"] is not None]
    return [sum(s["ok"] for s in ev), len(ev), round(100 * sum(s["n"] for s in ev) / len(ev)) if ev else 0]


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


def crecimientos(info, cuentas, bpa):
    if cuentas is None or cuentas.empty:
        return None, None
    v = []
    if "Total Revenue" in cuentas.index:
        v = [(c.year + c.month / 12, num(cuentas.at["Total Revenue", c], 1)) for c in sorted(cuentas.columns)]
    # BPA de hace unos 3 años frente al último, con los datos ya ajustados por splits.
    e = None
    if bpa:
        fin, val = bpa[-1]
        viejos = [x for x in bpa if 1000 <= (fin - x[0]).days <= 1200] or [x for x in bpa if 700 <= (fin - x[0]).days < 1000]
        if viejos and viejos[0][1] > 0 and val > 0:
            e = (val / viejos[0][1]) ** (365.25 / (fin - viejos[0][0]).days) - 1
    return cagr([x for x in v if x[1]]), e


def analizar(ticker, info, cuentas, fechas, cierres, bpa=(), fuente=None):
    precio = cierres[-1]
    ventas3, bpa3 = crecimientos(info, cuentas, bpa)
    todos = mper.serie_per(bpa, fechas[-2520:], cierres[-2520:], math.inf)
    pers = [x for x in todos if x[1] < 150]
    if pers and pers[-1][0] == fechas[-1]:
        per_hoy = pers[-1][1]
    else:
        per_hoy = None
    anos_per = (pers[-1][0] - pers[0][0]).days / 365.25 if pers else 0
    per_hist = statistics.median(p for _, p in pers) if anos_per >= 2.5 else None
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
    per_yahoo = per
    if per_hoy:
        per = per_hoy
    ult5 = [p for f, p in pers if (fechas[-1] - f).days <= 1827]
    media5 = sum(ult5) / len(ult5) if per_hist else None
    percentil = sum(p > per for _, p in pers) / len(pers) if per and per_hist else None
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
        senal("per5", per / media5 if per and media5 else None, lambda v: v < 1, lambda v: rampa(v, 1.4, .8)),
        senal("peg", peg, lambda v: v <= 1.5, lambda v: rampa(v, 3, 1)),
        senal("pot", potencial, lambda v: v >= .10, lambda v: rampa(v, 0, .25)),
        # Rebaja sana: ni en máximos ni hundida.
        senal("caida", caida, lambda v: .05 <= v <= .50, lambda v: rampa(v, 0, .10) if v <= .50 else rampa(v, .75, .50)),
        senal("m200", d200, lambda v: -.30 <= v <= .10, lambda v: rampa(v, .3, .05) if v >= -.30 else rampa(v, -.55, -.30)),
        senal("rsi", r, lambda v: v <= 60, lambda v: rampa(v, 78, 50)),
        senal("mes", mes, lambda v: v >= 0, lambda v: rampa(v, -.10, .02)),
    ]
    c, m = cuenta(calidad), cuenta(momento)
    if c[1] < 5 or m[1] < 5:
        estado = "sin"
    elif c[0] < .7 * c[1]:
        estado = "no"
    else:
        # Además de sumar factores: precio razonable demostrado y que no siga cayendo con fuerza.
        barata = any(s["ok"] for s in momento if s["k"] in ("perh", "per5", "peg"))
        frenada = mes is not None and mes > -0.10
        if c[0] + m[0] >= MIN_CUMPLIDOS * (c[1] + m[1]) and m[0] >= .55 * m[1] and barata and frenada:
            estado = "optimo"
        else:
            estado = "vigilar" if m[0] >= .4 * m[1] else "esperar"
    resultados = num(info.get("earningsTimestampStart") or info.get("earningsTimestamp"), 1)
    chispa = cierres[-252::9]
    red = lambda v, d=4: None if v is None else round(v, d)
    return {
        "t": ticker, "nom": info.get("longName") or info.get("shortName") or ticker,
        "sec": info.get("sector"), "pais": info.get("country"), "mon": info.get("currency"),
        "p": red(precio), "d1": red(precio / cierres[-2] - 1), "a1": red(precio / ano[0] - 1),
        "max": red(maximo), "min": red(minimo), "cap": num(info.get("marketCap"), 0),
        "per": red(per, 1), "pery": red(per_yahoo, 1), "perf": red(num(info.get("forwardPE"), .1, 1000), 1) if coherente else None,
        "perh": red(per_hist, 1), "per5": red(media5, 1), "pera": round(anos_per),
        "perr": [[str(f), round(p, 1)] for f, p in (min(pers, key=lambda x: x[1]), max(pers, key=lambda x: x[1]), pers[0], pers[-1])] + [len(todos) > len(pers)] if per_hist else None, "perq": red(percentil, 2), "fte": fuente, "obj": red(objetivo), "an": int(analistas),
        "f": str(fechas[-1]), "res": resultados and time.strftime("%Y-%m-%d", time.gmtime(resultados)),
        "sp": [float(f"{x:.4g}") for x in chispa], "c": c, "m": m, "e": estado, "sc": calidad, "sm": momento,
    }


def filas(df, regla=None):
    """Velas en texto: aaaammdd,apertura,máximo,mínimo,cierre,volumen"""
    if regla:
        ini = df.index.to_series()
        g = df.groupby(ini.dt.to_period(regla))
        df = g.agg({"Open": "first", "High": "max", "Low": "min", "Close": "last", "Volume": "sum"})
        df.index = ini.groupby(ini.dt.to_period(regla)).first()
    sal = []
    for d, o, h, l, c, v in zip(df.index, df["Open"], df["High"], df["Low"], df["Close"], df["Volume"]):
        o, h, l = (x if x == x and x > 0 else c for x in (o, h, l))
        h, l = max(o, h, l, c), min(o, h, l, c)
        sal.append(f"{d:%Y%m%d},{o:.5g},{h:.5g},{l:.5g},{c:.5g},{float(v if v == v else 0):.3g}".replace("e+0", "e").replace("e+", "e"))
    return "\n".join(sal) + "\n"


def main():
    import pandas as pd
    import yfinance as yf
    tickers = [x.strip() for x in (RAIZ / "empresas.txt").read_text().splitlines() if x.strip() and x[0] != "#"]
    if len(sys.argv) > 1:
        tickers = tickers[: int(sys.argv[1])]
    hoy = datetime.now(timezone.utc)
    for sub in "dsmea":
        (DATOS / sub).mkdir(parents=True, exist_ok=True)
    desde = pd.Timestamp(hoy.year - 2, 1, 1)
    series, splits = {}, {}

    def baja(lista, **k):
        return yf.download(lista, auto_adjust=False, group_by="ticker", threads=4 if len(lista) > 20 else False, progress=False, **k)

    lotes = [tickers[i:i + 60] for i in range(0, len(tickers), 60)] + [None]
    for lote in lotes:
        if lote is None:  # segunda vuelta, de una en una, para las que fallaron
            lote = [t for t in tickers if t not in series]
        df = baja(lote, start="2005-12-26", actions=True)
        for t in lote:
            if t not in df.columns.get_level_values(0):
                continue
            x = df[t].dropna(subset=["Close"])
            if len(x) <= 60:
                continue
            series[t] = ([d.date() for d in x.index], [float(v) for v in x["Close"]])
            if "Stock Splits" in x:
                splits[t] = [(d.date(), float(v)) for d, v in x["Stock Splits"].items() if v and v == v and v > 0]
            (DATOS / "d" / f"{t}.txt").write_text(filas(x[x.index >= desde]))
            (DATOS / "s" / f"{t}.txt").write_text(filas(x, "W"))
            (DATOS / "m" / f"{t}.txt").write_text(filas(x, "M"))
        time.sleep(2)
    print("con precios:", len(series), "de", len(tickers))

    fx = {}
    df = baja([f"{d}USD=X" for d in DIVISAS], period="10y")
    for d in DIVISAS:
        if f"{d}USD=X" in df.columns.get_level_values(0):
            fx[d] = df[f"{d}USD=X"]["Close"].dropna()

    def cambio(de, a, f):
        def usd(m):
            if m == "USD":
                return 1.0
            if m == "GBp":
                return usd("GBP") and usd("GBP") / 100
            s = fx.get(m)
            if s is None:
                return None
            s = s[:pd.Timestamp(f)].tail(250)  # media del año fiscal
            return float(s.mean()) if len(s) else None
        x, y = usd(de), usd(a)
        return 1.0 if de == a else x / y if x and y else None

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
                cuentas = y.income_stmt
                actual = num(info.get("trailingEps"))
                if actual and info.get("currency") == "GBp":
                    actual *= 100  # Yahoo da el BPA en libras y el precio en peniques
                try:
                    r = y.get_earnings_dates(limit=100)["Reported EPS"].dropna()
                    bpa, fuente = mper.bpa_trimestral([(d.date(), float(v)) for d, v in r.items()]), "trimestral"
                except Exception:
                    bpa = []
                trimestre = num(info.get("mostRecentQuarter"), 1)
                pub = trimestre and datetime.fromtimestamp(trimestre, timezone.utc).date() + timedelta(45)
                mon, fin = info.get("currency"), info.get("financialCurrency")
                if bpa and actual and mon and fin and mon != fin:
                    # A veces el BPA viene en la moneda de las cuentas y no en la de cotización.
                    x = cambio(fin, mon, bpa[-1][0])
                    dista = lambda v: abs(math.log(v / actual)) if v * actual > 0 else 99
                    if x and dista(bpa[-1][1] * x) < dista(bpa[-1][1]):
                        bpa = [(f, round(v * k, 4)) for f, v in bpa if (k := cambio(fin, mon, f))]
                # Si no se parece al BPA actual, algo no cuadra (moneda, ADR, splits): se descarta.
                if not bpa or not actual or not (bpa[-1][1] * actual > 0 and .6 <= bpa[-1][1] / actual <= 1.7):
                    bpa = []
                elif (hoy.date() - bpa[-1][0]).days >= 130 and pub and bpa[-1][0] < pub <= hoy.date():
                    bpa.append((pub, round(actual, 4)))  # falta algún trimestre reciente
                if not bpa or (hoy.date() - bpa[-1][0]).days > 250:
                    bpa, fuente = mper.bpa_yahoo(info, cuentas, cambio), "anual"
                    if bpa and actual and pub and bpa[-1][0] < pub <= hoy.date():
                        bpa.append((pub, round(actual, 4)))
                e = analizar(t, info, cuentas, fechas, cierres, bpa, fuente if bpa else None)
                (DATOS / "a" / f"{t}.json").write_text(js(mper.por_anos(mper.serie_per(bpa, fechas[-2520:], cierres[-2520:]))))
                (DATOS / "e" / f"{t}.json").write_text(js([[str(f), v] for f, v in bpa]))
                time.sleep(.2)
                return t, e, None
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
    total = lambda e: (e["c"][0] + e["m"][0], (e["c"][0] + e["m"][0]) / max(1, e["c"][1] + e["m"][1]), e["c"][2] + e["m"][2])
    empresas.sort(key=total, reverse=True)
    orden = [e["t"] for e in empresas if e["e"] == "optimo"] + [e["t"] for e in empresas if e["e"] != "optimo"]
    malas = contraste.dudosas(series, orden)
    for e in empresas:
        if e["t"] in malas:
            e["e"], e["dud"] = "sin", 1

    indices = []
    df = baja(list(INDICES), period="1y")
    for t, nom in INDICES.items():
        if t in df.columns.get_level_values(0):
            c = [float(v) for v in df[t]["Close"].dropna()]
            if len(c) > 30:
                indices.append({"nom": nom, "p": round(c[-1], 4), "d1": round(c[-1] / c[-2] - 1, 4), "sp": [float(f"{x:.5g}") for x in c[-60::2]]})

    # Fuera los ficheros de empresas que ya no están.
    vivos = {e["t"] for e in empresas}
    for sub in "dsmea":
        for f in (DATOS / sub).iterdir():
            if f.stem not in vivos:
                f.unlink()
    (DATOS / "historico.json").unlink(missing_ok=True)
    (DATOS / "empresas.json").write_text(js({"fecha": hoy.isoformat(timespec="minutes"), "indices": indices, "empresas": empresas}))
    print("guardadas:", len(empresas), {k: sum(e["e"] == k for e in empresas) for k in ("optimo", "vigilar", "esperar", "no", "sin")})
    # Vigilancia: nuestro PER frente al que da Yahoo.
    print("PER que se separa:", [(e["t"], e["per"], e["pery"]) for e in empresas if e["per"] and e["pery"] and not .6 <= e["per"] / e["pery"] <= 1.7])
    print("PER histórico:", {k: sum(e["fte"] == k and e["perh"] is not None for e in empresas) for k in ("trimestral", "anual")}, "años", statistics.quantiles([e["pera"] for e in empresas if e["perh"]], n=4))


def js(o):
    return json.dumps(o, ensure_ascii=False, separators=(",", ":"), allow_nan=False)


if __name__ == "__main__":
    main()
