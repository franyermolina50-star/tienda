// Fotos de modelos, comprobantes y logo: se guardan en la base de datos
// para que funcionen igual en tu PC (SQLite) y en la nube (PostgreSQL).
const path = require('path');
const { run, get } = require('./db');

// Detecta el formato REAL de la imagen por sus bytes (no confía en el navegador):
// JPEG, PNG, GIF, WebP, HEIC/HEIF (celulares) y AVIF.
function tipoReal(buf) {
  if (!buf || buf.length < 12) return null;
  if (buf[0] === 0xFF && buf[1] === 0xD8 && buf[2] === 0xFF) return 'image/jpeg';
  if (buf.slice(1, 4).toString('latin1') === 'PNG') return 'image/png';
  if (buf.slice(0, 4).toString('latin1') === 'GIF8') return 'image/gif';
  if (buf.slice(0, 4).toString('latin1') === 'RIFF' && buf.slice(8, 12).toString('latin1') === 'WEBP') return 'image/webp';
  if (buf.slice(4, 8).toString('latin1') === 'ftyp') {
    const marca = buf.slice(8, 12).toString('latin1');
    if (['heic', 'heix', 'hevc', 'hevx', 'heim', 'heis', 'hevm', 'hevs', 'mif1', 'msf1'].includes(marca)) return 'image/heic';
    if (['avif', 'avis'].includes(marca)) return 'image/avif';
  }
  return null;
}

// Decodifica un dataURL y devuelve { datos, mime } o null si no se puede leer.
// El mime se confirma con los bytes reales (por si el navegador miente o no sabe el tipo).
function decodificar(dataURL) {
  if (!dataURL || typeof dataURL !== 'string') return null;
  const m = dataURL.trim().match(/^data:image\/[a-z0-9.+-]+;base64,([\s\S]+)$/i);
  if (!m) return null;
  let datos;
  try { datos = Buffer.from(m[1], 'base64'); } catch (_) { return null; }
  if (!datos.length || datos.length > 8 * 1024 * 1024) return null;
  const mime = tipoReal(datos);
  if (!mime) return null;
  return { datos, mime };
}

// ¿Se puede leer esta imagen? (para avisar ANTES de guardar el modelo)
function imagenLegible(dataURL) { return !!decodificar(dataURL); }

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

module.exports = { guardarImagen, leerFoto, borrarFoto, decodificar, imagenLegible };
