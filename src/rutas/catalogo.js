// Catálogo de modelos: CRUD, fotos y ajustes de stock
const express = require('express');
const { all, get, run, cfgGet, cfgTodo } = require('../db');
const { guardarImagen, imagenLegible } = require('../fotos');
const { render } = require('../render');
const { leerParam, hoy, ahora, money, fechaLargo } = require('../util');
const { exigePin } = require('../auth');

const router = express.Router();

function filaModelo(r) {
  return { ...r, precio: Number(r.precio) || 0, costo: Number(r.costo) || 0, stock: Number(r.stock) || 0, activo: Number(r.activo) || 0 };
}

router.get('/catalogo', async (req, res) => {
  const q = leerParam(req, 'q', '');
  const filtro = leerParam(req, 'filtro', 'activos');
  const cats = await all("SELECT DISTINCT categoria FROM modelos WHERE activo = 1 AND categoria <> '' ORDER BY categoria");
  const cat = leerParam(req, 'cat', '');
  let sql = 'SELECT * FROM modelos WHERE 1=1';
  const params = [];
  if (filtro === 'activos') sql += ' AND activo = 1';
  if (filtro === 'bajos') sql += ' AND activo = 1 AND stock <= stock_min';
  if (filtro === 'agotados') sql += ' AND activo = 1 AND stock <= 0';
  if (cat) { sql += ' AND categoria = ?'; params.push(cat); }
  if (q) {
    sql += ' AND (LOWER(nombre) LIKE LOWER(?) OR LOWER(sku) LIKE LOWER(?) OR LOWER(categoria) LIKE LOWER(?) OR LOWER(color) LIKE LOWER(?) OR LOWER(tallas) LIKE LOWER(?))';
    const like = '%' + q + '%';
    params.push(like, like, like, like, like);
  }
  sql += ' ORDER BY nombre';
  const modelos = (await all(sql, ...params)).map(filaModelo);
  // El valor del inventario cuenta TODOS los modelos activos (no solo los filtrados)
  const todos = await all('SELECT precio, costo, stock FROM modelos WHERE activo = 1');
  let totalValor = 0, totalGanancia = 0;
  for (const m of todos) {
    const p = Number(m.precio) || 0, c = Number(m.costo) || 0, s = Number(m.stock) || 0;
    totalValor += p * s;
    totalGanancia += (p - c) * s;   // ganancia si se vende todo el stock
  }
  await render(req, res, 'catalogo', {
    titulo: 'Catálogo', activo: 'catalogo', modelos, q, filtro, cat,
    cats: cats.map(c => c.categoria), totalValor, totalGanancia, cfg: await cfgTodo(),
    hoy: hoy(), money, fechaLargo
  });
});

router.get('/catalogo/nuevo', async (req, res) => {
  await render(req, res, 'catalogo_form', {
    titulo: 'Nuevo modelo', activo: 'catalogo', modelo: null, ventas: [],
    cfg: await cfgTodo(), money, fechaLargo
  });
});

router.get('/catalogo/:id', async (req, res) => {
  // Id inválido (p. ej. "undefined") → en PostgreSQL esto sería un error 500
  if (!/^\d+$/.test(String(req.params.id))) return res.redirect('/catalogo');
  const modelo = await get('SELECT * FROM modelos WHERE id = ?', req.params.id);
  if (!modelo) return res.redirect('/catalogo');
  const ventas = await all(`
    SELECT v.id, v.numero, v.fecha, i.cantidad, i.importe, i.utilidad
    FROM venta_items i JOIN ventas v ON v.id = i.venta_id
    WHERE i.modelo_id = ? ORDER BY v.fecha DESC LIMIT 25`, modelo.id);
  await render(req, res, 'catalogo_form', {
    titulo: modelo.nombre, activo: 'catalogo', modelo: filaModelo(modelo), ventas, cfg: await cfgTodo(),
    money, fechaLargo
  });
});

function validar(req) {
  const nombre = leerParam(req, 'nombre');
  if (!nombre) return 'El nombre de la prenda es obligatorio.';
  const precio = parseInt(leerParam(req, 'precio', '0'), 10);
  const costo = parseInt(leerParam(req, 'costo', '0'), 10);
  if (!Number.isFinite(precio) || precio < 0) return 'El precio debe ser un número válido.';
  if (!Number.isFinite(costo) || costo < 0) return 'El costo debe ser un número válido.';
  return null;
}

