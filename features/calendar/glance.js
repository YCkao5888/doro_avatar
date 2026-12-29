// Today's remaining meetings, a few lines for the card.
export function mountAgenda(root) {
  let events = [];
  function render() {
    const now = Date.now(), left = events.filter(e => new Date(e.end) > now), clock = d => new Date(d).toTimeString().slice(0, 5);
    root.replaceChildren(...left.slice(0, 3).map(e => {
      const p = document.createElement('p'), on = new Date(e.start) <= now;
      p.className = `agenda${on ? ' now' : ''}`; p.title = [e.title, e.location].filter(Boolean).join('\n');
      p.textContent = `${on ? '會議中' : '📅'} ${clock(e.start)}–${clock(e.end)} ${e.title}`;
      return p;
    }), ...(left.length > 3 ? [Object.assign(document.createElement('p'), { className: 'agenda more', textContent: `今天還有 ${left.length - 3} 場會議` })] : []));
  }
  setInterval(render, 30000);
  return { update(next) { events = next; render(); } };
}
