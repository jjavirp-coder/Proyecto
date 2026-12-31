"""Base de datos propia (SQLite). Lo que se descarga una vez queda guardado aquí.

El fichero vive comprimido en la publicación «base-datos» de GitHub (la copia nueva y la anterior),
no en el repositorio, para que no engorde con cada actualización.
"""
import json, sqlite3
from datetime import date

ESQUEMA = """
CREATE TABLE IF NOT EXISTS precios(t TEXT, f TEXT, a REAL, x REAL, n REAL, c REAL, v REAL, PRIMARY KEY(t, f)) WITHOUT ROWID;
CREATE TABLE IF NOT EXISTS fichas(t TEXT PRIMARY KEY, f TEXT, info TEXT, f_cuentas TEXT, f_bpa TEXT);
CREATE TABLE IF NOT EXISTS cuentas(t TEXT, fin TEXT, concepto TEXT, fuente TEXT, valor REAL, PRIMARY KEY(t, fin, concepto, fuente)) WITHOUT ROWID;
CREATE TABLE IF NOT EXISTS resultados(t TEXT, f TEXT, bpa REAL, est REAL, PRIMARY KEY(t, f)) WITHOUT ROWID;
CREATE TABLE IF NOT EXISTS diario(t TEXT, f TEXT, precio REAL, per REAL, per_previsto REAL, objetivo REAL, analistas INTEGER, capitalizacion REAL, negocio INTEGER, precio_ok INTEGER, evaluados INTEGER, estado TEXT, PRIMARY KEY(t, f)) WITHOUT ROWID;
CREATE TABLE IF NOT EXISTS avisos(t TEXT, f TEXT, PRIMARY KEY(t, f)) WITHOUT ROWID;
CREATE TABLE IF NOT EXISTS dentro(t TEXT PRIMARY KEY, d INTEGER);
CREATE TABLE IF NOT EXISTS sec(t TEXT PRIMARY KEY, f TEXT);
"""
# De la ficha solo se guarda lo que se usa.
CAMPOS = """quoteType sector country longName shortName currency financialCurrency marketCap currentPrice regularMarketPrice
trailingPE forwardPE trailingEps mostRecentQuarter earningsTimestamp earningsTimestampStart totalRevenue freeCashflow ebitda totalDebt
totalCash revenueGrowth operatingMargins profitMargins returnOnEquity numberOfAnalystOpinions targetMedianPrice""".split()
CONCEPTOS = ("Total Revenue", "Net Income", "Diluted EPS")


