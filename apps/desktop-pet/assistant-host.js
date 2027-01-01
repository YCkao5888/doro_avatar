// Runs the assistant and its features in the main process: files, model settings, the
// windows (a small card for every day, a large one to organise), the shortcut and reminders. The pet only hears about moods (see onMood), never about to-dos.

const { app, BrowserWindow, Notification, globalShortcut, clipboard, ipcMain, net, powerMonitor, safeStorage, screen } = require('electron');
const fs = require('fs');
const path = require('path');
const { pathToFileURL } = require('url');
const { createOutlookSource } = require('./calendar-outlook.js');
const { createIcalSource, cleanIcalUrl } = require('./calendar-ical.js');
const { combineSources } = require('./calendar-source.js');

// Not Alt+Shift+...: Windows uses that to switch the input language.
const MAC = process.platform === 'darwin';
const HOTKEYS = ['Control+Alt+D', 'Control+Alt+Space', 'Control+Shift+Space', 'F8', 'off'];
const CLOCK = /^([01]\d|2[0-3]):[0-5]\d$/;
/** reviewAt: when to look back on the day; '' = never. */
function cleanTimes(s) {
  const pair = (a, b, x, y) => (CLOCK.test(s?.[a]) && CLOCK.test(s?.[b]) && s[a] < s[b] ? { [a]: s[a], [b]: s[b] } : { [a]: x, [b]: y });
  return {
    reviewAt: s?.reviewAt === '' || CLOCK.test(s?.reviewAt) ? s.reviewAt : '17:30', outlook: s?.outlook === true,
    ...pair('workStart', 'workEnd', '09:00', '18:00'), ...(s?.lunchStart === '' ? { lunchStart: '', lunchEnd: '' } : pair('lunchStart', 'lunchEnd', '12:00', '13:00')),
  };
}
const hotkeyLabel = k => (k === 'off' ? '不使用' : MAC ? k.replace('Control+', '⌃').replace('Alt+', '⌥').replace('Shift+', '⇧') : k.replace('Control', 'Ctrl'));

/** JSON file that is never half written. A damaged one is kept aside instead of being overwritten. */
function jsonFile(file) {
  return {
    load() {
      let text;
      try { text = fs.readFileSync(file, 'utf8'); } catch (e) { if (e.code === 'ENOENT') return null; throw e; }
      try { return JSON.parse(text); }
      catch { fs.renameSync(file, `${file}.broken-${Date.now()}`); return null; }
    },
    save(data) {
      fs.mkdirSync(path.dirname(file), { recursive: true });
      fs.writeFileSync(file + '.tmp', JSON.stringify(data, null, 2));
      fs.renameSync(file + '.tmp', file);
    },
  };
}

/**
 * @param {{root: string, origin: string, dir: string, icon: string, anchor: () => Electron.Rectangle,
 *   onMood: (mood: string, say?: string) => void, onBadge: (text: string, calm: boolean) => void, onQuiet: (on: boolean) => void}} o
 *   root: folder with the web files; dir: where the data is kept; anchor: where the pet stands, to open next to it
 */
