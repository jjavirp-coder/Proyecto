#!/usr/bin/env bash
# Trae o guarda la base de datos en la publicación «base-datos» del repositorio.
# Hay dos copias: bolsa.db.gz (la última) y bolsa-anterior.db.gz.
set -euo pipefail
cd "$RUNNER_TEMP"
R=(-R "$GITHUB_REPOSITORY")
lista() { gh api "repos/$GITHUB_REPOSITORY/releases/tags/base-datos" --jq '.assets[] | select(.state=="uploaded") | .name'; }
sana() { python3 - "$1" <<'P'
import sqlite3, sys
d = sqlite3.connect(sys.argv[1])
assert d.execute("PRAGMA quick_check").fetchone()[0] == "ok"
assert d.execute("SELECT count(*) FROM precios").fetchone()[0] >= 0
P
}

if [ "$1" = trae ]; then
  if ! hay=$(lista 2>error.txt); then
    grep -q "HTTP 404" error.txt || { cat error.txt; exit 1; }
    echo "Todavía no hay base de datos: se crea nueva"; touch traida; exit 0
  fi
  [ -n "$hay" ] || { echo "Publicación vacía: se crea nueva"; touch traida; exit 0; }
  for f in bolsa bolsa-anterior; do
    grep -qx "$f.db.gz" <<<"$hay" || continue
    if gh release download base-datos "${R[@]}" -p "$f.db.gz" --clobber && gunzip -c "$f.db.gz" > bolsa.db && sana bolsa.db; then
      cp -f "$f.db.gz" previa.db.gz; touch traida; ls -l bolsa.db; exit 0
    fi
    echo "La copia $f no vale"
  done
  echo "Hay base publicada pero no se ha podido leer: se para para no pisarla"; exit 1
fi

# guarda
[ -f traida ] && [ -f bolsa.db ] || { echo "Nada que guardar"; exit 0; }
sana bolsa.db
filas() { python3 -c "import sqlite3,sys; print(sqlite3.connect(sys.argv[1]).execute('SELECT count(*) FROM precios').fetchone()[0])" "$1"; }
if [ -f previa.db.gz ]; then
  gunzip -c previa.db.gz > previa.db
  if [ "$(filas bolsa.db)" -lt $(( $(filas previa.db) * 9 / 10 )) ]; then echo "La base nueva tiene muchos menos datos: no se guarda"; exit 1; fi
  rm previa.db
else
  gh release view base-datos "${R[@]}" --json tagName >/dev/null 2>&1 || gh release create base-datos "${R[@]}" --latest=false --target "$GITHUB_SHA" \
    --title "Base de datos de bolsa" --notes "Copia de la base de datos de CuevasRadar (SQLite). Se actualiza sola cada noche."
fi
gzip -c bolsa.db > nueva.db.gz
# Primero la anterior: así siempre queda una copia entera, aunque se corte la subida.
if [ -f previa.db.gz ]; then mv previa.db.gz bolsa-anterior.db.gz; gh release upload base-datos bolsa-anterior.db.gz "${R[@]}" --clobber; fi
mv nueva.db.gz bolsa.db.gz
gh release upload base-datos bolsa.db.gz "${R[@]}" --clobber
ls -l bolsa.db bolsa.db.gz
