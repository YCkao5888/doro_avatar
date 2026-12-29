// VS Code shell for the shared web avatar. Holds the saved state, offers the
// commands, and turns the number of errors into a reaction. It never reads
// document contents and sends nothing anywhere.

const vscode = require('vscode');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const STATE = 'doroPet.state'; // { mode: '2d'|'3d', snapshot }
const SLOT_LABELS = { head: '頭部', face: '臉部', neck: '脖子', back: '背部', handR: '右手', handL: '左手', mouth: '嘴邊' };

const readJSON = file => JSON.parse(fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, ''));

/** Names for the pick lists, read from the same JSON the webview uses. */
function loadCatalog(root) {
  const file = path.join(root, 'character', 'doro', 'character.json');
  const def = readJSON(file);
  const pack = kind => Object.assign({}, ...[].concat(def.packs?.[kind] ?? []).map(p => readJSON(path.resolve(path.dirname(file), p))));
  return { themes: def.themes || {}, expressions: pack('expressions'), actions: pack('actions'), equipment: pack('equipment') };
}

function activate(context) {
  // Packaged: scripts/package.mjs copies the shared files to web/. Development: use the repo itself.
  const bundled = path.join(context.extensionPath, 'web');
  const root = fs.existsSync(bundled) ? bundled : path.resolve(context.extensionPath, '..', '..');
  const media = path.join(context.extensionPath, 'media');
  const localResourceRoots = [media, path.join(root, 'packages'), path.join(root, 'character'), path.join(root, 'apps', 'embed')].map(p => vscode.Uri.file(p));

  const webviews = new Map(); // webview -> true once the pet inside it can take commands
  let view = null, panel = null;
  const config = key => vscode.workspace.getConfiguration('doroPet').get(key, true);
  const state = () => ({ mode: '2d', snapshot: null, ...context.globalState.get(STATE) });
  const setState = patch => context.globalState.update(STATE, { ...state(), ...patch });
  const broadcast = (msg, except) => { for (const w of webviews.keys()) if (w !== except) w.postMessage(msg); };

  function attach(webview, onDispose) {
    webview.options = { enableScripts: true, localResourceRoots };
    webviews.set(webview, false);
    const sub = webview.onDidReceiveMessage(msg => {
      if (msg?.type === 'ready') { webviews.set(webview, false); webview.postMessage({ type: 'init', ...state(), walk: config('walk') }); }
      else if (msg?.type === 'mounted') webviews.set(webview, true);
      else if (msg?.type === 'snapshot' && msg.snapshot && typeof msg.snapshot === 'object') {
        setState({ snapshot: msg.snapshot });
        broadcast({ type: 'snapshot', snapshot: msg.snapshot }, webview); // keep the side bar and the panel alike
      }
    });
    onDispose(() => { webviews.delete(webview); sub.dispose(); });
    webview.html = html(webview);
  }

  function html(webview) {
    const uri = (...p) => webview.asWebviewUri(vscode.Uri.file(path.join(...p))).toString();
    const nonce = crypto.randomBytes(16).toString('base64');
    const imports = {
      three: uri(root, 'packages/vendor/three/three.module.min.js'),
      'three/addons/': uri(root, 'packages/vendor/three/addons') + '/',
      'doro/': uri(root) + '/',
    };
    const csp = `default-src 'none'; script-src 'nonce-${nonce}' ${webview.cspSource}; style-src ${webview.cspSource} 'unsafe-inline'; ` +
      `img-src ${webview.cspSource} data: blob:; connect-src ${webview.cspSource}`;
    return `<!DOCTYPE html>
<html lang="zh-Hant">
<head>
<meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="${csp}">
<title>嘟嚕 Doro</title>
<script type="importmap" nonce="${nonce}">${JSON.stringify({ imports })}</script>
<style>
  html,body{margin:0;padding:0;height:100%;overflow:hidden;background:transparent}
  @media (max-height:200px){.avatar-pet .avatar-speech{font-size:11px;padding:.4em .8em;box-sizing:border-box}}
  /* short view: the bubble sits beside the head, its tail points at the pet */
  .avatar-pet .avatar-speech.beside{top:45%!important;left:calc(90% + 10px);transform:translateY(-50%) scale(.6)}
  .avatar-pet .avatar-speech.beside.to-left{left:auto;right:calc(90% + 10px)}
  .avatar-pet .avatar-speech.beside.show{transform:translateY(-50%)}
  .avatar-pet .avatar-speech.beside::after{width:9px;height:9px;left:-6.5px;bottom:calc(50% - 6px);transform:rotate(135deg)}
  .avatar-pet .avatar-speech.beside.to-left::after{left:auto;right:-6.5px;transform:rotate(-45deg)}
  #error{padding:1em;color:var(--vscode-descriptionForeground)}
</style>
</head>
<body data-character="${uri(root, 'character/doro/character.json')}" data-vscode-context='{"preventDefaultContextMenuItems":true}'>
<p id="error" hidden></p>
<script type="module" nonce="${nonce}" src="${uri(media, 'pet.js')}"></script>
</body>
</html>`;
  }

  context.subscriptions.push(vscode.window.registerWebviewViewProvider('doroPet.view', {
    resolveWebviewView(v) {
      view = v;
      attach(v.webview, dispose => v.onDidDispose(() => { dispose(); if (view === v) view = null; }));
      v.onDidChangeVisibility(() => { if (!v.visible) webviews.set(v.webview, false); }); // hiding destroys the page
    },
  }));

  // ---------- commands ----------
  function openPanel() {
    if (panel) return panel.reveal();
    const p = panel = vscode.window.createWebviewPanel('doroPet.panel', '嘟嚕 Doro', vscode.ViewColumn.Beside, {});
    p.iconPath = vscode.Uri.file(path.join(media, 'icon.png'));
    attach(p.webview, dispose => p.onDidDispose(() => { dispose(); panel = null; }));
    p.onDidChangeViewState(() => { if (!p.visible) webviews.set(p.webview, false); });
  }

  /** Commands need a live pet: open the side bar view when nothing is showing. */
  async function run(cmd) {
    if (!view?.visible && !panel?.visible) {
      await vscode.commands.executeCommand('doroPet.view.focus');
    }
    for (let i = 0; i < 100 && ![...webviews.values()].some(Boolean); i++) await new Promise(r => setTimeout(r, 100)); // still loading
    broadcast({ type: 'command', ...cmd });
  }
  const pick = (entries, placeHolder) => vscode.window.showQuickPick(
    entries.map(([id, label, description]) => ({ id, label, description })), { placeHolder });

  let catalog;
  const cat = () => (catalog ??= loadCatalog(root));
  const list = o => Object.entries(o).map(([id, x]) => [id, x.name || id]);

  async function pickAndRun(type, entries, placeHolder) {
    const it = await pick(entries, placeHolder);
    if (it) await run({ command: type, id: it.id });
  }
  async function equip() {
    const items = cat().equipment, worn = state().snapshot?.equipment || {};
    const slots = [...new Set(Object.values(items).flatMap(i => i.slots || []))];
    const slot = await pick(slots.map(s => [s, SLOT_LABELS[s] || s, items[worn[s]]?.name]), '要換哪個部位？');
    if (!slot) return;
    const it = await pick([[null, '（無）'], ...list(Object.fromEntries(Object.entries(items).filter(([, i]) => i.slots?.includes(slot.id))))], `${slot.label}要戴什麼？`);
    if (it) await run({ command: 'equip', slot: slot.id, id: it.id });
  }
  async function toggleMode() {
    const mode = state().mode === '3d' ? '2d' : '3d';
    await setState({ mode });
    await run({ command: 'mode', id: mode });
  }

  const commands = {
    openPanel, equip, toggleMode,
    expression: () => pickAndRun('expression', list(cat().expressions), '選一個表情'),
    action: () => pickAndRun('action', list(cat().actions), '選一個動作'),
    theme: () => pickAndRun('theme', list(cat().themes), '選一個配色'),
    talk: () => run({ command: 'talk' }),
  };
  for (const [name, fn] of Object.entries(commands)) context.subscriptions.push(vscode.commands.registerCommand(`doroPet.${name}`, fn));

  // ---------- reactions: only the number of errors is used ----------
  const countErrors = () => vscode.languages.getDiagnostics()
    .reduce((n, [, list]) => n + list.filter(d => d.severity === vscode.DiagnosticSeverity.Error).length, 0);
  let errors = countErrors(), timer, lastWorry = 0;
  context.subscriptions.push(
    vscode.languages.onDidChangeDiagnostics(() => {
      clearTimeout(timer);
      timer = setTimeout(() => { // wait until typing settles
        const before = errors;
        errors = countErrors();
        if (!config('reactions') || !webviews.size) return;
        if (errors === 0 && before > 0) { lastWorry = 0; broadcast({ type: 'react', kind: 'clear' }); }
        else if (errors > before && Date.now() - lastWorry > 20000) { lastWorry = Date.now(); broadcast({ type: 'react', kind: 'errors', count: errors }); }
      }, 1500);
    }),
    { dispose: () => clearTimeout(timer) },
    vscode.workspace.onDidChangeConfiguration(e => { if (e.affectsConfiguration('doroPet.walk')) broadcast({ type: 'walk', enabled: config('walk') }); }),
  );
}

module.exports = { activate, deactivate() {} };
