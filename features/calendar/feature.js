// Connects calendars to the assistant. The model only says which days and how long;
// it never sees a meeting. Reading happens in a source given by the shell.

import { rangeFrom } from '../../packages/assistant/when.js';
import { cleanEvents, listText, freeText } from './model.js';

const text = { type: 'string' };
const tools = {
  'calendar.list': { description: '查行事曆上有哪些會議或行程。when 照抄使用者說的時間，沒說就填「今天」，問某場會議是什麼時候則填「最近」。keyword 只在使用者指名某人或某主題時填。', params: { when: text, keyword: text }, required: ['when'] },
  'calendar.free': { description: '查某個時間有沒有空、哪裡有空檔可以排會議。when 完整照抄使用者說的時間，有說幾點就一定要保留幾點，沒說就填「這週」。minutes 是需要的長度，沒說就填 60。', params: { when: text, minutes: { type: 'integer' } }, required: ['when', 'minutes'] },
};
const guide = [
  '- 使用者「詢問」會議、行程、有沒有空、能不能插會議時才用這裡的工具。結果由程式查，不要用 say 猜。',
  '- 使用者「告知」要開會、要赴約時，是新的代辦，用 todo.add。',
  '- 行事曆只能看，不能新增、修改或取消會議；被要求時用 say 說明，並可建議先記成代辦。',
  '範例：',
  '「欸我今天有什麼會」→ {"plan":["「我今天有什麼會」→ 查會議，calendar.list"],"commands":[{"tool":"calendar.list","when":"今天"}]}',
  '「後天四點方便跟人碰面嗎」→ {"plan":["「後天四點方便跟人碰面嗎」→ 查後天四點有沒有空，calendar.free"],"commands":[{"tool":"calendar.free","when":"後天四點","minutes":60}]}',
  '「禮拜四下午塞得下一個半小時的會嗎」→ {"plan":["「禮拜四下午塞得下一個半小時的會嗎」→ 查空檔，calendar.free"],"commands":[{"tool":"calendar.free","when":"禮拜四下午","minutes":90}]}',
].join('\n');

/**
 * @param {{read: () => Promise<{events?: object[], from?: Date, to?: Date, error?: string}>, hours: () => object}} o
 *   read: recent events, already cached by the source; error: a sentence for the user, together with events it says what is old or missing
 */
export function createCalendarFeature({ read, hours }) {
  async function answer(c, now) {
    const range = rangeFrom(c.when, now);
    if (!range) return `「${c.when}」是哪個時間我看不懂，可以換個說法嗎？`;
    const r = await read();
    if (!r.events) return r.error;
    const events = cleanEvents(r.events), limits = [];
    if (range.to <= r.from || range.from >= r.to) return `我只看得到 ${r.from.getMonth() + 1}/${r.from.getDate()} 到 ${r.to.getMonth() + 1}/${r.to.getDate()} 的行事曆。`;
    if (range.to > r.to) limits.push(`（只看得到 ${r.to.getMonth() + 1}/${r.to.getDate()} 以前）`);
    if (r.error) limits.push(`（${r.error}）`);
    const minutes = Number.isInteger(c.minutes) && c.minutes >= 5 && c.minutes <= 600 ? c.minutes : 60;
    const said = c.tool === 'calendar.free' ? freeText(events, range, minutes, hours(), now) : listText(events, range, typeof c.keyword === 'string' ? c.keyword.trim() : '', now);
    return [said, ...limits].join('\n');
  }

  // private: the assistant must not repeat this to the model later
  /** The model sometimes turns "明天三點" into "明天下午". When one clock time was said for that day, it counts. */
  function exact(c, said, now) {
    const asked = rangeFrom(c.when, now), own = rangeFrom(said, now);
    return asked?.single && !asked.time && own?.single && own.time && +own.from === +asked.from ? { ...c, when: said } : c;
  }
  const run = async (commands, _refs, now, said) => {
    const list = commands.length === 1 && commands[0].tool === 'calendar.free' ? [exact(commands[0], said, now)] : commands;
    return { text: (await Promise.all(list.map(c => answer(c, now)))).join('\n'), private: true };
  };

  /** The plain questions need no model. */
  async function quick(raw, now) {
    let s = raw.replace(/[\s，,。？?！!～~]/g, '');
    if (s.length > 24) return null;
    const free = /有空|空檔|有沒有空/.test(s);
    if (!free && !/會議|行程|行事曆|開會/.test(s)) return null;
    const time = /(?:今天|明天|後天|大後天|(?:下下|下|這|本)?個?(?:週|周|星期|禮拜)[一二三四五六日天]?)?(?:的)?(?:早上|上午|中午|下午|晚上)?/.exec(s.replace(/^(請問|幫我|我|看一下|看看|查一下)*/, ''))[0];
    const rest = s.replace(time, '').replace(/請問|幫我|看一下|看看|查一下|哪些|什麼|有沒有空|有空檔?|空檔|沒有|會議|行程|行事曆|開會|我|有|要|的|嗎|呢|啊|哪|幾|場|個|上|是|到|參加/g, '');
    if (rest || (!time && free)) return null;
    return { text: await answer({ tool: free ? 'calendar.free' : 'calendar.list', when: time || '今天' }, now), private: true };
  }

  /** Without a model: questions that name a day are still answered. */
  async function offline(raw, now) {
    const free = /有空|空檔|有沒有空/.test(raw), ask = /[嗎呢？?]\s*$|有沒有|哪|什麼|幾/.test(raw);
    if (raw.length > 30 || !ask || !(free || /會議|行程|行事曆|開會|有會/.test(raw)) || /提醒|記|取消|改|小時|分鐘|鐘頭/.test(raw) || !rangeFrom(raw, now)) return null;
    return { text: await answer({ tool: free ? 'calendar.free' : 'calendar.list', when: raw }, now), private: true };
  }

  return { id: 'calendar', name: '行事曆', guide, tools, run, quick, offline, context: () => ({ text: '（會議內容由程式查詢，這裡看不到）', refs: new Map() }) };
}
