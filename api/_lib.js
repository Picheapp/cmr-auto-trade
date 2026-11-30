// Shared helpers for the CMR admin API: storage (Vercel Blob), auth (JWT cookie) and listing validation.
import { get, head, put, list, del, BlobPreconditionFailedError, BlobNotFoundError } from '@vercel/blob';
import { SignJWT, jwtVerify } from 'jose';
import { timingSafeEqual, scryptSync, randomBytes } from 'node:crypto';
import seed from '../data/seed.json' with { type: 'json' };

// Preview and production keep separate inventories so tests never touch the live site.
export const ENV = process.env.VERCEL_ENV === 'production' ? 'production' : 'preview';
const ROOT = `cmr/${ENV}`;
const INV_PATH = `${ROOT}/inventory.json`;
export const PHOTO_PREFIX = `${ROOT}/photos/`;

export const BODIES = ['SUV', 'Pickup', 'Sedán', 'Deportivo', 'Hatchback', 'Minivan', 'Comercial', 'Coupé', 'Convertible', 'Van'];
export const CATS = ['suv', 'pickup', 'sedan', 'sports', 'coupe', 'van', 'minivan', 'commercial', 'luxury', 'electric', 'hybrid'];
export const STATUSES = ['disponible', 'vendido', 'oculto'];

