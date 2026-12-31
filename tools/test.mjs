// Runs the test suites one after another without taking over the computer, and writes down what really ran.
//   node tools/test.mjs                    list the suites and which ones need to run again
//   node tools/test.mjs changed            the suites whose files changed since they last passed (heavy ones are only named)
//   node tools/test.mjs unit web ...       these suites        node tools/test.mjs all      everything, before a release
//   --mode eco|balanced|performance        default eco (or DORO_MODE); only for development, the products never read it
// Suites are described in tests/suites.json; results go to tests/results.json. Only processes started here are ever stopped.
import { spawn, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { availableParallelism, constants, cpus, freemem, setPriority, tmpdir } from 'node:os';
import path from 'node:path';

export const ROOT = path.resolve(import.meta.dirname, '..');
const RESULTS = path.join(ROOT, 'tests/results.json'), json = f => JSON.parse(readFileSync(f, 'utf8'));
export const git = (...a) => spawnSync('git', ['-c', 'core.quotepath=off', ...a], { cwd: ROOT, encoding: 'utf8', maxBuffer: 1e8 }).stdout.trim();

// jobs: browsers (or similar) at the same time. busy: wait while the computer has less free memory or more load than this.
const threads = availableParallelism();
const MODES = {
  eco: { jobs: 2, low: true, busy: { freeGB: 1.5, load: 0.85 } },
  balanced: { jobs: Math.max(2, Math.min(3, threads >> 1)), low: true, busy: { freeGB: 1, load: 0.95 } },
  performance: { jobs: Math.max(2, threads >> 1), low: false, busy: null },
};

/** The content of the files a suite covers, whatever the line endings. */
function fingerprint(covers) {
  const h = createHash('sha256');
  for (const f of [...new Set(git('ls-files', '-co', '--exclude-standard', '--', ...covers).split('\n'))].sort()) {
    const full = path.join(ROOT, f);
    if (f && f !== 'tests/results.json' && existsSync(full)) h.update(f).update('\0').update(readFileSync(full).toString('latin1').replaceAll('\r\n', '\n')).update('\0');
  }
  return h.digest('hex').slice(0, 16);
}
/** Every suite with its last result; `current` is false when its files changed afterwards. */
export function suiteStates() {
  const last = existsSync(RESULTS) ? json(RESULTS) : {};
  return json(path.join(ROOT, 'tests/suites.json')).suites.map(s => { const files = fingerprint(s.covers), r = last[s.id]; return { ...s, files, last: r, current: r?.files === files }; });
}
export const verdict = s => !s.last ? 'NOT TESTED' : s.current ? s.last.result : 'NOT TESTED';

const sleep = ms => new Promise(r => setTimeout(r, ms));
async function load() {
  const sum = () => cpus().reduce((t, c) => { for (const [k, v] of Object.entries(c.times)) { t.all += v; if (k === 'idle') t.idle += v; } return t; }, { all: 0, idle: 0 });
  const a = sum(); await sleep(2000); const b = sum();
  return 1 - (b.idle - a.idle) / (b.all - a.all || 1);
}
/** Waits up to a minute for the computer to calm down; returns the reason when it does not. */
async function tooBusy(limit) {
  for (let i = 0; limit; i++) {
    const l = await load(), free = freemem() / 2 ** 30;
    if (l <= limit.load && free >= limit.freeGB) return null;
    const why = `處理器 ${Math.round(l * 100)}%、可用記憶體 ${free.toFixed(1)} GB`;
    if (i >= 6) return why;
    if (!i) console.log(`電腦正忙（${why}），最多等一分鐘…`);
    await sleep(8000);
  }
  return null;
}
/** Each suite gets a temp folder of its own (browser profiles, made-up data), removed afterwards. */
const clean = dir => { try { rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 500 }); } catch { console.log(`暫存資料夾還在使用中，一天後的下次測試會再清：${dir}`); } };
const cleanOld = () => { for (const n of readdirSync(tmpdir())) if (/^doro-run-\w{6}$/.test(n)) { const d = path.join(tmpdir(), n); try { if (Date.now() - statSync(d).mtimeMs > 864e5) clean(d); } catch { /* gone */ } } };
let child = null;
function stop() {
  if (!child || child.exitCode !== null) return;
  if (process.platform === 'win32') spawnSync('taskkill', ['/pid', String(child.pid), '/t', '/f'], { stdio: 'ignore' });
  else try { process.kill(-child.pid, 'SIGKILL'); } catch { /* already gone */ }
}
const command = (line, cwd, env, ms) => new Promise(ok => {
  child = spawn(line, { cwd, env, shell: true, stdio: 'inherit', detached: process.platform !== 'win32' });
  let late = false; const timer = setTimeout(() => { late = true; stop(); }, ms);
  child.on('exit', code => { clearTimeout(timer); ok(late ? '逾時' : code === 0 ? null : `結束代碼 ${code}`); });
});

