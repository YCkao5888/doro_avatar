// 打包後免安裝版的實跑檢查：node port.mjs <portable.exe> normal,twice,early,killapp,killall,run
// killall 會在暫存資料夾留下約 750 MB，跑完要手動刪。
import { spawn, execFileSync } from 'node:child_process'; import fs from 'node:fs'; import path from 'node:path'; import os from 'node:os'; import { sleep, until, connect } from './cdp.mjs';
const exe=process.argv[2],want=process.argv[3].split(','),T=import.meta.dirname,TMP=os.tmpdir();
const env={...process.env};for(const k of Object.keys(env))if(/^(VSCODE_|ELECTRON_RUN)/.test(k))delete env[k];
const js=p=>fetch(`http://127.0.0.1:${p}/json`).then(r=>r.json()),tmp=()=>fs.readdirSync(TMP).filter(n=>!/^(claude|\.)/.test(n)),size=d=>{let s=0;try{for(const e of fs.readdirSync(d,{recursive:true,withFileTypes:true}))if(e.isFile())s+=fs.statSync(path.join(e.parentPath,e.name)).size}catch{}return Math.round(s/1e6)+'MB'};
const ps=()=>JSON.parse(execFileSync('powershell',['-NoProfile','-Command',"[Console]::OutputEncoding=[Text.Encoding]::UTF8;ConvertTo-Json -Compress @(Get-CimInstance Win32_Process|select ProcessId,ParentProcessId,Name,CommandLine)"],{encoding:'utf8',maxBuffer:1e8}));
const tree=pid=>{const all=ps(),out=[];const go=p=>{for(const x of all)if(x.ParentProcessId===p&&!out.includes(x)){out.push(x);go(x.ProcessId)}};const me=all.find(x=>x.ProcessId===pid);if(me)out.push(me);go(pid);return out};
const doro=()=>ps().filter(x=>/doro ?pet/i.test(x.Name)).map(x=>x.Name+':'+x.ProcessId);
const login=()=>{try{return execFileSync('reg',['query','HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Run'],{encoding:'utf8'})}catch{return''}};
let port=9950;const fresh=n=>{const p=path.join(T,'prof-'+n);fs.rmSync(p,{recursive:true,force:true});fs.mkdirSync(p);fs.writeFileSync(path.join(p,'pet-settings.json'),'{"mode":"2d","walk":false}');return p};
async function start(prof){const P=port;port+=2;const t0=Date.now(),a=spawn(exe,[`--user-data-dir=${prof}`,`--remote-debugging-port=${P}`,`--inspect=127.0.0.1:${P+1}`],{env,stdio:'ignore'});
  const main=await connect((await until('main',()=>js(P+1),90000))[0].webSocketDebuggerUrl),M=e=>main.ev(e,{includeCommandLineAPI:true}),page=await connect((await until('page',async()=>(await js(P)).find(t=>t.type==='page'&&t.url.includes('pet.html')))).webSocketDebuggerUrl);
  await until('svg',()=>page.ev(`!!document.querySelector('#pet svg.avatar-2d')`));console.log('  啟動到有畫面',((Date.now()-t0)/1000).toFixed(1)+'s');
  await M(`globalThis.E=process.mainModule?process.mainModule.require('electron'):require('electron');globalThis.W=E.BrowserWindow.getAllWindows()[0];if(!E.Menu.__b){E.Menu.__b=E.Menu.buildFromTemplate;E.Menu.buildFromTemplate=t=>{globalThis.TPL=t;return E.Menu.__b(t)}}W.hide();W.showInactive();1`);await sleep(500);
  // click an item of the real menu template by its labels
  const menu=(...ls)=>M(`(()=>{let t=TPL,i;for(const l of ${JSON.stringify(ls)}){i=t.find(x=>x.label===l);if(!i)return 'no '+l;t=i.submenu}i.click({checked:true});return 'ok'})()`);
  const shot=async n=>{const r=await page.cdp('Page.captureScreenshot',{format:'png'});fs.writeFileSync(path.join(T,n+'.png'),Buffer.from(r.result.data,'base64'))};
  const res=await M('process.resourcesPath');return{a,main,page,M,menu,shot,res,ev:e=>page.ev(e)}}
