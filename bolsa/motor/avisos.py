"""Manda por correo los avisos que ha pedido cada persona: «fav», sus favoritas; «todas», cualquier empresa;
vacío, ninguno. Avisa de las que pasan a «Óptima» y, en las favoritas, de PER por debajo del límite que haya puesto.

Secretos: FIREBASE_CUENTA (JSON de la cuenta de servicio), CORREO_USUARIO, CORREO_CLAVE
(en Gmail, una contraseña de aplicación) y, si no es Gmail, CORREO_SERVIDOR (por ejemplo smtp.hostinger.com).
Sin FIREBASE_CUENTA no hay usuarios: solo se avisa a CORREO_USUARIO de las que pasan a óptima. Los registros son públicos: aquí no se imprime ningún correo.
"""
import html, json, os, smtplib, ssl, sys, time
from datetime import date, timedelta
from email.message import EmailMessage
from pathlib import Path

WEB = "https://jjavirp-coder.github.io/Proyecto/bolsa/"


def valor(v):
    """Un valor de Firestore, en Python."""
    k, x = next(iter(v.items()))
    if k == "mapValue":
        return {a: valor(b) for a, b in x.get("fields", {}).items()}
    if k == "arrayValue":
        return [valor(b) for b in x.get("values", [])]
    return float(x) if k in ("integerValue", "doubleValue") else None if k == "nullValue" else x


class Nube:
    def __init__(self, cuenta):
        from google.auth.transport.requests import AuthorizedSession
        from google.oauth2 import service_account
        self.s = AuthorizedSession(service_account.Credentials.from_service_account_info(cuenta, scopes=["https://www.googleapis.com/auth/datastore"]))
        self.url = f"https://firestore.googleapis.com/v1/projects/{cuenta['project_id']}/databases/(default)/documents/"

    def lista(self, coleccion, campos):
        """{id: {campo: valor}}"""
        sale, pagina = {}, ""
        while True:
            r = self.s.get(self.url + coleccion, params={"pageSize": 300, "pageToken": pagina, "mask.fieldPaths": campos}, timeout=30)
            r.raise_for_status()
            d = r.json()
            for x in d.get("documents", []):
                sale[x["name"].rsplit("/", 1)[1]] = {k: valor(v) for k, v in x.get("fields", {}).items()}
            pagina = d.get("nextPageToken")
            if not pagina:
                return sale

    def guarda_enviados(self, uid, per):
        r = self.s.patch(self.url + "enviados/" + uid, json={"fields": {"per": {"mapValue": {"fields": {t: {"doubleValue": v} for t, v in per.items()}}}}}, timeout=30)
        r.raise_for_status()

    def olvida_visitas(self):
        """Las visitas se guardan veinticinco meses como mucho."""
        tope = (date.today() - timedelta(days=760)).isoformat()
        try:
            r = self.s.post(self.url.rstrip("/") + ":runQuery", timeout=30, json={"structuredQuery": {"from": [{"collectionId": "visitas"}], "limit": 300,
                            "where": {"fieldFilter": {"field": {"fieldPath": "d"}, "op": "LESS_THAN", "value": {"stringValue": tope}}}}})
            r.raise_for_status()
            for x in r.json():
                if "document" in x:
                    self.s.delete("https://firestore.googleapis.com/v1/" + x["document"]["name"], timeout=30)
        except Exception as ex:  # no debe impedir los avisos
            print("No se han podido borrar visitas antiguas:", type(ex).__name__)


def por_per(limites, enviados, empresas):
    """(las que toca avisar, estado nuevo). Avisa una vez por límite; se rearma si el PER vuelve a subir un 3 %."""
    avisa, queda = [], {}
    for t, lim in limites.items():
        x = empresas.get(t)
        per = x and not x.get("viejo") and x.get("per")
        if not per:  # sin dato hoy: se deja como estaba
            if t in enviados:
                queda[t] = enviados[t]
        elif enviados.get(t) == lim:
            if per <= lim * 1.03:
                queda[t] = lim
        elif per <= lim:
            avisa.append({**x, "lim": lim})
            queda[t] = lim
    return avisa, queda


def es(v, d=2):
    return f"{v:,.{d}f}".replace(",", " ").replace(".", ",").replace(" ", ".")


NEON = "background-color:#9d6bff;background-image:linear-gradient(100deg,#29e0ff,#9d6bff 55%,#ff4fb8)"
LETRA = "font-family:Poppins,'Segoe UI',Roboto,Helvetica,Arial,sans-serif"


