// CMR Auto Trade — inventory dashboard (vanilla JS, Spanish UI).
import { upload } from './blob-client.js';

const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const fmt = (n) => '$' + Number(n).toLocaleString('en-US');
const CAT_L = { suv: 'SUV', pickup: 'Pickup', sedan: 'Sedán', sports: 'Deportivo', coupe: 'Coupé', van: 'Van', minivan: 'Minivan', commercial: 'Comercial', luxury: 'Lujo', electric: 'Eléctrico', hybrid: 'Híbrido' };

let CFG = null, ITEMS = [], shown = 24;
let editing = null;      // listing being edited (null = new)
let edPhotos = [];       // [{url}|{pending:true,name}]
let aiPhotos = [];       // uploaded urls for the AI intake
let pendingUploads = 0;

// ---------- api ----------
async function api(path, opts = {}) {
  const r = await fetch(path, { ...opts, headers: { 'content-type': 'application/json', ...(opts.headers || {}) }, body: opts.body && typeof opts.body !== 'string' ? JSON.stringify(opts.body) : opts.body });
  const data = await r.json().catch(() => ({}));
  if (r.status === 401 && path !== '/api/auth') { showLogin(); throw new Error('Tu sesión expiró. Entra de nuevo.'); }
  if (!r.ok) throw new Error(data.error || 'Error ' + r.status);
  return data;
}
function toast(msg, err) {
  const t = document.createElement('div'); t.className = 'toast' + (err ? ' e' : ''); t.textContent = msg;
  document.body.appendChild(t); setTimeout(() => t.remove(), 3200);
}

// ---------- views ----------
function view(id) {
  ['vList', 'vAi', 'vEdit', 'vUsers'].forEach((v) => $('#' + v).classList.toggle('hidden', v !== id));
  window.scrollTo(0, 0);
}
function showLogin() { $('#vApp').classList.add('hidden'); $('#vLogin').classList.remove('hidden'); }
async function showApp() {
  $('#vLogin').classList.add('hidden'); $('#vApp').classList.remove('hidden');
  CFG = await api('/api/admin/config');
  $('#usrBtn').classList.toggle('hidden', CFG.role !== 'owner');
  $('#envTag').textContent = (CFG.env === 'production' ? '' : 'Versión de prueba · ') + CFG.email;
  $('#edBody').innerHTML = CFG.bodies.map((b) => `<option>${esc(b)}</option>`).join('');
  $('#edCats').innerHTML = CFG.cats.map((c) => `<label><input type="checkbox" value="${c}"> ${CAT_L[c] || c}</label>`).join('');
  await load();
  view('vList');
}
$$('[data-back]').forEach((b) => (b.onclick = () => { if (!pendingUploads || confirm('Hay fotos subiendo. ¿Salir igual?')) view('vList'); }));

// ---------- auth ----------
$('#loginF').onsubmit = async (e) => {
  e.preventDefault(); $('#lErr').textContent = ''; $('#lBtn').disabled = true;
  try { await api('/api/auth', { method: 'POST', body: { email: $('#lE').value, password: $('#lP').value } }); $('#lP').value = ''; await showApp(); }
  catch (er) { $('#lErr').textContent = er.message; }
  finally { $('#lBtn').disabled = false; }
};
$('#outBtn').onclick = async () => { await fetch('/api/auth', { method: 'DELETE' }); showLogin(); };

