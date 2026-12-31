// Character definition: loading, defaults, validation.
// A character = character.json + packs (expressions / actions / equipment).
// Packs are merged in order, so a new pack file can add or override entries
// without touching the base files.

export const BODY_DEFAULTS = {
  scale: 1,        // overall size
  height: 1,       // vertical stretch
  width: 1,        // chubbiness
  bellySize: 1,
  armLength: 0.45,
  legLength: 0.3,
  tailLength: 0.9,
  gillSize: 1,
  eyeSize: 1,
  eyeSpacing: 1,
  mouthWidth: 1,
  faceScale: 1,
  tuft: 0,         // number of hair strands on top (0-5)
};

// Slider metadata for editors (min, max, step, label).
export const BODY_RANGES = {
  scale:      [0.4, 2.0, 0.05, '整體大小'],
  height:     [0.7, 1.5, 0.01, '身高比例'],
  width:      [0.7, 1.5, 0.01, '胖瘦'],
  bellySize:  [0.5, 1.4, 0.01, '肚子大小'],
  armLength:  [0.25, 0.8, 0.01, '手長'],
  legLength:  [0.1, 0.7, 0.01, '腿長'],
  tailLength: [0.3, 1.6, 0.01, '尾巴長'],
  gillSize:   [0.4, 1.8, 0.01, '鰓大小'],
  eyeSize:    [0.5, 1.8, 0.01, '眼睛大小'],
  eyeSpacing: [0.6, 1.5, 0.01, '眼距'],
  mouthWidth: [0.5, 1.8, 0.01, '嘴巴寬度'],
  faceScale:  [0.6, 1.4, 0.01, '臉部比例'],
  tuft:       [0, 5, 1, '頭毛數'],
};

export const FEATURE_DEFAULTS = {
  gills: true, tail: true, backSpikes: false, backMark: false, outline: true,
  mud: false, spots: false, tooth: false, nostrils: false, shine: true,
};

export const PALETTE_DEFAULTS = {
  primary: '#7fc4dd', secondary: '#e3f3f6', accent: '#f08cb3', outline: '#2b3a4a',
  cheek: '#ff9db8', eye: '#1c1c22', spike: '#5f7f9c', mud: '#8a6a4f', spot: '#5f97ad',
};

export const SLOTS = ['head', 'face', 'neck', 'back', 'handR', 'handL', 'mouth'];
export const SLOT_LABELS = { head: '頭部', face: '臉部', neck: '脖子', back: '背部', handR: '右手', handL: '左手', mouth: '嘴邊' };

async function fetchJSON(url) {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`載入失敗 ${url}: ${res.status}`);
  return res.json();
}

async function loadPacks(list, base) {
  const urls = list == null ? [] : Array.isArray(list) ? list : [list];
  const out = {};
  for (const u of urls) Object.assign(out, await fetchJSON(new URL(u, base)));
  return out;
}

/** Load a character.json (and its packs) from a URL. */
export async function loadCharacter(url) {
  const base = new URL(url, document.baseURI);
  const def = await fetchJSON(base);
  const packs = def.packs || {};
  const [expressions, actions, equipment, props] = await Promise.all([
    loadPacks(packs.expressions, base),
    loadPacks(packs.actions, base),
    loadPacks(packs.equipment, base),
    loadPacks(packs.props, base),
  ]);
  return normalizeCharacter(def, { expressions, actions, equipment, props });
}

export function normalizeCharacter(def, packs) {
  const c = {
    id: def.id || 'character',
    name: def.name || def.id || 'Character',
    version: def.version || '0.0.0',
    profile: { baseHeightCm: 40, ...(def.profile || {}) },
    palette: { ...PALETTE_DEFAULTS, ...(def.palette || {}) },
    themes: def.themes || {}, // named palettes offered by editors
    body: { ...BODY_DEFAULTS, ...(def.body || {}) },
    features: { ...FEATURE_DEFAULTS, ...(def.features || {}) },
    expressions: { neutral: { name: '平常', eyes: 'dot', mouth: 'smile' }, ...packs.expressions },
    actions: { idle: { name: '待機', duration: 2, loop: true, keys: [{ t: 0 }] }, ...packs.actions },
    equipment: packs.equipment || {},
    props: packs.props || {}, // what actions bring along, see core/scene.js
    legacyDefaults: def.legacyDefaults || {},
    behavior: def.behavior || {},
    defaults: {
      expression: 'neutral', action: 'idle', itemParams: {},
      ...(def.defaults || {}),
    },
    source: def,
  };
  c.defaults.equipment = Object.fromEntries(SLOTS.map(s => [s, def.defaults?.equipment?.[s] ?? null]));
  for (const w of validateCharacter(c)) console.warn(`[avatar:${c.id}] ${w}`);
  return c;
}

export function validateCharacter(c) {
  const warn = [];
  if (!c.expressions[c.defaults.expression]) warn.push(`預設表情 "${c.defaults.expression}" 不存在`);
  if (!c.actions[c.defaults.action]) warn.push(`預設動作 "${c.defaults.action}" 不存在`);
  for (const [id, a] of Object.entries(c.actions)) {
    if (!(a.duration > 0)) warn.push(`動作 ${id} 缺少 duration`);
    if (!Array.isArray(a.keys) || !a.keys.length) warn.push(`動作 ${id} 缺少 keys`);
    if (a.loopRange) {
      const [x, y] = Array.isArray(a.loopRange) ? a.loopRange : [];
      if (!(x >= 0 && x < y && y <= 1)) { warn.push(`動作 ${id} 的 loopRange 必須符合 0 <= a < b <= 1`); delete a.loopRange; }
    }
    if (a.prop && !c.props[a.prop]) { warn.push(`動作 ${id} 的道具 ${a.prop} 不存在`); delete a.prop; }
    if (a.expression && !c.expressions[a.expression]) warn.push(`動作 ${id} 的表情 ${a.expression} 不存在`);
  }
  for (const [id, it] of Object.entries(c.equipment)) {
    if (!it.slots?.length) warn.push(`裝備 ${id} 缺少 slots`);
    for (const s of it.slots || []) if (!SLOTS.includes(s)) warn.push(`裝備 ${id} 的 slot "${s}" 不合法`);
  }
  for (const [slot, id] of Object.entries(c.defaults.equipment)) {
    if (id && !c.equipment[id]) warn.push(`預設裝備 ${slot}=${id} 不存在`);
  }
  return warn;
}

/** Replace {{key}} placeholders (palette colors, item params). */
export function applyTemplate(str, vars) {
  return String(str).replace(/\{\{\s*(\w+)\s*\}\}/g, (_, k) => (vars[k] ?? ''));
}

export function escapeXML(s) {
  return String(s).replace(/[<>&'"]/g, ch => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', "'": '&apos;', '"': '&quot;' }[ch]));
}

/** Variables for templating an equipped item: palette + item params (defaults + overrides). */
export function itemVars(item, palette, params = {}, { escape = false } = {}) {
  const vars = { ...palette };
  for (const [k, spec] of Object.entries(item.params || {})) {
    const v = params[k] ?? spec.default ?? '';
    vars[k] = escape ? escapeXML(v) : v;
  }
  return vars;
}
