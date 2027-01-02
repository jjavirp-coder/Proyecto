"""Busca en Google News y Bing News los titulares de cada famoso y los guarda en noticias.json."""
import html, json, re, sys, time, unicodedata, urllib.parse, urllib.request
import xml.etree.ElementTree as ET
from datetime import datetime, timezone
from email.utils import parsedate_to_datetime
from pathlib import Path

AQUI = Path(__file__).parent
MAXIMO = 25


def baja(url):
    pet = urllib.request.Request(url, headers={"User-Agent": "Mozilla/5.0 (necroporra)"})
    with urllib.request.urlopen(pet, timeout=25) as r:
        return ET.fromstring(r.read())


def fuentes(p):
    q = urllib.parse.quote(p["busca"] + " when:1y")
    yield "google", f"https://news.google.com/rss/search?q={q}&hl=es&gl=ES&ceid=ES:es"
    if p.get("ingles"):
        yield "google", f"https://news.google.com/rss/search?q={q}&hl=en-US&gl=US&ceid=US:en"
    yield "bing", f"https://www.bing.com/news/search?q={urllib.parse.quote(p['busca'])}&format=rss&setlang=es&cc=ES"


def lee(motor, url):
    for it in baja(url).iter("item"):
        titulo = html.unescape(it.findtext("title") or "").strip()
        enlace = (it.findtext("link") or "").strip()
        medio = next((e.text for e in it if e.tag.split("}")[-1].lower() == "source" and e.text), "")
        if motor == "google" and medio and titulo.endswith(" - " + medio):
            titulo = titulo[: -len(medio) - 3]
        if motor == "bing":  # Bing envuelve el enlace real en el parámetro url
            enlace = urllib.parse.parse_qs(urllib.parse.urlparse(enlace).query).get("url", [enlace])[0]
        enlace = re.sub(r"^http://", "https://", enlace)
        try:
            fecha = parsedate_to_datetime(it.findtext("pubDate")).astimezone(timezone.utc)
        except (TypeError, ValueError):
            continue
        if titulo and enlace.startswith("https://"):
            yield {"t": titulo, "u": enlace, "m": medio, "f": fecha.strftime("%Y-%m-%dT%H:%MZ")}


def clave(t):
    t = unicodedata.normalize("NFKD", t.lower())
    return re.sub(r"[^a-z0-9]", "", t)[:70]


def palabras(t):
    t = unicodedata.normalize("NFKD", t.lower())
    t = "".join(c for c in t if not unicodedata.combining(c))
    return " ".join(re.findall(r"[a-z0-9]+", t))


def habla_de(p, titulo):
    """El titular tiene que nombrar al famoso; si no, suele ser ruido del buscador."""
    texto = f" {palabras(titulo)} "
    return any(f" {palabras(c)} " in texto for c in p.get("claves", [p["nombre"].split()[-1]]))


def semana(p):
    """Titulares en español de los últimos 7 días: mide cuánto suena cada famoso. Google da 100 como mucho."""
    q = urllib.parse.quote(f"({p['busca']}) when:7d")
    todos = list(lee("google", f"https://news.google.com/rss/search?q={q}&hl=es&gl=ES&ceid=ES:es"))
    return {"n": len({clave(n["t"]) for n in todos if habla_de(p, n["t"])}), "tope": len(todos) >= 95}


def main():
    destino = AQUI / "noticias.json"
    previo = json.loads(destino.read_text("utf-8"))
    antes, medios = previo["noticias"], dict(previo.get("medios", {}))
    ahora, fallos, intentos = {}, 0, 0
    for p in json.loads((AQUI / "personas.json").read_text("utf-8")):
        vistas = {}
        for motor, url in fuentes(p):
            intentos += 1
            try:
                for n in lee(motor, url):
                    if habla_de(p, n["t"]):
                        vistas.setdefault(clave(n["t"]), n)
            except Exception as e:
                fallos += 1
                print(f"{p['nombre']}: {motor} ha fallado ({e})", file=sys.stderr)
            time.sleep(1)
        lista = sorted(vistas.values(), key=lambda n: n["f"], reverse=True)[:MAXIMO]
        ahora[p["id"]] = lista or antes.get(p["id"], [])  # si no llega nada, se queda lo anterior
        try:
            medios[p["id"]] = semana(p)
        except Exception as e:
            print(f"{p['nombre']}: no se ha podido medir la semana ({e})", file=sys.stderr)
        print(f"{p['nombre']}: {len(lista)} noticias, {medios.get(p['id'])}")
    if fallos == intentos:
        sys.exit("No ha respondido ningún buscador")
    sello = datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%MZ")
    destino.write_text(json.dumps({"actualizado": sello, "medios": medios, "noticias": ahora}, ensure_ascii=False, indent=0), "utf-8")


if __name__ == "__main__":
    main()
