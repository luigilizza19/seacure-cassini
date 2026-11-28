@echo off
rem SeaCure (Windows): doppio clic per aprire la webapp.
rem Avvia un piccolo server locale sulla porta 8792 e apre il browser.
rem Tenere aperta questa finestra mentre si usa la webapp; chiuderla per spegnere il server.

cd /d "%~dp0"

set PY=
python --version >nul 2>nul && set PY=python
if not defined PY (py --version >nul 2>nul && set PY=py)
if not defined PY (
  echo Python non trovato. Installarlo da https://www.python.org/downloads/ e riprovare.
  pause
  exit /b 1
)

echo SeaCure: http://localhost:8792
echo Chiudere questa finestra per spegnere il server.
start "" /min cmd /c "timeout /t 2 /nobreak >nul & start http://localhost:8792"
%PY% -m http.server 8792 --bind 127.0.0.1 --directory webapp
pause