router.post('/catalogo', async (req, res) => {
  const err = validar(req);
  if (err) return res.status(400).json({ error: err });
  // Si trae foto, verificamos que se pueda leer ANTES de crear el modelo
  if (req.body.foto && !imagenLegible(req.body.foto)) {
    return res.status(400).json({ error: 'No se pudo leer la imagen. Prueba con otra foto (JPG o PNG) o tómala con la cámara.' });
  }
  const nombre = leerParam(req, 'nombre');
  const sku = leerParam(req, 'sku');
  const categoria = leerParam(req, 'categoria');
  const tallas = leerParam(req, 'tallas');
  const color = leerParam(req, 'color');
  const precio = parseInt(leerParam(req, 'precio', '0'), 10);
  const costo = parseInt(leerParam(req, 'costo', '0'), 10);
  const stock = parseInt(leerParam(req, 'stock', '0'), 10);
  const stockMin = parseInt(leerParam(req, 'stock_min', await cfgGet('stock_min') || '3'), 10);
  const r = await run(`INSERT INTO modelos (sku,nombre,categoria,tallas,color,precio,costo,stock,stock_min,activo,foto,creado)
                 VALUES (?,?,?,?,?,?,?,?,?,1,'',?)`, sku, nombre, categoria, tallas, color, precio, costo, stock, stockMin, ahora());
  const id = r.lastInsertRowid;
  if (req.body.foto) {
    const arch = await guardarImagen(req.body.foto, 'modelo_' + id + '.jpg');
    if (arch) await run('UPDATE modelos SET foto=? WHERE id=?', arch, id);
  }
  res.json({ ok: true, id });
});

router.post('/catalogo/:id', async (req, res) => {
  if (!/^\d+$/.test(String(req.params.id))) return res.status(404).json({ error: 'No existe' });
  const modelo = await get('SELECT * FROM modelos WHERE id = ?', req.params.id);
  if (!modelo) return res.status(404).json({ error: 'No existe' });
  const err = validar(req);
  if (err) return res.status(400).json({ error: err });
  if ('foto' in req.body && req.body.foto && !imagenLegible(req.body.foto)) {
    return res.status(400).json({ error: 'No se pudo leer la imagen. Prueba con otra foto (JPG o PNG) o tómala con la cámara.' });
  }
  // La cantidad de unidades del formulario también se aplica al editar
  const stockNuevo = parseInt(leerParam(req, 'stock', ''), 10);
  await run(`UPDATE modelos SET sku=?, nombre=?, categoria=?, tallas=?, color=?, precio=?, costo=?, stock=?, stock_min=?, activo=? WHERE id=?`,
    leerParam(req, 'sku'), leerParam(req, 'nombre'), leerParam(req, 'categoria'), leerParam(req, 'tallas'),
    leerParam(req, 'color'), parseInt(leerParam(req, 'precio', '0'), 10), parseInt(leerParam(req, 'costo', '0'), 10),
    Number.isFinite(stockNuevo) ? stockNuevo : Number(modelo.stock) || 0,
    parseInt(leerParam(req, 'stock_min', '3'), 10), req.body.activo === '0' ? 0 : 1, modelo.id);
  if ('foto' in req.body && req.body.foto) {
    const arch = await guardarImagen(req.body.foto, 'modelo_' + modelo.id + '.jpg');
    if (arch) await run('UPDATE modelos SET foto=? WHERE id=?', arch, modelo.id);
  } else if ('foto' in req.body) {
    await run("UPDATE modelos SET foto='' WHERE id=?", modelo.id);
  }
  res.json({ ok: true, id: modelo.id });
});

router.post('/catalogo/:id/stock', async (req, res) => {
  if (!/^\d+$/.test(String(req.params.id))) return res.status(404).json({ error: 'No existe' });
  const modelo = await get('SELECT * FROM modelos WHERE id = ?', req.params.id);
  if (!modelo) return res.status(404).json({ error: 'No existe' });
  const tipo = leerParam(req, 'tipo', 'fijo');
  let stock = Number(modelo.stock);
  if (tipo === 'fijo') stock = parseInt(leerParam(req, 'cantidad', '0'), 10);
  else if (tipo === 'entrada') stock += parseInt(leerParam(req, 'cantidad', '0'), 10);
  else stock -= parseInt(leerParam(req, 'cantidad', '0'), 10);
  if (!Number.isFinite(stock)) return res.status(400).json({ error: 'Cantidad inválida' });
  await run('UPDATE modelos SET stock=? WHERE id=?', stock, modelo.id);
  res.json({ ok: true, stock });
});

router.post('/catalogo/:id/eliminar', exigePin, async (req, res) => {
  if (!/^\d+$/.test(String(req.params.id))) return res.status(404).json({ error: 'No existe' });
  const usado = await get('SELECT COUNT(*) AS c FROM venta_items WHERE modelo_id = ?', req.params.id);
  if (usado && usado.c > 0) {
    // Si ya se vendió, se desactiva para no romper la contabilidad histórica
    await run('UPDATE modelos SET activo=0 WHERE id=?', req.params.id);
    return res.json({ ok: true, desactivado: true });
  }
  await run('DELETE FROM compra_items WHERE modelo_id=?', req.params.id);
  await run('DELETE FROM modelos WHERE id=?', req.params.id);
  res.json({ ok: true, borrado: true });
});

module.exports = router;