def tarjeta(x, precio):
    """Una empresa. Todo con tablas y estilos en línea, que es lo que entienden los correos."""
    si, de = x["c"][0] + x["m"][0], x["c"][1] + x["m"][1]
    tono = lambda i: "#%02x%02x%02x" % tuple(round(a + (b - a) * f) for a, b, f in (  # de cian a violeta y a rosa
        lambda t: zip((41, 224, 255), (157, 107, 255), (t * 2,) * 3) if t < .5 else zip((157, 107, 255), (255, 79, 184), (t * 2 - 1,) * 3))(i / max(1, de - 1)))
    barra = "".join(f'<td height="8" bgcolor="{tono(i) if i < si else "#30376f"}" style="height:8px;font-size:0;line-height:0;border-radius:4px">&nbsp;</td>' + ('<td width="3" style="font-size:0">&nbsp;</td>' if i < de - 1 else "") for i in range(de))
    dato = lambda t, v, c="#f1f3ff": f'<td valign="top" style="padding:14px 8px 0 0;font-size:12px;line-height:1.4;color:#a9b1dc">{t}<br><b style="font-size:17px;color:{c}">{v}</b></td>'
    datos = [dato("Precio", html.escape(precio))]
    if x.get("per"):
        datos.append(dato("PER hoy", es(x["per"], 1), "#1ff0b5"))
    if x.get("lim"):
        datos.append(dato("Tu aviso", es(x["lim"], 1)))
    if x.get("perh"):
        datos.append(dato("Su mediana", es(x["perh"], 1)))
    chapa = "Llega a tu PER" if x.get("lim") else "Óptima"
    return f'''<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:0 0 16px"><tr><td style="{NEON};border-radius:18px;padding:1px">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" bgcolor="#0f1230" style="background-color:#0f1230;background-image:linear-gradient(150deg,#171b42,#0f1230 60%);border-radius:17px"><tr><td style="padding:20px;{LETRA};color:#f1f3ff">
<span style="font-size:12px;font-weight:700;color:#1ff0b5">&#9679; {chapa}</span>
<div style="margin-top:6px;font-size:20px;line-height:1.25;font-weight:700;color:#f1f3ff">{html.escape(x["nom"])}</div>
<div style="font-size:14px;color:#a9b1dc">{html.escape(x["t"])}</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr>{"".join(datos)}</tr></table>
<div style="margin:16px 0 7px;font-size:13px;color:#a9b1dc">Cumple <b style="color:#f1f3ff">{si} de {de}</b> factores</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="table-layout:fixed"><tr>{barra}</tr></table>
<table role="presentation" cellpadding="0" cellspacing="0" style="margin-top:18px"><tr><td style="{NEON};border-radius:12px"><a href="{WEB}#/t/{html.escape(x["t"])}" style="display:inline-block;padding:12px 22px;font-size:15px;font-weight:700;color:#070816;text-decoration:none">Ver su ficha</a></td></tr></table>
</td></tr></table></td></tr></table>'''


def vistoso(titulo, optimas, pers, pre, pie, baja, enlace):
    """El correo con la estética de la web: fondo noche, degradado neón y una tarjeta por empresa."""
    bloque = lambda t, xs: (f'<div style="margin:28px 0 14px;{LETRA};font-size:18px;font-weight:700;color:#f1f3ff">{t}</div>' + "".join(tarjeta(x, pre(x)) for x in xs)) if xs else ""
    return f'''<!DOCTYPE html><html lang="es"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="color-scheme" content="dark"><meta name="supported-color-schemes" content="dark"><style>:root{{color-scheme:dark}}</style></head>
<body style="margin:0;padding:0;background-color:#070816" bgcolor="#070816">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" bgcolor="#070816" style="background-color:#070816;background-image:linear-gradient(200deg,#2a1260,#070816 45%,#0a2238)"><tr><td align="center" style="padding:24px 14px 32px">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px"><tr><td>
<table role="presentation" cellpadding="0" cellspacing="0"><tr><td><img src="{WEB}icono.png" width="44" height="44" alt="" style="display:block;border-radius:12px"></td><td style="padding-left:12px;{LETRA};font-size:19px;font-weight:600;color:#f1f3ff">Cuevas<b style="color:#29e0ff">Radar</b></td></tr></table>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin-top:20px"><tr><td bgcolor="#3b1d8f" style="background-color:#3b1d8f;background-image:linear-gradient(120deg,#0b5a80,#4a24a8 55%,#9c1f70);border-radius:22px;padding:30px 24px;{LETRA};color:#ffffff">
<div style="font-size:28px;line-height:1.15;font-weight:800;letter-spacing:-.5px;color:#ffffff">{html.escape(titulo)}</div>
<div style="margin-top:12px;font-size:15px;line-height:1.5;color:#e9e6ff">{"Ya está en el PER que marcaste." if len(pers) == 1 else "Ya están en el PER que marcaste." if pers else "Cumplen casi todos los factores de la web."}</div></td></tr></table>
{bloque("Han bajado al PER que pusiste", pers)}{bloque("Hoy pasan a óptima", optimas)}
<div style="margin-top:12px;padding-top:18px;border-top:1px solid #272d63;{LETRA};font-size:13px;line-height:1.55;color:#a9b1dc">{pie}<br><br>{baja} <a href="{WEB}#/cuenta" style="color:#29e0ff">{enlace}</a>.</div>
</td></tr></table></td></tr></table></body></html>'''


