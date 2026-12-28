// Saved customization (Avatar.snapshot()) per character, in localStorage.
const key = id => `avatar:snapshot:${id}`;

export function loadSnapshot(id) {
  try { return JSON.parse(localStorage.getItem(key(id)) || 'null'); } catch { return null; }
}
export function saveSnapshot(avatar) {
  localStorage.setItem(key(avatar.character.id), JSON.stringify(avatar.snapshot()));
}
export function clearSnapshot(id) { localStorage.removeItem(key(id)); }

export function download(filename, text, type = 'application/json') {
  const a = document.createElement('a');
  a.href = typeof text === 'string' && text.startsWith('data:') ? text : URL.createObjectURL(new Blob([text], { type }));
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}
