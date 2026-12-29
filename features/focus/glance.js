// The running timer in the card. host: { stop() }
export function mountFocus(root, host) {
  let run = null;
  const label = document.createElement('span'), stop = Object.assign(document.createElement('button'), { type: 'button', textContent: '結束', onclick: () => host.stop() });
  root.append(label, stop); root.hidden = true;
  function render() {
    root.hidden = !run;
    if (!run) return;
    const s = Math.max(0, Math.ceil((run.end - Date.now()) / 1000));
    label.textContent = `${run.kind === 'work' ? '專注中' : '休息中'} ${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}${run.what ? ` ${run.what}` : ''}`;
  }
  setInterval(render, 1000);
  return { update(next) { run = next; render(); } };
}
