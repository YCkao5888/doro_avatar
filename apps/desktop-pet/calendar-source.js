// What every calendar has in common: read now and then, keep the result in memory only, answer from it.
// A source: { on, events, read({maxAge}) -> { events, at, from, to, error }, forget() }.
// error is a sentence for the user; together with events it means they are not up to date or not complete.

const DAYS_BACK = 7, DAYS_AHEAD = 60;
const NOT_CONNECTED = '還沒連接行事曆。請到「全部與設定 → 設定」連接 Outlook 或 Google 行事曆。';

/**
 * @param {{enabled: () => boolean, run: (from: Date, to: Date) => Promise<{events?: object[], error?: string, note?: string}>,
 *   reasons: Record<string, string>, fresh: number, onChange?: () => void}} o
 *   run: error is a key of reasons (or `failed`); note: something the user should know about these events
 */
function createSource({ enabled, run, reasons, fresh, onChange = () => {} }) {
  let last = null, error = null, job = null, round = 0;
  async function refresh() {
    const mine = round, at = new Date(), day = add => new Date(at.getFullYear(), at.getMonth(), at.getDate() + add), from = day(-DAYS_BACK), to = day(DAYS_AHEAD);
    const r = await run(from, to);
    if (mine !== round) return; // switched off or changed to another calendar meanwhile
    error = r.error ? reasons[r.error] ?? reasons.failed : null;
    if (!error) last = { events: r.events, at, from, to, note: r.note ?? null };
    onChange();
  }
  return {
    get on() { return enabled(); },
    /** What was read last, without waiting. */
    get events() { return enabled() && last ? last.events : []; },
    async read({ maxAge = fresh } = {}) {
      if (!enabled()) return { error: NOT_CONNECTED };
      if (!last || Date.now() - last.at > maxAge) {
        const mine = job ??= refresh().finally(() => { if (job === mine) job = null; });
        await mine;
      }
      if (!last) return { error: error ?? reasons.failed };
      const { note, ...r } = last;
      return { ...r, error: error ? `${error}這是 ${clock(last.at)} 讀到的資料。` : note };
    },
    forget() { last = error = job = null; round++; },
  };
}
const clock = d => `${d.toDateString() === new Date().toDateString() ? '' : `${d.getMonth() + 1}/${d.getDate()} `}${d.toTimeString().slice(0, 5)}`;

/** Several calendars read as one. A calendar that cannot be read is named, so that "no meetings" is never claimed for it. */
function combineSources(sources) {
  return {
    get on() { return sources.some(s => s.on); },
    get events() { return sources.flatMap(s => s.events); },
    async read(o) {
      const all = await Promise.all(sources.filter(s => s.on).map(s => s.read(o))), have = all.filter(r => r.events);
      if (!all.length) return { error: NOT_CONNECTED };
      if (!have.length) return { error: all.map(r => r.error).join('\n') };
      const pick = (k, f) => new Date(f(...have.map(r => +r[k])));
      return {
        events: have.flatMap(r => r.events), at: pick('at', Math.min), from: pick('from', Math.max), to: pick('to', Math.min),
        error: all.filter(r => r.error).map(r => (r.events ? r.error : `${r.error}上面不包含它的會議。`)).join('') || null,
      };
    },
  };
}

module.exports = { createSource, combineSources, DAYS_BACK, DAYS_AHEAD };
