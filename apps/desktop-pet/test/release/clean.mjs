// 啟動清理的誤刪檢查。先把 DoroPet-0.2.1-portable.exe 複製到這個資料夾（需有 8.3 短檔名），再執行 node clean.mjs。
// 會自建隔離的 TEMP；確認子程序拿到隔離路徑後才繼續，不會動到真正的 %TEMP%。
import { spawn, execFileSync } from 'node:child_process'; import fs from 'node:fs'; import path from 'node:path'; import { sleep, until, connect } from './cdp.mjs';
const T=import.meta.dirname,exe=path.join(T,'DoroPet-0.2.1-portable.exe'),box=path.join(T,'隔離 測試'),ROOT=path.join(box,'暫存 資料夾'),AWAY=path.join(box,'別處');
const REAL=process.env.LOCALAPPDATA+'\\Temp',realNs=()=>fs.readdirSync(REAL).filter(x=>/^ns/i.test(x)).sort().join();const R0=realNs();
const psh=(...a)=>execFileSync('powershell',['-NoProfile','-ExecutionPolicy','Bypass',...a],{encoding:'utf8'});
let bad=0;const ck=(n,ok,d='')=>{if(!ok)bad++;console.log(ok?'PASS':'FAIL',n,d)};
fs.rmSync(box,{recursive:true,force:true});fs.mkdirSync(ROOT,{recursive:true});fs.mkdirSync(AWAY);
const SHORT=psh('-Command',`[Console]::OutputEncoding=[Text.Encoding]::UTF8;(New-Object -ComObject Scripting.FileSystemObject).GetFolder('${ROOT}').ShortPath`).trim();
const env={...process.env};for(const k of Object.keys(env))if(/^(VSCODE_|ELECTRON_RUN|TEMP$|TMP$)/i.test(k))delete env[k];env.TEMP=env.TMP=SHORT;
console.log('TEMP',SHORT);if(!/~/.test(SHORT))throw new Error('沒有短檔名');
ck('子程序拿到隔離 TEMP',execFileSync('cmd',['/d','/c','chcp 65001>nul&echo %TEMP%&echo %TMP%'],{env,encoding:'utf8'}).trim().split(/\s*\r?\n/).every(x=>x===SHORT));
const js=p=>fetch(`http://127.0.0.1:${p}/json`).then(r=>r.json()),kids=pid=>JSON.parse(psh('-Command',"ConvertTo-Json -Compress @(Get-CimInstance Win32_Process|select ProcessId,ParentProcessId,Name)")).reduce((o,x,i,all)=>{if(i===0){const go=p=>{o.push(p);all.filter(y=>y.ParentProcessId===p).forEach(y=>go(y.ProcessId))};go(pid)}return o},[]);
let port=9860;async function start(n){const prof=path.join(T,'prof-'+n);fs.rmSync(prof,{recursive:true,force:true});fs.mkdirSync(prof);fs.writeFileSync(path.join(prof,'pet-settings.json'),'{"mode":"2d","walk":false}');const P=port;port+=2;
  const a=spawn(exe,[`--user-data-dir=${prof}`,`--remote-debugging-port=${P}`,`--inspect=127.0.0.1:${P+1}`],{env,cwd:T,stdio:'ignore'});const main=await connect((await until('main',()=>js(P+1),90000))[0].webSocketDebuggerUrl),M=e=>main.ev(e,{includeCommandLineAPI:true});
  const info=await M(`globalThis.RQ=process.mainModule?process.mainModule.require.bind(process.mainModule):require;globalThis.E=RQ('electron');[RQ('os').tmpdir(),process.execPath].join('|')`),[t,x]=info.split('|');
  if(t.toLowerCase()!==SHORT.toLowerCase()||!fs.realpathSync.native(x).startsWith(ROOT)){for(const p of kids(a.pid))try{process.kill(p)}catch{};throw new Error('沒有隔離，已停止 '+info)}
  const page=await connect((await until('page',async()=>(await js(P)).find(t=>t.type==='page'&&t.url.includes('pet.html')))).webSocketDebuggerUrl);await until('svg',()=>page.ev(`!!document.querySelector('#pet svg.avatar-2d')`));
  return{a,M,page,main,prof,x,own:path.relative(ROOT,fs.realpathSync.native(x)).split(path.sep)[0],mode:async m=>{await M(`E.BrowserWindow.getAllWindows()[0].webContents.send('pet:command',{type:'mode',mode:'${m}'});1`);await sleep(4000);return page.ev(`!!document.querySelector('${m==='3d'?'#pet canvas':'#pet svg.avatar-2d'}')`)}}}
