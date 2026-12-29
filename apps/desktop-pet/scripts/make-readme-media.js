// Redraws the moving pictures of the README from the current character:
//   npx.cmd electron scripts/make-readme-media.js <folder for the frames>
//   python ../../tools/frames-to-gif.py <that folder>          (needs Pillow)
const { app, BrowserWindow, nativeTheme } = require('electron');
const fs = require('fs');
const path = require('path');
const http = require('http');

const ROOT = path.resolve(__dirname, '..', '..', '..'), out = path.resolve(process.argv.at(-1)), STEP = 80; // GIF times are in 1/100 s
const SCENES = { hero: [880, 300], card: [720, 380] };
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.json': 'application/json', '.css': 'text/css' };
/** The whole repository, for this computer only and only while this runs. The pet's own server stays limited to its files. */
const serve = () => new Promise(r => {
  const s = http.createServer((q, a) => {
    const file = path.join(ROOT, decodeURIComponent(q.url.split('?')[0]));
    if (!file.startsWith(ROOT + path.sep)) return a.writeHead(403).end();
    fs.readFile(file, (e, data) => (e ? a.writeHead(404).end() : a.writeHead(200, { 'Content-Type': TYPES[path.extname(file)] ?? 'application/octet-stream' }).end(data)));
  }).listen(0, '127.0.0.1', () => r(s.address().port));
});
app.commandLine.appendSwitch('force-device-scale-factor', '1');
app.setPath('userData', path.join(out, 'profile'));

app.whenReady().then(async () => {
  app.on('window-all-closed', () => {});
  nativeTheme.themeSource = 'light';
  const origin = `http://127.0.0.1:${await serve()}`;
  await Promise.all(Object.entries(SCENES).map(async ([name, [width, height]]) => {
    const win = new BrowserWindow({ width, height, useContentSize: true, show: false, frame: false, webPreferences: { sandbox: true, offscreen: true, backgroundThrottling: false } });
    win.webContents.on('console-message', e => console.log(name, e.message));
    await win.loadURL(`${origin}/tools/readme-media.html?scene=${name}`);
    win.webContents.setFrameRate(60);
    // asked to paint again, so that what arrives is the newest state (capturePage takes a second here)
    const picture = () => new Promise(r => { win.webContents.once('paint', (_e, _area, image) => r(image)); win.webContents.invalidate(); });
    const run = js => win.webContents.executeJavaScript(js);
    for (const end = Date.now() + 30000; await run('document.title') !== 'READY';) { if (Date.now() > end) throw new Error(`${name} 沒有準備好`); await new Promise(r => setTimeout(r, 200)); }
    const dir = path.join(out, name), length = await run('window.length');
    fs.rmSync(dir, { recursive: true, force: true }); fs.mkdirSync(dir, { recursive: true });
    for (let t = 0, n = 0; t < length; t += STEP, n++) { await run(`step(${STEP})`); fs.writeFileSync(path.join(dir, `${String(n).padStart(4, '0')}.png`), (await picture()).toPNG()); }
    console.log(name, fs.readdirSync(dir).length);
  }));
  app.exit(0);
}).catch(e => { console.error(e); app.exit(1); });