async function main() {
  const args = process.argv.slice(2), at = args.indexOf('--mode'), name = at < 0 ? process.env.DORO_MODE || 'eco' : args.splice(at, 2)[1], mode = MODES[name];
  if (!mode) { console.error(`沒有這個模式：${name}。可用：${Object.keys(MODES).join('、')}`); return 2; }
  const all = suiteStates(), unknown = args.filter(a => !['changed', 'all'].includes(a) && !all.some(s => s.id === a));
  if (unknown.length) { console.error(`沒有這組測試：${unknown.join('、')}。可用：${all.map(s => s.id).join('、')}、changed、all`); return 2; }
  if (!args.length) {
    for (const s of all) console.log(`${s.id.padEnd(10)}${(s.last && !s.current ? '要重測' : verdict(s)).padEnd(12)}${s.name}（${s.when}${s.heavy ? '；高負載' : ''}）${s.last ? `　上次 ${s.last.result} ${s.last.time.slice(0, 16)}` : ''}`);
    return 0;
  }
  const due = s => verdict(s) !== 'PASS';
  const todo = all.filter(s => args.includes('all') || args.includes(s.id) || (args.includes('changed') && due(s) && !s.heavy));
  const left = args.includes('changed') ? all.filter(s => s.heavy && due(s) && !todo.includes(s)) : [];
  if (mode.low) setPriority(constants.priority.PRIORITY_BELOW_NORMAL); // everything started from here inherits it
  for (const sig of ['SIGINT', 'SIGTERM']) process.on(sig, () => { stop(); process.exit(130); });
  console.log(`模式 ${name}：同時 ${mode.jobs} 個瀏覽器，${mode.low ? '低' : '一般'}優先權`);
  cleanOld();
  const report = [];
  for (const s of todo) {
    console.log(`\n── ${s.id}：${s.name}`);
    const why = s.light ? null : await tooBusy(mode.busy);
    if (why) { report.push([s.id, 'NOT TESTED', `電腦太忙（${why}），沒有執行`]); continue; }
    const tmp = mkdtempSync(path.join(tmpdir(), 'doro-run-')), start = Date.now(), env = { ...process.env, JOBS: String(mode.jobs), TEMP: tmp, TMP: tmp, TMPDIR: tmp }; let bad = null;
    for (const line of s.run) { bad = await command(line, path.join(ROOT, s.cwd), env, Math.max(1, s.timeout * 1000 - (Date.now() - start))); if (bad) break; }
    const seconds = Math.round((Date.now() - start) / 1000), result = bad ? 'FAIL' : process.env.ONLY ? 'PARTIAL' : 'PASS'; // ONLY: part of the web suite
    const now = existsSync(RESULTS) ? json(RESULTS) : {}; // read again: another run may have written meanwhile
    now[s.id] = { result, ...(bad ? { why: bad } : {}), time: new Date(start - new Date().getTimezoneOffset() * 60000).toISOString().slice(0, 19), version: json(path.join(ROOT, 'apps/desktop-pet/package.json')).version, mode: name, seconds, files: s.files };
    writeFileSync(RESULTS, JSON.stringify(now, null, 2) + '\n');
    clean(tmp);
    report.push([s.id, result, `${seconds} 秒${bad ? `，${bad}` : ''}`]);
  }
  console.log('\n結果'); for (const r of report) console.log(`${r[0].padEnd(10)}${r[1].padEnd(12)}${r[2]}`);
  if (!todo.length) console.log('沒有需要重跑的測試。');
  if (left.length) console.log(`高負載、還沒重測：${left.map(s => s.id).join('、')}（電腦有空時指名執行）`);
  return report.every(r => r[1] === 'PASS') ? 0 : 1;
}
if (process.argv[1] && path.resolve(process.argv[1]) === import.meta.filename) process.exit(await main());
