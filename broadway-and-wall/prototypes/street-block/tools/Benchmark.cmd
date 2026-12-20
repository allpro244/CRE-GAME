@echo off
setlocal
pushd "%~dp0" || exit /b 1
echo Great City / Metropolis - native engine - Low through Ultra
powershell.exe -NoProfile -ExecutionPolicy Bypass -File ".\bench.ps1" -Only rust
set "result=%errorlevel%"
popd
pause
exit /b %result%
