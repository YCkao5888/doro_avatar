// Builds dashboard.html (not in git) from docs/STATUS.md, CHANGELOG.md, tests/results.json, git and the imports in the code.
//   node tools/dashboard.mjs        then open dashboard.html; nothing here is typed in by hand, so change the sources instead
import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { ROOT, git, suiteStates, verdict } from './test.mjs';

const read = f => readFileSync(path.join(ROOT, f), 'utf8').replaceAll('\r\n', '\n');
const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
const status = read('docs/STATUS.md');
/** The first table under a heading, as rows of cells. */
const table = h => { const part = status.split(`\n## ${h}\n`)[1]?.split('\n## ')[0]; if (!part) throw new Error(`docs/STATUS.md 沒有「${h}」`); return part.split('\n').filter(l => l.startsWith('|')).slice(2).map(l => l.slice(1, -1).split('|').map(c => c.trim())); };
const link = t => t.replace(/\b([FB]-\d+)\b/g, '<a href="#$1">$1</a>');
const md = s => link(esc(s).replace(/\[([^\]]+)\]\(([^)]+)\)/g, (_, t, u) => `<a href="${/^https?:/.test(u) ? u : path.posix.join('docs', u)}">${t}</a>`).replace(/`([^`]+)`/g, '<code>$1</code>').replace(/\*\*([^*]+)\*\*/g, '<b>$1</b>'));
const LOOK = { 已實作: ['good', '●'], 開發中: ['blue', '◐'], 已規劃: ['plain', '○'], 待確認: ['warn', '?'], 受阻: ['bad', '■'], 暫緩: ['plain', '‖'], PASS: ['good', '✓'], FAIL: ['bad', '✕'], PARTIAL: ['warn', '◐'], 'NOT TESTED': ['plain', '–'] };
const badge = s => `<span class="badge ${LOOK[s]?.[0] ?? 'plain'}"><i>${LOOK[s]?.[1] ?? ''}</i>${esc(s)}</span>`;
const rows = (head, body) => `<div class="scroll"><table><thead><tr>${head.map(h => `<th>${h}</th>`).join('')}</tr></thead><tbody>${body.join('')}</tbody></table></div>`;
const tr = (cells, id) => `<tr${id ? ` id="${id}"` : ''}>${cells.map(c => `<td>${c}</td>`).join('')}</tr>`;
const count = (list, i) => Object.entries(Object.groupBy(list, r => r[i])).map(([k, v]) => `${badge(k)} ${v.length}`).join('　');

// architecture: folders as boxes, one line per pair of folders where a file of one names a file of the other
const files = git('ls-files', 'apps', 'packages', 'features', 'character').split('\n').filter(f => !/\/(vendor|test|scripts)\//.test(f));
const unit = f => f.startsWith('character/') ? 'character' : f.split('/').length > 2 ? f.split('/').slice(0, 2).join('/') : null;
const units = [...new Set(files.map(unit).filter(Boolean))], edges = new Set();
for (const f of files.filter(f => /\.(js|mjs|html)$/.test(f))) {
  const code = read(f).replace(/^\s*(\/\/|\*|\/\*).*$/gm, ''), from = unit(f);
  for (const [, p] of code.matchAll(/['"`(]((?:\.{1,2}\/|\/|doro\/)*(?:apps|packages|features|character|core|renderer-2d|renderer-3d|ui)\/[\w./-]+)/g)) {
    const bare = p.replace(/^(\.{1,2}\/|\/|doro\/)+/, ''), to = units.find(u => bare.startsWith(`${u}/`) || (/^\.\.\/\w/.test(p) && from?.startsWith('packages/') && `packages/${bare}`.startsWith(`${u}/`)));
    if (from && to && to !== from) edges.add(`${from}>${to}`);
  }
}
const layers = [['應用', 'apps/'], ['功能', 'features/'], ['共用', 'packages/'], ['資料', 'character']].map(([name, p]) => ({ name, units: units.filter(u => u.startsWith(p)) }));
const W = 1000, BOX = 132, pos = {};
layers.forEach((l, y) => l.units.forEach((u, i) => { pos[u] = { x: 90 + (W - 90) * (i + 0.5) / l.units.length, y: 34 + y * 120 }; }));
const drawn = [...edges].map(e => { const [a, b] = e.split('>'), p = pos[a], q = pos[b], same = p.y === q.y, y1 = p.y + 20, y2 = same ? q.y + 20 : q.y > p.y ? q.y - 20 : q.y + 20;
  return `<path data-a="${a}" data-b="${b}" d="M${p.x} ${y1}C${p.x} ${y1 + 44} ${q.x} ${same ? y2 + 44 : y2 - 44} ${q.x} ${y2}"/>`; }).join('');
