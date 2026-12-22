# What the stand-in run left behind, checked. Any "NO" fails the job.
param([string]$Folder, [string]$Mode, [string]$Out)
$bad = 0
function Is([string]$what, $yes) { if ($yes) { "yes  $what" } else { "NO   $what"; $script:bad++ } }
$zips = @(Get-ChildItem -LiteralPath $Folder -Filter "bench-*.zip")
Is "one zip was written" ($zips.Count -eq 1)
$text = Get-Content -LiteralPath $Out -Raw
Is "the window ends with DONE and the zip's full path" ($text -match [regex]::Escape("DONE. Send this file back: $($zips[0].FullName)"))
Expand-Archive -LiteralPath $zips[0].FullName -DestinationPath "$env:RUNNER_TEMP\got" -Force
$got = "$env:RUNNER_TEMP\got"
Get-ChildItem $got | Format-Table Name, Length | Out-String
Get-Content "$got\launcher.log"
$l = Get-Content "$got\launcher.json" -Raw | ConvertFrom-Json
$pc = Get-Content "$got\pc.json" -Raw | ConvertFrom-Json
$l | ConvertTo-Json -Depth 5; $pc | ConvertTo-Json
Is "the build is named" ($pc.build -eq "proof")
$want = @{ normal = @(1, "", ""); hang = @(2, "months", "hung"); crash = @(2, "graphics", "crashed") }[$Mode]
Is "$($want[0]) game(s) started" (@($l.runs).Count -eq $want[0])
foreach ($p in "start", "months", "graphics", "clicks") {
  if ($p -eq $want[1]) { Is "$p says why it is missing" ($l.parts.$p -match $want[2]) } else { Is "$p is ok" ($l.parts.$p -eq "ok") }
}
$last = Get-Content "$got\run$($want[0]).json" -Raw | ConvertFrom-Json
Is "the game was back in front after another window covered it" ($last.page.front_after_clicks)
Is "25 clicks landed on their spots" (@($last.page.clicks | Where-Object { $_.downs -eq 1 -and $_.ups -eq 1 -and $_.hit }).Count -eq 25)
$c = Import-Csv "$got\run$($want[0]).clicks.csv"
Is "25 clicks timed by the launcher" (@($c | Where-Object { $_.status -eq "ok" -and [double]$_.up_ms -gt [double]$_.down_ms }).Count -eq 25)
$s = Import-Csv "$got\run1.samples.csv"
Is "memory was sampled ($(@($s).Count) readings)" (@($s | Where-Object { [double]$_.game_private_mb -gt 1 -and $_.sys_cpu_pct }).Count -ge 5)
exit $bad
