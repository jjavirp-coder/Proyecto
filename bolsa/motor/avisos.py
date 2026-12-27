"""Manda por correo los avisos que ha pedido cada persona: PER por debajo de su límite y entradas en «Momento óptimo».

Secretos: FIREBASE_CUENTA (JSON de la cuenta de servicio), CORREO_USUARIO, CORREO_CLAVE
(en Gmail, una contraseña de aplicación) y, si no es Gmail, CORREO_SERVIDOR (por ejemplo smtp.hostinger.com).
Sin FIREBASE_CUENTA no hay usuarios: solo se avisa a CORREO_USUARIO de los momentos óptimos. Los registros son públicos: aquí no se imprime ningún correo.
"""
import html, json, os, smtplib, ssl, sys, time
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


def mensaje(de, para, optimas, pers=(), solo=False):
    m = EmailMessage()
    m["From"], m["To"] = f"CuevasRadar <{de}>", para
    if len(pers) == 1:
        asunto = f"{pers[0]['nom']} baja a PER {es(pers[0]['per'], 1)}"
    elif pers:
        asunto = f"{len(pers)} acciones llegan a tu PER"
    else:
        asunto = f"{optimas[0]['nom']} entra en momento óptimo" if len(optimas) == 1 else f"{len(optimas)} empresas entran en momento óptimo"
    m["Subject"] = asunto + (" y hay más avisos" if pers and optimas else "")
    pre = lambda x: f"{es(x['p'], 1)} peniques" if x["mon"] == "GBp" else f"{es(x['p'])} {x['mon']}"
    med = lambda x: f" (su mediana {es(x['perh'], 1)})" if x.get("perh") else ""
    fac = lambda x: f"{pre(x)}, cumple {x['c'][0] + x['m'][0]} de {x['c'][1] + x['m'][1]} factores" + (f", PER {es(x['per'], 1)}{med(x)}" if x.get("per") else "")
    lim = lambda x: f"{pre(x)}, PER {es(x['per'], 1)}{med(x)}. Pediste aviso a {es(x['lim'], 1)}"
    pie = "Es un cálculo automático, no una recomendación personal de inversión. Un PER bajo o un momento óptimo no impiden que siga bajando."
    baja = "Para cambiar o quitar estos avisos, entra en Mi cuenta:"
    if solo:
        baja = "Para dejar de recibirlos, borra CORREO_CLAVE en los secretos de GitHub. La web:"
    grupos = [(t, xs, f) for t, xs, f in (("Han bajado al PER que pusiste:", pers, lim), ("Hoy entran en momento óptimo:", optimas, fac)) if xs]
    m.set_content("\n\n".join(t + "\n" + "\n".join(f"- {x['nom']} ({x['t']}): {f(x)}\n  {WEB}#/t/{x['t']}" for x in xs) for t, xs, f in grupos) + f"\n\n{pie}\n{baja} {WEB}#/cuenta\n")
    fila = lambda x, f: f'<tr><td style="padding:12px 0;border-top:1px solid #ddd"><a href="{WEB}#/t/{html.escape(x["t"])}" style="color:#4b2fc9;font-weight:bold">{html.escape(x["nom"])}</a> ({html.escape(x["t"])})<br>{f(x)}</td></tr>'
    cuerpo = "".join(f'<p style="margin-top:24px">{t}</p><table style="width:100%;border-collapse:collapse">{"".join(fila(x, f) for x in xs)}</table>' for t, xs, f in grupos)
    m.add_alternative(f'<div style="font:16px/1.5 Arial,sans-serif;color:#1a1c33;max-width:560px">{cuerpo}<p style="font-size:13px;color:#555">{pie}<br>{baja} <a href="{WEB}#/cuenta">{"CuevasRadar" if solo else "Mi cuenta"}</a>.</p></div>', subtype="html")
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
    cuenta, de, clave = (os.environ.get(k, "").strip() for k in ("FIREBASE_CUENTA", "CORREO_USUARIO", "CORREO_CLAVE"))
    falta = [n for n, v in (("CORREO_USUARIO", de), ("CORREO_CLAVE", clave)) if not v]
    if falta:
        print("Avisos sin configurar. Faltan los secretos:", ", ".join(falta))
        sys.exit(1 if prueba else 0)
    todas = json.loads((Path(__file__).resolve().parent.parent / "datos/empresas.json").read_text())["empresas"]
    empresas, personas, enviados, nube = {x["t"]: x for x in todas}, {}, {}, None
    if cuenta:
        nube = Nube(json.loads(cuenta))
        personas = nube.lista("usuarios", ["email", "verificado", "avisos", "fav", "per"])
        enviados = nube.lista("enviados", ["per"])
    envios, mal, bien = [], 0, 0  # (uid, correo, óptimas, por PER, estado nuevo)
    if prueba:
        print("usuarios registrados:", len(personas))
        envios = [(None, de, [x for x in todas if x["e"] == "optimo"][:2], [{**x, "lim": round(x["per"] + 1)} for x in todas if x["per"]][:1], None)]
    else:
        f = Path(os.environ["ENTRADAS"])
        nuevas = json.loads(f.read_text()) if f.exists() else []
        if not cuenta and nuevas:  # aún sin usuarios: solo se avisa al dueño, en su propio correo
            envios = [(None, de, nuevas, [], None)]
        for uid, d in personas.items():
            if not d.get("email") or d.get("verificado") is not True:  # solo a correos confirmados
                continue
            a, sigue, antes = d.get("avisos"), set(d.get("fav") or []), enviados.get(uid, {}).get("per") or {}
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
