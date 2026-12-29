export const sleep = ms => new Promise(r => setTimeout(r, ms));
export async function until(what, fn, ms = 40000) { const end = Date.now() + ms; let e; while (Date.now() < end) { try { const v = await fn(); if (v) return v; } catch (x) { e = x; } await sleep(200); } throw new Error('timeout ' + what + ' ' + (e?.message || '')); }
export async function connect(url) {
  const ws = new WebSocket(url); await new Promise((a, b) => { ws.onopen = a; ws.onerror = b; });
  let id = 0; const w = new Map(), events = [];
  ws.onmessage = m => { const d = JSON.parse(m.data); if (d.id) { w.get(d.id)?.(d); w.delete(d.id); } else events.push(d); };
  const cdp = (method, params = {}, sessionId) => new Promise(r => { w.set(++id, r); ws.send(JSON.stringify({ id, method, params, sessionId })); });
  const ev = async (expression, extra = {}, sessionId) => { const r = await cdp('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true, ...extra }, sessionId); if (r.error || r.result.exceptionDetails) throw new Error(JSON.stringify(r.error || r.result.exceptionDetails).slice(0, 600)); return r.result.result.value; };
  return { cdp, ev, events, close: () => ws.close() };
}
