@echo off
setlocal
pushd "%~dp0"
py -3 --version >nul 2>nul
if errorlevel 1 goto usepython
py -3 "scripts\serve-dashboard.py" --open
goto finished
:usepython
python "scripts\serve-dashboard.py" --open
:finished
if errorlevel 1 pause
popd