class Base:
    def __init__(self, ruta):
        self.db = sqlite3.connect(ruta)
        self.db.executescript(ESQUEMA)
        if "est" not in [c[1] for c in self.db.execute("PRAGMA table_info(resultados)")]:
            with self.db:  # bases anteriores a guardar lo previsto: se añade y se vuelve a pedir todo una vez
                self.db.execute("ALTER TABLE resultados ADD COLUMN est REAL")
                self.db.execute("UPDATE fichas SET f_bpa=NULL")

    # --- precios ---
    def ultimas(self):
        return dict(self.db.execute("SELECT t, max(f) FROM precios GROUP BY t"))

    def cierres(self, t, desde="0"):
        return dict(self.db.execute("SELECT f, c FROM precios WHERE t=? AND f>=? ORDER BY f", (t, desde)))

    def guarda_precios(self, t, df, entero=False):
        """df con índice de fechas y Open, High, Low, Close, Volume."""
        with self.db:
            if entero:
                self.db.execute("DELETE FROM precios WHERE t=?", (t,))
            z = lambda v: float(v) if v == v else None
            self.db.executemany("INSERT OR REPLACE INTO precios VALUES(?,?,?,?,?,?,?)", [
                (t, f"{d:%Y-%m-%d}", z(o), z(h), z(l), float(c), z(v))
                for d, o, h, l, c, v in zip(df.index, df["Open"], df["High"], df["Low"], df["Close"], df["Volume"])])

    def cuadra(self, t, df):
        """¿Coincide lo nuevo con lo grabado? Si hubo split u otro ajuste, no, y hay que bajar todo otra vez."""
        g = self.cierres(t, f"{df.index[0]:%Y-%m-%d}")
        ult = max(g, default="")
        # El último día grabado puede ser de una sesión a medias: no se compara.
        pares = [(float(c), g[k]) for d, c in df["Close"].items() if (k := f"{d:%Y-%m-%d}") in g and k != ult]
        return len(pares) >= 3 and sum(abs(a / b - 1) < .004 for a, b in pares) >= .8 * len(pares)

    def tabla(self, t):
        import pandas as pd
        x = pd.read_sql_query("SELECT f, a Open, x High, n Low, c Close, v Volume FROM precios WHERE t=? ORDER BY f", self.db, params=(t,))
        x.index = pd.to_datetime(x.pop("f"))
        return x

    # --- empresa ---
    def fichas(self):
        return {t: {"f": f, "info": json.loads(i), "f_cuentas": fc, "f_bpa": fb}
                for t, f, i, fc, fb in self.db.execute("SELECT * FROM fichas")}

    def guarda_ficha(self, t, d):
        info = {k: d["info"][k] for k in CAMPOS if d["info"].get(k) is not None}
        with self.db:
            self.db.execute("INSERT OR REPLACE INTO fichas VALUES(?,?,?,?,?)", (t, d["f"], json.dumps(info, default=str), d["f_cuentas"], d["f_bpa"]))

    def caduca(self, t):
        """Tras un split hay que volver a pedir cuentas y beneficios, que vienen por acción."""
        with self.db:
            self.db.execute("UPDATE fichas SET f_cuentas=NULL, f_bpa=NULL WHERE t=?", (t,))

    def guarda_cuentas(self, t, filas, fuente):
        """filas: [(fin de ejercicio, concepto, valor)]. Yahoo solo da 4 años: aquí se van sumando."""
        with self.db:
            self.db.executemany("INSERT OR REPLACE INTO cuentas VALUES(?,?,?,?,?)", [(t, str(f), c, fuente, v) for f, c, v in filas])

    def cuentas(self):
        """{ticker: {fuente: {concepto: {fecha: valor}}}}"""
        r = {}
        for t, f, c, s, v in self.db.execute("SELECT * FROM cuentas"):
            r.setdefault(t, {}).setdefault(s, {}).setdefault(c, {})[date.fromisoformat(f)] = v
        return r

    def guarda_resultados(self, t, filas):
        """filas: [(fecha, BPA, BPA previsto o None)]. Yahoo recalcula el BPA antiguo tras un split. Si lo común ya no coincide, manda lo nuevo."""
        viejo = dict(self.db.execute("SELECT f, bpa FROM resultados WHERE t=?", (t,)))
        nuevo = {str(f): v for f, v, _ in filas}
        comun = [k for k in nuevo if k in viejo]
        igual = comun and sum(abs(nuevo[k] - viejo[k]) <= .02 + .02 * abs(viejo[k]) for k in comun) >= .8 * len(comun)
        with self.db:
            if not igual:
                self.db.execute("DELETE FROM resultados WHERE t=?", (t,))
            self.db.executemany("INSERT OR REPLACE INTO resultados(t, f, bpa, est) VALUES(?,?,?,?)", [(t, str(f), v, e) for f, v, e in filas])

    def resultados(self):
        r = {}
        for t, f, v in self.db.execute("SELECT t, f, bpa FROM resultados ORDER BY t, f"):
            r.setdefault(t, []).append((date.fromisoformat(f), v))
        return r

    def previstos(self):
        """{ticker: [(fecha, BPA, BPA previsto o None)]}"""
        r = {}
        for t, f, v, e in self.db.execute("SELECT t, f, bpa, est FROM resultados ORDER BY t, f"):
            r.setdefault(t, []).append((date.fromisoformat(f), v, e))
        return r

    def guarda_diario(self, empresas):
        """Una foto por día: PER, precio objetivo y factores tal como se veían entonces."""
        with self.db:
            self.db.executemany("INSERT OR REPLACE INTO diario VALUES(?,?,?,?,?,?,?,?,?,?,?,?)", [
                (e["t"], e["f"], e["p"], e["per"], e["perf"], e["obj"], e["an"], e["cap"], e["c"][0], e["m"][0], e["c"][1] + e["m"][1], e["e"]) for e in empresas])

    def prepara_dentro(self, publicado):
        """La primera vez, parte de lo publicado, que es del último cierre. publicado: {ticker: estado}."""
        if not publicado or self.db.execute("SELECT count(*) FROM dentro").fetchone()[0]:
            return
        with self.db:
            self.db.executemany("INSERT INTO dentro VALUES(?,?)", [(t, int(e == "optimo")) for t, e in publicado.items()])
            # El 30/12/2026 se avisó de Autodesk con un precio a media sesión y al cierre ya no era óptima: que pueda volver a avisar.
            if publicado.get("ADSK") != "optimo":
                self.db.execute("DELETE FROM avisos WHERE t='ADSK' AND f='2026-12-30'")

    def entradas(self, empresas, hoy, margen=-.09):
        """Las que pasan a «optimo» desde el último cierre. Solo se llama con precios de cierre.
        Para entrar, la caída del último mes tiene que ser menor del 9 % (la web admite hasta el 10 %): así no entra y sale por décimas.
        Una vez dentro, sigue dentro mientras sea óptima. No repite una empresa en 14 días."""
        antes = dict(self.db.execute("SELECT t, d FROM dentro"))
        hechos = {t for t, in self.db.execute("SELECT t FROM avisos WHERE f > date(?, '-14 day')", (str(hoy),))}
        ahora = {}
        for x in empresas:
            if x["e"] == "sin" and x["t"] in antes:  # hoy faltan datos: se deja como estaba
                continue
            mes = next(s["v"] for s in x["sm"] if s["k"] == "mes")
            ahora[x["t"]] = int(x["e"] == "optimo" and (antes.get(x["t"], 1) == 1 or mes is None or mes > margen))
        e = [x for x in empresas if ahora.get(x["t"]) and antes.get(x["t"], 1) == 0 and x["t"] not in hechos]
        with self.db:
            self.db.executemany("INSERT OR REPLACE INTO dentro VALUES(?,?)", list(ahora.items()))
            self.db.executemany("INSERT OR REPLACE INTO avisos VALUES(?,?)", [(x["t"], str(hoy)) for x in e])
        return e

    def resumen(self):
        return {n: self.db.execute(f"SELECT count(*) FROM {n}").fetchone()[0] for n in ("precios", "fichas", "cuentas", "resultados", "diario")}

    def cierra(self):
        self.db.execute("PRAGMA optimize")
        self.db.close()
