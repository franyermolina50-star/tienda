// Ventas: carrito, cobro, recibo, PDF, historial y anulación
const express = require('express');
const { all, get, run, tx, cfgTodo } = require('../db');
const { render, renderSinLayout } = require('../render');
const { money, moneyPlain, hoy, ahora, fechaLargo, horaDe, leerParam, rangoFechas } = require('../util');
const { exigePin } = require('../auth');
const pdf = require('../pdf');

const router = express.Router();

/* ---------- Buscador de modelos para el carrito ---------- */
router.get('/api/modelos', async (req, res) => {
  const q = leerParam(req, 'buscar', '').trim();
  const limite = parseInt(leerParam(req, 'limite', '40'), 10);
  let sql = `SELECT id, sku, nombre, categoria, tallas, color, precio, costo, stock, stock_min, foto
             FROM modelos WHERE activo = 1`;
  const params = [];
  if (q) {
    sql += ' AND (LOWER(nombre) LIKE LOWER(?) OR LOWER(sku) LIKE LOWER(?) OR LOWER(categoria) LIKE LOWER(?) OR LOWER(color) LIKE LOWER(?) OR LOWER(tallas) LIKE LOWER(?))';
    const like = '%' + q + '%';
    params.push(like, like, like, like, like);
  }
  sql += ' ORDER BY nombre LIMIT ?';
  params.push(limite);
  res.json((await all(sql, ...params)).map(m => ({
    ...m,
    precio: Number(m.precio) || 0,
    costo: Number(m.costo) || 0,
    stock: Number(m.stock) || 0
  })));
});

/* ---------- Nueva venta ---------- */
router.get('/ventas/nueva', async (req, res) => {
  const cfg = await cfgTodo();
  await render(req, res, 'venta_nueva', {
    titulo: 'Nueva venta', activo: 'ventas', cfg,
    metodoDefault: cfg.metodo_default || 'Efectivo'
  });
});

router.post('/ventas', async (req, res) => {
  const body = req.body || {};
  const items = Array.isArray(body.items) ? body.items : [];
  if (!items.length) return res.status(400).json({ error: 'Agrega al menos una prenda a la venta' });

  try {
    const resultado = await tx(async () => {
      const lineas = [];
      for (const it of items) {
        const modelo = await get('SELECT * FROM modelos WHERE id = ?', it.modelo_id);
        if (!modelo) throw new Error('Una prenda del carrito ya no existe en el catálogo');
        const cantidad = parseInt(it.cantidad, 10);
        const precio = parseInt(it.precio, 10);
        if (!Number.isFinite(cantidad) || cantidad < 1) throw new Error('Cantidad inválida para ' + modelo.nombre);
        if (!Number.isFinite(precio) || precio < 0) throw new Error('Precio inválido para ' + modelo.nombre);
        if (Number(modelo.stock) < cantidad && !body.forzar) {
          throw new Error(`Stock insuficiente para ${modelo.nombre}: hay ${modelo.stock} disponibles`);
        }
        lineas.push({
          modelo,
          cantidad,
          precio,
          talla: String(it.talla || (String(modelo.tallas || '').includes(',') ? '' : modelo.tallas) || '').slice(0, 30),
          color: String(it.color || modelo.color || '').slice(0, 30),
          importe: cantidad * precio,
          costoUnit: Number(modelo.costo) || 0
        });
      }

      const subtotal = lineas.reduce((a, l) => a + l.importe, 0);
      let descuento = parseInt(body.descuento, 10);
      if (!Number.isFinite(descuento) || descuento < 0) descuento = 0;
      if (descuento > subtotal) descuento = subtotal;
      const total = subtotal - descuento;

      const numero = ((await get('SELECT IFNULL(MAX(numero),0) AS n FROM ventas')) || { n: 0 }).n + 1;
      const fecha = ahora();
      const v = await run(`INSERT INTO ventas (numero,fecha,cliente,telefono,subtotal,descuento,total,costo_total,metodo_pago,notas,estado)
                     VALUES (?,?,?,?,?,?,?,?,?,?,'pagada')`,
        numero, fecha,
        String(body.cliente || '').slice(0, 80),
        String(body.telefono || '').slice(0, 40),
        subtotal, descuento, total, 0,
        String(body.metodo || 'Efectivo').slice(0, 30),
        String(body.notas || '').slice(0, 400));
      const ventaId = v.lastInsertRowid;
      let costoTotal = 0;

      for (const l of lineas) {
        // Descuento prorrateado entre las prendas para una utilidad exacta
        const neto = descuento > 0 ? Math.round(l.importe - (descuento * l.importe) / subtotal) : l.importe;
        const utilidad = neto - l.costoUnit * l.cantidad;
        costoTotal += l.costoUnit * l.cantidad;
        await run(`INSERT INTO venta_items (venta_id,modelo_id,descripcion,talla,color,cantidad,precio_unit,costo_unit,importe,utilidad)
             VALUES (?,?,?,?,?,?,?,?,?,?)`,
          ventaId, l.modelo.id, l.modelo.nombre, l.talla, l.color,
          l.cantidad, l.precio, l.costoUnit, l.importe, utilidad);
        await run('UPDATE modelos SET stock = stock - ? WHERE id = ?', l.cantidad, l.modelo.id);
      }
      await run('UPDATE ventas SET costo_total = ? WHERE id = ?', costoTotal, ventaId);
      return { id: ventaId, numero };
    });
    res.json({ ok: true, ...resultado });
  } catch (e) {
    res.status(400).json({ error: e.message });
  }
});

