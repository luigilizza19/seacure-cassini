#!/bin/sh
# SeaCure (Mac e Linux): doppio clic (su Mac) o ./open_webapp.command per aprire la webapp.
# Avvia un piccolo server locale sulla porta 8792 e apre il browser.
# Tenere aperta la finestra del terminale mentre si usa la webapp; chiuderla per spegnere il server.

cd "$(dirname "$0")" || exit 1

PY=$(command -v python3 || command -v python)
if [ -z "$PY" ]; then
  echo "Python non trovato. Installarlo da https://www.python.org/downloads/ e riprovare."
  exit 1
fi

echo "SeaCure: http://localhost:8792"
echo "Chiudere questa finestra per spegnere il server."
(sleep 2; open "http://localhost:8792" 2>/dev/null || xdg-open "http://localhost:8792" 2>/dev/null) &
exec "$PY" -m http.server 8792 --bind 127.0.0.1 --directory webapp