def mensaje(de, para, optimas, pers=(), solo=False):
    m = EmailMessage()
    m["From"], m["To"] = f"CuevasRadar <{de}>", para
    if len(pers) == 1:
        asunto = f"{pers[0]['nom']} baja a PER {es(pers[0]['per'], 1)}"
    elif pers:
        asunto = f"{len(pers)} acciones llegan a tu PER"
    else:
        asunto = f"{optimas[0]['nom']} pasa a óptima" if len(optimas) == 1 else f"{len(optimas)} empresas pasan a óptima"
    m["Subject"] = asunto + (" y hay más avisos" if pers and optimas else "")
    pre = lambda x: f"{es(x['p'], 1)} peniques" if x["mon"] == "GBp" else f"{es(x['p'])} {x['mon']}"
    med = lambda x: f" (su mediana {es(x['perh'], 1)})" if x.get("perh") else ""
    fac = lambda x: f"{pre(x)}, cumple {x['c'][0] + x['m'][0]} de {x['c'][1] + x['m'][1]} factores" + (f", PER {es(x['per'], 1)}{med(x)}" if x.get("per") else "")
    lim = lambda x: f"{pre(x)}, PER {es(x['per'], 1)}{med(x)}. Pediste aviso a {es(x['lim'], 1)}"
    pie = "Es un cálculo automático y no una recomendación: no indica que debas comprar, vender ni mantener. Una acción con PER bajo o que sale óptima puede seguir bajando."
    baja = "Para cambiar o quitar estos avisos, entra en Mi cuenta:"
    if solo:
        baja = "Para dejar de recibirlos, borra CORREO_CLAVE en los secretos de GitHub. La web:"
    grupos = [(t, xs, f) for t, xs, f in (("Han bajado al PER que pusiste:", pers, lim), ("Hoy pasan a óptima:", optimas, fac)) if xs]
    m.set_content("\n\n".join(t + "\n" + "\n".join(f"- {x['nom']} ({x['t']}): {f(x)}\n  {WEB}#/t/{x['t']}" for x in xs) for t, xs, f in grupos) + f"\n\n{pie}\n{baja} {WEB}#/cuenta\n")
    m.add_alternative(vistoso(asunto, optimas, pers, pre, pie, baja if solo else "Para cambiar o quitar estos avisos, entra en", "CuevasRadar" if solo else "Mi cuenta"), subtype="html")
    return m


def conecta(de, clave, servidor):
    """Entra en el correo. Si el servidor corta, lo intenta varias veces. Explica el fallo sin enseñar las claves."""
    if not servidor:  # Gmail: la contraseña de aplicación son 16 letras y Google la enseña con espacios
        clave = "".join(clave.split())
        if not (len(clave) == 16 and clave.isascii() and clave.isalpha()):
            sys.exit("CORREO_CLAVE no parece una contraseña de aplicación de Google: deben ser 16 letras")
        if not de.lower().endswith("@gmail.com"):
            print("Ojo: CORREO_USUARIO no termina en @gmail.com")
        if not (de.isascii() and de.count("@") == 1 and len(de.split()) == 1):
            sys.exit("CORREO_USUARIO no parece una dirección de correo")
    for i, puerto in enumerate((465, 587, 465, 587)):  # las dos entradas habituales
        try:
            if puerto == 465:
                s = smtplib.SMTP_SSL(servidor or "smtp.gmail.com", 465, timeout=30)
            else:
                s = smtplib.SMTP(servidor or "smtp.gmail.com", 587, timeout=30)
                s.starttls(context=ssl.create_default_context())
            s.login(de, clave)
            return s
        except smtplib.SMTPAuthenticationError as ex:
            sys.exit(f"El correo rechaza el usuario o la contraseña (código {ex.smtp_code}, puerto {puerto})")
        except (smtplib.SMTPServerDisconnected, OSError) as ex:
            print("El servidor de correo ha cortado:", puerto, type(ex).__name__)
            time.sleep(10 * (i + 1))
    sys.exit("No se ha podido entrar en el correo")


