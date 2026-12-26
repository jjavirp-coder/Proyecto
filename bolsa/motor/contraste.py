"""Control interno: compara nuestros cierres con otros proveedores, si hay clave.

Sus planes gratuitos no permiten mostrar datos en público, así que de aquí no sale ninguna cifra
a la web: solo sirve para retirar una empresa cuando el precio no cuadra.
Claves (secretos del repositorio): MASSIVE_KEY, FINNHUB_KEY, TWELVEDATA_KEY, ALPHAVANTAGE_KEY.
"""
import json, os, time, urllib.parse, urllib.request


def pide(url, **q):
    with urllib.request.urlopen(url + "?" + urllib.parse.urlencode(q), timeout=30) as r:
        return json.load(r)


def massive(k, series, orden):
    # El plan gratis no da el día en curso: se compara la sesión anterior, todo EE. UU. en una llamada.
    dia = max(s[0][-2] for t, s in series.items() if "." not in t)
    d = pide(f"https://api.massive.com/v2/aggs/grouped/locale/us/market/stocks/{dia}", adjusted="true", apiKey=k)
    suyos = {x["T"].replace(".", "-"): x["c"] for x in d.get("results", [])}
    for t in orden:
        if t in suyos and dia in series[t][0][-5:]:
            yield t, series[t][1][series[t][0].index(dia)], suyos[t]


def finnhub(k, series, orden):
    for t in [t for t in orden if "." not in t][:55]:
        time.sleep(1.1)
        d = pide("https://finnhub.io/api/v1/quote", symbol=t.replace("-", "."), token=k)
        if d.get("c") and time.strftime("%Y-%m-%d", time.gmtime(d["t"])) == str(series[t][0][-1]):
            yield t, series[t][1][-1], d["c"]


def twelve(k, series, orden):
    for t in [t for t in orden if "." not in t][:40]:
        time.sleep(8)
        d = pide("https://api.twelvedata.com/time_series", symbol=t.replace("-", "."), interval="1day", outputsize=1, apikey=k)
        v = (d.get("values") or [{}])[0]
        if v.get("datetime") == str(series[t][0][-1]):
            yield t, series[t][1][-1], float(v["close"])


def alpha(k, series, orden):
    for t in [t for t in orden if "." not in t][:20]:
        time.sleep(13)
        v = pide("https://www.alphavantage.co/query", function="GLOBAL_QUOTE", symbol=t, apikey=k).get("Global Quote", {})
        if v.get("07. latest trading day") == str(series[t][0][-1]):
            yield t, series[t][1][-1], float(v["05. price"])


def dudosas(series, orden):
    malas = set()
    for nombre, f in {"MASSIVE": massive, "FINNHUB": finnhub, "TWELVEDATA": twelve, "ALPHAVANTAGE": alpha}.items():
        k = os.environ.get(nombre + "_KEY", "").strip()
        if not k:
            print("contraste", nombre, "sin clave")
            continue
        n = 0
        try:
            for t, nuestro, suyo in f(k, series, orden):
                n += 1
                if abs(nuestro / suyo - 1) > .02:
                    malas.add(t)
        except Exception as ex:  # sin mensaje: podría llevar la clave en la dirección
            print("contraste", nombre, "falló:", type(ex).__name__)
        print("contraste", nombre, "comprobadas", n)
    return malas
