import { loadCharacter, BODY_RANGES, SLOTS, SLOT_LABELS } from '../../packages/core/character.js';
import { Avatar } from '../../packages/core/avatar.js';
import { Animator } from '../../packages/core/animation.js';
import { SvgRenderer } from '../../packages/renderer-2d/svg-renderer.js';
import { attachSpeech } from '../../packages/ui/speech.js';
import { loadSnapshot, saveSnapshot, clearSnapshot, download } from '../../packages/ui/storage.js';
import { DEFAULT_CHARACTER } from '../../packages/ui/view.js';

const $ = s => document.querySelector(s);
const params = new URLSearchParams(location.search);
const character = await loadCharacter(params.get('character') || DEFAULT_CHARACTER);
const avatar = new Avatar(character);
avatar.applySnapshot(loadSnapshot(character.id));
const animator = new Animator(avatar);
window.avatar = avatar; // handy for console experiments

// ---------- renderers ----------
new SvgRenderer($('#pane2d'), avatar, animator, { fit: 'world' });
attachSpeech($('#pane2d'), avatar, { top: '30%' });
let r3d = null;
async function ensure3D() {
  if (r3d) return;
  try {
    const { ThreeRenderer } = await import('../../packages/renderer-3d/three-renderer.js');
    r3d = new ThreeRenderer($('#pane3d'), avatar, animator, { fit: 'world', controls: true });
    attachSpeech($('#pane3d'), avatar, { top: '30%' });
  } catch (e) {
    $('#pane3d').insertAdjacentHTML('beforeend', `<p style="padding:40px;color:#c0392b">3D 載入失敗（需要網路載入 three.js）：${e.message}</p>`);
  }
}
ensure3D();

const LABELS = { gills: '鰓', tail: '尾巴', backSpikes: '背鰭', backMark: '背後圓斑', outline: '描邊', mud: '泥巴鞋', spots: '斑點', tooth: '歪牙', nostrils: '鼻孔', shine: '高光線' };
const PALETTE_LABELS = { primary: '主色', secondary: '肚子', accent: '鰓色', outline: '描邊', cheek: '腮紅', eye: '眼睛', spike: '背鰭', mud: '泥巴鞋', spot: '斑點' };

// ---------- header ----------
$('#charName').textContent = character.name;
const updateHeight = () => { $('#charHeight').textContent = `身高約 ${avatar.heightCm} cm`; };
avatar.addEventListener('body', updateHeight); updateHeight();

$('#viewMode').addEventListener('click', e => {
  const m = e.target.dataset.mode; if (!m) return;
  for (const b of $('#viewMode').children) b.classList.toggle('on', b === e.target);
  $('#stage').className = m === 'both' ? 'both' : 'only' + m;
});

document.querySelector('.tabs').addEventListener('click', e => {
  const t = e.target.dataset.tab; if (!t) return;
  for (const b of document.querySelectorAll('.tabs button')) b.classList.toggle('on', b === e.target);
  for (const p of document.querySelectorAll('.tab')) p.classList.toggle('on', p.id === 'tab-' + t);
});

// ---------- look ----------
function renderLook() {
  $('#sliders').innerHTML = '';
  for (const [k, [min, max, step, label]] of Object.entries(BODY_RANGES)) {
    const row = document.createElement('label'); row.className = 'slider';
    row.innerHTML = `<span>${label}</span><input type="range" min="${min}" max="${max}" step="${step}" value="${avatar.body[k]}"><span>${avatar.body[k]}</span>`;
    const [_, input, out] = row.children;
    input.addEventListener('input', () => { avatar.setBody({ [k]: +input.value }); out.textContent = input.value; });
    $('#sliders').appendChild(row);
  }
  const has = t => Object.entries(t.palette).every(([k, v]) => avatar.palette[k]?.toLowerCase() === v.toLowerCase());
  const themes = () => chips($('#themes'), Object.entries(character.themes), id => has(character.themes[id]), id => { avatar.setPalette(character.themes[id].palette); renderLook(); });
  themes();
  $('#palette').innerHTML = '';
  for (const k of Object.keys(avatar.palette)) {
    const l = document.createElement('label');
    l.innerHTML = `<input type="color" value="${avatar.palette[k]}"> ${PALETTE_LABELS[k] || k}`;
    l.firstChild.addEventListener('input', e => { avatar.setPalette({ [k]: e.target.value }); themes(); });
    $('#palette').appendChild(l);
  }
  $('#features').innerHTML = '';
  for (const k of Object.keys(avatar.features)) {
    const l = document.createElement('label');
    l.innerHTML = `<input type="checkbox" ${avatar.features[k] ? 'checked' : ''}> ${LABELS[k] || k}`;
    l.firstChild.addEventListener('change', e => avatar.setFeatures({ [k]: e.target.checked }));
    $('#features').appendChild(l);
  }
}

