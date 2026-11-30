// Admin CRUD for listings. All methods require the admin cookie.
import { readInventory, mutate, normalizeListing, normalizeLote, nextId, deleteBlobPhotos, getAdmin, json, bad, sameOrigin } from '../_lib.js';

async function guard(request, write) {
  if (write && !sameOrigin(request)) return bad('Origen no permitido', 403);
  if (!(await getAdmin(request))) return bad('No autorizado', 401);
  return null;
}
const body = async (r) => { try { return await r.json(); } catch { return null; } };

export async function GET(request) {
  const g = await guard(request); if (g) return g;
  const { items, updatedAt, source } = await readInventory();
  return json({ items, updatedAt, source });
}

// Create
export async function POST(request) {
  const g = await guard(request, true); if (g) return g;
  const b = await body(request); if (!b) return bad('Datos inválidos');
  const lote = normalizeLote(b.lote);
  if (!lote) return bad('Falta el lote (ej. L008)');
  if (!b.make && !b.name) return bad('Falta la marca o el nombre');
  const r = await mutate((items) => {
    const v = normalizeListing({ ...b, lote });
    v.id = nextId(items, lote);
    v.createdAt = v.updatedAt = new Date().toISOString();
    items.unshift(v);
    return { item: v };
  });
  return json(r, 201);
}

// Update (also used for status changes and photo reordering)
export async function PUT(request) {
  const g = await guard(request, true); if (g) return g;
  const b = await body(request); if (!b || !b.id) return bad('Falta el id');
  let removed = [];
  const r = await mutate((items) => {
    const i = items.findIndex((v) => v.id === b.id);
    if (i < 0) throw Object.assign(new Error('No existe esa unidad'), { status: 404 });
    const old = items[i];
    const v = normalizeListing({ ...old, ...b }, old);
    // Changing the lot gives the unit a new number in that lot.
    v.id = v.lote !== old.lote ? nextId(items, v.lote) : old.id;
    v.updatedAt = new Date().toISOString();
    removed = (old.photos || []).filter((p) => !v.photos.includes(p));
    items[i] = v;
    return { item: v };
  }).catch((e) => ({ error: e.message, status: e.status || 500 }));
  if (r.error) return bad(r.error, r.status);
  await deleteBlobPhotos(removed);
  return json(r);
}

export async function DELETE(request) {
  const g = await guard(request, true); if (g) return g;
  const id = new URL(request.url).searchParams.get('id');
  if (!id) return bad('Falta el id');
  let gone = null;
  const r = await mutate((items) => {
    const i = items.findIndex((v) => v.id === id);
    if (i >= 0) gone = items.splice(i, 1)[0];
    return { ok: true, deleted: gone ? id : null };
  });
  if (gone) await deleteBlobPhotos(gone.photos || []);
  return json(r);
}
