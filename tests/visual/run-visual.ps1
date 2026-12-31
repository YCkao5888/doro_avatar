# Visual regression sampler: headless Edge + DevTools, no npm. See the header of
# contact-sheet.html for query parameters and the definition of every number.
#
#   Whole suite:  powershell -ExecutionPolicy Bypass -File tests/visual/run-visual.ps1 -Origin http://localhost:5173 -OutDir artifacts/doro/round1/after
#   Some cases:   ... -OutDir <dir> -Only headache,wave-helm-club
#   One case:     ... -OutDir <dir> -Name try1 -Query "action=headache&phase=0,0.5,1&equip=handR:club"
#
# Cases run on the real GPU (d3d11, quality=high). Cases with "renderer": "soft" use
# SwiftShader (quality=low). One Edge per worker is reused for all its cases; GPU cases
# are split over ports 9341/9342, software cases use 9343.
# The workers run one after another; -Parallel runs them side by side (faster, but heavy).
# Existing files are never overwritten unless -Force is given.
# The page must exist under the origin: for a frozen copy, copy tests/visual/contact-sheet.html into it.
param(
  [string]$Origin = "http://localhost:5173",
  [Parameter(Mandatory = $true)][string]$OutDir,
  [string]$Suite = "", [string]$Only = "",
  [string]$Name = "", [string]$Query = "", [switch]$Soft,
  [int]$Port = 9341, [int]$TimeoutSec = 90, [switch]$Force, [switch]$Parallel, [switch]$Worker
)
$ErrorActionPreference = "Stop"
if (-not $Suite) { $Suite = Join-Path $PSScriptRoot "suite-headache.json" }
$edge = @("${env:ProgramFiles(x86)}\Microsoft\Edge\Application\msedge.exe", "$env:ProgramFiles\Microsoft\Edge\Application\msedge.exe") | Where-Object { Test-Path $_ } | Select-Object -First 1
if (-not $edge) { throw "Edge not found" }
$OutDir = $ExecutionContext.SessionState.Path.GetUnresolvedProviderPathFromPSPath($OutDir)
[void](New-Item -ItemType Directory -Force $OutDir)
$utf8 = New-Object Text.UTF8Encoding $false

if ($Query) { if (-not $Name) { throw "-Query needs -Name" }; $cases = @([pscustomobject]@{ name = $Name; query = $Query }) }
else {
  $cases = @((Get-Content $Suite -Raw -Encoding utf8 | ConvertFrom-Json).cases)
  if ($Only) {
    $want = @($Only -split ','); $cases = @($cases | Where-Object { $want -contains $_.name })
    if ($cases.Count -ne $want.Count) { throw "unknown case in -Only: $Only" }
  }
}

if (-not $Worker) {
  if (-not $Force) { foreach ($c in $cases) { $f = Join-Path $OutDir ($c.name + ".png"); if (Test-Path $f) { throw "$f exists (use another -OutDir, or -Force)" } } }
  # which code was sampled (line endings ignored: a checkout may use CRLF)
  $hashes = [ordered]@{}
  $sha = [Security.Cryptography.SHA256]::Create(); $wc = New-Object Net.WebClient; $wc.Encoding = $utf8
  foreach ($p in "character/doro/character.json", "character/packs/actions.basic.json", "character/packs/equipment.basic.json", "packages/core/animation.js", "packages/core/avatar.js", "packages/core/face.js", "packages/renderer-2d/svg-renderer.js", "packages/renderer-3d/three-renderer.js", "tests/visual/contact-sheet.html") {
    $hashes[$p] = ([BitConverter]::ToString($sha.ComputeHash($utf8.GetBytes($wc.DownloadString("$Origin/$p").Replace("`r`n", "`n")))) -replace '-', '').Substring(0, 16).ToLower()
  }
  $manifest = @{ origin = $Origin; time = (Get-Date).ToString("s"); edge = (Get-Item $edge).VersionInfo.ProductVersion; sha256 = $hashes; cases = @($cases | ForEach-Object { $_.name }) }
  [IO.File]::WriteAllText((Join-Path $OutDir ("manifest-" + (Get-Date).ToString("yyyyMMdd-HHmmss") + ".json")), ($manifest | ConvertTo-Json -Depth 5), $utf8)

  if (-not $Query) {
    $softCases = @($cases | Where-Object { $_.renderer -eq 'soft' }); $gpu = @($cases | Where-Object { $_.renderer -ne 'soft' })
    $groups = @(@(), @(), $softCases)
    for ($i = 0; $i -lt $gpu.Count; $i++) { $groups[$i % 2] += $gpu[$i] }
    $sw = [Diagnostics.Stopwatch]::StartNew(); $jobs = @()
    for ($g = 0; $g -lt 3; $g++) {
      if (-not $groups[$g].Count) { continue }
      $log = Join-Path $env:TEMP ("doro-qa-" + [guid]::NewGuid().ToString("N") + ".log")
      $a = "-NoProfile -ExecutionPolicy Bypass -File `"$PSCommandPath`" -Worker -Force -Origin $Origin -OutDir `"$OutDir`" -Suite `"$Suite`" -Port $($Port + $g) -TimeoutSec $TimeoutSec -Only $((@($groups[$g] | ForEach-Object { $_.name })) -join ',')"
      if ($g -eq 2) { $a += " -Soft" }
      $jobs += @{ p = (Start-Process powershell -ArgumentList $a -PassThru -WindowStyle Hidden -RedirectStandardOutput $log -RedirectStandardError "$log.err"); log = $log; n = $groups[$g].Count }
      $null = $jobs[-1].p.Handle   # keep the handle so ExitCode stays readable
      if (-not $Parallel) { $jobs[-1].p.WaitForExit() }
    }
    $ok = 0
    foreach ($j in $jobs) {
      $j.p.WaitForExit(); $txt = @(Get-Content $j.log -Encoding utf8); $txt; Get-Content "$($j.log).err"
      $ok += @($txt | Where-Object { $_ -like 'ok *' }).Count
      Remove-Item $j.log, "$($j.log).err" -ErrorAction SilentlyContinue
    }
    "{0}/{1} cases ok in {2:n0}s -> {3}" -f $ok, $cases.Count, $sw.Elapsed.TotalSeconds, $OutDir
    if ($ok -ne $cases.Count) { exit 1 }
    exit 0
  }
}

