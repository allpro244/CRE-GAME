# TEMPORARY, never merged: starts the packaged game as an ordinary user and plays it (play.mjs).
param([string]$Zip, [string]$Mode, [string]$Seed, [string]$Years)
$ErrorActionPreference = "Continue"; $ProgressPreference = "SilentlyContinue"
New-Item -ItemType Directory C:\proof -Force | Out-Null; Expand-Archive $Zip C:\proof\game; Get-Content C:\proof\game\support\build.txt
$exe = (Get-ChildItem C:\proof\game -Filter *.exe)[0].FullName; $name = [IO.Path]::GetFileNameWithoutExtension($exe)
$pw = ConvertTo-SecureString ("Pr00f-" + [guid]::NewGuid().ToString("N").Substring(0, 12)) -AsPlainText -Force
New-LocalUser player -Password $pw | Out-Null; Add-LocalGroupMember Users player -ErrorAction SilentlyContinue
$cred = New-Object Management.Automation.PSCredential("$env:COMPUTERNAME\player", $pw)
"@echo off`r`nset WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS=--remote-debugging-port=9222 --remote-allow-origins=*`r`nset RUST_BACKTRACE=1`r`ncd /d C:\proof\game`r`n`"$exe`" --rendering-method dummy > C:\proof\out.txt 2> C:\proof\err.txt`r`necho exit %ERRORLEVEL% > C:\proof\exit.txt" | Set-Content C:\proof\go.cmd
icacls C:\proof /grant "player:(OI)(CI)F" /T /Q | Out-Null
$p = Start-Process -FilePath C:\proof\go.cmd -WorkingDirectory C:\proof -Credential $cred -LoadUserProfile -PassThru
Start-Sleep 10
node .github\long-game\play.mjs $Mode $Seed $Years C:\proof\rows.jsonl
"game still running: $([bool](Get-Process $name -ErrorAction SilentlyContinue))"
Get-CimInstance Win32_Process -Filter "Name='msedgewebview2.exe'" | Where-Object { $_.CommandLine -match "type=renderer" } | ForEach-Object { "RENDERER flags: $([regex]::Match($_.CommandLine, '--js-flags=\S+').Value)" }
Start-Sleep 5
if (Test-Path C:\proof\exit.txt) { Get-Content C:\proof\exit.txt }
"---- err.txt"; Get-Content C:\proof\err.txt -Tail 60
"---- out.txt"; Get-Content C:\proof\out.txt -Tail 40
"---- Windows' own error records"
Get-WinEvent -FilterHashtable @{ LogName = "Application"; ProviderName = "Application Error", "Windows Error Reporting"; StartTime = (Get-Date).AddHours(-3) } -ErrorAction SilentlyContinue | Where-Object { $_.Message -match "GodotPanels|msedgewebview2" } | ForEach-Object { $_.TimeCreated; $_.Message }
"---- the game's own logs"; Get-ChildItem C:\Users\player\AppData\Roaming\Godot -Recurse -Filter *.log -ErrorAction SilentlyContinue | ForEach-Object { "$($_.FullName) $($_.Length)" }
Get-Process $name -ErrorAction SilentlyContinue | Stop-Process -Force
New-Item -ItemType Directory got | Out-Null; Copy-Item C:\proof\rows.jsonl, C:\proof\err.txt, C:\proof\out.txt got -ErrorAction SilentlyContinue
Get-ChildItem C:\Users\player\AppData\Roaming\Godot -Recurse -Filter *.log -ErrorAction SilentlyContinue | Copy-Item -Destination got
exit 0
