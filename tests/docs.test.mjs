// Keeps the documents in step with the code: versions, links, paths, and that nothing new stays undocumented.
//   node --test tests/docs.test.mjs        (also part of npm test in apps/desktop-pet)
import test from 'node:test';
import assert from 'node:assert';
import { readFileSync, existsSync, readdirSync } from 'node:fs';
import path from 'node:path';

const ROOT = path.resolve(import.meta.dirname, '..');
const read = p => readFileSync(path.join(ROOT, p), 'utf8').replace(/^\uFEFF/, '');
const folders = p => readdirSync(path.join(ROOT, p), { withFileTypes: true }).filter(d => d.isDirectory()).map(d => d.name);
// Living documents. docs/archive and artifacts are history and may be out of date.
const DOCS = ['README.md', 'CLAUDE.md', 'CONTRIBUTING.md', 'SECURITY.md', 'CHANGELOG.md', 'apps/vscode-pet/README.md', 'AGENTS.md', '.claude/skills/avatar-content/SKILL.md', '.claude/skills/dev-workflow/SKILL.md', 'docs/archive/README.md',
  ...readdirSync(path.join(ROOT, 'docs')).filter(f => f.endsWith('.md')).map(f => `docs/${f}`)];

test('one version everywhere', () => {
  const { version } = JSON.parse(read('apps/desktop-pet/package.json')), lock = JSON.parse(read('apps/desktop-pet/package-lock.json'));
  assert.equal(lock.version, version, 'package-lock.json'); assert.equal(lock.packages[''].version, version, 'package-lock.json');
  assert.equal(/^## (\S+?)（/m.exec(read('CHANGELOG.md'))?.[1], version, 'CHANGELOG.md 最上面的版本');
  assert.equal(/^- 版本：(\S+)/m.exec(read('docs/HANDOVER.md'))?.[1], version, 'docs/HANDOVER.md 的版本：更新時請一併檢查 docs/STATUS.md');
});
test('links lead somewhere', () => {
  const bad = DOCS.flatMap(d => [...read(d).matchAll(/\]\(([^)\s]+)\)|<img src="([^"]+)"/g)].map(m => m[1] ?? m[2])
    .filter(l => !/^(https?:|#|mailto:)/.test(l) && !existsSync(path.join(ROOT, path.dirname(d), decodeURI(l.split('#')[0])))).map(l => `${d} → ${l}`));
  assert.deepEqual(bad, []);
});
test('paths that are named exist', () => {
  const top = /^\/?(apps|packages|features|character|docs|tests|tools|artifacts|\.github|\.claude|\.githooks)\/[^\s`]*$/;
  const bad = DOCS.filter(d => d !== 'CHANGELOG.md').flatMap(d => [...read(d).matchAll(/`([^`\n]+)`/g)].map(m => m[1].replace(/\?.*$/, ''))
    .filter(p => top.test(p) && !/[<>*{}…]/.test(p) && !/settings\.local|\/dist\b/.test(p) && !existsSync(path.join(ROOT, p))).map(p => `${d} → ${p}`));
  assert.deepEqual(bad, []);
});
test('every app, feature and guide is mentioned', () => {
  const readme = read('README.md'), assistant = read('docs/ASSISTANT.md');
  for (const a of folders('apps')) assert.ok(readme.includes(`apps/${a}/`), `README.md 沒有提到 apps/${a}/`);
  for (const f of folders('features')) { assert.ok(readme.includes(`\`${f}\``), `README.md 沒有提到功能 ${f}`); assert.ok(assistant.includes(`features/${f}/`), `docs/ASSISTANT.md 沒有提到 features/${f}/`); }
  for (const d of DOCS.filter(d => /^docs\/[^/]+$/.test(d))) assert.ok(readme.includes(`(${d})`), `README.md 沒有連到 ${d}`);
});
test('the status document can be trusted', () => {
  const rows = h => read('docs/STATUS.md').replaceAll('\r\n', '\n').split(`\n## ${h}\n`)[1].split('\n## ')[0].split('\n').filter(l => l.startsWith('|')).slice(2).map(l => l.slice(1, -1).split('|').map(c => c.trim()));
  const STATE = ['已實作', '開發中', '已規劃', '待確認', '受阻', '暫緩'], ids = [...rows('功能'), ...rows('待辦')].map(r => r[0]);
  assert.equal(new Set(ids).size, ids.length, '編號重複');
  for (const [h, columns, at, allowed] of [['功能', 5, 3, STATE], ['待辦', 7, 3, STATE], ['路線圖', 4, 3, STATE], ['實機驗證', 4, 2, ['PASS', 'FAIL', 'PARTIAL', 'NOT TESTED']]])
    for (const r of rows(h)) { assert.equal(r.length, columns, `${h}「${r[0]}」的欄數`); assert.ok(allowed.includes(r[at]), `${h}「${r[0]}」的狀態：${r[at]}`); }
  assert.deepEqual([...new Set(read('docs/STATUS.md').match(/\b[FB]-\d+/g))].filter(i => !ids.includes(i)), [], '提到不存在的編號');
});
test('the README stays short', () => { assert.ok(read('README.md').split('\n').length <= 90, 'README 只放重點，細節移到 docs/'); });
