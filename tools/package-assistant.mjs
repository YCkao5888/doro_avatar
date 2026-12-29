// Builds the website assistant (apps/embed/assistant-widget.js) as a folder that runs on its own, from any path.
//   node tools/package-assistant.mjs [output folder]      default: apps/embed/dist/doro-assistant-<version>
// Copies the modules the widget really imports and the character data, in the same layout as here, so every
// relative address keeps working. Same sources, same bytes: line ends are LF whatever the checkout uses.
import { readFileSync, writeFileSync, mkdirSync, rmSync, existsSync, readdirSync } from 'node:fs';
import { createHash } from 'node:crypto';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const ROOT = path.resolve(import.meta.dirname, '..');
const ENTRY = 'apps/embed/assistant-widget.js', CHARACTER = 'character/doro/character.json', SUMS = 'SHA256SUMS';
const read = p => readFileSync(path.join(ROOT, p), 'utf8').replace(/^\uFEFF/, '').replace(/\r\n/g, '\n');
const beside = (from, to) => path.posix.join(path.posix.dirname(from), to);

export function packageAssistant(out) {
  const { version } = JSON.parse(read('apps/desktop-pet/package.json'));
  const name = `doro-assistant-${version}`, dir = path.resolve(out || path.join(ROOT, 'apps/embed/dist', name));
  const files = new Map();

  // static imports only: the 3D renderer is loaded on demand and never asked for here
  const follow = p => {
    if (files.has(p)) return;
    const text = read(p); files.set(p, text);
    for (const [, from] of text.matchAll(/^(?:import|export|\})[^'"\n]*?(?:from )?['"]([^'"]+)['"];/gm)) {
      if (!from.startsWith('.')) throw new Error(`${p} 使用了外部模組 ${from}`);
      follow(beside(p, from));
    }
  };
  follow(ENTRY);
  const api = /export const apiVersion = (\d+);/.exec(files.get(ENTRY))[1];
  for (const p of [CHARACTER, ...Object.values(JSON.parse(read(CHARACTER)).packs).flat().map(p => beside(CHARACTER, p))]) files.set(p, read(p));

  files.set('assistant-widget.js', `// 嘟嚕 Doro 網站小幫手 ${version}\nexport { apiVersion, mountAssistant } from './${ENTRY}';\n`);
  files.set('LICENSE', read('LICENSE')); files.set('character/LICENSE-ASSETS', read('character/LICENSE-ASSETS'));
  files.set('NOTICE.txt', `嘟嚕 Doro — 設計與開發：YCKAO & Ellie
網站小幫手 ${version}，apiVersion ${api}，入口 assistant-widget.js

保留所有權利。商業使用、對外架設或提供第三人使用，須事前取得著作權人的書面同意，見 LICENSE 與 character/LICENSE-ASSETS。
這份套件沒有包含第三方套件、字型或圖檔。
`);

  // replace only an empty folder or an earlier package
  if (existsSync(dir) && readdirSync(dir).length && !existsSync(path.join(dir, SUMS))) throw new Error(`${dir} 裡有其他檔案，請換一個資料夾`);
  rmSync(dir, { recursive: true, force: true });
  const write = (p, text) => { const to = path.join(dir, p); mkdirSync(path.dirname(to), { recursive: true }); writeFileSync(to, text); };
  const sha = text => createHash('sha256').update(text).digest('hex');
  const names = [...files.keys()].sort();
  for (const p of names) write(p, files.get(p));
  const sums = names.map(p => `${sha(files.get(p))}  ${p}\n`).join('');
  write(SUMS, sums);
  return { dir, name, version, api: +api, files: names, bytes: names.reduce((n, p) => n + Buffer.byteLength(files.get(p)), 0), entry: sha(files.get('assistant-widget.js')), digest: sha(sums) };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const r = packageAssistant(process.argv[2]);
  console.log(`${r.name}（apiVersion ${r.api}）\n位置：${r.dir}\n檔案：${r.files.length} 個，${(r.bytes / 1024).toFixed(0)} KB，另有 ${SUMS}\nSHA-256 ${SUMS}：${r.digest}\nSHA-256 assistant-widget.js：${r.entry}`);
}
