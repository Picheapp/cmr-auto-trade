// Admin login/logout. Credentials come from ADMIN_EMAIL / ADMIN_PASSWORD env vars.
import { checkCredentials, sessionCookie, clearCookie, getAdmin, json, bad, sameOrigin } from './_lib.js';

export async function GET(request) {
  const a = await getAdmin(request);
  return a ? json({ ok: true, email: a.sub, role: a.role }) : json({ ok: false }, 401);
}

export async function POST(request) {
  if (!sameOrigin(request)) return bad('Origen no permitido', 403);
  let body;
  try { body = await request.json(); } catch { return bad('Datos inválidos'); }
  const who = await checkCredentials(body.email, body.password);
  if (!who) {
    await new Promise((r) => setTimeout(r, 800));
    return bad('Correo o contraseña incorrectos', 401);
  }
  return json({ ok: true, role: who.role }, 200, { 'set-cookie': await sessionCookie(who) });
}

export async function DELETE() {
  return json({ ok: true }, 200, { 'set-cookie': clearCookie() });
}
