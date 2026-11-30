// Admin login/logout. Credentials come from ADMIN_EMAIL / ADMIN_PASSWORD env vars.
import { checkCredentials, sessionCookie, clearCookie, getAdmin, json, bad, sameOrigin } from './_lib.js';

export async function GET(request) {
  const a = await getAdmin(request);
  return a ? json({ ok: true, email: a.sub }) : json({ ok: false }, 401);
}

export async function POST(request) {
  if (!sameOrigin(request)) return bad('Origen no permitido', 403);
  let body;
  try { body = await request.json(); } catch { return bad('Datos inválidos'); }
  if (!checkCredentials(body.email, body.password)) {
    await new Promise((r) => setTimeout(r, 800));
    return bad('Correo o contraseña incorrectos', 401);
  }
  return json({ ok: true }, 200, { 'set-cookie': await sessionCookie(String(body.email).trim().toLowerCase()) });
}

export async function DELETE() {
  return json({ ok: true }, 200, { 'set-cookie': clearCookie() });
}
