// Public: the inventory the website shows (only units marked "disponible").
import { readInventory, json } from './_lib.js';

export async function GET() {
  try {
    const { items, updatedAt, source } = await readInventory();
    const pub = items.filter((v) => (v.status || 'disponible') === 'disponible');
    return json({ items: pub, updatedAt, source }, 200, { 'cache-control': 'public, s-maxage=20, stale-while-revalidate=120' });
  } catch (e) {
    console.error(e);
    return json({ error: 'No se pudo leer el inventario' }, 500);
  }
}
