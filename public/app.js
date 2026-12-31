const $ = id => document.getElementById(id), el = (tag, props = {}, ...kids) => { const e = Object.assign(document.createElement(tag), props); e.append(...kids); return e };
const status = t => $('status').textContent = t;
const when = t => new Date(t).toLocaleString([], new Date(t).toDateString() === new Date().toDateString() ? { timeStyle: 'short' } : { month: 'short', day: 'numeric' });
let clips = [], loaded = false;

const api = async (path, method = 'GET', data) => (await send('/api/clips' + path, { method, body: data && JSON.stringify(data) })).json();
async function send(path, options) {
  const r = await fetch(path, { ...options, redirect: 'manual' });
  if (r.type === 'opaqueredirect' || r.status === 401) throw Error('Your login ran out. Log in again in another tab, then retry.');
  if (!r.ok) throw Object.assign(Error((await r.json().catch(() => ({}))).error || 'Something went wrong'), { code: r.status });
  return r;
}
const full = async c => c.size > c.preview.length ? (await api('/' + c.id)).body : c.preview;
const src = c => '/api/images/' + c.id, picture = async c => (await send(src(c))).blob();
// Browsers only put PNG on the clipboard, and only some kinds can be kept, so other kinds are redrawn.
async function redraw(blob, type) {
  const b = await createImageBitmap(blob).catch(() => { throw Error('That kind of image is not supported') }), c = el('canvas', { width: b.width, height: b.height });
  c.getContext('2d').drawImage(b, 0, 0); return new Promise((ok, no) => c.toBlob(x => x ? ok(x) : no(Error('That image is too large')), type, .92));
}
async function load() { clips = await api(''); loaded = true; draw() }
// Runs a change, then shows the fresh list. True if it worked.
async function change(work) { try { status('Saving…'); await work(); await load(); status(''); return true } catch (e) { status(`Not saved: ${e.message}`) } }

function draw() {
  const q = $('find').value.trim().toLowerCase(), shown = clips.filter(c => (c.name + '\n' + c.preview).toLowerCase().includes(q));
  $('kept').replaceChildren(...shown.map(card));
  if (loaded && !shown.length) $('kept').append(el('li', { className: 'empty', textContent: clips.length ? 'No clips match that.' : 'Nothing here yet. Paste something above, then open this page on another device to copy it.' }));
}
function card(c) {
  const label = c.name || 'unnamed clip', name = el('input', { className: 'title', value: c.name, placeholder: 'Name this', maxLength: 100, ariaLabel: 'Name' });
  name.onkeydown = e => { if (e.key === 'Enter') name.blur(); if (e.key === 'Escape') { name.value = c.name; name.blur() } };
  name.onblur = () => { if (name.value.trim() !== c.name) change(() => api('/' + c.id, 'PATCH', { name: name.value })) };
  const hint = el('span', { textContent: 'Copy' }), copy = el('button', { className: 'copy', ariaLabel: 'Copy ' + label }, c.type ? el('img', { src: src(c), alt: '', loading: 'lazy' }) : el('pre', { textContent: c.preview }), hint);
  copy.onclick = async () => {
    try {
      // Handing over a promise keeps Safari happy when a long clip has to be fetched first.
      if (c.type) await navigator.clipboard.write([new ClipboardItem({ 'image/png': picture(c).then(b => b.type === 'image/png' ? b : redraw(b, 'image/png')) })]);
      else await (window.ClipboardItem ? navigator.clipboard.write([new ClipboardItem({ 'text/plain': full(c).then(t => new Blob([t], { type: 'text/plain' })) })]) : navigator.clipboard.writeText(await full(c)));
      hint.textContent = 'Copied'; copy.classList.add('done'); setTimeout(() => { hint.textContent = 'Copy'; copy.classList.remove('done') }, 1500);
    } catch (e) { status('Could not copy: ' + e.message) }
  };
  const tools = el('div', { className: 'tools' }, el('small', { textContent: when(c.updated_at) }));
  if (c.type) tools.append(el('a', { href: src(c), target: '_blank', rel: 'noopener', textContent: 'Open', ariaLabel: 'Open ' + label }), el('a', { href: src(c), download: `${c.name || 'image'}.${c.type.slice(6).replace('jpeg', 'jpg')}`, textContent: 'Save', ariaLabel: 'Save ' + label }));
  else if (/^https?:\/\/\S+$/.test(c.preview.trim()) && c.size === c.preview.length) tools.append(el('a', { href: c.preview.trim(), target: '_blank', rel: 'noopener noreferrer', textContent: 'Open' }));
  if (!c.type) tools.append(el('button', { textContent: 'Edit', ariaLabel: 'Edit ' + label, onclick: () => edit(c) }));
  tools.append(el('button', { textContent: c.pinned ? 'Unpin' : 'Pin', ariaLabel: (c.pinned ? 'Unpin ' : 'Pin ') + label, onclick: () => change(() => api('/' + c.id, 'PATCH', { pinned: !c.pinned })) }),
    el('button', { textContent: 'Delete', ariaLabel: 'Delete ' + label, onclick: () => drop(c) }));
  return el('li', { className: c.pinned ? 'pinned' : '' }, name, copy, tools);
}

