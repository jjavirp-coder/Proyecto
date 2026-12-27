"""Cuentas oficiales de las empresas de EE. UU., directas de la SEC (datos públicos, sin clave).

Segunda fuente: se guardan en la base y se usan si Yahoo falla.
"""
import gzip, json, os, time, urllib.request
from datetime import date

# La SEC exige un correo de contacto real en cada petición. Se toma del secreto CORREO_USUARIO.
CONTACTO = os.environ.get("CORREO_USUARIO", "").strip()
AGENTE = {"User-Agent": f"CuevasRadar {CONTACTO}", "Accept-Encoding": "gzip"}
CONCEPTOS = {
    "Total Revenue": ["RevenueFromContractWithCustomerExcludingAssessedTax", "RevenueFromContractWithCustomerIncludingAssessedTax", "Revenues", "SalesRevenueNet", "RevenuesNetOfInterestExpense"],
    "Net Income": ["NetIncomeLoss"],
    "Diluted EPS": ["EarningsPerShareDiluted", "EarningsPerShareBasicAndDiluted"],
    "Operating Income": ["OperatingIncomeLoss"],
    "Operating Cash Flow": ["NetCashProvidedByUsedInOperatingActivities", "NetCashProvidedByUsedInOperatingActivitiesContinuingOperations"],
    "Capex": ["PaymentsToAcquirePropertyPlantAndEquipment", "PaymentsToAcquireProductiveAssets"],
    "Equity": ["StockholdersEquity"],
}


def pide(url):
    with urllib.request.urlopen(urllib.request.Request(url, headers=AGENTE), timeout=40) as r:
        b = r.read()
    return json.loads(gzip.decompress(b) if b[:2] == b"\x1f\x8b" else b)


def anuales(hechos):
    """[(fin de ejercicio, concepto, valor)] de los informes anuales 10-K."""
    g, sale = hechos.get("facts", {}).get("us-gaap", {}), []
    for nombre, etiquetas in CONCEPTOS.items():
        mejor = {}
        for i, et in enumerate(etiquetas):
            suyo = {}
            for unidad in ("USD", "USD/shares"):
                for x in g.get(et, {}).get("units", {}).get(unidad, []):
                    if not x.get("form", "").startswith("10-K"):
                        continue
                    if "start" in x and not 340 <= (date.fromisoformat(x["end"]) - date.fromisoformat(x["start"])).days <= 385:
                        continue
                    if x["end"] not in suyo or x["filed"] >= suyo[x["end"]][0]:  # manda la última corrección
                        suyo[x["end"]] = (x["filed"], x["val"])
            for f, (_, v) in suyo.items():
                # Ventas: la etiqueta más amplia. En el resto, la primera que haya.
                if f not in mejor or (nombre == "Total Revenue" and v > mejor[f]):
                    mejor[f] = v
        sale += [(f, nombre, float(v)) for f, v in mejor.items()]
    # Un balance de cierre de trimestre no es anual: solo valen los cierres con beneficio anual.
    fines = {f for f, c, _ in sale if c == "Net Income"}
    return [x for x in sale if x[0] in fines]


def descarga(tickers, hechas, hoy, dias=30):
    """Va dando (ticker, filas). Solo repite una empresa pasados unos días."""
    if not CONTACTO:
        print("SEC: falta el correo de contacto (secreto CORREO_USUARIO)")
        return
    try:
        cik = {x["ticker"]: x["cik_str"] for x in pide("https://www.sec.gov/files/company_tickers.json").values()}
    except Exception as ex:
        print("SEC no responde:", type(ex).__name__, ex)
        return
    fallos = 0
    for t in tickers:
        if "." in t or t not in cik or (t in hechas and (hoy - date.fromisoformat(hechas[t])).days < dias):
            continue
        time.sleep(.15)  # la SEC pide no pasar de 10 por segundo
        try:
            yield t, anuales(pide(f"https://data.sec.gov/api/xbrl/companyfacts/CIK{cik[t]:010d}.json"))
            fallos = 0
        except Exception as ex:
            fallos += 1
            if fallos >= 10:
                print("SEC: demasiados fallos seguidos, se deja para otro día:", type(ex).__name__)
                return


def ficha(c):
    """Los mismos campos que da Yahoo, calculados con el último ejercicio de la SEC."""
    fines = sorted(set(c.get("Total Revenue", {})) & set(c.get("Net Income", {})))
    if not fines:
        return {}, None
    f = fines[-1]
    v = {k: c.get(k, {}).get(f) for k in CONCEPTOS}
    ventas = v["Total Revenue"]
    if not ventas or ventas <= 0:
        return {}, None
    r = {"totalRevenue": ventas, "profitMargins": v["Net Income"] / ventas}
    if len(fines) > 1 and 350 <= (f - fines[-2]).days <= 380 and c["Total Revenue"][fines[-2]] > 0:
        r["revenueGrowth"] = ventas / c["Total Revenue"][fines[-2]] - 1
    if v["Operating Income"] is not None:
        r["operatingMargins"] = v["Operating Income"] / ventas
    if v["Equity"] and v["Equity"] > 0:
        r["returnOnEquity"] = v["Net Income"] / v["Equity"]
    if v["Operating Cash Flow"] is not None and v["Capex"] is not None:
        r["freeCashflow"] = v["Operating Cash Flow"] - v["Capex"]
    return r, f
