"""Una página por empresa (bolsa/t/TICKER/) para que WhatsApp y demás enseñen su ticker al pasar el enlace.

Quien la abre pasa a la web de siempre; quien solo lee la cabecera ve título, datos e imagen de esa empresa.
"""
import html, json, shutil
from pathlib import Path

AQUI = Path(__file__).resolve().parent
WEB = "https://jjavirp-coder.github.io/Proyecto/bolsa/"
ESTADO = {"optimo": "Momento óptimo", "vigilar": "A vigilar", "esperar": "Mejor esperar", "no": "Negocio flojo", "sin": "Faltan datos"}


def es(v, d):
    return f"{v:,.{d}f}".replace(",", " ").replace(".", ",").replace(" ", ".")


def pagina(x):
    t, e = x["t"], html.escape
    mon = {"USD": "$", "EUR": "€", "GBp": "peniques"}.get(x["mon"], x["mon"] or "")
    titulo = f"{t} · {x['nom']}"
    datos = [f"{es(x['p'], 2)} {mon}"] + ([f"PER {es(x['per'], 1)}"] if x["per"] else []) + [f"cumple {x['c'][0] + x['m'][0]} de {x['c'][1] + x['m'][1]} factores", ESTADO[x["e"]]]
    desc, url = " · ".join(datos), f"{WEB}t/{t}/"
    og = {"og:type": "website", "og:site_name": "CuevasRadar", "og:locale": "es_ES", "og:url": url, "og:title": titulo, "og:description": desc,
          "og:image": url + "portada.jpg", "og:image:type": "image/jpeg", "og:image:width": "1200", "og:image:height": "630", "og:image:alt": titulo}
    metas = "\n".join(f'<meta property="{k}" content="{e(v)}">' for k, v in og.items())
    return f"""<!DOCTYPE html>
<html lang="es">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>{e(titulo)}</title>
<meta name="description" content="{e(desc)}">
<link rel="canonical" href="{url}">
{metas}
<meta name="twitter:card" content="summary_large_image">
<meta name="theme-color" content="#070816">
<style>body{{background:#070816;color:#f1f3ff;font-family:system-ui,sans-serif}}a{{color:#29e0ff}}</style>
<script>location.replace('../../#/t/' + encodeURIComponent({json.dumps(t)}))</script>
</head>
<body><noscript><h1>{e(titulo)}</h1><p>{e(desc)}</p><p><a href="../../">Abrir CuevasRadar</a></p></noscript></body>
</html>
"""


def imagen(x, ruta):
    from PIL import Image, ImageDraw, ImageFont
    W, H = 1200, 630
    f = lambda n, s: ImageFont.truetype(str(AQUI / "fuentes" / f"Poppins-{n}.ttf"), s)
    im = Image.new("RGB", (W, H), "#070816")
    # Brillos de las esquinas, como el fondo de la web.
    luz = Image.new("RGB", (60, 32), "#070816")
    px = luz.load()
    for i in range(60):
        for j in range(32):
            a, b = max(0, 1 - ((i - 58) ** 2 + (j * 1.2) ** 2) ** .5 / 42), max(0, 1 - ((i + 2) ** 2 + (j - 30) ** 2) ** .5 / 36)
            px[i, j] = (int(7 + 70 * a), int(8 + 25 * a + 62 * b), int(22 + 120 * a + 85 * b))
    im.paste(luz.resize((W, H), Image.BICUBIC))
    d = ImageDraw.Draw(im)
    icono = Image.open(AQUI.parent / "icono.png").convert("RGB").resize((92, 92), Image.LANCZOS)
    masc = Image.new("L", (92, 92), 0)
    ImageDraw.Draw(masc).rounded_rectangle((0, 0, 91, 91), 22, fill=255)
    im.paste(icono, (80, 64), masc)
    d.text((196, 110), "CuevasRadar", font=f("Bold", 42), fill="#f1f3ff", anchor="lm")
    s = 250
    while d.textlength(x["t"], font=f("Bold", s)) > W - 160:
        s -= 6
    d.text((72, 345), x["t"], font=f("Bold", s), fill="#f1f3ff", anchor="lm")
    nom, g = x["nom"], f("Medium", 50)
    if d.textlength(nom, font=g) > W - 160:
        while d.textlength(nom + "…", font=g) > W - 160:
            nom = nom[:-1].rstrip(" ,.")
        nom += "…"
    d.text((80, 520), nom, font=g, fill="#a9b1dc", anchor="lm")
    for i in range(W):  # franja de colores de la marca
        k = i / W
        a, b, q = ((41, 224, 255), (157, 107, 255), k / .55) if k < .55 else ((157, 107, 255), (255, 79, 184), (k - .55) / .45)
        d.line((i, H - 12, i, H), fill=tuple(int(m + (n - m) * q) for m, n in zip(a, b)))
    im.save(ruta, quality=82, optimize=True)


def escribe(empresas, bolsa):
    raiz = bolsa / "t"
    for x in empresas:
        c = raiz / x["t"]
        c.mkdir(parents=True, exist_ok=True)
        (c / "index.html").write_text(pagina(x), encoding="utf-8")
        if not (c / "portada.jpg").exists():  # sin precio: no caduca
            imagen(x, c / "portada.jpg")
    vivas = {x["t"] for x in empresas}
    for c in raiz.iterdir():
        if c.is_dir() and c.name not in vivas:
            shutil.rmtree(c)


if __name__ == "__main__":
    b = AQUI.parent
    escribe(json.loads((b / "datos/empresas.json").read_text())["empresas"], b)