const DRAWN=`(()=>{const s=document.querySelector('#pet canvas');if(!s)return null;const c=document.createElement('canvas');c.width=s.width;c.height=s.height;const g=c.getContext('2d');g.drawImage(s,0,0);const d=g.getImageData(0,0,c.width,c.height).data;let n=0;for(let i=3;i<d.length;i+=4)if(d[i]>200)n++;return +(n/(d.length/4)).toFixed(3)})()`;
const gone=async(a,ms=30000)=>{const t=Date.now();await until('exit',()=>a.exitCode!==null||a.signalCode,ms).catch(()=>console.log('  外殼沒有結束'));await sleep(2500);return ((Date.now()-t)/1000).toFixed(1)};
const S={
 async normal(){const p=fresh('normal'),r=await start(p);r.page.cdp('Runtime.enable');r.page.cdp('Log.enable');console.log('  資源',r.res);
  const labels=await r.M(`TPL.map(x=>x.label||'-').join('|')`);console.log('  選單',labels);const slots=await r.M(`TPL.find(x=>x.label==='裝備').submenu.map(s=>s.label+':'+s.submenu.map(i=>i.label).join('/')).join(' ; ')`);console.log('  裝備',slots);
  await sleep(1500);await r.shot('n-2d');
  for(const [mode,k]of[['2D','2d'],['3D','3d']]){console.log('  切',mode,await r.menu(mode));await sleep(3500);if(k==='3d')console.log('  3D 有像素比例',await r.ev(DRAWN));
   const items=await r.M(`TPL.find(x=>x.label==='裝備').submenu.map(s=>[s.label,s.submenu.slice(1).map(i=>i.label)])`);let bad=0,n=0;for(const[s,l]of items)for(const i of l){const x=await r.menu('裝備',s,i);n++;await sleep(120);if(x!=='ok')bad++}console.log('  逐一穿戴',n,'次，失敗',bad);
   for(const[s]of items)await r.menu('裝備',s,'（無）');const H=items.find(x=>x[1].some(i=>/派對帽/.test(i))),h=H[1].find(i=>/派對帽/.test(i)),L=items.find(x=>/左/.test(x[0])),v=L[1].find(i=>/看板/.test(i));console.log('  ',await r.menu('裝備',H[0],h),await r.menu('裝備',L[0],v));await sleep(2300);await r.menu('說句話');await sleep(700);
   console.log('  泡泡',await r.ev(`(()=>{const e=document.querySelector('.avatar-speech'),b=e.getBoundingClientRect();return [e.classList.contains('show'),e.textContent,Math.round(b.left),Math.round(b.top),Math.round(b.right),innerWidth,innerHeight].join(' ')})()`));await r.shot('n-'+k+'-gear')}
  console.log('  隱藏/顯示',await r.menu('隱藏嘟嚕'),await r.M('W.isVisible()'),await r.M('W.showInactive();W.isVisible()'));
  for(const s of['60%','200%','100%']){await r.menu('大小',s);await sleep(600);console.log('  大小',s,JSON.stringify(await r.M('W.getBounds()')))}
  const act=await r.M(`TPL.find(x=>x.label==='動作').submenu.map(i=>i.label)`);for(const a of act){await r.menu('動作',a);await sleep(150)}console.log('  動作',act.length);
  await r.menu('配色','天空藍').then(x=>console.log('  配色天空藍',x));await sleep(900);await r.shot('n-3d-sky');
  console.log('  外部資源',await r.ev(`performance.getEntriesByType('resource').map(e=>e.name).filter(u=>!u.startsWith(location.origin)&&!u.startsWith('data:')).length`),'console 錯誤',JSON.stringify(r.page.events.filter(e=>/exceptionThrown/.test(e.method)||(e.method==='Log.entryAdded'&&e.params.entry.level==='error')||(e.method==='Runtime.consoleAPICalled'&&/error|warn/.test(e.params.type))).map(e=>JSON.stringify(e.params).slice(0,200))));
  fs.cpSync(r.res,path.join(T,'unpacked-res'),{recursive:true});await bye(r,p)},
 async twice(){const p=fresh('twice'),r=await start(p);const t1=tmp();const b=spawn(exe,[`--user-data-dir=${p}`],{env,stdio:'ignore'});await sleep(6000);const during=tmp().filter(x=>!t1.includes(x));await until('b',()=>b.exitCode!==null,60000);await sleep(2500);console.log('  第二次啟動結束碼',b.exitCode,'期間新增',during,'結束後剩',tmp().filter(x=>!t1.includes(x)&&/^ns/.test(x)),'第一份仍在',fs.existsSync(r.res+'/web/packages'));
  await r.M('W.hide()');const c=spawn(exe,[`--user-data-dir=${p}`],{env,stdio:'ignore'});await until('c',()=>c.exitCode!==null,60000);console.log('  隱藏後再開：叫得出來',await r.M('W.isVisible()'),'視窗數',await r.M('E.BrowserWindow.getAllWindows().length'));
  console.log('  切 3D',await r.menu('3D'));await sleep(5000);console.log('  3D 有像素比例',await r.ev(DRAWN));await r.shot('t-3d');await r.menu('2D');await sleep(2000);console.log('  切回 2D',await r.ev(`!!document.querySelector('#pet svg.avatar-2d')`));await bye(r,p)},
async run(){const p=fresh('run'),r=await start(p);const d=path.dirname(path.dirname(r.res));console.log('  名稱',await r.M('[E.app.getName(),E.app.getVersion(),E.app.getPath("appData"),E.app.isPackaged,process.env.PORTABLE_EXECUTABLE_FILE].join(" | ")'));console.log('  執行中佔用',size(d),fs.readdirSync(d).map(x=>x+' '+size(path.join(d,x))),'舊的殘留還在',tmp().filter(x=>/^ns/.test(x)));await bye(r,p)},
 async early(){const p=fresh('early'),a=spawn(exe,[`--user-data-dir=${p}`,'--remote-debugging-port=9990','--inspect=127.0.0.1:9991'],{env,stdio:'ignore'});await sleep(1200);const b=spawn(exe,[`--user-data-dir=${p}`,'--remote-debugging-port=9990','--inspect=127.0.0.1:9991'],{env,stdio:'ignore'});
  const m=await connect((await until('main',()=>js(9991),90000))[0].webSocketDebuggerUrl);await sleep(9000);console.log('  快速連點兩次：結束碼',a.exitCode,b.exitCode,'程序',doro());await m.ev(`setTimeout(()=>(process.mainModule?process.mainModule.require('electron'):require('electron')).app.quit(),200);1`,{includeCommandLineAPI:true}).catch(()=>{});m.close();await gone(a.exitCode===null?a:b)},
 async killapp(){const p=fresh('killapp'),r=await start(p);const pid=await r.M('process.pid');console.log('  只結束桌寵主程序',pid,'（外殼留著）');process.kill(pid);await gone(r.a)},
 async killall(){const p=fresh('killall'),r=await start(p);const t=tree(r.a.pid);console.log('  結束整棵',t.map(x=>x.Name+':'+x.ProcessId).join(' '));for(const x of t)try{process.kill(x.ProcessId)}catch{}await sleep(3000)},
};
async function bye(r,p){r.M(`TPL.find(x=>x.label==='結束').click();1`).catch(()=>{});await sleep(100);r.page.close();r.main.close();console.log('  結束耗時',await gone(r.a),'s；結束碼',r.a.exitCode,'；設定',fs.readFileSync(path.join(p,'pet-settings.json'),'utf8').replace(/\s+/g,'').slice(0,160))}
for(const n of want){console.log('##',n);const before=tmp(),L=login();try{await S[n]()}catch(e){console.log('  錯誤',e.message)}const left=tmp().filter(x=>!before.includes(x));console.log('  殘留程序',doro(),'；TEMP 新增',left.map(x=>x+' '+size(path.join(TMP,x))),'；登入項變動',login()!==L)}
process.exit(0);
