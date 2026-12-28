param([string]$Url, [string]$Out, [int]$Wait = 20, [int]$Port = 9333, [int]$W = 1400, [int]$H = 900)
$edge = "C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe"
$prof = Join-Path $env:TEMP ("cdp-prof-" + $Port)
$p = Start-Process $edge -ArgumentList @("--headless=new","--disable-gpu","--use-angle=swiftshader","--enable-unsafe-swiftshader","--remote-debugging-port=$Port","--user-data-dir=$prof","--window-size=$W,$H","--no-first-run","--no-default-browser-check","--inprivate","--disable-sync","--disable-extensions","--disable-features=msImplicitSignin,msEdgeSyncConsent","about:blank") -PassThru
try {
  $tabs = $null
  for ($i = 0; $i -lt 30 -and -not $tabs; $i++) { Start-Sleep -Milliseconds 500; try { $tabs = Invoke-RestMethod "http://127.0.0.1:$Port/json" } catch {} }
  $ws_url = ($tabs | Where-Object { $_.type -eq 'page' } | Select-Object -First 1).webSocketDebuggerUrl
  $ws = New-Object System.Net.WebSockets.ClientWebSocket
  $ct = [Threading.CancellationToken]::None
  $ws.ConnectAsync([Uri]$ws_url, $ct).Wait()
  $script:id = 0
  function Send-Cdp($method, $params) {
    $script:id++
    $msg = @{ id = $script:id; method = $method; params = $params } | ConvertTo-Json -Compress -Depth 5
    $bytes = [Text.Encoding]::UTF8.GetBytes($msg)
    $ws.SendAsync([ArraySegment[byte]]::new($bytes), 'Text', $true, $ct).Wait()
    $want = $script:id
    while ($true) {
      $sb = New-Object Text.StringBuilder
      do {
        $buf = New-Object byte[] 1048576
        $r = $ws.ReceiveAsync([ArraySegment[byte]]::new($buf), $ct).Result
        [void]$sb.Append([Text.Encoding]::UTF8.GetString($buf, 0, $r.Count))
      } while (-not $r.EndOfMessage)
      $obj = $sb.ToString() | ConvertFrom-Json
      if ($obj.id -eq $want) { return $obj }
      if ($obj.method -eq 'Runtime.consoleAPICalled' -or $obj.method -eq 'Runtime.exceptionThrown') { Write-Output ("CONSOLE: " + ($sb.ToString().Substring(0, [Math]::Min(300, $sb.Length)))) }
    }
  }
  [void](Send-Cdp 'Runtime.enable' @{})
  [void](Send-Cdp 'Emulation.setDeviceMetricsOverride' @{ width = $W; height = $H; deviceScaleFactor = 1; mobile = $false })
  [void](Send-Cdp 'Page.navigate' @{ url = $Url })
  Start-Sleep -Seconds $Wait
  $res = Send-Cdp 'Page.captureScreenshot' @{ format = 'png' }
  [IO.File]::WriteAllBytes($Out, [Convert]::FromBase64String($res.result.data))
  "saved $Out"
} finally {
  Stop-Process -Id $p.Id -Force -ErrorAction SilentlyContinue
  Get-CimInstance Win32_Process -Filter "Name='msedge.exe'" | Where-Object { $_.CommandLine -like "*cdp-prof-$Port*" } | ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }
}
