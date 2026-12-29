// Builds dist/doro-pet-<version>.vsix: copies the extension and the shared web
// files into dist/stage (keeping the repo layout under web/) and runs vsce there.
import { cpSync, rmSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import path from 'node:path';

const here = path.resolve(import.meta.dirname, '..'), repo = path.resolve(here, '..', '..');
const stage = path.join(here, 'dist', 'stage');
rmSync(stage, { recursive: true, force: true });
mkdirSync(stage, { recursive: true });
for (const f of ['extension.js', 'README.md', 'media']) cpSync(path.join(here, f), path.join(stage, f), { recursive: true });
for (const f of ['packages', 'character', 'apps/embed/pet-widget.js']) cpSync(path.join(repo, f), path.join(stage, 'web', f), { recursive: true, filter: p => p !== path.join(repo, 'packages', 'assistant') }); // the assistant is only in the desktop pet

for (const f of ['LICENSE', 'THIRD_PARTY_NOTICES.md']) cpSync(path.join(repo, f), path.join(stage, f));

const pkg = JSON.parse(readFileSync(path.join(here, 'package.json'), 'utf8'));
delete pkg.scripts; delete pkg.devDependencies;
writeFileSync(path.join(stage, 'package.json'), JSON.stringify(pkg, null, 2));

const out = path.join(here, 'dist', `${pkg.name}-${pkg.version}.vsix`);
const vsce = path.join(here, 'node_modules', '@vscode', 'vsce', 'vsce');
const r = spawnSync(process.execPath, [vsce, 'package', '--no-dependencies', '--allow-missing-repository', '--out', out], { cwd: stage, stdio: 'inherit' });
rmSync(stage, { recursive: true, force: true });
process.exit(r.status ?? 1);
