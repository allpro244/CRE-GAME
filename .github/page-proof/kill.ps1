param($kind)
Get-CimInstance Win32_Process -Filter "Name='msedgewebview2.exe'" | Where-Object { if ($kind -eq "browser") { $_.CommandLine -notmatch '--type=' } else { $_.CommandLine -match "--type=$kind" } } | ForEach-Object { Stop-Process -Id $_.ProcessId -Force }