// ---------- responses ----------
export const json = (data, status = 200, headers = {}) =>
  new Response(JSON.stringify(data), { status, headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', ...headers } });
export const bad = (msg, status = 400) => json({ error: msg }, status);

// ---------- storage ----------
export async function readInventory() {
  // head() gives the etag in the format put({ ifMatch }) expects; get() reads the newest content from origin.
  let meta = null;
  try { meta = await head(INV_PATH); } catch (e) { if (!(e instanceof BlobNotFoundError)) throw e; }
  if (!meta) return { items: structuredClone(seed.items), etag: null, updatedAt: null, source: 'seed' };
  const r = await get(INV_PATH, { access: 'public', useCache: false });
  if (!r || r.statusCode !== 200) throw new Error('No se pudo leer el inventario');
  const data = await new Response(r.stream).json();
  return { items: data.items || [], etag: meta.etag, updatedAt: data.updatedAt || null, source: 'blob' };
}

async function writeInventory(items, etag) {
  const updatedAt = new Date().toISOString();
  const body = JSON.stringify({ items, updatedAt });
  const opts = { access: 'public', contentType: 'application/json', addRandomSuffix: false, cacheControlMaxAge: 60 };
  if (etag) opts.ifMatch = etag; else opts.allowOverwrite = true;
  await put(INV_PATH, body, opts);
  // Keep a dated backup of every save (last 30) so a mistake can be undone.
  try {
    await put(`${ROOT}/backups/${updatedAt.replace(/[:.]/g, '-')}.json`, body, { access: 'public', contentType: 'application/json', addRandomSuffix: true });
    const { blobs } = await list({ prefix: `${ROOT}/backups/`, limit: 1000 });
    const old = blobs.sort((a, b) => new Date(b.uploadedAt) - new Date(a.uploadedAt)).slice(30);
    if (old.length) await del(old.map((b) => b.url));
  } catch (e) { console.error('backup failed', e); }
  return updatedAt;
}

// Read-modify-write with optimistic locking; retries if two saves collide.
export async function mutate(fn) {
  for (let attempt = 0; attempt < 3; attempt++) {
    const inv = await readInventory();
    const result = await fn(inv.items);
    try {
      const updatedAt = await writeInventory(inv.items, inv.etag);
      return { ...result, updatedAt };
    } catch (e) {
      if (e instanceof BlobPreconditionFailedError && attempt < 2) continue;
      throw e;
    }
  }
}

export const isOwnBlobUrl = (u) => {
  try { const x = new URL(u); return x.protocol === 'https:' && x.hostname.endsWith('.public.blob.vercel-storage.com') && x.pathname.startsWith('/' + PHOTO_PREFIX); }
  catch { return false; }
};

export async function deleteBlobPhotos(urls) {
  const own = urls.filter(isOwnBlobUrl);
  if (own.length) await del(own).catch((e) => console.error('photo delete failed', e));
}

// ---------- auth ----------
const COOKIE = 'cmr_admin';
const secret = () => {
  const s = process.env.JWT_SECRET;
  if (!s) throw new Error('JWT_SECRET missing');
  return new TextEncoder().encode(s);
};
const eq = (a, b) => {
  const x = Buffer.from(String(a)), y = Buffer.from(String(b));
  return x.length === y.length && timingSafeEqual(x, y);
};

// Owner = ADMIN_EMAIL / ADMIN_PASSWORD (env). Extra users (e.g. the dealer) live in Blob, passwords hashed with scrypt.
const USERS_PATH = `${ROOT}/users.json`;
export async function readUsers() {
  let meta = null;
  try { meta = await head(USERS_PATH); } catch (e) { if (!(e instanceof BlobNotFoundError)) throw e; }
  if (!meta) return { users: [], etag: null };
  const r = await get(USERS_PATH, { access: 'public', useCache: false });
  const data = r && r.statusCode === 200 ? await new Response(r.stream).json() : { users: [] };
  return { users: data.users || [], etag: meta.etag };
}
export async function writeUsers(users, etag) {
  const opts = { access: 'public', contentType: 'application/json', addRandomSuffix: false, cacheControlMaxAge: 60 };
  if (etag) opts.ifMatch = etag; else opts.allowOverwrite = true;
  await put(USERS_PATH, JSON.stringify({ users }), opts);
}
export function hashPassword(pw) {
  const salt = randomBytes(16).toString('hex');
  return { salt, hash: scryptSync(String(pw), salt, 64).toString('hex') };
}
const checkHash = (pw, u) => eq(scryptSync(String(pw), u.salt, 64).toString('hex'), u.hash);
export const normEmail = (e) => String(e || '').trim().toLowerCase();

// Returns { email, role } or null.
export async function checkCredentials(email, password) {
  const em = normEmail(email);
  const E = process.env.ADMIN_EMAIL, P = process.env.ADMIN_PASSWORD;
  if (E && P && eq(em, normEmail(E)) && eq(password || '', P)) return { email: em, role: 'owner' };
  const { users } = await readUsers();
  const u = users.find((x) => x.email === em);
  if (u && password && checkHash(password, u)) return { email: em, role: 'editor', ver: u.ver || 1 };
  return null;
}

export async function sessionCookie({ email, role, ver }) {
  const token = await new SignJWT({ sub: email, role, ver: ver || 1 }).setProtectedHeader({ alg: 'HS256' }).setIssuedAt().setExpirationTime('7d').sign(secret());
  return `${COOKIE}=${token}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=${7 * 86400}`;
}
export const clearCookie = () => `${COOKIE}=; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=0`;

export async function getAdmin(request) {
  const raw = request.headers.get('cookie') || '';
  const m = raw.match(new RegExp(`(?:^|;\\s*)${COOKIE}=([^;]+)`));
  if (!m) return null;
  try {
    const { payload } = await jwtVerify(m[1], secret());
    if (payload.role === 'owner') return payload;
    if (payload.role !== 'editor') return null;
    // Editors lose access as soon as they are removed or their password is reset.
    const { users } = await readUsers();
    const u = users.find((x) => x.email === payload.sub);
    return u && (u.ver || 1) === payload.ver ? payload : null;
  } catch { return null; }
}

// Rejects cross-site writes: browsers send Origin on POST/PUT/DELETE.
export function sameOrigin(request) {
  const o = request.headers.get('origin');
  if (!o) return true;
  try { return new URL(o).host === new URL(request.url).host; } catch { return false; }
}

// ---------- listing validation ----------
const clean = (s, max = 160) => (s == null ? '' : String(s)).replace(/[<>"`]/g, '').replace(/\s+/g, ' ').trim().slice(0, max);
const cleanText = (s, max = 2000) => (s == null ? '' : String(s)).replace(/[<>`]/g, '').trim().slice(0, max);
const num = (v) => {
  if (v === '' || v == null) return null;
  const n = Number(String(v).replace(/[$,\s]/g, ''));
  return Number.isFinite(n) && n >= 0 ? Math.round(n) : null;
};
const media = (arr) => (Array.isArray(arr) ? arr : [])
  .map(String)
  .filter((u) => /^(img|vid)\/[\w./-]+$/.test(u) || isOwnBlobUrl(u))
  .slice(0, 40);

export function normalizeLote(l) {
  const m = String(l || '').toUpperCase().match(/L?\s*0*(\d{1,3})/);
  return m ? 'L' + m[1].padStart(3, '0') : '';
}

export function nextId(items, lote) {
  const n = items.filter((v) => v.lote === lote).map((v) => parseInt(String(v.id).split('-')[1], 10) || 0);
  return `${lote}-${String((n.length ? Math.max(...n) : 0) + 1).padStart(2, '0')}`;
}

export function normalizeListing(input, existing = {}) {
  const v = { ...existing };
  const year = num(input.year);
  v.year = year && year > 1950 && year < 2100 ? year : null;
  v.make = clean(input.make, 40);
  v.model = clean(input.model, 60);
  v.trim = clean(input.trim, 60);
  v.name = clean(input.name, 120) || [v.year, v.make, v.model, v.trim].filter(Boolean).join(' ');
  v.lote = normalizeLote(input.lote) || existing.lote || '';
  v.price = num(input.price);
  v.miles = num(input.miles);
  v.cond = input.cond === 'Nuevo' ? 'Nuevo' : 'Usado';
  v.body = BODIES.includes(input.body) ? input.body : clean(input.body, 30) || 'SUV';
  v.cats = (Array.isArray(input.cats) ? input.cats : []).filter((c) => CATS.includes(c));
  if (!v.cats.length) v.cats = [{ SUV: 'suv', Pickup: 'pickup', 'Sedán': 'sedan', Deportivo: 'sports', Minivan: 'minivan', Comercial: 'commercial', Van: 'van', 'Coupé': 'coupe' }[v.body] || 'suv'];
  v.color = clean(input.color, 60);
  v.transmission = clean(input.transmission, 40);
  v.fuel = clean(input.fuel, 40);
  v.engine = clean(input.engine, 60);
  v.drivetrain = clean(input.drivetrain, 20);
  v.vin = clean(input.vin, 17).toUpperCase().replace(/[^A-HJ-NPR-Z0-9]/g, '');
  v.description = cleanText(input.description, 2000);
  v.features = (Array.isArray(input.features) ? input.features : []).map((f) => clean(f, 80)).filter(Boolean).slice(0, 30);
  v.photos = media(input.photos);
  v.videos = media(input.videos).filter((u) => /\.(mp4|mov|webm)$/i.test(u));
  v.status = STATUSES.includes(input.status) ? input.status : 'disponible';
  return v;
}
