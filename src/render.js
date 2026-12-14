// Renderiza una vista "dentro" del layout (y sin layout cuando hace falta)
const path = require('path');
const ejs = require('ejs');

const VIEWS = path.join(__dirname, '..', 'views');

function fallo(res, vista, e) {
  console.error('[error de vista ' + vista + ']', e);
  if (res.headersSent) return;
  const msg = String((e && e.message) || e).replace(/[<>&]/g, c => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;' }[c]));
  res.status(500).send(
    '<div style="font-family:system-ui,sans-serif;padding:40px;max-width:640px;margin:auto">' +
    '<h2 style="margin-bottom:6px">No se pudo cargar la pantalla</h2>' +
    '<p style="color:#666">Ocurrió un error al dibujar la página <b>' + vista + '</b>.</p>' +
    '<pre style="background:#f5f5f6;padding:14px;border-radius:10px;white-space:pre-wrap;font-size:13px">' + msg + '</pre>' +
    '<a href="/" style="display:inline-block;margin-top:14px;padding:10px 18px;background:#14151a;color:#fff;text-decoration:none;border-radius:9px">Volver al inicio</a>' +
    '</div>');
}

async function render(req, res, vista, locals = {}) {
  try {
    const body = await ejs.renderFile(path.join(VIEWS, vista + '.ejs'), locals, { async: false });
    res.render('layout', {
      ...locals,
      body,
      titulo: locals.titulo || 'Tienda',
      activo: locals.activo || '',
      cfg: locals.cfg || {},
      usuario: req.usuario || null
    });
  } catch (e) {
    fallo(res, vista, e);
  }
}

async function renderSinLayout(req, res, vista, locals = {}) {
  try {
    return await ejs.renderFile(path.join(VIEWS, vista + '.ejs'), locals, { async: false });
  } catch (e) {
    fallo(res, vista, e);
    return null;
  }
}

module.exports = { render, renderSinLayout, VIEWS };
