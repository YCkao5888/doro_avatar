// A focus timer: work, then a short break. Time is read from the clock, so sleep or a restart cannot confuse it.

const MIN = 60000;
/** @param {{data?: object, save?: (data: object) => void, now?: () => Date}} o */
export function createFocus({ data, save = () => {}, now = () => new Date() } = {}) {
  const num = v => Number.isFinite(v), ok = r => r && num(r.start) && num(r.end) && r.end > r.start && ['work', 'break'].includes(r.kind);
  let run = ok(data?.run) ? { kind: data.run.kind, start: data.run.start, end: data.run.end, what: String(data.run.what ?? '').slice(0, 200) } : null;
  let log = (Array.isArray(data?.log) ? data.log : []).filter(l => num(l?.at) && num(l.minutes)).slice(-500);
  const listeners = new Set();
  const set = next => { run = next; save({ version: 1, run, log }); for (const l of listeners) l(); };
  const note = (r, end) => { const minutes = Math.floor((end - r.start) / MIN); if (r.kind === 'work' && minutes >= 1) log = [...log, { at: end, minutes, what: r.what }].slice(-500); };
  return {
    get run() { return run; },
    get working() { return run?.kind === 'work'; },
    left: () => (run ? Math.max(0, run.end - now()) : 0),
    onChange(l) { listeners.add(l); return () => listeners.delete(l); },
    start(minutes = 25, what = '', kind = 'work') {
      if (!Number.isInteger(minutes) || minutes < 1 || minutes > 240) throw new Error('專注時間要在 1 到 240 分鐘之間');
      if (run) note(run, +now());
      set({ kind, start: +now(), end: +now() + minutes * MIN, what: String(what).trim().slice(0, 200) });
    },
    stop() { if (!run) return false; note(run, Math.min(+now(), run.end)); set(null); return true; },
    /** Returns what has just ended, once. */
    tick() {
      if (!run || now() < run.end) return null;
      const ended = run;
      note(ended, ended.end); set(null);
      return { ...ended, minutes: Math.round((ended.end - ended.start) / MIN), late: now() - ended.end > 5 * MIN };
    },
    today() {
      const day = now().toDateString(), l = log.filter(x => new Date(x.at).toDateString() === day);
      return { times: l.length, minutes: l.reduce((n, x) => n + x.minutes, 0) };
    },
  };
}