// ---------- list ----------
async function load() {
  const d = await api('/api/admin/listings');
  ITEMS = d.items;
  const lots = [...new Set(ITEMS.map((v) => v.lote).filter(Boolean))].sort();
  const cur = $('#fLot').value;
  $('#fLot').innerHTML = '<option value="">Todos los lotes</option>' + lots.map((l) => `<option>${l}</option>`).join('');
  $('#fLot').value = cur;
  $('#dlLot').innerHTML = lots.map((l) => `<option value="${l}">`).join('');
  $('#dlMake').innerHTML = [...new Set(ITEMS.map((v) => v.make).filter(Boolean))].sort().map((m) => `<option value="${esc(m)}">`).join('');
  $('#aiLot').innerHTML = lots.slice().reverse().map((l) => `<option>${l}</option>`).join('') + '<option value="__new">＋ Lote nuevo…</option>';
  renderList();
}
function filtered() {
  const q = $('#fQ').value.toLowerCase(), lot = $('#fLot').value, st = $('#fSt').value;
  return ITEMS.filter((v) => (!lot || v.lote === lot) && (!st || (v.status || 'disponible') === st) &&
    (!q || [v.name, v.id, v.color, v.make, v.vin].join(' ').toLowerCase().includes(q)));
}
function renderList() {
  const l = filtered();
  const disp = ITEMS.filter((v) => (v.status || 'disponible') === 'disponible').length;
  $('#stats').textContent = `${l.length} unidades en la lista · ${disp} visibles en la web`;
  $('#list').innerHTML = l.slice(0, shown).map((v) => {
    const st = v.status || 'disponible';
    return `<div class="it" data-id="${esc(v.id)}">
      <div class="ph">${v.photos?.[0] ? `<img loading="lazy" src="${esc(src(v.photos[0]))}" alt="">` : ''}<span class="tag">${esc(v.id)}</span><span class="st ${st}">${st}</span></div>
      <div class="b"><h3>${esc(v.name)}</h3>
        <div class="m">${esc([v.body, v.color, v.miles != null ? Number(v.miles).toLocaleString('en-US') + ' mi' : '', v.cond].filter(Boolean).join(' · '))}</div>
        <div class="p">${v.price ? fmt(v.price) : '<span style="color:var(--mut)">Consultar precio</span>'} · 📷 ${(v.photos || []).length}</div>
        <div class="row">
          <button class="btn sm" data-a="edit">Editar</button>
          ${st === 'disponible' ? '<button class="btn ghost sm" data-a="sold">Vendido</button>' : '<button class="btn ghost sm" data-a="avail">Disponible</button>'}
          <button class="btn red sm" data-a="del">Borrar</button>
        </div></div></div>`;
  }).join('') || '<p style="color:var(--mut)">No hay unidades con ese filtro.</p>';
  $('#moreBtn').classList.toggle('hidden', l.length <= shown);
}
const src = (p) => (/^https?:/.test(p) ? p : '/' + p);
$('#fQ').oninput = $('#fLot').onchange = $('#fSt').onchange = () => { shown = 24; renderList(); };
$('#moreBtn').onclick = () => { shown += 24; renderList(); };
$('#list').onclick = async (e) => {
  const b = e.target.closest('[data-a]'); if (!b) return;
  const id = b.closest('.it').dataset.id, v = ITEMS.find((x) => x.id === id);
  if (b.dataset.a === 'edit') return openEditor(v);
  if (b.dataset.a === 'del') return removeListing(v);
  b.disabled = true;
  try { await api('/api/admin/listings', { method: 'PUT', body: { id, status: b.dataset.a === 'sold' ? 'vendido' : 'disponible' } }); toast(b.dataset.a === 'sold' ? `${id} marcado vendido (ya no sale en la web)` : `${id} vuelve a la web`); await load(); }
  catch (er) { toast(er.message, 1); b.disabled = false; }
};
async function removeListing(v) {
  if (!confirm(`¿Borrar ${v.id} · ${v.name}? Esto no se puede deshacer.\n\nSi solo se vendió, mejor usa "Vendido".`)) return;
  try { await api('/api/admin/listings?id=' + encodeURIComponent(v.id), { method: 'DELETE' }); toast(`${v.id} borrado`); await load(); view('vList'); }
  catch (er) { toast(er.message, 1); }
}