// ---------- expressions / actions ----------
function chips(el, entries, isOn, onClick) {
  el.innerHTML = '';
  for (const [id, def] of entries) {
    const b = document.createElement('button');
    b.textContent = def.name || id; b.title = id;
    b.classList.toggle('on', isOn(id));
    b.onclick = () => onClick(id);
    el.appendChild(b);
  }
}
const renderExpr = () => chips($('#expressions'), Object.entries(character.expressions), id => id === avatar.expression, id => avatar.setExpression(id));
const renderActions = () => chips($('#actions'), Object.entries(character.actions), id => id === avatar.action, id => avatar.play(id));
avatar.addEventListener('expression', renderExpr);
avatar.addEventListener('action', renderActions);
$('#sayBtn').onclick = () => avatar.say($('#sayText').value);

// ---------- equipment ----------
function renderEquip() {
  const root = $('#equipment'); root.innerHTML = '';
  for (const slot of SLOTS) {
    const box = document.createElement('div'); box.className = 'slot';
    const options = Object.entries(character.equipment).filter(([, it]) => it.slots.includes(slot));
    box.innerHTML = `<b>${SLOT_LABELS[slot]}</b><select><option value="">（無）</option>${options.map(([id, it]) =>
      `<option value="${id}" ${avatar.equipment[slot] === id ? 'selected' : ''}>${it.name}</option>`).join('')}</select>`;
    box.querySelector('select').onchange = e => { avatar.equip(slot, e.target.value || null); renderEquip(); };
    const it = character.equipment[avatar.equipment[slot]];
    for (const [pk, spec] of Object.entries(it?.params || {})) {
      const row = document.createElement('label'); row.className = 'param';
      const val = avatar.itemParams[slot]?.[pk] ?? spec.default;
      row.innerHTML = `<span>${spec.label || pk}</span><input type="${spec.type === 'color' ? 'color' : 'text'}" value="${val}">`;
      if (spec.maxLength) row.lastChild.maxLength = spec.maxLength;
      row.lastChild.addEventListener('change', e => avatar.setItemParams(slot, { [pk]: e.target.value }));
      box.appendChild(row);
    }
    root.appendChild(box);
  }
}

// ---------- file ----------
function renderProfile() {
  const p = character.profile;
  $('#profile').innerHTML = `<dl><dt>ID</dt><dd>${character.id} v${character.version}</dd><dt>種族</dt><dd>${p.species || ''}</dd>
    <dt>個性</dt><dd>${p.personality || ''}</dd><dt>喜歡</dt><dd>${(p.likes || []).join('、')}</dd><dt>介紹</dt><dd>${p.intro || ''}</dd></dl>`;
}
$('#saveLocal').onclick = () => { saveSnapshot(avatar); avatar.say('存好了！'); };
$('#exportSnap').onclick = () => download(`${character.id}.snapshot.json`, JSON.stringify(avatar.snapshot(), null, 2));
$('#exportChar').onclick = () => download('character.json', avatar.exportCharacterJSON());
$('#importSnap').onchange = async e => {
  const f = e.target.files[0]; if (!f) return;
  avatar.applySnapshot(JSON.parse(await f.text()));
  renderAll();
};
$('#shot2d').onclick = () => {
  const svg = $('#pane2d svg').cloneNode(true);
  svg.setAttribute('xmlns', 'http://www.w3.org/2000/svg');
  download(`${character.id}.svg`, svg.outerHTML, 'image/svg+xml');
};
$('#shot3d').onclick = () => r3d && download(`${character.id}.png`, r3d.snapshot());
$('#reset').onclick = () => { clearSnapshot(character.id); avatar.reset(); renderAll(); };

function renderAll() { renderLook(); renderExpr(); renderActions(); renderEquip(); renderProfile(); }

// URL overrides for quick previews / sharing, e.g.
// ?expr=happy&action=wave&equip=head:fossilHelm,handR:club&say=嗨&view=3d
if (params.get('equip')) for (const pair of params.get('equip').split(',')) { const [s, id] = pair.split(':'); avatar.equip(s, id); }
if (params.get('expr')) avatar.setExpression(params.get('expr'));
if (params.get('action')) avatar.play(params.get('action'), { loop: true });
if (params.get('say')) setTimeout(() => avatar.say(params.get('say'), 60000), 300);
if (params.get('view')) document.querySelector(`#viewMode [data-mode="${params.get('view')}"]`)?.click();
renderAll();
