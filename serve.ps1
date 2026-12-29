# Minimal static file server (no Node/Python needed).
# Usage:  powershell -ExecutionPolicy Bypass -File serve.ps1 [-Port 5173]
# Then open http://localhost:5173/
param([int]$Port = 5173)

$root = Split-Path -Parent $MyInvocation.MyCommand.Path
$mime = @{
  '.html' = 'text/html; charset=utf-8'; '.js' = 'text/javascript; charset=utf-8'; '.mjs' = 'text/javascript; charset=utf-8'
  '.css' = 'text/css; charset=utf-8'; '.json' = 'application/json; charset=utf-8'; '.svg' = 'image/svg+xml'
  '.png' = 'image/png'; '.jpg' = 'image/jpeg'; '.glb' = 'model/gltf-binary'; '.gltf' = 'model/gltf+json'
  '.ico' = 'image/x-icon'; '.md' = 'text/plain; charset=utf-8'; '.woff2' = 'font/woff2'
}

$listener = [System.Net.HttpListener]::new()
$listener.Prefixes.Add("http://localhost:$Port/")
try { $listener.Start() }
catch {
  Write-Host "Cannot listen on port $Port (already in use?). Stop the other server or run: serve.ps1 -Port 5174" -ForegroundColor Red
  Write-Host $_.Exception.Message
  exit 1
}
Write-Host "Avatar server: http://localhost:$Port/  (Ctrl+C to stop)"

try {
  while ($listener.IsListening) {
    # GetContext() would block inside .NET, where PowerShell cannot react to Ctrl+C; wait in short steps instead
    $next = $listener.GetContextAsync()
    while (-not $next.Wait(200)) { }
    $ctx = $next.Result
    $res = $ctx.Response
    try {
      $path = [Uri]::UnescapeDataString($ctx.Request.Url.AbsolutePath).TrimStart('/')
      if ($path -eq '' -or $path.EndsWith('/')) { $path += 'index.html' }
      $full = [IO.Path]::GetFullPath((Join-Path $root $path))
      if (-not $full.StartsWith($root, [StringComparison]::OrdinalIgnoreCase)) { $res.StatusCode = 403 }
      elseif (Test-Path $full -PathType Container) { $res.StatusCode = 301; $res.RedirectLocation = '/' + $path.Replace('\', '/') + '/' }
      elseif (Test-Path $full -PathType Leaf) {
        $bytes = [IO.File]::ReadAllBytes($full)
        $ext = [IO.Path]::GetExtension($full).ToLower()
        $res.ContentType = if ($mime.ContainsKey($ext)) { $mime[$ext] } else { 'application/octet-stream' }
        $res.Headers.Add('Cache-Control', 'no-cache')
        $res.OutputStream.Write($bytes, 0, $bytes.Length)
      }
      else { $res.StatusCode = 404 }
    } catch { $res.StatusCode = 500 }
    finally { $res.Close() }
  }
} finally { $listener.Close() }
