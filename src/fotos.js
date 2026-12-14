// Fotos de modelos, comprobantes y logo: se guardan en la base de datos
// para que funcionen igual en tu PC (SQLite) y en la nube (PostgreSQL).
const path = require('path');
const { run, get } = require('./db');

function decodificar(dataURL) {
  if (!dataURL || typeof dataURL !== 'string') return null;
  const m = dataURL.trim().match(/^data:image\/(png|jpe?g|webp|gif);base64,(.+)$/i);
  if (!m) return null;
  const datos = Buffer.from(m[2], 'base64');
  if (!datos.length || datos.length > 8 * 1024 * 1024) return null;
  return { datos, mime: 'image/' + m[1].toLowerCase().replace('jpg', 'jpeg') };
}

// Guarda una imagen (dataURL) con el nombre indicado y devuelve ese nombre.
async function guardarImagen(dataURL, nombre) {
  const img = decodificar(dataURL);
  if (!img || !nombre) return '';
  await run(
    'INSERT INTO fotos (clave, datos, mime) VALUES (?, ?, ?) ' +
    'ON CONFLICT(clave) DO UPDATE SET datos = excluded.datos, mime = excluded.mime',
    nombre, img.datos, img.mime
  );
  return nombre;
}

async function leerFoto(clave) {
  if (!clave) return null;
  const f = await get('SELECT datos, mime FROM fotos WHERE clave = ?', String(clave));
  if (!f) return null;
  // SQLite entrega BLOB como Uint8Array: lo normalizamos a Buffer (PDF, respuestas HTTP)
  const datos = Buffer.isBuffer(f.datos) ? f.datos : Buffer.from(f.datos);
  return { datos, mime: f.mime };
}

async function borrarFoto(clave) {
  if (!clave) return;
  await run('DELETE FROM fotos WHERE clave = ?', String(clave));
}

module.exports = { guardarImagen, leerFoto, borrarFoto };
