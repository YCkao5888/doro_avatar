// Connects the focus timer to the assistant.
import { createFocus } from './model.js';

const guide = [
  '- 使用者想現在開始專心做某件事一段時間時用 focus.start；minutes 沒說就填 25，what 是在做的事。',
  '- 「半小時後提醒我」是提醒，用 todo.add，不是專注。',
].join('\n');
const tools = {
  'focus.start': { description: '現在開始專注計時。', params: { minutes: { type: 'integer' }, what: { type: 'string' } }, required: ['minutes'] },
  'focus.stop': { description: '結束正在進行的專注或休息。', params: {} },
};

export function createFocusFeature(o = {}) {
  const store = createFocus(o);
  function run(commands) {
    const lines = [];
    for (const c of commands) {
      if (c.tool === 'focus.stop') lines.push(store.stop() ? '好，停下來了。' : '現在沒有在計時。');
      else {
        try { store.start(c.minutes, c.what ?? ''); lines.push(`開始專注 ${c.minutes} 分鐘${c.what ? `：${c.what}` : ''}。我會安靜陪你。`); }
        catch (e) { lines.push(`${e.message}。`); }
      }
    }
    return { text: lines.join('\n') };
  }
  const context = () => ({ text: store.run ? `正在${store.working ? '專注' : '休息'}，剩 ${Math.ceil(store.left() / 60000)} 分鐘` : '沒有在計時', refs: new Map() });
  return { id: 'focus', name: '專注計時', store, guide, tools, run, context };
}