const keep = (body, name = '', pinned = false) => change(() => api('/' + crypto.randomUUID(), 'PUT', { body, name, pinned }));
const keepImages = (files, name = '', pinned = false) => change(async () => {
  for (let f of files) {
    if (!/^image\/(png|jpeg|webp|gif|avif)$/.test(f.type)) f = await redraw(f, 'image/jpeg');
    if (f.size > 25e6) throw Error('that image is over 25 MB');
    await send(`/api/images/${crypto.randomUUID()}?${new URLSearchParams({ name, pinned: !!pinned })}`, { method: 'PUT', body: f, headers: { 'Content-Type': f.type } });
  }
});
const imagesIn = data => [...data.files].filter(f => f.type.startsWith('image/'));
// Keeps images under the name in the box, if there is one.
const addImages = async files => { if (await keepImages(files, $('name').value)) $('name').value = '' };
async function drop(c) { let old; if (await change(async () => { old = await (c.type ? picture(c) : full(c)); await api('/' + c.id, 'DELETE') })) toast('Clip deleted', () => c.type ? keepImages([old], c.name, c.pinned) : keep(old, c.name, c.pinned)) }
$('add').onsubmit = async e => {
  e.preventDefault(); const t = $('box').value; if (!t.trim()) return $('box').focus();
  if (await keep(t, $('name').value) && $('box').value === t) $('box').value = $('name').value = '';
};
$('box').onkeydown = e => { if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) $('add').requestSubmit() };
$('paste').onclick = async () => {
  let t = ''; try {
    if (!navigator.clipboard.read) t = await navigator.clipboard.readText();
    else for (const i of await navigator.clipboard.read()) {
      const type = i.types.find(x => x.startsWith('image/'));
      if (i.types.includes('text/plain')) t = await (await i.getType('text/plain')).text(); else if (type) return addImages([await i.getType(type)]);
    }
  } catch { $('box').focus(); return status('Your browser blocked that. Paste into the box instead.') }
  if (!t.trim()) return status('There is nothing to paste'); if (await keep(t, $('name').value)) $('name').value = '';
};
$('pick').onclick = () => $('files').click();
$('files').onchange = async e => { const files = [...e.target.files]; e.target.value = ''; if (files.length) await addImages(files) };
addEventListener('dragover', e => { if (e.dataTransfer.types.includes('Files')) e.preventDefault() });
addEventListener('drop', e => { if (!e.dataTransfer.types.includes('Files')) return; e.preventDefault(); const files = imagesIn(e.dataTransfer); files.length ? addImages(files) : status('Only images can be dropped here') });
addEventListener('paste', e => {
  const t = e.clipboardData.getData('text/plain'), files = imagesIn(e.clipboardData);
  if (files.length && !t.trim() && !e.target.closest?.('dialog')) { e.preventDefault(); return addImages(files) }
  if (e.target.closest?.('textarea,input,dialog')) return; if (t.trim()) { e.preventDefault(); keep(t) }
});
$('find').oninput = draw;

/* Editing the text. Nothing closes until it is saved or you say so. */
let editing;
async function edit(c) {
  try { const now = await api('/' + c.id); editing = { id: c.id, base: now.updated_at, body: now.body, name: c.name } } catch (e) { return status(e.message) }
  $('ename').value = c.name; $('ebody').value = editing.body; $('problem').textContent = ''; $('editor').showModal(); $('ebody').focus();
}
const edited = () => $('editor').open && ($('ebody').value !== editing.body || $('ename').value.trim() !== editing.name);
const leave = () => { if (!edited() || confirm('Close without saving your changes?')) $('editor').close() };
$('cancel').onclick = leave; $('editor').addEventListener('cancel', e => { e.preventDefault(); leave() });
$('editor').querySelector('form').onsubmit = async e => {
  e.preventDefault(); const body = $('ebody').value, name = $('ename').value;
  if (!body.trim()) return $('problem').textContent = 'A clip needs some text.';
  try { await api('/' + editing.id, 'PATCH', { body, name, base: editing.base }) } catch (x) {
    if (x.code !== 409) return $('problem').textContent = `Not saved: ${x.message}`;
    if (!await keep(body, `${name} (my version)`.trim())) return $('problem').textContent = 'Not saved. Try again.';
    toast('This clip was also changed somewhere else, so yours was kept as a new one.');
  }
  $('editor').close(); load().catch(x => status(x.message));
};
addEventListener('beforeunload', e => { if ($('box').value.trim() || edited()) e.preventDefault() });

let hide;
function toast(text, undo) {
  const t = $('toast'), b = t.querySelector('button'); t.querySelector('span').textContent = text; b.hidden = !undo; b.onclick = () => { t.hidden = true; undo() };
  t.hidden = false; clearTimeout(hide); hide = setTimeout(() => t.hidden = true, 8000);
}
const sync = () => { if (!document.activeElement?.matches('.title')) load().catch(e => status(e.message)) };
document.addEventListener('visibilitychange', () => { if (!document.hidden) sync() }); addEventListener('focus', sync);
sync();