# Clock for real app pages ("url" cases): performance.now and rAF only move when we say so.
# Total virtual time stays below 2 s, so the first automatic blink never happens.
$inject = @'
(() => {
  let now = 0, q = [], id = 0; const S = window.__clock = { decodes: 0, pending: 0, logs: [], same: 0 };
  performance.now = () => now;
  window.requestAnimationFrame = f => { q.push([++id, f]); return id; };
  window.cancelAnimationFrame = i => { q = q.filter(x => x[0] !== i); };
  S.tick = ms => { now += ms; const r = q; q = []; for (const x of r) x[1](now); };
  S.goto = t => { while (now < t - 1e-6) S.tick(Math.min(1000 / 60, t - now)); };
  const d = HTMLImageElement.prototype.decode;
  HTMLImageElement.prototype.decode = function () { S.pending++; return d.call(this).finally(() => { S.pending--; S.decodes++; }); };
  // ready = orbit controls attached, face texture decoded, and the 3D canvas identical for 3 redraws in a row
  S.ready = () => {
    const c = document.querySelector('canvas.avatar-3d');
    if (!window.avatar || document.readyState !== 'complete' || !c || c.style.touchAction !== 'none') return false;
    S.tick(0);
    if (S.pending || !S.decodes) return false;
    const u = c.toDataURL(); S.same = u === S.last ? S.same + 1 : 0; S.last = u;
    return S.same >= 2;
  };
  for (const k of ['warn', 'error']) { const o = console[k]; console[k] = (...a) => { S.logs.push(k + ': ' + a.join(' ')); o.apply(console, a); }; }
  window.addEventListener('error', e => S.logs.push('uncaught: ' + e.message));
})();
'@

# console of every frame (iframes included) lands in top.__frameLogs
$logHook = '(() => { let L; try { L = top.__frameLogs = top.__frameLogs || [] } catch { return } const at = () => location.pathname; for (const k of ["warn", "error"]) { const o = console[k]; console[k] = (...a) => { L.push(at() + " " + k + ": " + a.map(x => x && x.stack || x).join(" ")); o.apply(console, a); }; } addEventListener("error", e => L.push(at() + " uncaught: " + (e.message || (e.target && (e.target.src || e.target.href)))), true); addEventListener("unhandledrejection", e => L.push(at() + " rejection: " + (e.reason && e.reason.stack || e.reason))); })()'

