@echo off
cd /d "%~dp0"
set PORT=8788
where python >nul 2>nul
if errorlevel 1 goto nopython
python server.py --port %PORT% --open
if errorlevel 1 pause
goto :eof

:nopython
echo Python 3 was not found.
echo Please install Python 3 and run this script again.
echo You can also open index.html directly, but folder writing and local backups will be unavailable.
start "" "%~dp0index.html"
pause
