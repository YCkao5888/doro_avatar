// A small notepad: whatever is typed is saved without asking.

/**
 * @param {{put: (id: string, text: string) => Promise<string|null>, remove: (id: string) => void, copy: (text: string, what: string) => void,
 *   toTodo: (text: string) => void, toast: (text: string) => void}} host
 */
export function mountNotes(root, host) {
  root.classList.add('notes');
  root.innerHTML = `<textarea aria-label="筆記" placeholder="想到什麼就打，會自動存檔。&#10;Enter 換行，不會送出。" spellcheck="false" maxlength="20000"></textarea>
    <div class="notes-bar"><button type="button" class="new">＋ 新的</button><button type="button" class="del">刪除</button><span class="space"></span>
    <button type="button" class="todo">整理成代辦</button><button type="button" class="copy primary">複製</button></div><div class="notes-list"></div>`;
  const $ = s => root.querySelector(s), box = $('textarea'), list = $('.notes-list');
  let notes = [], id = crypto.randomUUID(), timer = null;

  function buttons() { for (const c of ['.new', '.del', '.todo', '.copy']) $(c).disabled = !box.value.trim(); }
  async function flush() {
    if (!timer) return;
    clearTimeout(timer); timer = null;
    const error = await host.put(id, box.value);
    if (error) host.toast(error);
  }
  function show(note) { id = note?.id ?? crypto.randomUUID(); box.value = note?.text ?? ''; buttons(); render(); box.focus(); }
  function render() {
    list.replaceChildren(...notes.filter(n => n.id !== id).slice(0, 50).map(n => {
      const b = document.createElement('button'), s = document.createElement('span'), t = document.createElement('time'), d = new Date(n.at);
      b.type = 'button'; s.textContent = n.text.trim().split('\n')[0]; t.textContent = `${d.getMonth() + 1}/${d.getDate()}`;
      b.append(s, t); b.onclick = async () => { await flush(); show(n); };
      return b;
    }));
    list.hidden = !list.childElementCount;
  }
  box.oninput = () => { buttons(); clearTimeout(timer); timer = setTimeout(flush, 400); };
  $('.new').onclick = async () => { await flush(); show(null); };
  $('.del').onclick = async () => { await flush(); host.remove(id); show(null); };
  $('.copy').onclick = () => host.copy(box.value, '筆記');
  $('.todo').onclick = async () => { await flush(); host.toTodo(box.value); };
  buttons();
  return {
    flush, focus: () => box.focus(),
    update(next) { notes = next; render(); },
    open(noteId) { show(notes.find(n => n.id === noteId)); },
  };
}