async function createAssistantHost({ root, origin, dir, icon, anchor, onMood, onBadge, onQuiet }) {
  const load = p => import(pathToFileURL(path.join(root, p)).href);
  const [{ createAssistant }, { createClient, cleanBaseUrl }, { createTodoFeature }, { focus, glanceText, review }, { createNotes }, { createCalendarFeature }, { cleanEvents, upcoming, nextText }, { createFocusFeature }] = await Promise.all(
    ['packages/assistant/assistant.js', 'packages/assistant/openai-client.js', 'features/todo/feature.js', 'features/todo/model.js', 'features/notes/model.js', 'features/calendar/feature.js', 'features/calendar/model.js', 'features/focus/feature.js'].map(load));

  let win = null, card = null;
  const tell = (ch, ...a) => { for (const w of [win, card]) if (w && !w.isDestroyed()) w.webContents.send(`assistant:${ch}`, ...a); };

  // ---------- model settings ----------
  const settingsFile = jsonFile(path.join(dir, 'settings.json')), saved = settingsFile.load();
  const text = v => (typeof v === 'string' ? v.trim().slice(0, 500) : '');
  let config = { baseUrl: cleanBaseUrl(saved?.baseUrl) ?? '', model: text(saved?.model), key: text(saved?.key), google: typeof saved?.google === 'string' ? saved.google : '', hotkey: HOTKEYS.includes(saved?.hotkey) ? saved.hotkey : HOTKEYS[0], ...cleanTimes(saved) };
  /** Keys are stored encrypted for this user account. null: cannot be read any more. */
  const lock = s => (s ? safeStorage.encryptString(s).toString('base64') : '');
  const unlock = s => { try { return s ? safeStorage.decryptString(Buffer.from(s, 'base64')) : ''; } catch { return null; } };
  const apiKey = () => unlock(config.key) ?? '';
  let client = createClient({ ...config, apiKey: apiKey() });

  // ---------- features: to add one, create it here ----------
  const todoFile = jsonFile(path.join(dir, 'todo.json'));
  const todo = createTodoFeature({ data: todoFile.load(), save: d => todoFile.save(d) });
  const focusFile = jsonFile(path.join(dir, 'focus.json'));
  const focusTimer = createFocusFeature({ data: focusFile.load(), save: d => focusFile.save(d) }), timer = focusTimer.store;
  const calendarSources = (outlookOn, googleUrl, onChange) => [createOutlookSource({ enabled: outlookOn, onChange }), createIcalSource({ url: googleUrl, fetch: (...a) => net.fetch(...a), onChange })];
  const [outlook, google] = calendarSources(() => config.outlook, () => unlock(config.google), () => tell('state', state())), calendars = combineSources([outlook, google]);
  const calendar = createCalendarFeature({ read: () => calendars.read(), hours: () => config });
  const meetings = () => cleanEvents(calendars.events);
  const refreshCalendar = () => { if (calendars.on) calendars.read({ maxAge: 9 * 60000 }).catch(e => console.error('行事曆讀取失敗', e)); };
  const assistant = createAssistant({ features: [todo, calendar, focusTimer], model: () => client });
  const noteFile = jsonFile(path.join(dir, 'notes.json'));
  const notes = createNotes({ data: noteFile.load(), save: d => noteFile.save(d) });
  let hotkeyOn = false;
  const state = () => ({ items: todo.store.items, canUndo: todo.store.canUndo, focus: timer.run, notes: notes.notes, meetings: upcoming(meetings(), new Date()), hotkey: hotkeyOn ? hotkeyLabel(config.hotkey) : '' });
  /** The number on the pet: minutes left while a timer runs, otherwise what needs attention today. */
  function badge() {
    const n = focus(todo.store.items, new Date()).urgent;
    if (timer.run) onBadge(`${Math.ceil(timer.left() / 60000)} 分`, true); else onBadge(n ? (n > 99 ? '99+' : String(n)) : '', false);
    onQuiet(timer.working);
  }
  timer.onChange(() => { tell('state', state()); badge(); });
  todo.store.onChange(() => { tell('state', state()); badge(); });
  notes.onChange(() => tell('state', state()));

  // ---------- the shortcut that works in every program ----------
  function bindHotkey() {
    globalShortcut.unregisterAll(); // this app has no others
    try { hotkeyOn = config.hotkey !== 'off' && globalShortcut.register(config.hotkey, () => toggleCard(true)); } catch { hotkeyOn = false; }
    tell('state', state());
    return hotkeyOn || config.hotkey === 'off';
  }

  // ---------- the small card ----------
  const CARD = 330, lim = (v, lo, hi) => Math.round(Math.max(lo, Math.min(Math.max(lo, hi), v)));
  const secure = { preload: path.join(__dirname, 'panel-preload.js'), contextIsolation: true, sandbox: true, nodeIntegration: false, webviewTag: false };
  let cardHeight = 200, cardGone = 0, cardAt = null;
  function guard(w) {
    w.removeMenu();
    w.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
    w.webContents.on('will-navigate', e => e.preventDefault());
  }
  /** Next to the pet, growing upwards; on the display in use when the pet is on another one. */
  function placeCard() {
    const a = anchor(), pet = screen.getDisplayMatching(a), here = cardAt ?? pet, area = here.workArea;
    const height = Math.min(cardHeight, area.height);
    if (here.id !== pet.id) return card.setBounds({ x: Math.round(area.x + (area.width - CARD) / 2), y: Math.round(area.y + area.height / 4), width: CARD, height });
    const left = a.x + a.width / 2 > area.x + area.width / 2;
    card.setBounds({ x: lim(left ? a.x - CARD - 4 : a.x + a.width + 4, area.x, area.x + area.width - CARD), y: lim(a.y + a.height - height, area.y, area.y + area.height - height), width: CARD, height });
  }
  /** Hiding alone can leave the keyboard with the hidden card. Lowered first, the window right below it is the one used before. */
  function hideCard() {
    if (!card?.isVisible()) return;
    cardGone = Date.now();
    if (card.isFocused()) { card.setAlwaysOnTop(false); card.blur(); }
    card.hide();
  }
  /** Made in advance: a window that is still loading when the shortcut is pressed does not get the keyboard. */
  function makeCard() {
    const c = card = new BrowserWindow({
      width: CARD, height: cardHeight, title: '嘟嚕小卡', show: false, frame: false, resizable: false, minimizable: false, maximizable: false, fullscreenable: false,
      skipTaskbar: true, alwaysOnTop: true, webPreferences: secure,
      ...(MAC ? { type: 'panel' } : {}), // gets the keyboard without making this the active app, so the program used before keeps its place
    });
    if (MAC) c.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true, skipTransformProcessType: true });
    guard(c);
    c.on('blur', () => { if (Date.now() - cardShown > 250) hideCard(); }); // the focus may flicker while it opens
    c.on('closed', () => { card = null; });
    c.loadURL(`${origin}/apps/desktop-pet/card.html`);
  }
  let cardShown = 0;
  function showCard(byKey) {
    cardAt = byKey ? screen.getDisplayNearestPoint(screen.getCursorScreenPoint()) : null;
    if (!card) makeCard();
    cardShown = Date.now();
    refreshCalendar();
    placeCard(); card.setAlwaysOnTop(true, 'pop-up-menu'); card.show(); card.focus(); tell('card-shown', { review: reviewWaiting }); reviewWaiting = false;
    setTimeout(() => { if (card?.isVisible() && !card.isFocused()) card.focus(); }, 260);
  }
  /** A click on the pet first takes the focus from the card, which hides it; that click must not open it again. */
  function toggleCard(byKey = false) {
    if (win?.isVisible() && !win.isMinimized() && !byKey) return shrink(); // the large window folds back into the card
    if (card?.isVisible()) hideCard(); else if (byKey || Date.now() - cardGone > 400) showCard(byKey);
  }
  function shrink() { win?.close(); showCard(false); }

  // ---------- the large window ----------
  function open({ focus = true } = {}) {
    hideCard();
    if (win) { if (win.isMinimized()) win.restore(); if (focus) win.show(); else win.showInactive(); return; }
    const a = anchor(), area = screen.getDisplayMatching(a).workArea, width = Math.min(440, area.width), height = Math.min(660, area.height);
    const left = a.x + a.width / 2 > area.x + area.width / 2; // on the roomier side of the pet
    win = new BrowserWindow({
      width, height, minWidth: 340, minHeight: 420, title: '嘟嚕的代辦', icon, show: false,
      x: lim(left ? a.x - width : a.x + a.width, area.x, area.x + area.width - width), y: lim(a.y + a.height - height, area.y, area.y + area.height - height),
      webPreferences: secure,
    });
    guard(win);
    win.once('ready-to-show', () => (focus ? win.show() : win.showInactive()));
    win.on('closed', () => { win = null; });
    win.loadURL(`${origin}/apps/desktop-pet/panel.html`);
  }

  // ---------- reminders ----------
  /** The next meeting, then the to-dos. */
  const whatIsUp = now => [nextText(meetings(), now), glanceText(todo.store.items, now)].filter(Boolean).join('\n');
  let quiet = 0; // until then nothing else may replace what the pet is saying
  function checkReminders() {
    let due;
    try { due = todo.store.takeDue(); } catch (e) { return console.error('提醒檢查失敗', e); }
    if (!due.length) return;
    const names = due.slice(0, 5).map(i => i.title), more = due.length > 5 ? `…等 ${due.length} 件` : '';
    const line = `${due.length === 1 ? `該做「${names[0]}」囉！` : `有 ${due.length} 件事時間到了：\n${names.join('\n')}${more}`}`;
    quiet = Date.now() + 12000;
    onMood('remind', line.length > 80 ? `有 ${due.length} 件事時間到了喔！` : line);
    tell('say', `⏰ ${line}`);
    notify('嘟嚕提醒你', names.join('\n') + more);
  }
  function notify(title, body) {
    const fallback = () => showCard(false); // the system shows no notifications
    if (!Notification.isSupported()) return fallback();
    const n = new Notification({ title, body, icon });
    shownNotes.add(n); // keep it alive, or a click after garbage collection does nothing
    n.on('click', () => showCard(false)); n.on('failed', fallback); n.on('close', () => shownNotes.delete(n));
    n.show();
  }
  const shownNotes = new Set();
  // ---------- telling without being asked ----------
  const dayFile = jsonFile(path.join(dir, 'state.json'));
  let { told = '', reviewed = '' } = dayFile.load() ?? {}, lastDay = '', reviewWaiting = false;
  /** Once a day, when someone is at the computer: what is up today. */
  function daily() {
    const now = new Date(), day = now.toDateString();
    if (day !== lastDay) { lastDay = day; badge(); tell('state', state()); } // "today" has moved on
    if (told === day || Date.now() < quiet || now.getHours() < 6 || powerMonitor.getSystemIdleTime() > 60) return;
    told = day; dayFile.save({ told, reviewed });
    const line = whatIsUp(now);
    if (line) { quiet = Date.now() + 8000; onMood('tell', line); }
  }
  /** Once on a working day: what got done, what is left. The card shows it when it is opened next. */
  function lookBack() {
    const now = new Date(), day = now.toDateString(), clock = now.toTimeString().slice(0, 5);
    if (!config.reviewAt || reviewed === day || clock < config.reviewAt || now.getDay() % 6 === 0 || Date.now() < quiet || powerMonitor.getSystemIdleTime() > 60) return;
    reviewed = day; dayFile.save({ told, reviewed });
    const r = review(todo.store.items, now), f = timer.today();
    if (!r.done.length && !r.left.length && !f.times) return;
    reviewWaiting = true; quiet = Date.now() + 12000;
    onMood('tell', `今天完成 ${r.done.length} 件${r.left.length ? `，還有 ${r.left.length} 件沒做完` : '，都做完了'}。${f.times ? `\n專注 ${f.times} 次，共 ${f.minutes} 分鐘。` : ''}\n點我看今天的回顧`);
  }
  /** The mouse rests on the pet: it says what is next. Not again and again. */
  function glance() {
    if (card?.isVisible() || Date.now() < quiet) return;
    const line = whatIsUp(new Date());
    if (line) { quiet = Date.now() + 8000; onMood('tell', line); }
  }
  /** After the work a break of five minutes, after the break nothing: the next round is started by hand. */
  function checkFocus() {
    const ended = timer.tick();
    if (!ended || ended.late) return; // the computer was asleep: no point in announcing it now
    const work = ended.kind === 'work', line = work ? `專注 ${ended.minutes} 分鐘完成！休息 5 分鐘吧` : '休息結束，準備好再開始下一輪';
    if (work) timer.start(5, '', 'break');
    quiet = Date.now() + 12000;
    onMood(work ? 'cheer' : 'remind', line);
    notify('嘟嚕', line);
  }
  /** Something was written down by hand. A note is saved again and again while it is being typed. */
  let notedAt = 0;
  const noted = () => { const t = Date.now(); if (t - notedAt < 20000 || t < quiet) return; notedAt = t; onMood('noted'); };
  const loop = setInterval(() => { checkFocus(); checkReminders(); badge(); if (!timer.working) { daily(); lookBack(); } }, 5000);
  const calendarTimer = setInterval(refreshCalendar, 10 * 60000);
  refreshCalendar();
  powerMonitor.on('resume', checkReminders);
  setTimeout(checkReminders, 3000); // what came due while the pet was not running

  // ---------- messages from the window ----------
  const handle = (ch, fn) => ipcMain.handle(`assistant:${ch}`, (e, ...a) => {
    if (![win, card].some(w => w && e.senderFrame === w.webContents.mainFrame) || e.senderFrame.origin !== origin) throw new Error('not allowed');
    return fn(...a);
  });
  handle('state', state);
  handle('dispatch', ops => {
    const list = [ops].flat();
    try { todo.store.dispatch(list); } catch (e) { return e.message; }
    if (list.some(o => o?.type === 'done' && o.done)) onMood('cheer'); else if (list.some(o => o?.type === 'add')) noted();
    return null;
  });
  handle('undo', () => { todo.store.undo(); });
  handle('copy', t => clipboard.writeText(String(t).slice(0, 500000)));
  handle('ask', async t => {
    onMood('think');
    const r = await assistant.ask(t);
    const watching = card?.isVisible() || win?.isVisible();
    onMood(r.mood ?? 'calm', watching ? undefined : r.text.length > 90 ? r.text.slice(0, 88) + '…' : r.text); // sent and closed: the pet answers
    return r;
  });
  const attempt = fn => { try { fn(); return null; } catch (e) { return e.message; } };
  handle('put-note', (id, t) => { const e = attempt(() => notes.put(id, t)); if (!e && String(t ?? '').trim()) noted(); return e; });
  handle('remove-note', id => notes.remove(id));
  handle('restore-note', () => notes.restore());
  handle('open-panel', () => open());
  handle('close-card', hideCard);
  handle('shrink', shrink);
  /** The address from the form, or the saved one when nothing new was entered. The page never gets the saved one. */
  const googleUrl = s => (!s?.google ? '' : typeof s.googleUrl === 'string' && s.googleUrl.trim() ? cleanIcalUrl(s.googleUrl.slice(0, 2000)) : unlock(config.google));
  const BAD_URL = '請貼上 Google 行事曆「iCal 格式的私人網址」，結尾是 .ics';
  handle('test-calendar', async s => {
    const url = googleUrl(s);
    if (s?.google && !url) return BAD_URL;
    const names = ['Outlook', 'Google'], lines = await Promise.all(calendarSources(() => s?.outlook === true, () => url).map(async (c, i) => {
      if (!c.on) return '';
      const r = await c.read();
      return r.events ? `${names[i]} 可以讀取：今天還有 ${upcoming(cleanEvents(r.events), new Date()).length} 場會議${r.error ? `（${r.error}）` : ''}` : r.error;
    }));
    return lines.filter(Boolean).join('\n') || '請先勾選要讀取的行事曆';
  });
  handle('focus', (minutes, what) => attempt(() => (minutes ? timer.start(minutes, what) : timer.stop())));
  handle('about', () => {
    let changes = '';
    try { changes = fs.readFileSync(path.join(root, 'CHANGELOG.md'), 'utf8'); } catch { /* shown as missing */ }
    return { version: app.getVersion(), changes };
  });
  handle('card-height', h => {
    if (!Number.isFinite(h)) return;
    cardHeight = lim(h, 80, 620);
    if (card?.isVisible()) placeCard();
  });
  handle('settings', () => ({ hotkeyBlocked: !hotkeyOn && config.hotkey !== 'off', ...cleanTimes(config), canOutlook: outlook.available, google: !!config.google, hotkey: config.hotkey, hotkeys: HOTKEYS.map(k => [k, hotkeyLabel(k)]), baseUrl: config.baseUrl, model: config.model, hasKey: !!config.key }));
  /** The saved key is used only for the saved server, so a new address cannot receive it. */
  const keyFor = s => text(s?.apiKey) || (cleanBaseUrl(s?.baseUrl) === config.baseUrl ? apiKey() : '');
  handle('test-model', async s => {
    try { return { models: await createClient({ baseUrl: s?.baseUrl, apiKey: keyFor(s) }).models() }; }
    catch (e) { return { error: e.message }; }
  });
  handle('save-settings', s => {
    const baseUrl = text(s?.baseUrl) ? cleanBaseUrl(s.baseUrl) : '';
    if (baseUrl === null) return '位址要以 http:// 或 https:// 開頭';
    const key = keyFor(s), url = googleUrl(s);
    if (s.google && !url) return BAD_URL;
    if ((key || url) && !safeStorage.isEncryptionAvailable()) return '這台電腦無法安全儲存金鑰';
    const oldHotkey = config.hotkey;
    if (url !== unlock(config.google)) google.forget();
    config = { baseUrl, model: text(s.model), key: lock(key), google: lock(url), hotkey: HOTKEYS.includes(s.hotkey) ? s.hotkey : config.hotkey, ...cleanTimes(s) };
    settingsFile.save(config);
    if (!config.outlook) outlook.forget();
    refreshCalendar(); tell('state', state());
    client = createClient({ ...config, apiKey: key });
    return bindHotkey() || config.hotkey === oldHotkey ? null : `已儲存，但 ${hotkeyLabel(config.hotkey)} 被其他程式占用，請換一組快捷鍵`;
  });

  if (!bindHotkey()) console.warn('快捷鍵被其他程式占用', config.hotkey);
  badge();
  const cardTimer = setTimeout(() => { if (!card) makeCard(); }, 1500); // after the pet itself has started
  return { open, toggleCard, glance, cardOpen: () => !!card?.isVisible(), showReview() { reviewWaiting = true; showCard(false); }, refresh: badge, hotkey: () => (hotkeyOn ? hotkeyLabel(config.hotkey) : ''), dispose() { globalShortcut.unregisterAll(); clearInterval(loop); clearInterval(calendarTimer); clearTimeout(cardTimer); powerMonitor.off('resume', checkReminders); } };
}

module.exports = { createAssistantHost, jsonFile };
