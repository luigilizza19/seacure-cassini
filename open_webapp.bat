@echo off
rem SeaCure (Windows): double-click to open the webapp.
rem Starts a small local server on port 8792 and opens the browser.
rem Keep this window open while using the webapp; close it to stop the server.

cd /d "%~dp0"

set PY=
python --version >nul 2>nul && set PY=python
if not defined PY (py --version >nul 2>nul && set PY=py)
if not defined PY (
  echo Python not found. Install it from https://www.python.org/downloads/ and try again.
  pause
  exit /b 1
)

echo SeaCure: http://localhost:8792
echo Close this window to stop the server.
start "" /min cmd /c "timeout /t 2 /nobreak >nul & start http://localhost:8792"
%PY% -m http.server 8792 --bind 127.0.0.1 --directory webapp
pause