// ---------- photos ----------
async function shrink(file) {
  // Resize to max 1600px JPEG so uploads are fast and the AI reads them cheaply.
  try {
    const bmp = await createImageBitmap(file, { imageOrientation: 'from-image' });
    const k = Math.min(1, 1600 / Math.max(bmp.width, bmp.height));
    const c = document.createElement('canvas'); c.width = Math.round(bmp.width * k); c.height = Math.round(bmp.height * k);
    c.getContext('2d').drawImage(bmp, 0, 0, c.width, c.height);
    const blob = await new Promise((r) => c.toBlob(r, 'image/jpeg', 0.84));
    if (blob) return blob;
  } catch (e) { console.warn('resize failed', e); }
  if (/image\/(jpeg|png|webp)/.test(file.type)) return file;
  throw new Error(`No se pudo leer la foto ${file.name}. Prueba con JPG o PNG.`);
}
async function uploadFile(file) {
  const blob = await shrink(file);
  const ext = blob.type === 'image/png' ? 'png' : blob.type === 'image/webp' ? 'webp' : 'jpg';
  const name = CFG.photoPrefix + (file.name.replace(/\.[^.]+$/, '').replace(/[^\w-]+/g, '-').slice(0, 40) || 'foto') + '.' + ext;
  const r = await upload(name, blob, { access: 'public', handleUploadUrl: '/api/admin/upload', contentType: blob.type });
  return r.url;
}
// Uploads files in parallel (3 at a time), calling onDone(url, index) per file.
async function uploadMany(files, onSlot, onDone) {
  const q = [...files].map((f, i) => ({ f, slot: onSlot(f) , i }));
  let errors = 0;
  const work = async () => {
    for (let job; (job = q.shift());) {
      pendingUploads++;
      try { onDone(job.slot, await uploadFile(job.f)); }
      catch (e) { errors++; onDone(job.slot, null, e); }
      finally { pendingUploads--; }
    }
  };
  await Promise.all([work(), work(), work()]);
  if (errors) toast(`${errors} foto(s) no se pudieron subir`, 1);
}

// AI intake photo strip
function drawAiPhotos() {
  $('#aiPhotos').innerHTML = aiPhotos.map((p, i) => p.url
    ? `<div class="pt${i === 0 ? ' cover' : ''}"><img src="${esc(p.url)}">${i === 0 ? '<span class="badge">★</span>' : ''}<div class="ctl"><span></span><button type="button" data-rm="${i}">✕</button></div></div>`
    : `<div class="pt up">${p.err ? '⚠️ ' + esc(p.err) : '<div class="spin"></div>'}</div>`).join('');
}
$('#aiDrop').onclick = () => $('#aiFiles').click();
$('#aiFiles').onchange = (e) => {
  const files = e.target.files; if (!files.length) return;
  uploadMany(files, () => { const s = { pending: true }; aiPhotos.push(s); drawAiPhotos(); return s; }, (s, url, err) => { if (url) { s.url = url; s.pending = false; } else { s.err = err?.message || 'Error'; setTimeout(() => { aiPhotos = aiPhotos.filter((x) => x !== s); drawAiPhotos(); }, 4000); } drawAiPhotos(); });
  e.target.value = '';
};
$('#aiPhotos').onclick = (e) => { const i = e.target.dataset.rm; if (i != null) { aiPhotos.splice(+i, 1); drawAiPhotos(); } };
$('#aiLot').onchange = () => $('#aiLotNew').classList.toggle('hidden', $('#aiLot').value !== '__new');

