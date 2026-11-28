#!/bin/sh
# SeaCure (Mac and Linux): double-click (on Mac) or run ./open_webapp.command to open the webapp.
# Starts a small local server on port 8792 and opens the browser.
# Keep the terminal window open while using the webapp; close it to stop the server.

cd "$(dirname "$0")" || exit 1

PY=$(command -v python3 || command -v python)
if [ -z "$PY" ]; then
  echo "Python not found. Install it from https://www.python.org/downloads/ and try again."
  exit 1
fi

echo "SeaCure: http://localhost:8792"
echo "Close this window to stop the server."
(sleep 2; open "http://localhost:8792" 2>/dev/null || xdg-open "http://localhost:8792" 2>/dev/null) &
exec "$PY" -m http.server 8792 --bind 127.0.0.1 --directory webapp
