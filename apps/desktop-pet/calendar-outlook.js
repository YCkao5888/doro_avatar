// Reads the calendar of the classic Outlook that is running on this computer (Windows only).
// Nothing is changed, nothing is written to disk, and Outlook is not started for it.

const { spawn } = require('child_process');
const { createSource, DAYS_BACK, DAYS_AHEAD } = require('./calendar-source.js');

// No double quotes in here: it is passed as one command line argument.
const SCRIPT = `
$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = New-Object Text.UTF8Encoding $false
if (-not (Get-Process OUTLOOK -ErrorAction SilentlyContinue)) { '{!error!:!closed!}'.Replace('!', [string][char]34); exit }
try { $outlook = New-Object -ComObject Outlook.Application } catch { '{!error!:!missing!}'.Replace('!', [string][char]34); exit }
$from = (Get-Date).Date.AddDays(-${DAYS_BACK}); $to = (Get-Date).Date.AddDays(${DAYS_AHEAD})
$query = '[Start] < ''' + $to.ToString('g') + ''' AND [End] > ''' + $from.ToString('g') + ''''
$list = New-Object Collections.ArrayList
foreach ($store in $outlook.Session.Stores) {
  if ($store.ExchangeStoreType -in 1, 2) { continue } # other people's and public folders
  try {
    $items = $store.GetDefaultFolder(9).Items
    $items.Sort('[Start]'); $items.IncludeRecurrences = $true
    $found = $items.Restrict($query); $e = $found.GetFirst(); $n = 0
    while ($e -and $n -lt 2000) {
      $n++
      if ($e.Start -lt $to -and $e.End -gt $from -and $e.MeetingStatus -notin 5, 7 -and $e.ResponseStatus -ne 4) {
        [void]$list.Add(@{ title = [string]$e.Subject; location = [string]$e.Location; start = $e.Start.ToString('yyyy-MM-ddTHH:mm:ss'); end = $e.End.ToString('yyyy-MM-ddTHH:mm:ss')
          allDay = [bool]$e.AllDayEvent; busy = ($e.BusyStatus -in 1, 2, 3); away = ($e.BusyStatus -eq 3) })
      }
      $e = $found.GetNext()
    }
  } catch { }
}
ConvertTo-Json -Compress -InputObject @{ events = @($list) }
`;
const REASONS = {
  closed: 'Outlook 沒有開啟，我讀不到行事曆。',
  missing: '這台電腦沒有可以讀取的傳統版 Outlook。',
  platform: 'Outlook 行事曆只能在 Windows 上讀取，請改用 iCal 網址。',
  failed: '讀取 Outlook 行事曆失敗，請稍後再試。',
};

function runScript(timeout = 25000) {
  return new Promise(resolve => {
    const child = spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', SCRIPT], { windowsHide: true, stdio: ['ignore', 'pipe', 'ignore'] });
    const parts = [], timer = setTimeout(() => child.kill(), timeout);
    child.stdout.on('data', d => parts.push(d));
    child.on('error', () => { clearTimeout(timer); resolve({ error: 'failed' }); });
    child.on('close', () => {
      clearTimeout(timer);
      try { const r = JSON.parse(Buffer.concat(parts).toString('utf8').trim()); resolve(r.error || Array.isArray(r.events) ? r : { error: 'failed' }); }
      catch { resolve({ error: 'failed' }); }
    });
  });
}

/** @param {{enabled: () => boolean, onChange?: () => void, run?: () => Promise<object>, platform?: string}} o */
function createOutlookSource({ enabled, onChange, run = runScript, platform = process.platform }) {
  const available = platform === 'win32';
  return Object.assign(createSource({ enabled, onChange, run: available ? () => run() : async () => ({ error: 'platform' }), reasons: REASONS, fresh: 2 * 60000 }), { available });
}

module.exports = { createOutlookSource };
