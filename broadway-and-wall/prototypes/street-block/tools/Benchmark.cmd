@echo off
setlocal DisableDelayedExpansion
title Broadway and Wall - PC benchmark
echo Starting Great City / Metropolis - Low through Ultra
echo Leave this window open. The game may take a few minutes to load.
pushd "%~dp0"
if errorlevel 1 goto folder_error
if not exist ".\bench.ps1" goto missing
if not exist ".\GodotPanelsTest.exe" goto missing
powershell.exe -NoProfile -ExecutionPolicy Bypass -File ".\bench.ps1" -Only rust
set "result=%errorlevel%"
if not "%result%"=="0" echo Benchmark stopped. Please send the error shown above.
popd
pause
exit /b %result%

:missing
echo Missing bench.ps1 or GodotPanelsTest.exe. Extract the entire game ZIP first.
popd
pause
exit /b 1

:folder_error
echo Could not open the game folder. Extract the entire ZIP to a local folder.
pause
exit /b 1