/* ---------- Historial ---------- */
router.get('/ventas', async (req, res) => {
  const rango = rangoFechas(leerParam(req, 'rango', 'mes'), leerParam(req, 'desde'), leerParam(req, 'hasta'));
  const q = leerParam(req, 'q', '').trim();
  let sql = `SELECT v.*,
      (SELECT IFNULL(SUM(cantidad),0) FROM venta_items WHERE venta_id = v.id) AS unidades
      FROM ventas v WHERE substr(v.fecha,1,10) BETWEEN ? AND ?`;
  const params = [rango.desde, rango.hasta];
  if (q) {
    sql += ' AND (LOWER(v.cliente) LIKE LOWER(?) OR LOWER(v.telefono) LIKE LOWER(?) OR LOWER(v.notas) LIKE LOWER(?) OR CAST(v.numero AS TEXT) LIKE ?)';
    const like = '%' + q + '%';
    params.push(like, like, like, like);
  }
  sql += ' ORDER BY v.fecha DESC LIMIT 500';
  const ventas = (await all(sql, ...params)).map(v => ({
    ...v,
    fecha_largo: fechaLargo(v.fecha), hora: horaDe(v.fecha)
  }));
  const totales = ventas.filter(v => v.estado === 'pagada')
    .reduce((a, v) => ({ total: a.total + Number(v.total), und: a.und + Number(v.unidades) }),
      { total: 0, und: 0 });
  await render(req, res, 'venta_historial', {
    titulo: 'Ventas', activo: 'ventas', ventas, rango, q, cfg: await cfgTodo(),
    totales: { total: totales.total, und: totales.und },
    money, moneyPlain
  });
});

/* ---------- Detalle de venta ---------- */
async function cargarVenta(id) {
  if (!/^\d+$/.test(String(id))) return null;   // id inválido → evita error 500 en PostgreSQL
  const venta = await get('SELECT * FROM ventas WHERE id = ?', id);
  if (!venta) return null;
  const items = await all('SELECT * FROM venta_items WHERE venta_id = ?', id);
  return { venta, items };
}

router.get('/ventas/:id', async (req, res) => {
  const d = await cargarVenta(req.params.id);
  if (!d) return res.redirect('/ventas');
  const utilidad = d.items.reduce((a, i) => a + Number(i.utilidad), 0);
  await render(req, res, 'venta_detalle', {
    titulo: 'Recibo No. ' + d.venta.numero, activo: 'ventas', cfg: await cfgTodo(),
    venta: d.venta, items: d.items, utilidad,
    fecha_largo: fechaLargo(d.venta.fecha), hora: horaDe(d.venta.fecha),
    money, moneyPlain
  });
});

/* ---------- Recibo imprimible ---------- */
router.get('/ventas/:id/recibo', async (req, res) => {
  const d = await cargarVenta(req.params.id);
  if (!d) return res.status(404).send('Recibo no encontrado');
  const html = await renderSinLayout(req, res, 'recibo', {
    venta: d.venta, items: d.items, cfg: await cfgTodo(),
    fecha_largo: fechaLargo(d.venta.fecha), hora: horaDe(d.venta.fecha),
    money, moneyPlain
  });
  if (html == null) return;
  res.send(html);
});