[Console]::OutputEncoding = $utf8
# never talk to somebody else's Edge: the port must be free now, and belong to our profile afterwards
if (Get-NetTCPConnection -LocalPort $Port -State Listen -ErrorAction SilentlyContinue) { "FAIL port $Port is in use by another run (wait, or pass -Port)"; exit 2 }
$profDir = Join-Path $env:TEMP ("doro-qa-edge-" + $Port + "-" + [guid]::NewGuid().ToString("N").Substring(0, 8))
$gpuArgs = if ($Soft) { @("--disable-gpu", "--use-angle=swiftshader", "--enable-unsafe-swiftshader") } else { @("--use-angle=d3d11", "--ignore-gpu-blocklist") }
# Edge signs a fresh profile in with the Windows account, syncs, installs the user's extensions and opens their
# tabs in front of ours. That is no clean browser, and a covered tab stops decoding images: the run then hangs.
$isolate = @("--inprivate", "--disable-sync", "--disable-extensions", "--disable-features=msImplicitSignin,msEdgeSyncConsent", "--disable-background-timer-throttling", "--disable-renderer-backgrounding", "--disable-backgrounding-occluded-windows")
$proc = Start-Process $edge -PassThru -ArgumentList (@("--headless=new") + $gpuArgs + @("--force-device-scale-factor=1", "--remote-debugging-port=$Port", "--user-data-dir=`"$profDir`"", "--window-size=1400,800", "--no-first-run", "--no-default-browser-check") + $isolate + @("about:blank"))
$failed = 0
try {
  $tabs = $null
  for ($i = 0; $i -lt 100 -and -not $tabs; $i++) { Start-Sleep -Milliseconds 150; try { $tabs = Invoke-RestMethod "http://127.0.0.1:$Port/json" } catch {} }
  $owner = Get-NetTCPConnection -LocalPort $Port -State Listen -ErrorAction SilentlyContinue | Select-Object -First 1
  if (-not $owner -or (Get-CimInstance Win32_Process -Filter "ProcessId=$($owner.OwningProcess)").CommandLine -notlike "*$(Split-Path -Leaf $profDir)*") { throw "port $Port was taken by another browser" }
  $wsUrl = ($tabs | Where-Object { $_.type -eq 'page' } | Select-Object -First 1).webSocketDebuggerUrl
  $ws = New-Object System.Net.WebSockets.ClientWebSocket
  $ct = [Threading.CancellationToken]::None
  $ws.ConnectAsync([Uri]$wsUrl, $ct).Wait()
  $script:id = 0; $buf = New-Object byte[] 1048576
  # every DevTools call has a deadline; without one a lost answer blocks the run forever
  function Send-Raw($method, $params) {
    $cts = New-Object Threading.CancellationTokenSource ($TimeoutSec * 1000); $ct = $cts.Token
    $script:id++
    $bytes = [Text.Encoding]::UTF8.GetBytes((@{ id = $script:id; method = $method; params = $params } | ConvertTo-Json -Compress -Depth 6))
    $ws.SendAsync([ArraySegment[byte]]::new($bytes), 'Text', $true, $ct).Wait()
    $head = '{"id":' + $script:id + ','
    while ($true) {
      $ms = New-Object IO.MemoryStream
      do { $r = $ws.ReceiveAsync([ArraySegment[byte]]::new($buf), $ct).Result; $ms.Write($buf, 0, $r.Count) } while (-not $r.EndOfMessage)
      $s = [Text.Encoding]::UTF8.GetString($ms.ToArray())
      if ($s.StartsWith($head)) { return $s }
    }
  }
  function Invoke-Js($expr) {
    $o = Send-Raw 'Runtime.evaluate' @{ expression = $expr; returnByValue = $true; awaitPromise = $true } | ConvertFrom-Json
    if ($o.result.exceptionDetails) { throw ("page error: " + $o.result.exceptionDetails.exception.description) }
    return $o.result.result.value
  }
  function Wait-Js($expr) {
    $sw = [Diagnostics.Stopwatch]::StartNew()
    while ($sw.Elapsed.TotalSeconds -lt $TimeoutSec) { $ok = $false; try { $ok = Invoke-Js $expr } catch {}; if ($ok) { return }; Start-Sleep -Milliseconds 40 }
    throw "timeout waiting for: $expr"
  }
  function Save-Shot($file, $w, $h) {
    [void](Send-Raw 'Emulation.setDeviceMetricsOverride' @{ width = $w; height = $h; deviceScaleFactor = 1; mobile = $false })
    $s = Send-Raw 'Page.captureScreenshot' @{ format = 'png' }
    $a = $s.IndexOf('"data":"') + 8; $z = $s.IndexOf('"', $a)
    [IO.File]::WriteAllBytes($file, [Convert]::FromBase64String($s.Substring($a, $z - $a)))
  }
  [void](Send-Raw 'Page.enable' @{})
  [void](Send-Raw "Page.bringToFront" @{})

  foreach ($c in $cases) {
    $png = Join-Path $OutDir ($c.name + ".png"); $json = Join-Path $OutDir ($c.name + ".json"); $scriptId = $null
    $t = [Diagnostics.Stopwatch]::StartNew()
    try {
      [void](Send-Raw 'Page.navigate' @{ url = 'about:blank' })
      if ($c.url) {
        $r = Send-Raw 'Page.addScriptToEvaluateOnNewDocument' @{ source = $inject } | ConvertFrom-Json; $scriptId = $r.result.identifier
        [void](Send-Raw 'Emulation.setDeviceMetricsOverride' @{ width = 1400; height = 800; deviceScaleFactor = 1; mobile = $false })
        [void](Send-Raw 'Page.navigate' @{ url = $Origin + $c.url })
        Wait-Js "window.__clock && __clock.ready()"
        [void](Invoke-Js "__clock.goto(avatar.actionStartedAt + $($c.at)); __clock.last = ''; document.fonts.ready.then(() => 1)")
        Wait-Js "__clock.ready()"
        $info = Invoke-Js "(() => { const c = document.querySelector('canvas.avatar-3d'), x = document.createElement('canvas'); x.width = x.height = 64; const g = x.getContext('2d'); g.drawImage(c, 0, 0, 64, 64); const d = g.getImageData(0, 0, 64, 64).data; let n = 0; for (let i = 3; i < d.length; i += 4) if (d[i] > 128) n++; const gl = c.getContext('webgl2'), e = gl.getExtension('WEBGL_debug_renderer_info'); return JSON.stringify({ url: location.href, webgl: gl.getParameter(e.UNMASKED_RENDERER_WEBGL), atMs: performance.now() - avatar.actionStartedAt, action: avatar.action, loop: avatar.actionLoop, expression: avatar.currentExpressionId, equipment: avatar.equipment, savedSnapshot: Object.keys(localStorage).length, cover3d: n / 4096, console: __clock.logs }); })()"
        if (($info | ConvertFrom-Json).cover3d -lt 0.02) { throw "3D canvas is empty" }
        [IO.File]::WriteAllText($json, $info, $utf8)
        Save-Shot $png 1400 800
        "ok   $($c.name)  $([int]$t.ElapsedMilliseconds)ms  3D=$(($info | ConvertFrom-Json).webgl)"
        foreach ($l in ($info | ConvertFrom-Json).console) { "       console $l" }
      } else {
        if ($c.page) { $r = Send-Raw 'Page.addScriptToEvaluateOnNewDocument' @{ source = $logHook } | ConvertFrom-Json; $scriptId = $r.result.identifier }
        [void](Send-Raw 'Page.navigate' @{ url = "$Origin/tests/visual/$(if ($c.page) { $c.page } else { "contact-sheet.html" })?$($c.query)" })
        Wait-Js "location.pathname.includes('/tests/visual/') && window.__qa && __qa.status !== 'loading'"
        if ((Invoke-Js "__qa.status") -ne 'ready') { throw (Invoke-Js "__qa.error") }
        $data = Invoke-Js "JSON.stringify(__qa.result, null, 1)"
        [IO.File]::WriteAllText($json, $data, $utf8)
        $size = (Invoke-Js "(() => { const r = document.getElementById('sheet').getBoundingClientRect(); return Math.ceil(r.width) + 'x' + Math.ceil(r.height); })()") -split 'x'
        Save-Shot $png ([int]$size[0]) ([int]$size[1])
        $d = $data | ConvertFrom-Json
        "ok   $($c.name)  $([int]$t.ElapsedMilliseconds)ms  total=$($d.totalMs)ms  3D=$($d.quality) $($d.webgl)"
        foreach ($k in $d.cells) { if (-not $k.d2) { continue }; "       p={0,-6} {1,5}ms  toHead 2D R{2:n2} L{3:n2} | 3D R{4:n2} L{5:n2}   gap 2D R{6:n2} L{7:n2} | 3D R{8:n2} L{9:n2}" -f $k.phase, $k.ms, $k.d2.R.toHead, $k.d2.L.toHead, $k.d3.R.toHead, $k.d3.L.toHead, $k.d2.R.gap, $k.d2.L.gap, $k.d3.R.gap, $k.d3.L.gap }
        foreach ($k in $d.checks) { "       {0,-4} {1}  {2}" -f $k.status, $k.name, $k.detail }
        foreach ($l in $d.console) { "       console $l" }
      }
    } catch { $failed++; "FAIL $($c.name): $($_.Exception.Message)" }
    finally { if ($scriptId) { [void](Send-Raw 'Page.removeScriptToEvaluateOnNewDocument' @{ identifier = $scriptId }) } }
  }
} finally {
  Stop-Process -Id $proc.Id -Force -ErrorAction SilentlyContinue
  Get-CimInstance Win32_Process -Filter "Name='msedge.exe'" | Where-Object { $_.CommandLine -like "*$(Split-Path -Leaf $profDir)*" } | ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }
  Start-Sleep -Milliseconds 300
  Remove-Item $profDir -Recurse -Force -ErrorAction SilentlyContinue
}
if ($failed) { exit 1 }
