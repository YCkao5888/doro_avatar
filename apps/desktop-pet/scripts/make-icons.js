// Redraws every icon from the current character: npm run icons
// Run it again after changing the character's look.
const { app, BrowserWindow, nativeImage } = require('electron');
const fs = require('fs');
const path = require('path');
const { startServer } = require('../lib.js');

const HERE = path.resolve(__dirname, '..'), ROOT = path.resolve(HERE, '..', '..');
const save = (file, img) => { fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, img.toPNG()); console.log(path.relative(ROOT, file)); };

app.whenReady().then(async () => {
  app.on('window-all-closed', () => {});
  const origin = `http://127.0.0.1:${await startServer(ROOT)}`;
  const win = new BrowserWindow({ width: 1024, height: 1024, show: false, frame: false, transparent: true, webPreferences: { sandbox: true, offscreen: true } });
  await win.loadURL(`${origin}/apps/desktop-pet/pet.html`);
  // the head only: at 16px the whole body is unreadable
  await win.webContents.executeJavaScript(`(async () => {
    const { AvatarView } = await import('/packages/ui/view.js');
    document.getElementById('pet').remove();
    const box = document.createElement('div'); box.style.cssText = 'position:absolute;inset:0'; document.body.append(box);
    const view = await AvatarView.create(box, { speech: false });
    await new Promise(r => setTimeout(r, 400));
    cancelAnimationFrame(view.renderer._raf);
    const svg = box.querySelector('svg'), L = (await import('/packages/renderer-2d/svg-renderer.js')).layout2D(view.avatar.body);
    const w = L.headHalf * 2 + 56;
    svg.setAttribute('viewBox', [-w / 2, L.top - 6, w, w].join(' '));
    await new Promise(r => setTimeout(r, 400));
  })()`);
  const big = await win.webContents.capturePage();
  const at = n => big.resize({ width: n, height: n, quality: 'best' });
  save(path.join(HERE, 'build/icon.png'), at(1024));
  save(path.join(ROOT, 'apps/vscode-pet/media/icon.png'), at(128));
  for (const [suffix, n] of [['', 16], ['@1.25x', 20], ['@1.5x', 24], ['@2x', 32]]) save(path.join(HERE, `icons/tray${suffix}.png`), at(n));

  // macOS menu bar: black shape + alpha only, with the dark lines of the face cut out
  for (const [suffix, n] of [['', 18], ['@2x', 36]]) {
    const img = at(n), px = img.toBitmap(); // BGRA, premultiplied
    for (let i = 0; i < px.length; i += 4) {
      const a = px[i + 3] / 255, x = (i / 4) % n, y = Math.floor(i / 4 / n);
      const light = a ? (px[i] + px[i + 1] + px[i + 2]) / (3 * 255 * a) : 1;
      const inner = x > n * 0.22 && x < n * 0.78 && y > n * 0.3 && y < n * 0.75;
      px[i] = px[i + 1] = px[i + 2] = 0;
      px[i + 3] = Math.round(255 * a * (inner ? Math.max(0, Math.min(1, (light - 0.45) * 2.5)) : 1));
    }
    save(path.join(HERE, `icons/trayTemplate${suffix}.png`), nativeImage.createFromBitmap(px, { width: n, height: n }));
  }
  app.exit(0);
}).catch(e => { console.error(e); app.exit(1); });