$('#aiBtn').onclick = () => { aiPhotos = []; drawAiPhotos(); $('#aiText').value = ''; $('#aiErr').textContent = ''; $('#aiLot').selectedIndex = 0; $('#aiLot').onchange(); view('vAi'); };
$('#aiGo').onclick = async () => {
  $('#aiErr').textContent = '';
  const lote = $('#aiLot').value === '__new' ? $('#aiLotNew').value.trim() : $('#aiLot').value;
  const text = $('#aiText').value.trim();
  if (!text && !aiPhotos.length) return ($('#aiErr').textContent = 'Escribe la información o sube fotos.');
  if ($('#aiLot').value === '__new' && !/^L?\s*\d{1,3}$/i.test(lote)) return ($('#aiErr').textContent = 'Escribe el lote nuevo, ej. L010.');
  $('#aiGo').disabled = true; $('#aiBusy').classList.remove('hidden');
  try {
    while (pendingUploads) { $('#aiBusyT').textContent = 'Subiendo fotos…'; await new Promise((r) => setTimeout(r, 400)); }
    const urls = aiPhotos.filter((p) => p.url).map((p) => p.url);
    $('#aiBusyT').textContent = 'La AI está leyendo la información y las fotos…';
    const lots = [...new Set(ITEMS.map((v) => v.lote))];
    const { draft } = await api('/api/admin/ai', { method: 'POST', body: { text, photos: urls, lots } });
    // Put the AI's chosen cover first.
    const photos = urls.slice(); if (draft.coverIndex > 0) photos.unshift(...photos.splice(draft.coverIndex, 1));
    const d = { ...draft, photos, status: 'disponible' };
    // The dealer's lot choice wins unless he typed a lot in the text and left the default.
    if (!(draft.lote && /\bL\s*0*\d|\blote\b/i.test(text))) d.lote = lote;
    openEditor(null, d);
  } catch (er) { $('#aiErr').textContent = er.message; }
  finally { $('#aiGo').disabled = false; $('#aiBusy').classList.add('hidden'); }
};

// ---------- editor ----------
$('#manBtn').onclick = () => openEditor(null, { lote: [...new Set(ITEMS.map((v) => v.lote))].sort().pop() || '', status: 'disponible', cond: 'Usado' });

function openEditor(v, draft) {
  editing = v || null;
  const d = v || draft || {};
  const f = $('#edF');
  f.reset();
  for (const el of f.elements) {
    if (!el.name) continue;
    let val = d[el.name];
    if (el.name === 'features') val = (d.features || []).join('\n');
    if (val != null) el.value = val;
  }
  if (!d.body) f.body.value = 'SUV';
  $$('#edCats input').forEach((c) => (c.checked = (d.cats || []).includes(c.value)));
  edPhotos = (d.photos || []).map((url) => ({ url }));
  drawEdPhotos();
  $('#edTitle').textContent = v ? `Editar ${v.id}` : draft?.make || draft?.description ? 'Revisa el listado de la AI' : 'Añadir unidad manual';
  $('#edSub').textContent = v ? 'Cambia lo que necesites y guarda.' : 'Nada se publica hasta que toques "Guardar y publicar".';
  const w = draft?.warnings || [];
  $('#edWarn').classList.toggle('hidden', !w.length);
  $('#edWarn').innerHTML = w.length ? '<b>Verifica esto antes de publicar:</b><ul>' + w.map((x) => `<li>${esc(x)}</li>`).join('') + '</ul>' : '';
  $('#edDel').classList.toggle('hidden', !v);
  $('#edErr').textContent = '';
  view('vEdit');
}
function drawEdPhotos() {
  $('#edPhotos').innerHTML = edPhotos.map((p, i) => p.url
    ? `<div class="pt${i === 0 ? ' cover' : ''}"><img src="${esc(src(p.url))}">${i === 0 ? '<span class="badge">★ Portada</span>' : ''}
       <div class="ctl"><span><button type="button" data-mv="${i}" data-d="-1">◀</button> <button type="button" data-mv="${i}" data-d="1">▶</button>${i ? ` <button type="button" data-cv="${i}">★</button>` : ''}</span><button type="button" data-rm="${i}">✕</button></div></div>`
    : `<div class="pt up">${p.err ? '⚠️ ' + esc(p.err) : '<div class="spin"></div>'}</div>`).join('') || '<p style="color:var(--mut);font-size:14px">Sin fotos todavía.</p>';
}
$('#edPhotos').onclick = (e) => {
  const t = e.target;
  if (t.dataset.rm != null) edPhotos.splice(+t.dataset.rm, 1);
  else if (t.dataset.cv != null) edPhotos.unshift(...edPhotos.splice(+t.dataset.cv, 1));
  else if (t.dataset.mv != null) { const i = +t.dataset.mv, j = i + +t.dataset.d; if (j < 0 || j >= edPhotos.length) return; [edPhotos[i], edPhotos[j]] = [edPhotos[j], edPhotos[i]]; }
  else return;
  drawEdPhotos();
};
$('#edDrop').onclick = () => $('#edFiles').click();
$('#edFiles').onchange = (e) => {
  const files = e.target.files; if (!files.length) return;
  uploadMany(files, () => { const s = { pending: true }; edPhotos.push(s); drawEdPhotos(); return s; }, (s, url, err) => { if (url) { s.url = url; s.pending = false; } else { s.err = err?.message || 'Error'; setTimeout(() => { edPhotos = edPhotos.filter((x) => x !== s); drawEdPhotos(); }, 4000); } drawEdPhotos(); });
  e.target.value = '';
};
$('#edDel').onclick = () => editing && removeListing(editing);