def main():
    prueba = "--prueba" in sys.argv
    if "--estado" in sys.argv:  # solo cuenta, no manda nada. El registro es público: ni correos ni códigos.
        n = Nube(json.loads(os.environ["FIREBASE_CUENTA"]))
        us, vs = n.lista("usuarios", ["verificado", "avisos"]), n.lista("visitas", ["d", "n", "r"])
        print("usuarios registrados:", len(us), "| confirmados:", sum(d.get("verificado") is True for d in us.values()), "| con avisos:", sum(bool(d.get("avisos")) for d in us.values()))
        print("visitas:", int(sum(d.get("n") or 0 for d in vs.values())), "| visitantes distintos:", sum(d.get("r") is False for d in vs.values()))
        return
    cuenta, de, clave = (os.environ.get(k, "").strip() for k in ("FIREBASE_CUENTA", "CORREO_USUARIO", "CORREO_CLAVE"))
    falta = [n for n, v in (("CORREO_USUARIO", de), ("CORREO_CLAVE", clave)) if not v]
    if falta:
        print("Avisos sin configurar. Faltan los secretos:", ", ".join(falta))
        sys.exit(1 if prueba else 0)
    f = Path(os.environ.get("ENTRADAS") or "entradas.json")
    if not prueba and not f.exists():  # actualizar.py solo lo escribe con precios de cierre
        print("Sin precios de cierre: no se avisa")
        return
    todas = json.loads((Path(__file__).resolve().parent.parent / "datos/empresas.json").read_text())["empresas"]
    empresas, personas, enviados, nube = {x["t"]: x for x in todas}, {}, {}, None
    if cuenta:
        nube = Nube(json.loads(cuenta))
        if not prueba:
            nube.olvida_visitas()
        personas = nube.lista("usuarios", ["email", "verificado", "avisos", "fav", "per"])
        enviados = nube.lista("enviados", ["per"])
    envios, mal, bien = [], 0, 0  # (uid, correo, óptimas, por PER, estado nuevo)
    if prueba:
        print("usuarios registrados:", len(personas))
        envios = [(None, de, [x for x in todas if x["e"] == "optimo"][:2], [{**x, "lim": round(x["per"] + 1)} for x in todas if x["per"]][:1], None)]
    else:
        nuevas = json.loads(f.read_text())
        if not cuenta and nuevas:  # aún sin usuarios: solo se avisa al dueño, en su propio correo
            envios = [(None, de, nuevas, [], None)]
        for uid, d in personas.items():
            if not d.get("email") or d.get("verificado") is not True:  # solo a correos confirmados
                continue
            a, sigue, antes = d.get("avisos"), set(d.get("fav") or []), enviados.get(uid, {}).get("per") or {}
            if a not in ("fav", "todas"):  # no quiere ningún correo
                continue
            optimas = [x for x in nuevas if a == "todas" or (a == "fav" and x["t"] in sigue)]
            pers, queda = por_per({t: v for t, v in (d.get("per") or {}).items() if isinstance(v, float) and v > 0}, antes, empresas)
            if optimas or pers:
                envios.append((uid, d["email"], optimas, pers, queda if queda != antes else None))
            elif queda != antes:
                nube.guarda_enviados(uid, queda)
    if not envios:
        print("Hoy no hay nada que avisar")
        return
    with conecta(de, clave, os.environ.get("CORREO_SERVIDOR", "").strip()) as s:
        for uid, para, optimas, pers, queda in envios:
            try:
                s.send_message(mensaje(de, para, optimas, pers, solo=not cuenta))
                bien += 1
                if queda is not None:
                    nube.guarda_enviados(uid, queda)
            except Exception as ex:  # sin detalles: el registro es público
                mal += 1
                print("Un aviso ha fallado:", type(ex).__name__)
    print("correos enviados:", bien)
    sys.exit(1 if mal else 0)


if __name__ == "__main__":
    main()
