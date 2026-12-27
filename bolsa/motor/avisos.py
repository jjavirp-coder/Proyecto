"""Manda un correo con las empresas que entran hoy en «Momento óptimo» a quien lo ha pedido.

Secretos: FIREBASE_CUENTA (JSON de la cuenta de servicio), CORREO_USUARIO (una cuenta de Gmail) y
CORREO_CLAVE (contraseña de aplicación de esa cuenta). Los registros son públicos: aquí no se imprime ningún correo.
"""
import html, json, os, smtplib, sys
from email.message import EmailMessage
from pathlib import Path

WEB = "https://jjavirp-coder.github.io/Proyecto/bolsa/"


def usuarios(cuenta):
    from google.auth.transport.requests import AuthorizedSession
    from google.oauth2 import service_account
    cred = service_account.Credentials.from_service_account_info(cuenta, scopes=["https://www.googleapis.com/auth/datastore"])
    s, pagina = AuthorizedSession(cred), ""
    while True:
        r = s.get(f"https://firestore.googleapis.com/v1/projects/{cuenta['project_id']}/databases/(default)/documents/usuarios",
                  params={"pageSize": 300, "pageToken": pagina, "mask.fieldPaths": ["email", "avisos", "fav"]}, timeout=30)
        r.raise_for_status()
        d = r.json()
        for x in d.get("documents", []):
            c = x.get("fields", {})
            yield (c.get("email", {}).get("stringValue"), c.get("avisos", {}).get("stringValue", ""),
                   {v.get("stringValue") for v in c.get("fav", {}).get("arrayValue", {}).get("values", [])})
        pagina = d.get("nextPageToken")
        if not pagina:
            return


def es(v, d=2):
    return f"{v:,.{d}f}".replace(",", " ").replace(".", ",").replace(" ", ".")


def mensaje(de, para, xs):
    m = EmailMessage()
    m["From"], m["To"] = f"CuevasRadar <{de}>", para
    m["Subject"] = f"{xs[0]['nom']} entra en momento óptimo" if len(xs) == 1 else f"{len(xs)} empresas entran en momento óptimo"
    pre = lambda x: f"{es(x['p'], 1)} peniques" if x["mon"] == "GBp" else f"{es(x['p'])} {x['mon']}"
    fac = lambda x: f"cumple {x['c'][0] + x['m'][0]} de {x['c'][1] + x['m'][1]} factores"
    per = lambda x: f", PER {es(x['per'], 1)} (su mediana {es(x['perh'], 1)})" if x.get("per") and x.get("perh") else ""
    pie = "Es un cálculo automático, no una recomendación personal de inversión. Una acción en momento óptimo puede bajar."
    baja = "Para dejar de recibir estos avisos, cámbialo en Mi cuenta:"
    m.set_content("\n".join(f"- {x['nom']} ({x['t']}): {pre(x)}, {fac(x)}{per(x)}\n  {WEB}#/t/{x['t']}" for x in xs) + f"\n\n{pie}\n{baja} {WEB}#/cuenta\n")
    filas = "".join(f'<tr><td style="padding:12px 0;border-top:1px solid #ddd"><a href="{WEB}#/t/{html.escape(x["t"])}" style="color:#4b2fc9;font-weight:bold">{html.escape(x["nom"])}</a> ({html.escape(x["t"])})<br>{pre(x)}, {fac(x)}{per(x)}</td></tr>' for x in xs)
    m.add_alternative(f'<div style="font:16px/1.5 Arial,sans-serif;color:#1a1c33;max-width:560px"><p>Hoy entran en momento óptimo:</p><table style="width:100%;border-collapse:collapse">{filas}</table><p style="font-size:13px;color:#555">{pie}<br>{baja} <a href="{WEB}#/cuenta">Mi cuenta</a>.</p></div>', subtype="html")
    return m


def main():
    prueba = "--prueba" in sys.argv
    cuenta, de, clave = (os.environ.get(k, "").strip() for k in ("FIREBASE_CUENTA", "CORREO_USUARIO", "CORREO_CLAVE"))
    falta = [n for n, v in (("FIREBASE_CUENTA", cuenta), ("CORREO_USUARIO", de), ("CORREO_CLAVE", clave)) if not v]
    if falta:
        print("Avisos sin configurar. Faltan los secretos:", ", ".join(falta))
        sys.exit(1 if prueba else 0)
    if prueba:
        todas = json.loads((Path(__file__).resolve().parent.parent / "datos/empresas.json").read_text())["empresas"]
        xs = [x for x in todas if x["e"] == "optimo"][:3]
        print("usuarios registrados:", sum(1 for _ in usuarios(json.loads(cuenta))))
        envios = [(de, xs)] if xs else []
    else:
        f = Path(os.environ["ENTRADAS"])
        xs = json.loads(f.read_text()) if f.exists() else []
        if not xs:
            print("Hoy no entra ninguna: no se envía nada")
            return
        envios = [(c, suyas) for c, a, fav in usuarios(json.loads(cuenta))
                  if c and a in ("todas", "fav") and (suyas := [x for x in xs if a == "todas" or x["t"] in fav])]
    if not envios:
        print("Nadie a quien avisar")
        return
    mal = 0
    with smtplib.SMTP_SSL("smtp.gmail.com", 465, timeout=30) as s:
        s.login(de, clave.replace(" ", ""))
        for para, suyas in envios:
            try:
                s.send_message(mensaje(de, para, suyas))
            except smtplib.SMTPException as ex:
                mal += 1
                print("Un envío ha fallado:", type(ex).__name__)
    print("correos enviados:", len(envios) - mal)
    sys.exit(1 if mal else 0)


if __name__ == "__main__":
    main()
