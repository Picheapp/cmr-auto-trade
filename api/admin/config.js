// Tells the dashboard which folder to upload into and the allowed values.
import { getAdmin, json, bad, PHOTO_PREFIX, BODIES, CATS, ENV } from '../_lib.js';
export async function GET(request) {
  const a = await getAdmin(request);
  if (!a) return bad('No autorizado', 401);
  return json({ photoPrefix: PHOTO_PREFIX, bodies: BODIES, cats: CATS, env: ENV, email: a.sub, role: a.role });
}
