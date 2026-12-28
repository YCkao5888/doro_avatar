// Runs a list of steps (JSON) on an avatar. Used by the kiosk board and
// available to any app that needs scripted sequences (tutorials, greetings).
//
// Step fields (all optional, applied in this order):
//   expression: "happy"            set base expression
//   equip: { handR: "sign" }       equip (null to remove)
//   itemParams: { handR: { text: "..." } }
//   action: "wave"                 play action (loops if action is looping)
//   say: "text"                    show speech bubble
//   wait: 2000                     ms to wait before next step
//                                  (default: speech duration, or action length)

export async function runSteps(avatar, steps, { signal } = {}) {
  for (const s of steps) {
    if (signal?.aborted) return;
    if (s.expression) avatar.setExpression(s.expression);
    if (s.equip) for (const [slot, id] of Object.entries(s.equip)) avatar.equip(slot, id);
    if (s.itemParams) for (const [slot, p] of Object.entries(s.itemParams)) avatar.setItemParams(slot, p);
    let wait = s.wait;
    if (s.action) {
      const a = avatar.character.actions[s.action];
      avatar.play(s.action);
      if (wait == null && a && !a.loop) wait = a.duration * (a.repeat || 1) * 1000;
    }
    if (s.say) {
      const ms = s.sayMs ?? 2200 + s.say.length * 130;
      avatar.say(s.say, ms);
      wait = Math.max(wait ?? 0, ms);
    }
    await sleep(wait ?? 0, signal);
  }
}

function sleep(ms, signal) {
  return new Promise(resolve => {
    const t = setTimeout(resolve, ms);
    signal?.addEventListener('abort', () => { clearTimeout(t); resolve(); }, { once: true });
  });
}
