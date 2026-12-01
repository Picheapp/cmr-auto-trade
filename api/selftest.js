// TEMPORARY self-test (branch dashboard-selftest only, deleted after testing).
import { put, list, del } from '@vercel/blob';
import { sessionCookie, PHOTO_PREFIX } from './_lib.js';
import * as L from './admin/listings.js';
export async function GET(request) {
  const u = new URL(request.url);
  if (u.searchParams.get('k') !== '4039237a2c3c187ffd3e0e46f1d86dbc') return new Response('no', { status: 404 });
  const set = await sessionCookie({ email: 'demo@cmrautotrade.com', role: 'owner' });
  if (u.searchParams.get('login')) return new Response(null, { status: 302, headers: { location: '/admin/', 'set-cookie': set } });
  if (u.searchParams.get('clean')) {
    const { blobs } = await list({ prefix: 'cmr/preview/', limit: 1000 });
    const kill = blobs.filter(b => b.pathname === 'cmr/preview/inventory.json' || b.pathname.startsWith('cmr/preview/backups/') || (b.pathname.startsWith('cmr/preview/photos/') && b.pathname.includes('selftest')));
    if (kill.length) await del(kill.map(b => b.url));
    return new Response(JSON.stringify({ deleted: kill.map(b => b.pathname), left: blobs.filter(b => !kill.includes(b)).map(b => b.pathname) }, null, 1), { headers: { 'content-type': 'application/json' } });
  }
  const out = {};
  try {
    const H = { cookie: set.split(';')[0], 'content-type': 'application/json' };
    const img = await fetch(new URL('/img/inv/l007-21-01.jpg', u.origin), { headers: { cookie: request.headers.get('cookie') || '' } });
    const p = await put(PHOTO_PREFIX + 'selftest.jpg', Buffer.from(await img.arrayBuffer()), { access: 'public', addRandomSuffix: true, contentType: 'image/jpeg' });
    const c = await L.POST(new Request(u.origin + '/api/admin/listings', { method: 'POST', headers: H, body: JSON.stringify({ make: 'Test', model: 'Selftest', lote: 'L009', photos: [p.url] }) }));
    out.create = { status: c.status, id: (await c.clone().json()).item?.id };
    const e = await L.PUT(new Request(u.origin + '/api/admin/listings', { method: 'PUT', headers: H, body: JSON.stringify({ id: out.create.id, status: 'vendido', price: 1000 }) }));
    const eb = await e.json(); out.sold = [e.status, eb.item?.status, eb.item?.price, eb.error];
    const x = await L.DELETE(new Request(u.origin + '/api/admin/listings?id=' + out.create.id, { method: 'DELETE', headers: H }));
    out.del = await x.json();
    const chk = await fetch(p.url); out.photoAfterDelete = chk.status;
  } catch (er) { out.error = String(er && er.stack || er); }
  return new Response(JSON.stringify(out, null, 1), { headers: { 'content-type': 'application/json' } });
}
