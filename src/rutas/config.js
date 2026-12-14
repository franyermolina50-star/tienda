// Configuración de la tienda, respaldos y logo
const express = require('express');
const fs = require('fs');
const path = require('path');
const { cfgGet, cfgSet, cfgTodo, DATA_DIR, BACKUPS_DIR, all, checkpoint, esNube } = require('../db');
const { guardarImagen } = require('../fotos');
const { render } = require('../render');
const { leerParam, hoy, fechaLargo } = require('../util');

const router = express.Router();

const CAMPOS = ['nombre_tienda', 'lema', 'telefono', 'direccion', 'nit', 'pie_recibo',
  'stock_min', 'metodo_default'];

// Tablas que viajan en un respaldo de la nube
const TABLAS = ['config', 'modelos', 'ventas', 'venta_items', 'compras', 'compra_items',
  'gastos', 'capital', 'sesiones', 'fotos'];

router.get('/config', async (req, res) => {
  const backups = (() => {
    try {
      if (esNube()) return [];
      return fs.readdirSync(BACKUPS_DIR)
        .filter(f => f.endsWith('.db'))
        .sort().reverse()
        .slice(0, 15)
        .map(f => ({ nombre: f, peso: fs.statSync(path.join(BACKUPS_DIR, f)).size, fecha: f }));
    } catch (_) { return []; }
  })();
  const modelos = (await all('SELECT COUNT(*) AS c FROM modelos'))[0].c;
  const ventas = (await all('SELECT COUNT(*) AS c FROM ventas'))[0].c;
  await render(req, res, 'config', {
    titulo: 'Configuración', activo: 'config', cfg: await cfgTodo(), backups, hoy: hoy(),
    estadisticas: { modelos, ventas }, fechaLargo, desde: req.headers.host, nube: esNube()
  });
});

router.post('/config', async (req, res) => {
  for (const c of CAMPOS) {
    if (req.body[c] !== undefined) await cfgSet(c, String(req.body[c]).trim());
  }
  if ('foto_logo' in req.body) {
    if (req.body.foto_logo) {
      const arch = await guardarImagen(req.body.foto_logo, 'logo.png');
      if (arch) await cfgSet('logo', arch);
    } else {
      await cfgSet('logo', '');
    }
  }
  res.json({ ok: true });
});

/* Descarga de respaldo actualizado */
router.get('/respaldo', async (req, res) => {
  try {
    if (esNube()) {
      // En la nube: copia legible de todas las tablas (fotos en base64)
      const datos = { generado: new Date().toISOString(), origen: 'tienda-nube', tablas: {} };
      for (const t of TABLAS) {
        datos.tablas[t] = t === 'fotos'
          ? await all("SELECT clave, mime, encode(datos, 'base64') AS datos FROM fotos")
          : await all('SELECT * FROM ' + t);
      }
      res.setHeader('Content-Type', 'application/json; charset=utf-8');
      res.setHeader('Content-Disposition', `attachment; filename="respaldo-nube-${hoy()}.json"`);
      return res.send(JSON.stringify(datos));
    }
    // Local: copia consistente del archivo SQLite
    fs.mkdirSync(BACKUPS_DIR, { recursive: true });
    const destino = path.join(BACKUPS_DIR, 'respaldo-' + hoy() + '.db');
    if (!fs.existsSync(destino)) {
      checkpoint();
      fs.copyFileSync(path.join(DATA_DIR, 'tienda.db'), destino);
    }
    res.setHeader('Content-Type', 'application/octet-stream');
    res.setHeader('Content-Disposition', `attachment; filename="respaldo-${hoy()}.db"`);
    fs.createReadStream(destino).pipe(res);
  } catch (e) {
    console.error(e);
    res.status(500).send('No se pudo crear el respaldo');
  }
});

module.exports = router;