/* ---------- PDF ---------- */
router.get('/ventas/:id/pdf', async (req, res) => {
  const d = await cargarVenta(req.params.id);
  if (!d) return res.status(404).send('Recibo no encontrado');
  try {
    const buf = await pdf.recibo(d.venta, d.items, await cfgTodo());
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename="recibo-${String(d.venta.numero).padStart(5, '0')}.pdf"`);
    res.send(buf);
  } catch (e) {
    console.error(e);
    res.status(500).send('No se pudo generar el PDF');
  }
});

/* ---------- Texto para WhatsApp ---------- */
router.get('/ventas/:id/texto', async (req, res) => {
  const d = await cargarVenta(req.params.id);
  if (!d) return res.status(404).json({ error: 'No existe' });
  const cfg = await cfgTodo();
  const lineas = d.items.map(i =>
    `• ${i.cantidad} x ${i.descripcion}${i.talla ? ' (Talla ' + i.talla + ')' : ''} — $ ${moneyPlain(i.importe)}`);
  const texto = [
    `*${cfg.nombre_tienda}*`,
    `Recibo No. ${String(d.venta.numero).padStart(5, '0')} · ${fechaLargo(d.venta.fecha)}`,
    '',
    ...lineas,
    '',
    `*TOTAL: $ ${moneyPlain(d.venta.total)}* (${d.venta.metodo_pago})`,
    d.venta.cliente ? `Cliente: ${d.venta.cliente}` : '',
    '',
    cfg.pie_recibo || 'Gracias por su compra.'
  ].filter(Boolean).join('\n');
  res.json({ texto });
});

/* ---------- Anular ---------- */
router.post('/ventas/:id/anular', async (req, res) => {
  if (!/^\d+$/.test(String(req.params.id))) return res.status(400).json({ error: 'La venta no existe' });
  try {
    const r = await tx(async () => {
      const v = await get('SELECT * FROM ventas WHERE id = ?', req.params.id);
      if (!v) throw new Error('La venta no existe');
      if (v.estado !== 'pagada') throw new Error('Esta venta ya fue anulada');
      const items = await all('SELECT * FROM venta_items WHERE venta_id = ?', v.id);
      for (const i of items) {
        if (i.modelo_id) await run('UPDATE modelos SET stock = stock + ? WHERE id = ?', i.cantidad, i.modelo_id);
      }
      await run("UPDATE ventas SET estado = 'anulada' WHERE id = ?", v.id);
      return v;
    });
    res.json({ ok: true, numero: r.numero });
  } catch (e) {
    res.status(400).json({ error: e.message });
  }
});

/* ---------- Eliminar (borrado definitivo) ---------- */
router.post('/ventas/:id/eliminar', exigePin, async (req, res) => {
  if (!/^\d+$/.test(String(req.params.id))) return res.status(400).json({ error: 'La venta no existe' });
  try {
    await tx(async () => {
      const v = await get('SELECT * FROM ventas WHERE id = ?', req.params.id);
      if (!v) throw new Error('La venta no existe');
      const items = await all('SELECT * FROM venta_items WHERE venta_id = ?', v.id);
      // Si estaba pagada, las prendas vuelven al inventario.
      // Si estaba anulada, ya se devolvieron al anularla.
      if (v.estado === 'pagada') {
        for (const i of items) {
          if (i.modelo_id) await run('UPDATE modelos SET stock = stock + ? WHERE id = ?', i.cantidad, i.modelo_id);
        }
      }
      await run('DELETE FROM venta_items WHERE venta_id = ?', v.id);
      await run('DELETE FROM ventas WHERE id = ?', v.id);
    });
    res.json({ ok: true });
  } catch (e) {
    res.status(400).json({ error: e.message });
  }
});

/* ---------- Exportar CSV ---------- */
router.get('/ventas.csv', async (req, res) => {
  const rango = rangoFechas(leerParam(req, 'rango', 'todo'), leerParam(req, 'desde'), leerParam(req, 'hasta'));
  const filas = await all(`SELECT v.numero, v.fecha, v.cliente, v.telefono, v.subtotal, v.descuento, v.total,
                           v.metodo_pago, v.estado, v.notas
                    FROM ventas v WHERE substr(v.fecha,1,10) BETWEEN ? AND ? ORDER BY v.fecha`,
    rango.desde, rango.hasta);
  const esc = s => '"' + String(s ?? '').replace(/"/g, '""') + '"';
  let csv = '﻿Numero;Fecha;Cliente;Telefono;Subtotal;Descuento;Total;Metodo;Estado;Notas\n';
  csv += filas.map(v => [v.numero, v.fecha, v.cliente, v.telefono, v.subtotal, v.descuento, v.total,
    v.metodo_pago, v.estado, v.notas].map(esc).join(';')).join('\n');
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', 'attachment; filename="ventas.csv"');
  res.send(csv);
});

module.exports = router;
