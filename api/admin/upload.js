// Issues short-lived tokens so the browser can upload photos straight to Vercel Blob.
import { handleUpload } from '@vercel/blob/client';
import { getAdmin, json, bad, PHOTO_PREFIX } from '../_lib.js';

export async function POST(request) {
  const body = await request.json().catch(() => null);
  if (!body) return bad('Datos inválidos');
  try {
    const result = await handleUpload({
      body,
      request,
      onBeforeGenerateToken: async (pathname) => {
        if (!(await getAdmin(request))) throw new Error('No autorizado');
        if (!pathname.startsWith(PHOTO_PREFIX)) throw new Error('Ruta no permitida');
        return { allowedContentTypes: ['image/jpeg', 'image/png', 'image/webp'], maximumSizeInBytes: 15 * 1024 * 1024, addRandomSuffix: true };
      },
    });
    return json(result);
  } catch (e) {
    return bad(e.message || 'Error subiendo', 400);
  }
}
