// Connects the to-do list to the assistant (see packages/assistant/assistant.js for the contract).

import { createStore, byProject, describe, INBOX, PRIORITIES } from './model.js';
import { dueFrom, remindFrom, whenLabel, dateStr, toDate } from './when.js';

const SHOWN = 80; // open items the model may see
const text = { type: 'string' }, numbers = { type: 'array', items: { type: 'integer' } };
const details = { project: text, due: text, remind: text, priority: { type: 'string', enum: Object.keys(PRIORITIES) }, note: text };
const fields = { title: text, ...details };
const SCOPES = { all: '未完成', today: '今天要做', week: '七天內要做', overdue: '已逾期', done: '已完成' };

const tools = {
  'todo.add': { description: '新增一件代辦。一句話裡有幾件事就用幾次。', params: fields, required: ['title', 'project'] },
  'todo.update': { description: '修改編號 no 的代辦，只填要改的欄位。due 或 remind 填「無」表示取消。', params: { no: { type: 'integer' }, ...details }, required: ['no'] },
  'todo.rename': { description: '使用者說要把某件代辦改名時才用。', params: { no: { type: 'integer' }, title: text }, required: ['no', 'title'] },
  'todo.done': { description: '把代辦標成已完成（done: true），或改回未完成（done: false）。', params: { nos: numbers, done: { type: 'boolean' } }, required: ['nos', 'done'] },
  'todo.remove': { description: '刪除代辦。只有使用者明確說刪除、取消或不用做了才用。', params: { nos: numbers }, required: ['nos'] },
  'todo.order': { description: '調整先後順序：nos 依序列出編號，排在最前面。', params: { nos: numbers }, required: ['nos'] },
  'todo.list': {
    description: '列出代辦給使用者看。詢問有哪些事時一定用這個，不要用 say 自己列。keyword 用來篩選標題或備註。',
    params: { scope: { type: 'string', enum: Object.keys(SCOPES) }, project: text, keyword: text }, required: ['scope'],
  },
};

const guide = [
  '- title：精簡的動作，保留人名、數字、專有名詞；不要包含時間、專案名稱與「提醒我」。',
  `- project：依性質或專案分類。優先沿用現有專案名稱；沒有合適的才取簡短的新名稱（例如公司或客戶名稱、採購、個人、家庭）。真的看不出來用「${INBOX}」。`,
  '- due：什麼時候要做或截止。照抄使用者說的時間，例如「禮拜五早上十點」「月底」「下週」，由程式換算，不要自己換算成日期。「下個月第一個星期一」也照抄。只有節日或活動這類說法才查下面的日曆，寫成 YYYY-MM-DD。',
  '- remind：只有使用者要求提醒時才填，照抄時間說法，例如「明天早上九點」「前一天」「30 分鐘前」；要提醒但沒說時間就填「到時」。',
  '- priority：使用者表示緊急、重要、優先用 high，不急、有空再做用 low，其他情況省略。',
  '- 使用者要你安排優先順序時，依截止時間與重要性判斷，用 todo.order 排好未完成的代辦，並用 say 簡短說明理由。',
  '- 使用者說某件事不用做了、取消了，是 todo.remove；說做好了、買好了、寄出去了，是 todo.done。',
  '- 「先放著」「先不用排」「晚點再說」只是延後，不是刪除：不要動它，或把 priority 設為 low。「時間拿掉」「不用排時間」是把 due 設為「無」；只有提到提醒時才動 remind。',
  '- 只有使用者明顯在講清單上的那一件時才修改它；內容不同的事就用 todo.add 新增，即使主題或專案相近：清單上有「修登入頁當機」，使用者說「登入頁的字要改大」是另一件新的事。',
  '- 一件事只新增一次，提醒寫在同一件的 remind，不要另外新增一件「提醒…」。',
  '- 不支援每天、每週這種重複提醒；遇到時先記下最近的一次，並用 say 說明。',
  '範例（編號與內容僅示範格式）：',
  '「週四下午四點要去看牙醫，提早一小時跟我說」→ {"plan":["「週四下午四點要去看牙醫，提早一小時跟我說」→ 清單上沒有，todo.add"],"commands":[{"tool":"todo.add","title":"看牙醫","project":"個人","due":"週四下午四點","remind":"提早一小時"}]}',
  '「月底前要交報告，前兩天提醒我」→ {"plan":["「月底前要交報告，前兩天提醒我」→ 清單上沒有，todo.add"],"commands":[{"tool":"todo.add","title":"交報告","project":"工作","due":"月底","remind":"前兩天"}]}',
  '「登入頁的字要改大，第 3 件改到下禮拜二，影印紙不用訂了」→ {"plan":["「登入頁的字要改大」→ 清單上只有「修登入頁當機」，是不同的事，todo.add","「第 3 件改到下禮拜二」→ 第 3 件，todo.update","「影印紙不用訂了」→ 第 5 件不用做了，todo.remove"],"commands":[{"tool":"todo.add","title":"放大登入頁的字","project":"官網"},{"tool":"todo.update","no":3,"due":"下禮拜二"},{"tool":"todo.remove","nos":[5]}]}',
  '「每週五要備份，記得提醒我」→ {"plan":["「每週五要備份，記得提醒我」→ 清單上沒有，todo.add 最近的週五","重複提醒 → 做不到，say 說明"],"commands":[{"tool":"todo.add","title":"備份","project":"工作","due":"週五","remind":"週五"},{"tool":"say","text":"我還不會每週重複提醒，先記下最近的一次。"}]}',
].join('\n');