const quit=async r=>{r.M(`setTimeout(()=>E.app.quit(),200);1`).catch(()=>{});await sleep(400);r.page.close();r.main.close();await until('exit',()=>r.a.exitCode!==null,30000);await sleep(2000)};
const walk=d=>{const o=[];(function w(p,r){for(const e of fs.readdirSync(p,{withFileTypes:true})){const q=path.join(p,e.name),k=r+'/'+e.name;if(e.isSymbolicLink())o.push(k+'@');else if(e.isDirectory()){o.push(k+'/');w(q,k)}else o.push(k+':'+fs.statSync(q).size)}})(d,'');return o.sort().join('\n')};
const W=(...p)=>{const f=path.join(...p);fs.mkdirSync(path.dirname(f),{recursive:true});fs.writeFileSync(f,'data');return f},J=(to,...at)=>{const f=path.join(...at);fs.mkdirSync(path.dirname(f),{recursive:true});fs.symlinkSync(to,f,'junction')};
const full=(root,n,x='Doro Pet.exe')=>{W(root,n,'app',x);W(root,n,'app','resources','app.asar');W(root,n,'app','resources','web','packages','深 層','a.js');W(root,n,'7z-out','b.dll');W(root,n,'System.dll')};
// ---- things that must stay
full(ROOT,'nsOther.tmp','其他 程式.exe');W(ROOT,'nsPlug.tmp','System.dll');W(ROOT,'nsNoRes.tmp','app','Doro Pet.exe');W(ROOT,'nsResFile.tmp','app','Doro Pet.exe');W(ROOT,'nsResFile.tmp','app','resources');W(ROOT,'nsExeDir.tmp','app','Doro Pet.exe','x.txt');W(ROOT,'nsExeDir.tmp','app','resources','y');
full(ROOT,'nsWrongLevel.tmp\\sub');full(ROOT,'使用者的.tmp');full(ROOT,'xns1.tmp');full(ROOT,'ns2.tmp2');W(ROOT,'nsFile.tmp');
full(AWAY,'整包');J(path.join(AWAY,'整包'),ROOT,'nsJunc.tmp');J(path.join(AWAY,'整包','app'),ROOT,'nsAppJ.tmp','app');W(ROOT,'nsResJ.tmp','app','Doro Pet.exe');J(path.join(AWAY,'整包','app','resources'),ROOT,'nsResJ.tmp','app','resources');
full(ROOT,'nsNew.tmp');full(ROOT,'nsOneNew.tmp');full(ROOT,'nsFuture.tmp');full(ROOT,'nsDup.tmp');W(ROOT,'nsDup.old.tmp','使用者檔案.txt');
for(const n of['nsBusyExe.tmp','nsBusyFile.tmp','nsBusyCwd.tmp'])full(ROOT,n);fs.copyFileSync(process.execPath,path.join(ROOT,'nsBusyExe.tmp','app','Doro Pet.exe'));
const run=(x,cwd)=>spawn(x,['-e','setInterval(()=>{},1e3)'],{cwd,stdio:'ignore'}),b1=run(path.join(ROOT,'nsBusyExe.tmp','app','Doro Pet.exe'),T),b2=run(process.execPath,path.join(ROOT,'nsBusyCwd.tmp','app','resources','web'));const fd=fs.openSync(path.join(ROOT,'nsBusyFile.tmp','app','resources','web','packages','深 層','a.js'),'r');
// ---- leftovers that must go, but not what their links point to
W(AWAY,'照片','a.jpg');W(AWAY,'照片','子 夾','b.jpg');full(ROOT,'nsOld 中文 空白.tmp');const O=path.join(ROOT,'nsOld 中文 空白.tmp');for(const p of['照片連結','app\\連結','app\\resources\\連結','app\\resources\\web\\packages\\連結','7z-out\\連結'])J(path.join(AWAY,'照片'),O,p);fs.chmodSync(path.join(O,'app','resources','app.asar'),0o444);
full(ROOT,'NSUPPER.TMP');full(ROOT,'nsHalf.old.tmp');
const names=fs.readdirSync(ROOT).filter(n=>!['nsNew.tmp','nsFuture.tmp','nsFile.tmp','nsJunc.tmp'].includes(n));await sleep(300);psh('-File',path.join(T,'age.ps1'),'-Root',ROOT,'-Hours','24','-Names',names.join('|'));psh('-File',path.join(T,'age.ps1'),'-Root',ROOT,'-Hours','-24','-Names','nsFuture.tmp');psh('-File',path.join(T,'age.ps1'),'-Root',AWAY,'-Hours','24','-Names','整包');fs.utimesSync(path.join(ROOT,'nsOneNew.tmp','app','Doro Pet.exe'),new Date(0),new Date(0)); // mtime old, ctime = now
const st=fs.statSync(path.join(ROOT,'nsOther.tmp','app'));ck('時間改到 24 小時前（含 ctime）',[st.mtimeMs,st.ctimeMs,st.birthtimeMs].every(t=>Date.now()-t>23*36e5));
const GO=['nsOld 中文 空白.tmp','NSUPPER.TMP','nsHalf.old.tmp'],all=fs.readdirSync(ROOT),snap=Object.fromEntries(all.filter(n=>!GO.includes(n)&&n!=='nsFile.tmp').map(n=>[n,walk(path.join(ROOT,n))])),away0=walk(AWAY);
try{
let r=await start('a');console.log('自己的',r.own,'execPath',r.x.slice(-60));await sleep(20000);const own0=walk(path.join(ROOT,r.own));
let now=fs.readdirSync(ROOT);for(const n of GO)ck('舊殘留清掉 '+n,!now.includes(n)&&!now.includes(n.replace(/\.tmp$/i,'.old.tmp')));
for(const n of Object.keys(snap))ck('原封不動 '+n,now.includes(n)&&walk(path.join(ROOT,n))===snap[n]);ck('原封不動 nsFile.tmp',now.includes('nsFile.tmp'));ck('連結指到的別處沒動',walk(AWAY)===away0);
ck('沒有多出別的',now.every(n=>all.includes(n)||n===r.own||!/^ns/i.test(n)),now.filter(n=>!all.includes(n)).join());ck('自己的還在',fs.existsSync(path.join(ROOT,r.own,'app','resources','web','packages')));ck('3D',await r.mode('3d'));ck('2D',await r.mode('2d'));
// kill everything -> leftover
const own1=r.own;for(const p of kids(r.a.pid))try{process.kill(p)}catch{};await sleep(3000);ck('強制結束後有殘留',fs.existsSync(path.join(ROOT,own1,'app','Doro Pet.exe')),own1);r.page.close();r.main.close();
r=await start('b');await sleep(19000);ck('剛留下的（不到 10 分鐘）先不刪',fs.existsSync(path.join(ROOT,own1,'app','Doro Pet.exe')));
psh('-File',path.join(T,'age.ps1'),'-Root',ROOT,'-Hours','1','-Names',own1+'|'+r.own); // own one aged as well: must be recognised by path or by being in use
const own2=r.own;const s=spawn(exe,[`--user-data-dir=${r.prof}`],{env,cwd:T,stdio:'ignore'});await until('second',()=>s.exitCode!==null,60000);await sleep(1500);ck('重複點擊：第一份還在',fs.existsSync(path.join(ROOT,own2,'app','resources','web','packages'))&&await r.mode('3d'));
// another profile = a second running pet whose cleaner sees the aged folder of the first one
const q=await start('c');await sleep(20000);ck('真實殘留清掉',!fs.readdirSync(ROOT).some(n=>n.startsWith(own1.replace('.tmp',''))));ck('另一隻執行中（時間也改舊）沒被刪',fs.existsSync(path.join(ROOT,own2,'app','resources','web','packages')));ck('另一隻仍能切 2D/3D',await r.mode('2d')&&await r.mode('3d'));ck('自己 2D/3D',await q.mode('3d')&&await q.mode('2d'));
await quit(q);await quit(r);now=fs.readdirSync(ROOT);ck('正常關閉無殘留',!now.includes(q.own)&&!now.includes(own2),now.filter(n=>!all.includes(n)).join());for(const n of Object.keys(snap))if(!now.includes(n)||walk(path.join(ROOT,n))!==snap[n])ck('最後仍原封不動 '+n,false);ck('別處最後仍沒動',walk(AWAY)===away0);
}catch(e){ck('流程',false,e.message)}
b1.kill();b2.kill();fs.closeSync(fd);ck('真的 %TEMP% 的 ns* 沒變',realNs()===R0,R0);console.log('FAIL 數',bad);process.exit(0);