$('#edF').onsubmit = async (e) => {
  e.preventDefault(); $('#edErr').textContent = '';
  if (pendingUploads) return ($('#edErr').textContent = 'Espera a que terminen de subir las fotos.');
  const f = e.target, body = {};
  for (const el of f.elements) if (el.name) body[el.name] = el.value;
  body.features = body.features.split('\n').map((s) => s.trim()).filter(Boolean);
  body.cats = $$('#edCats input:checked').map((c) => c.value);
  body.photos = edPhotos.filter((p) => p.url).map((p) => p.url);
  if (!body.photos.length && body.status === 'disponible' && !confirm('Esta unidad no tiene fotos. ¿Publicarla igual?')) return;
  if (editing) body.id = editing.id;
  $('#edSave').disabled = true;
  try {
    const { item } = await api('/api/admin/listings', { method: editing ? 'PUT' : 'POST', body });
    toast(editing ? `${item.id} actualizado` : `${item.id} publicado ✅`);
    await load(); view('vList');
  } catch (er) { $('#edErr').textContent = er.message; }
  finally { $('#edSave').disabled = false; }
};

// ---------- users (owner) ----------
async function loadUsers() {
  const d = await api('/api/admin/users');
  $('#usrList').innerHTML = `<div class="m" style="color:var(--mut);font-size:14px;margin-bottom:6px">Dueño: ${esc(d.ownerEmail)}</div>` +
    (d.users.length ? d.users.map((u) => `<div style="display:flex;align-items:center;gap:10px;padding:10px 0;border-top:1px solid var(--line)"><div style="flex:1"><b>${esc(u.name || u.email)}</b><div style="color:var(--mut);font-size:13px">${esc(u.email)}</div></div><button class="btn red sm" data-du="${esc(u.email)}">Quitar acceso</button></div>`).join('')
      : '<p style="color:var(--mut)">Todavía no hay otros usuarios.</p>');
}
$('#usrBtn').onclick = async () => { $('#usrF').reset(); $('#usrErr').textContent = ''; view('vUsers'); try { await loadUsers(); } catch (e) { toast(e.message, 1); } };
$('#usrGen').onclick = () => {
  const a = 'abcdefghjkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789', r = crypto.getRandomValues(new Uint32Array(12));
  $('#usrPw').value = [...r].map((x) => a[x % a.length]).join('');
};
$('#usrF').onsubmit = async (e) => {
  e.preventDefault(); $('#usrErr').textContent = ''; $('#usrSave').disabled = true;
  const f = e.target;
  try { const d = await api('/api/admin/users', { method: 'POST', body: { name: f.elements.name.value, email: f.elements.email.value, password: f.elements.password.value } }); toast(d.updated ? 'Contraseña cambiada' : 'Acceso creado ✅'); f.elements.password.value = ''; await loadUsers(); }
  catch (er) { $('#usrErr').textContent = er.message; }
  finally { $('#usrSave').disabled = false; }
};
$('#usrList').onclick = async (e) => {
  const em = e.target.dataset.du; if (!em || !confirm(`¿Quitar el acceso de ${em}?`)) return;
  try { await api('/api/admin/users?email=' + encodeURIComponent(em), { method: 'DELETE' }); toast('Acceso quitado'); await loadUsers(); } catch (er) { toast(er.message, 1); }
};

// ---------- boot ----------
fetch('/api/auth').then((r) => (r.ok ? showApp() : showLogin())).catch(showLogin);
