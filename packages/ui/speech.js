// Speech bubble overlay. Listens to the avatar's "speech" event.

let styled = false;
function injectStyle() {
  if (styled) return; styled = true;
  const s = document.createElement('style');
  s.textContent = `
  .avatar-speech{position:absolute;left:50%;top:4%;transform:translate(-50%,-100%) scale(.6);opacity:0;
    width:max-content;max-width:min(320px,86vw);padding:.55em .9em;border-radius:1.1em;background:#fff;color:#2b3a4a;
    font:600 clamp(12px,3.2vmin,20px)/1.4 "Noto Sans TC","Microsoft JhengHei",system-ui,sans-serif;
    box-shadow:0 4px 14px rgba(0,0,0,.18);border:2.5px solid #2b3a4a;pointer-events:none;
    transition:opacity .2s,transform .25s cubic-bezier(.3,1.6,.5,1);z-index:5;text-align:center;white-space:pre-wrap}
  .avatar-speech.show{opacity:1;transform:translate(-50%,-100%) scale(1)}
  .avatar-speech::after{content:"";position:absolute;left:50%;bottom:-11px;width:16px;height:16px;background:#fff;
    border-right:2.5px solid #2b3a4a;border-bottom:2.5px solid #2b3a4a;transform:translateX(-50%) rotate(45deg)}`;
  document.head.appendChild(s);
}

export function attachSpeech(container, avatar, { top } = {}) {
  injectStyle();
  const el = document.createElement('div');
  el.className = 'avatar-speech';
  if (top) el.style.top = top;
  container.appendChild(el);
  let timer;
  avatar.addEventListener('speech', e => {
    el.textContent = e.detail.text;
    el.classList.add('show');
    clearTimeout(timer);
    timer = setTimeout(() => el.classList.remove('show'), e.detail.ms);
  });
  return el;
}