const short = u => u.replace(/^(apps|features|packages)\//, '');
const svg = `<svg id="map" viewBox="0 0 ${W} ${34 + 3 * 120 + 34}" role="img" aria-label="模組與依賴關係，文字版在下方的表格">${drawn}${layers.map((l, y) => `<text class="layer" x="4" y="${39 + y * 120}">${l.name}</text>`).join('')}${units.map(u => `<g data-u="${u}" tabindex="0"><rect x="${pos[u].x - BOX / 2}" y="${pos[u].y - 20}" width="${BOX}" height="40" rx="6"/><text x="${pos[u].x}" y="${pos[u].y + 5}">${short(u)}</text></g>`).join('')}</svg>`;
const uses = rows(['模組', '用到', '被誰用到'], units.map(u => tr([`<code>${u}</code>`, [...edges].filter(e => e.startsWith(`${u}>`)).map(e => e.split('>')[1]).join('、') || '–', [...edges].filter(e => e.endsWith(`>${u}`)).map(e => e.split('>')[0]).join('、') || '–'])));

const features = table('功能'), backlog = table('待辦'), road = table('路線圖'), real = table('實機驗證'), outside = table('外部系統'), suites = suiteStates();
const { version } = JSON.parse(read('apps/desktop-pet/package.json')), dirty = git('status', '--porcelain').split('\n').filter(Boolean).length;
const releases = [...read('CHANGELOG.md').matchAll(/^## (\S+?)（(.+?)）\n- (.+)/gm)];
const order = { 高: 0, 中: 1, 低: 2 }; backlog.sort((a, b) => order[a[2]] - order[b[2]]);
const now = new Date(), at = `${now.toLocaleDateString('sv')} ${now.toTimeString().slice(0, 5)}`;

const page = `<!DOCTYPE html><html lang="zh-Hant"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>嘟嚕 開發總覽</title><style>
:root{color-scheme:light dark;--page:light-dark(#f9f9f9,#0b0b0b);--card:light-dark(#fff,#191919);--ink:light-dark(#191919,#efefef);--dim:light-dark(#666,#9c9c9c);--line:light-dark(#e7e7e7,#303030);--blue:light-dark(#257de0,#338ced);--good:#0aac23;--warn:#fbb315;--bad:#dc3c3d}
*{box-sizing:border-box}html{scroll-behavior:smooth;scroll-padding-top:56px}body{margin:0;background:var(--page);color:var(--ink);font:15px/1.6 system-ui,"Microsoft JhengHei",sans-serif}
nav{position:sticky;top:0;z-index:1;background:var(--card);border-bottom:1px solid var(--line);padding:10px 24px;display:flex;gap:20px;overflow-x:auto;white-space:nowrap}
main{max-width:1160px;margin:auto;padding:24px}h1{font-size:24px;margin:0}h2{font-size:18px;margin:0 0 8px}section{background:var(--card);border:1px solid var(--line);border-radius:8px;padding:20px;margin-top:20px}
a{color:var(--blue);text-decoration:none}a:hover{text-decoration:underline}p{margin:4px 0 12px}.dim{color:var(--dim)}code{font:13px ui-monospace,Consolas,monospace}.scroll{overflow-x:auto}
table{border-collapse:collapse;width:100%;font-size:14px}th{text-align:left;color:var(--dim);font-weight:500;white-space:nowrap}th,td{padding:8px 12px 8px 0;border-bottom:1px solid var(--line);vertical-align:top}td:first-child{white-space:nowrap}td a{white-space:nowrap}#back td:nth-child(3){white-space:nowrap}tr:target{outline:2px solid var(--blue)}
.badge{white-space:nowrap}.badge i{font-style:normal;display:inline-block;width:18px;height:18px;line-height:18px;border-radius:4px;text-align:center;font-size:11px;margin-right:6px;background:var(--line)}.good i{background:var(--good);color:#fff}.warn i{background:var(--warn);color:#0b0b0b}.bad i{background:var(--bad);color:#fff}.blue i{background:var(--blue);color:#fff}
#map{width:100%;min-width:760px;display:block}#map path{fill:none;stroke:var(--dim);stroke-width:1.2;opacity:.35}#map rect{fill:var(--page);stroke:var(--dim)}#map text{fill:var(--ink);font-size:14px;text-anchor:middle}#map .layer{text-anchor:start;fill:var(--dim)}#map g{cursor:pointer;outline:none}
#map.on path{opacity:.06}#map.on path.hit{opacity:1;stroke:var(--blue);stroke-width:2}#map.on g{opacity:.35}#map.on g.hit{opacity:1}#map.on g.me rect{stroke:var(--blue);stroke-width:2}details{margin-top:12px}summary{cursor:pointer;color:var(--blue)}
</style><nav><a href="#top">總覽</a><a href="#arch">架構</a><a href="#feat">功能</a><a href="#road">路線圖</a><a href="#back">待辦</a><a href="#test">驗證</a></nav><main id="top">
<h1>嘟嚕 開發總覽</h1><p class="dim">版本 ${esc(version)}　commit <code>${git('rev-parse', '--short', 'HEAD')}</code>${dirty ? `（另有 ${dirty} 個檔案還沒 commit）` : ''}　產生於 ${at}</p>
<section><h2>目前狀況</h2>${rows(['項目', '件數'], [tr(['功能', count(features, 3)]), tr(['待辦', count(backlog, 3)]), tr(['自動測試', count(suites.map(s => [verdict(s)]), 0)]), tr(['實機驗證', count(real, 2)])])}</section>
<section id="arch"><h2>系統架構（現行）</h2><p class="dim">線條從程式的引用自動找出，上面的用到下面的。指到或點一個模組，只看它的關係。目前沒有規劃中的架構改變。</p><div class="scroll">${svg}</div><details><summary>文字版</summary>${uses}</details>
<h2 style="margin-top:20px">外部系統與資料流</h2>${rows(['系統', '由誰連接', '傳什麼'], outside.map(r => tr(r.map(md))))}</section>
<section id="feat"><h2>功能</h2><p class="dim">「已實作」不代表已驗收，看「驗證」欄。</p>${rows(['編號', '功能', '狀態', '驗證', '模組'], features.map(r => tr([r[0], md(r[1]), badge(r[3]), md(r[4]), md(r[2])], r[0])))}</section>
<section id="road"><h2>路線圖</h2>${rows(['階段', '內容', '先決條件', '狀態'], road.map(r => tr([md(r[0]), md(r[1]), md(r[2]), badge(r[3])])))}<details><summary>已發布的 ${releases.length} 個版本</summary>${rows(['版本', '日期', '重點'], releases.map(r => tr([esc(r[1]), esc(r[2]), md(r[3])])))}</details></section>
<section id="back"><h2>待辦</h2>${rows(['編號', '優先', '類型', '狀態', '內容', '影響範圍', '驗收條件'], backlog.map(r => tr([r[0], r[2], r[1], badge(r[3]), md(r[4]), md(r[5]), md(r[6])], r[0])))}</section>
<section id="test"><h2>自動測試</h2><p class="dim">結果由 <code>tools/test.mjs</code> 記錄。通過之後相關檔案又改過，就算還沒測。</p>${rows(['測試', '類別', '結果', '上次執行', '何時要跑'], suites.map(s => tr([`<code>${s.id}</code>`, s.kind, badge(verdict(s)), `${esc(s.name)}<br><span class="dim">${s.last ? `${s.last.time.replace('T', ' ').slice(0, 16)}，${s.last.version}，${s.last.mode}，${s.last.seconds} 秒：${s.last.result}${s.last.why ? `（${esc(s.last.why)}）` : ''}${s.current ? '' : '；之後檔案有改'}` : '沒有紀錄'}</span>`, esc(s.when)])))}
<h2 style="margin-top:20px">實機驗證</h2>${rows(['環境', '範圍', '結果', '說明'], real.map(r => tr([md(r[0]), md(r[1]), badge(r[2]), md(r[3])])))}</section>
</main><script>
const map=document.getElementById('map');let pinned=null;
const show=u=>{map.classList.toggle('on',!!u);const near=new Set([u]);for(const p of map.querySelectorAll('path')){const hit=p.dataset.a===u||p.dataset.b===u;p.classList.toggle('hit',hit);if(hit){near.add(p.dataset.a);near.add(p.dataset.b)}}for(const g of map.querySelectorAll('g')){g.classList.toggle('hit',near.has(g.dataset.u));g.classList.toggle('me',g.dataset.u===u)}};
for(const g of map.querySelectorAll('g')){const u=g.dataset.u;g.onpointerenter=g.onfocus=()=>show(u);g.onpointerleave=g.onblur=()=>show(pinned);g.onclick=()=>show(pinned=pinned===u?null:u)}
</script></html>`;
writeFileSync(path.join(ROOT, 'dashboard.html'), page);
console.log(`已產生 ${path.join(ROOT, 'dashboard.html')}`);
