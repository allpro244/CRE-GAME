@echo off
setlocal DisableDelayedExpansion
pushd "%~dp0" || goto missing
if not exist "bench.ps1" goto missing
if not exist "GodotPanelsTest.exe" goto missing
echo Great City / Metropolis - click test. It moves the mouse itself: hands off until DONE - about 5 minutes, 12 at most
powershell.exe -NoProfile -ExecutionPolicy Bypass -File "%CD%\bench.ps1" -Clicks
set "result=%errorlevel%"
popd
pause
exit /b %result%

:missing
echo Choose Extract All on the downloaded ZIP, then open Clicks.cmd in the extracted folder.
pause
exit /b 1
