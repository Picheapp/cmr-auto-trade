// Owner-only: manage extra dashboard logins (e.g. the dealer). Passwords are typed by the owner and stored hashed.
import { getAdmin, readUsers, changeUsers, hashPassword, normEmail, json, bad, sameOrigin } from '../_lib.js';

async function owner(request, write) {
  if (write && !sameOrigin(request)) return bad('Origen no permitido', 403);
  const a = await getAdmin(request);
  if (!a) return bad('No autorizado', 401);
  if (a.role !== 'owner') return bad('Solo el dueño de la cuenta puede manejar usuarios', 403);
  return null;
}
const pub = (u) => ({ email: u.email, name: u.name || '', createdAt: u.createdAt });
const okEmail = (e) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e);

export async function GET(request) {
  const g = await owner(request); if (g) return g;
  const { users } = await readUsers();
  return json({ users: users.map(pub), ownerEmail: normEmail(process.env.ADMIN_EMAIL) });
}

// Create a user, or reset the password of an existing one.
export async function POST(request) {
  const g = await owner(request, true); if (g) return g;
  const b = await request.json().catch(() => null);
  if (!b) return bad('Datos inválidos');
  const email = normEmail(b.email);
  if (!okEmail(email)) return bad('Correo inválido');
  if (email === normEmail(process.env.ADMIN_EMAIL)) return bad('Ese correo es el del dueño');
  if (String(b.password || '').length < 8) return bad('La contraseña debe tener al menos 8 caracteres');
  const h = hashPassword(b.password);
  let updated = false;
  const { users } = await changeUsers((users) => {
    const i = users.findIndex((u) => u.email === email);
    updated = i >= 0;
    if (updated) users[i] = { ...users[i], ...h, name: String(b.name || users[i].name || '').replace(/[<>"`]/g, '').slice(0, 60), ver: (users[i].ver || 1) + 1 };
    else users.push({ email, name: String(b.name || '').replace(/[<>"`]/g, '').slice(0, 60), ...h, ver: 1, createdAt: new Date().toISOString() });
    return { users };
  });
  return json({ ok: true, updated, users: users.map(pub) });
}

export async function DELETE(request) {
  const g = await owner(request, true); if (g) return g;
  const email = normEmail(new URL(request.url).searchParams.get('email'));
  const { users } = await changeUsers((users) => ({ users: users.filter((u) => u.email !== email) }));
  return json({ ok: true, users: users.map(pub) });
}
