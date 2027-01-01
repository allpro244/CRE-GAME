@echo off
setlocal DisableDelayedExpansion
title Broadway and Wall benchmark
pushd "%~dp0" || goto missing
if not exist "support\bench.ps1" goto missing
if not exist "Broadway and Wall.exe" goto missing
powershell.exe -NoProfile -ExecutionPolicy Bypass -File "%CD%\support\bench.ps1"
set "result=%errorlevel%"
popd
pause
exit /b %result%

:missing
echo Choose Extract All on the downloaded ZIP, then open Benchmark.cmd in the extracted folder.
pause
exit /b 1
