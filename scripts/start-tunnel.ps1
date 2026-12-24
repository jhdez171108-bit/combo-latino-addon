$root = Split-Path -Parent $PSScriptRoot
$log = Join-Path $root 'tunnel.log'
$out = Join-Path $root 'tunnel.out'
if (Test-Path $log) { Remove-Item $log -Force }
if (Test-Path $out) { Remove-Item $out -Force }
$port = 7000
$busy = Get-NetTCPConnection -LocalPort $port -State Listen -ErrorAction SilentlyContinue
if (-not $busy) {
  Start-Process -FilePath 'node' -ArgumentList 'src/server.mjs' -WorkingDirectory $root -WindowStyle Hidden -RedirectStandardOutput (Join-Path $root 'server.log') -RedirectStandardError (Join-Path $root 'server.err.log')
  Start-Sleep -Seconds 2
}
Start-Process -FilePath (Join-Path $root 'bin\cloudflared.exe') -ArgumentList 'tunnel','--url',"http://127.0.0.1:$port",'--no-autoupdate' -WorkingDirectory $root -WindowStyle Hidden -RedirectStandardError $log -RedirectStandardOutput $out
$url = ''
for ($i = 0; $i -lt 40; $i++) {
  Start-Sleep -Milliseconds 700
  if (Test-Path $log) {
    $m = Select-String -Path $log -Pattern 'https://[a-z0-9-]+\.trycloudflare\.com' -ErrorAction SilentlyContinue | Select-Object -First 1
    if ($m) { $url = $m.Matches[0].Value; break }
  }
}
if ($url) { "MANIFEST: $url/manifest.json" } else { "no se pudo leer la URL del tunel; revisar $log" }
