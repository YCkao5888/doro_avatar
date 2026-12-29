// Quick notes: raw text that is saved while it is typed. No DOM, no files.

const MAX_NOTES = 500, MAX_TEXT = 20000;

export function cleanNotes(raw) {
  const seen = new Set();
  return (Array.isArray(raw?.notes) ? raw.notes : [])
    .filter(n => typeof n?.id === 'string' && typeof n.text === 'string' && n.text.trim() && !seen.has(n.id) && seen.add(n.id))
    .map(n => ({ id: n.id, text: n.text.slice(0, MAX_TEXT), at: Number.isFinite(n.at) ? n.at : 0 }));
}

/** @param {{data?: object, save?: (data: object) => void, now?: () => Date}} o */
export function createNotes({ data, save = () => {}, now = () => new Date() } = {}) {
  let notes = cleanNotes(data), removed = null;
  const listeners = new Set();
  const set = next => { notes = next; save({ version: 1, notes }); for (const l of listeners) l(); };
  return {
    /** Newest first. */
    get notes() { return notes; },
    get canRestore() { return !!removed; },
    onChange(l) { listeners.add(l); return () => listeners.delete(l); },
    /** Saves a new or changed note. An emptied note goes away but can be restored. */
    put(id, text) {
      if (typeof id !== 'string' || !id || typeof text !== 'string') throw new Error('筆記格式不正確');
      if (text.length > MAX_TEXT) throw new Error(`一則筆記最多 ${MAX_TEXT} 個字`);
      const old = notes.find(n => n.id === id);
      if (!text.trim()) return this.remove(id);
      if (old?.text === text) return;
      if (!old && notes.length >= MAX_NOTES) throw new Error('筆記太多了，請先刪掉一些');
      set([{ id, text, at: now().getTime() }, ...notes.filter(n => n.id !== id)]);
    },
    remove(id) {
      const old = notes.find(n => n.id === id);
      if (!old) return;
      removed = old;
      set(notes.filter(n => n.id !== id));
    },
    restore() {
      if (!removed) return null;
      const back = removed; removed = null;
      set([back, ...notes.filter(n => n.id !== back.id)]);
      return back.id;
    },
  };
}