const NONE = /^(無|沒有|取消|不用|none|null)?$/i;

/** @param {object} o  passed on to createStore() */
export function createTodoFeature(o = {}) {
  const store = createStore(o);

  function list({ scope, project, keyword }, now) {
    // never answer "nothing" because of a filter that names no project
    if (/^(all|any|none|全部|所有|無)$/i.test(project ?? '')) project = undefined;
    if (project && !store.items.some(i => i.project === project)) { keyword ||= project; project = undefined; }
    if (/^(all|any|none|全部|所有|無)$/i.test(keyword ?? '')) keyword = undefined;
    const today = dateStr(now), week = dateStr(new Date(now.getFullYear(), now.getMonth(), now.getDate() + 6));
    const day = i => i.due?.slice(0, 10);
    const inScope = {
      all: i => !i.done, done: i => i.done,
      today: i => !i.done && (day(i) <= today || i.remindAt?.slice(0, 10) === today), week: i => !i.done && day(i) <= week,
      overdue: i => !i.done && !!i.due && (i.due.length > 10 ? toDate(i.due) < now : i.due < today),
    }[scope] ?? (i => !i.done);
    const found = store.items.filter(i => inScope(i) && (!project || i.project === project) && (!keyword || (i.title + i.note + i.project).toLowerCase().includes(keyword.toLowerCase())));
    const what = `${project ? `「${project}」` : ''}${keyword ? `跟「${keyword}」有關、` : ''}${SCOPES[scope] ?? SCOPES.all}的代辦`;
    if (!found.length) return { text: `沒有${what}。`, mood: scope === 'done' ? undefined : 'happy' };
    const cut = scope === 'done' ? found.slice(-20) : found;
    return { text: `${what}有 ${found.length} 件${cut.length < found.length ? `，最近 ${cut.length} 件` : ''}：\n` + byProject(cut).map(([p, l]) => `【${p}】\n${l.map(i => `・${describe(i, now)}`).join('\n')}`).join('\n') };
  }

  /** Model fields -> item fields. Problems are told to the user instead of being dropped silently. */
  function read(c, now, old, problems) {
    const out = {};
    for (const k of ['title', 'project', 'note']) if (typeof c[k] === 'string' && c[k].trim()) out[k] = c[k];
    if (Object.hasOwn(PRIORITIES, c.priority ?? '')) out.priority = c.priority;
    const name = `「${out.title ?? old?.title}」`;
    if (typeof c.due === 'string' && (c.due.trim() || old)) {
      out.due = NONE.test(c.due.trim()) ? null : dueFrom(c.due, now);
      if (!out.due && !NONE.test(c.due.trim())) { problems.push(`${name}的時間「${c.due}」我看不懂，請在清單上設定。`); delete out.due; }
    }
    if (typeof c.remind === 'string' && (c.remind.trim() || old)) {
      const off = NONE.test(c.remind.trim()), at = off ? null : remindFrom(c.remind, now, out.due ?? old?.due);
      if (off) out.remindAt = null;
      else if (!at) problems.push(`${name}要什麼時候提醒？我還沒設定提醒。`);
      else if (toDate(at) <= now) problems.push(`${name}的提醒時間 ${whenLabel(at, now)} 已經過了，沒有設定提醒。`);
      else out.remindAt = at;
    }
    return out;
  }

  function run(commands, refs, now) {
    const problems = [], ops = [], renamed = [], say = { add: 0, update: [], done: [], open: [], remove: [] }, lists = [];
    let ordered = false;
    const find = no => {
      const i = store.items.find(x => x.id === refs.get(no));
      if (!i) problems.push(`找不到編號 ${no} 的代辦。`);
      return i;
    };
    const all = nos => [...new Set(Array.isArray(nos) ? nos : [])].map(find).filter(Boolean);
    for (const c of commands) {
      if (c.tool === 'todo.add') {
        const item = read(c, now, null, problems);
        if (item.title) { ops.push({ type: 'add', item }); say.add++; }
      } else if (c.tool === 'todo.update') {
        const i = find(c.no), patch = i && read({ ...c, title: undefined }, now, i, problems);
        if (i && Object.keys(patch).length) { ops.push({ type: 'update', id: i.id, patch }); say.update.push(i.id); }
      } else if (c.tool === 'todo.rename') {
        const i = find(c.no);
        if (i && typeof c.title === 'string' && c.title.trim()) { ops.push({ type: 'update', id: i.id, patch: { title: c.title } }); say.update.push(i.id); renamed.push(`（原本是「${i.title}」）`); }
      } else if (c.tool === 'todo.done') {
        for (const i of all(c.nos)) { ops.push({ type: 'done', id: i.id, done: c.done !== false }); say[c.done !== false ? 'done' : 'open'].push(i.id); }
      } else if (c.tool === 'todo.remove') {
        for (const i of all(c.nos)) if (!say.remove.includes(i)) { ops.push({ type: 'remove', id: i.id }); say.remove.push(i); }
      } else if (c.tool === 'todo.order') {
        const ids = all(c.nos).map(i => i.id);
        if (ids.length) { ops.push({ type: 'order', ids }); ordered = true; }
      } else if (c.tool === 'todo.list') lists.push(c);
    }

    const before = new Set(store.items.map(i => i.id));
    if (ops.length) {
      try { store.dispatch(ops); }
      catch (e) { return { text: `${e.message}。這次沒有做任何更動。`, mood: 'confused' }; }
    }
    const now2 = ids => store.items.filter(i => ids.includes(i.id)), lines = [];
    const tell = (head, items) => { if (items.length) lines.push(`${head}：`, ...items.map(i => `・${describe(i, now)}${i.project === INBOX ? '' : `［${i.project}］`}`)); };
    tell(`記下 ${say.add} 件`, store.items.filter(i => !before.has(i.id)));
    tell('改好了', now2(say.update));
    lines.push(...renamed);
    tell('完成', now2(say.done).map(i => ({ ...i, due: null })));
    tell('改回未完成', now2(say.open));
    tell('刪掉了', say.remove);
    if (ordered) lines.push('順序排好了：', ...store.items.filter(i => !i.done).slice(0, 10).map((i, n) => `${n + 1}. ${describe(i, now)}`));
    for (const c of lists) lines.push(list(c, now).text);
    lines.push(...problems);
    return { text: lines.join('\n') || '沒有需要更動的地方。', changed: ops.length > 0, mood: say.done.length ? 'cheer' : problems.length ? 'confused' : ops.length ? 'happy' : undefined };
  }

  function context(now) {
    const refs = new Map(), open = store.items.filter(i => !i.done), done = store.items.filter(i => i.done).slice(-8);
    const line = i => { refs.set(refs.size + 1, i.id); return `${refs.size}. [${i.project}] ${describe(i, now).slice(0, 120)}${i.done ? '（已完成）' : ''}`; };
    const lines = [...open.slice(0, SHOWN), ...done].map(line);
    if (open.length > SHOWN) lines.push(`（還有 ${open.length - SHOWN} 件沒有列出）`);
    const days = Array.from({ length: 45 }, (_, n) => new Date(now.getFullYear(), now.getMonth(), now.getDate() + n));
    const calendar = days.map(d => `${d.getDate() === 1 || d === days[0] ? `${d.getFullYear()}年${d.getMonth() + 1}月：` : ''}${d.getDate()}(${'日一二三四五六'[d.getDay()]})`).join(' ');
    const projects = [...new Set(store.items.map(i => i.project))].filter(p => p !== INBOX);
    return { text: `現有專案：${projects.join('、') || '（還沒有）'}\n${lines.join('\n') || '（沒有代辦）'}\n日曆：${calendar}`, refs };
  }

  /** Plain "what is on my list" questions need no model. Anything with other words in it goes to the model. */
  function quick(raw, now) {
    let s = raw.replace(/[\s，,。？?！!～~、「」]/g, '');
    if (s.length > 30 || !/哪些|什麼|列出|列一下|看一下|看看|清單/.test(s)) return null;
    const project = [...new Set(store.items.map(i => i.project))].sort((a, b) => b.length - a.length).find(p => s.includes(p.replace(/\s/g, '')));
    if (project) s = s.replace(project.replace(/\s/g, ''), '');
    const scope = /逾期|過期/.test(s) ? 'overdue' : /已完成|做完了|完成了/.test(s) ? 'done' : /今天/.test(s) ? 'today' : /這週|這周|本週|這禮拜|這星期/.test(s) ? null : 'all';
    if (!scope) return null; // "this week" is a judgement: ask the model
    const rest = s.replace(/未完成|沒完成|還沒做|逾期|過期|已完成|做完了|完成了|今天|目前|現在|代辦|待辦|事項|事情|任務|工作|清單|列出來|列出|列一下|看一下|看看|哪些|什麼|請|幫我|給我|告訴我|還有|還|我|你|有|剩下|剩|要做|該做|需要|要|做|的|在|跟|說|是|所有|全部|呢|啊|嗎|了|事|裡|專案|這個/g, '');
    return rest ? null : list({ scope, project }, now);
  }

  /** Without a model: write new things down as they were said, but never guess at changes. */
  function offline(raw, now) {
    const q = raw.length < 30 && /刪|取消|改成|改到|完成了|做完|搞定|優先|排序|排一下|順序|哪|什麼|嗎|？|\?/.test(raw);
    if (q) return { text: '這句話需要模型才聽得懂。你可以先直接在清單上修改。', mood: 'confused' };
    const parts = raw.split(/[\n；;。]|(?:，|,)?還有(?:，|,)?/).map(s => s.replace(/^[\s\-*・•，,]+|[\s，,]+$/g, '')).filter(Boolean).slice(0, 50);
    if (!parts.length) return null;
    const ops = parts.map(title => {
      const due = dueFrom(title, now), at = /提醒/.test(title) ? remindFrom(title, now, due) : null;
      return { type: 'add', item: { title, due, remindAt: at && toDate(at) > now ? at : null } };
    });
    try { store.dispatch(ops); } catch (e) { return { text: `${e.message}。`, mood: 'confused' }; }
    return { changed: true, text: `先照原文記下 ${ops.length} 件，放在「${INBOX}」。` };
  }

  return { id: 'todo', name: '代辦', store, guide, tools, context, run, quick, offline };
}
