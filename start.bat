@echo off
cd /d "%~dp0"
where python >nul 2>&1
if errorlevel 1 goto launcher
python serve.py --open
goto done
:launcher
py -3 serve.py --open
:done
if errorlevel 1 pause
