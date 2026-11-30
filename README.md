# CMR Auto Trade
Website e inventario por lotes.

## Panel de inventario (`/admin`)
- Entrar con `ADMIN_EMAIL` / `ADMIN_PASSWORD` (variables en Vercel).
- **Añadir con AI**: el dealer escribe lo que sepa y sube fotos; la AI (Vercel AI Gateway, modelo `AI_MODEL`, por defecto `google/gemini-3-flash`) arma el listado y se revisa antes de publicar.
- **Añadir manual**, editar, ordenar/borrar fotos, marcar vendido/oculto y borrar unidades.
- El inventario vive en Vercel Blob: cada guardado es un archivo nuevo en `cmr/<production|preview>/inventory/` (se guardan los últimos 30 como respaldo). Producción y pruebas no se mezclan.
- Usuarios: el dueño (`ADMIN_EMAIL`/`ADMIN_PASSWORD`) crea accesos para el dealer en "Usuarios"; las contraseñas se guardan cifradas (scrypt).
- La primera vez usa `data/seed.json` (las 135 unidades que estaban en `index.html`). Desde que se guarda algo en el panel, **los cambios de inventario se hacen en el panel**, no en `index.html`.
- `index.html` lee `/api/inventory`; si falla, usa la lista que trae dentro.
- `admin/blob-client.js` es `@vercel/blob/client` empaquetado con esbuild.
