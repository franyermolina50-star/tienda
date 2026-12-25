// Finanzas: compras de mercancía, gastos, capital, resumen y reportes
const express = require('express');
const { all, get, run, tx, cfgTodo } = require('../db');
const { guardarImagen } = require('../fotos');
const { render } = require('../render');
const { money, moneyPlain, hoy, leerParam, rangoFechas, fechaLargo } = require('../util');
const { exigePin } = require('../auth');
const fin = require('../finanzas');
const pdf = require('../pdf');

const router = express.Router();

const CATEGORIAS = ['Arriendo', 'Servicios', 'Transporte', 'Empaque', 'Publicidad', 'Sueldos',
  'Equipos', 'Impuestos', 'Mantenimiento', 'Otros'];
const METODOS = ['Efectivo', 'Transferencia', 'Tarjeta', 'Daviplata', 'Nequi', 'Bancolombia', 'Otro'];

async function datos(rango) {
  const resumen = await fin.resumenPeriodo(rango.desde, rango.hasta);
  const pos = await fin.posicion();
  const utilHist = await fin.utilidadHistorica();
  const roi = pos.capital > 0 ? (utilHist / pos.capital) * 100 : 0;
  return {
    resumen, pos, utilHist, roi,
    flujo: await fin.flujoCaja(rango.desde, rango.hasta),
    prendas: await fin.porPrenda(rango.desde, rango.hasta),
    top: await fin.topModelos(rango.desde, rango.hasta, 5),
    inventario: await fin.inventario(),
    pagosSocios: await fin.pagosSocios(rango.desde, rango.hasta),
    movimientos: await fin.movimientosRecientes(8)
  };
}

router.get('/finanzas', async (req, res) => {
  const tab = leerParam(req, 'tab', 'resumen');
  const rango = rangoFechas(leerParam(req, 'rango', 'mes'), leerParam(req, 'desde'), leerParam(req, 'hasta'));
  const d = await datos(rango);

  const compras = (await all(`SELECT c.*, (SELECT IFNULL(SUM(cantidad),0) FROM compra_items WHERE compra_id = c.id) AS und
                       FROM compras c ORDER BY c.fecha DESC LIMIT 100`))
    .map(c => ({ ...c, fecha_largo: fechaLargo(c.fecha) }));
  const gastos = (await all('SELECT * FROM gastos ORDER BY fecha DESC LIMIT 200'))
    .map(g => ({ ...g, fecha_largo: fechaLargo(g.fecha) }));
  const capital = (await all('SELECT * FROM capital ORDER BY fecha DESC LIMIT 200'))
    .map(c => ({ ...c, fecha_largo: fechaLargo(c.fecha) }));

  await render(req, res, 'finanzas', {
    titulo: 'Finanzas', activo: 'finanzas', tab, rango, cfg: await cfgTodo(),
    d, compras, gastos, capital, categorias: CATEGORIAS, metodos: METODOS,
    money, moneyPlain, hoy: hoy()
  });
});

/* ---------- Compras de mercancía ---------- */
router.post('/compras', async (req, res) => {
  const body = req.body || {};
  const items = Array.isArray(body.items) ? body.items : [];
  if (!items.length) return res.status(400).json({ error: 'Agrega al menos una prenda comprada' });
  try {
    const resultado = await tx(async () => {
      let total = 0;
      const detalle = [];
      for (const it of items) {
        const modelo = await get('SELECT * FROM modelos WHERE id = ?', it.modelo_id);
        if (!modelo) throw new Error('Prenda no encontrada en el catálogo');
        const cantidad = parseInt(it.cantidad, 10);
        const costo = parseInt(it.costo, 10);
        if (!Number.isFinite(cantidad) || cantidad < 1) throw new Error('Cantidad inválida para ' + modelo.nombre);
        if (!Number.isFinite(costo) || costo < 0) throw new Error('Costo inválido para ' + modelo.nombre);
        const subtotal = cantidad * costo;
        total += subtotal;
        detalle.push({ modelo, cantidad, costo, subtotal });
      }
      const fecha = leerParam(req, 'fecha', hoy());
      const c = await run('INSERT INTO compras (fecha, proveedor, total, notas) VALUES (?,?,?,?)',
        fecha, String(body.proveedor || '').slice(0, 80), total, String(body.notas || '').slice(0, 300));
      for (const d of detalle) {
        await run('INSERT INTO compra_items (compra_id,modelo_id,cantidad,costo_unit,subtotal) VALUES (?,?,?,?,?)',
          c.lastInsertRowid, d.modelo.id, d.cantidad, d.costo, d.subtotal);
        // Costo promedio ponderado
        const stockActual = Number(d.modelo.stock) || 0;
        const costoActual = Number(d.modelo.costo) || 0;
        const nuevoStock = stockActual + d.cantidad;
        const nuevoCosto = nuevoStock > 0
          ? Math.round((stockActual * costoActual + d.cantidad * d.costo) / nuevoStock)
          : d.costo;
        await run('UPDATE modelos SET stock = ?, costo = ? WHERE id = ?', nuevoStock, nuevoCosto, d.modelo.id);
      }
      return { id: c.lastInsertRowid, total };
    });
    res.json({ ok: true, ...resultado });
  } catch (e) {
    res.status(400).json({ error: e.message });
  }
});

router.get('/compras/:id/pdf', async (req, res) => {
  const compra = await get('SELECT * FROM compras WHERE id = ?', req.params.id);
  if (!compra) return res.status(404).send('No existe');
  const items = await all(`SELECT ci.*, m.nombre, m.sku FROM compra_items ci
                     LEFT JOIN modelos m ON m.id = ci.modelo_id WHERE ci.compra_id = ?`, compra.id);
  try {
    const cfg = await cfgTodo();
    const buf = await pdf.reporte({
      periodo: 'Compra ' + fechaLargo(compra.fecha),
      ingresos: 0, cmv: 0, utilidadBruta: 0, unidades: 0,
      gastos: items.map(i => ({ categoria: i.nombre || 'Prenda', descripcion: i.cantidad + ' und × $ ' + moneyPlain(i.costo_unit), monto: i.subtotal })),
      gastosTotal: compra.total, utilidadNeta: -compra.total,
      inventario: 0, capital: 0, caja: -compra.total, top: []
    }, { ...cfg, nombre_tienda: (cfg.nombre_tienda || '') + ' · Compra a ' + (compra.proveedor || 'proveedor') });
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename="compra-${compra.id}.pdf"`);
    res.send(buf);
  } catch (e) {
    console.error(e);
    res.status(500).send('Error al generar el PDF');
  }
});

/* ---------- Gastos ---------- */
router.post('/gastos', async (req, res) => {
  const monto = parseInt(leerParam(req, 'monto', '0'), 10);
  const descripcion = leerParam(req, 'descripcion');
  if (!Number.isFinite(monto) || monto <= 0) return res.status(400).json({ error: 'El monto debe ser mayor a cero' });
  if (!descripcion) return res.status(400).json({ error: 'Describe en qué se gastó el dinero' });
  const id = (await run('INSERT INTO gastos (fecha,categoria,descripcion,monto,medio_pago,comprobante,notas) VALUES (?,?,?,?,?,?,?)',
    leerParam(req, 'fecha', hoy()),
    leerParam(req, 'categoria', 'Otros'),
    descripcion.slice(0, 120), monto,
    leerParam(req, 'medio_pago', 'Efectivo'),
    '', leerParam(req, 'notas').slice(0, 300))).lastInsertRowid;
  if (req.body.comprobante) {
    const arch = await guardarImagen(req.body.comprobante, 'gasto_' + id + '.jpg');
    if (arch) await run('UPDATE gastos SET comprobante=? WHERE id=?', arch, id);
  }
  res.json({ ok: true, id });
});

router.post('/gastos/:id/eliminar', exigePin, async (req, res) => {
  const g = await get('SELECT * FROM gastos WHERE id = ?', req.params.id);
  if (!g) return res.status(404).json({ error: 'No existe' });
  await run('DELETE FROM gastos WHERE id = ?', g.id);
  res.json({ ok: true });
});

/* ---------- Eliminar compra (pide la clave) ---------- */
router.post('/compras/:id/eliminar', exigePin, async (req, res) => {
  if (!/^\d+$/.test(String(req.params.id))) return res.status(404).json({ error: 'No existe' });
  const c = await get('SELECT * FROM compras WHERE id = ?', req.params.id);
  if (!c) return res.status(404).json({ error: 'No existe' });
  try {
    await tx(async () => {
      const items = await all('SELECT * FROM compra_items WHERE compra_id = ?', c.id);
      for (const it of items) {
        // La mercancía de esta compra sale del inventario
        // (el costo promedio ponderado queda como está: no se puede deshacer el promedio)
        if (it.modelo_id) await run('UPDATE modelos SET stock = stock - ? WHERE id = ?', it.cantidad, it.modelo_id);
      }
      await run('DELETE FROM compra_items WHERE compra_id = ?', c.id);
      await run('DELETE FROM compras WHERE id = ?', c.id);
    });
    res.json({ ok: true });
  } catch (e) {
    res.status(400).json({ error: e.message });
  }
});

/* ---------- Capital del dueño ---------- */
router.post('/capital', async (req, res) => {
  const monto = parseInt(leerParam(req, 'monto', '0'), 10);
  const tipo = leerParam(req, 'tipo', 'aporte');
  if (!Number.isFinite(monto) || monto <= 0) return res.status(400).json({ error: 'El monto debe ser mayor a cero' });
  if (!['aporte', 'retiro'].includes(tipo)) return res.status(400).json({ error: 'Tipo inválido' });
  const id = (await run('INSERT INTO capital (fecha,tipo,monto,nota) VALUES (?,?,?,?)',
    leerParam(req, 'fecha', hoy()), tipo, monto, leerParam(req, 'nota').slice(0, 200))).lastInsertRowid;
  res.json({ ok: true, id });
});

/* ---------- Eliminar movimiento de capital (pide la clave) ---------- */
router.post('/capital/:id/eliminar', exigePin, async (req, res) => {
  if (!/^\d+$/.test(String(req.params.id))) return res.status(404).json({ error: 'No existe' });
  const k = await get('SELECT * FROM capital WHERE id = ?', req.params.id);
  if (!k) return res.status(404).json({ error: 'No existe' });
  await run('DELETE FROM capital WHERE id = ?', k.id);
  res.json({ ok: true });
});

/* ---------- Reporte PDF del período ---------- */
router.get('/finanzas/reporte.pdf', async (req, res) => {
  const rango = rangoFechas(leerParam(req, 'rango', 'mes'), leerParam(req, 'desde'), leerParam(req, 'hasta'));
  const d = await datos(rango);
  try {
    const buf = await pdf.reporte({
      periodo: rango.etiqueta + ' (' + fechaLargo(rango.desde) + ' — ' + fechaLargo(rango.hasta) + ')',
      ingresos: d.resumen.ingresos,
      cmv: d.resumen.cmv,
      utilidadBruta: d.resumen.utilidadBruta,
      unidades: d.resumen.unidades,
      gastos: d.resumen.gastos.map(g => ({ categoria: g.categoria, descripcion: '', monto: g.monto })),
      gastosTotal: d.resumen.gastosTotal,
      utilidadNeta: d.resumen.utilidadNeta,
      inventario: d.pos.inventario,
      capital: d.pos.capital,
      caja: d.pos.caja,
      top: d.top.map(t => ({
        nombre: t.nombre, unidades: t.unidades, utilidad: t.utilidad,
        margen: Math.round(t.margen)
      }))
    }, await cfgTodo());
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename="reporte-${rango.clave}.pdf"`);
    res.send(buf);
  } catch (e) {
    console.error(e);
    res.status(500).send('No se pudo generar el reporte');
  }
});

/* ---------- CSV por prenda ---------- */
router.get('/finanzas/prendas.csv', async (req, res) => {
  const rango = rangoFechas(leerParam(req, 'rango', 'mes'), leerParam(req, 'desde'), leerParam(req, 'hasta'));
  const filas = await fin.porPrenda(rango.desde, rango.hasta);
  const esc = s => '"' + String(s ?? '').replace(/"/g, '""') + '"';
  let csv = '﻿Prenda;Unidades;Ingresos;Costo;Utilidad;Margen %\n';
  csv += filas.map(f => [f.nombre, f.unidades, f.ingresos, f.costo, f.utilidad, Math.round(f.margen)]
    .map(esc).join(';')).join('\n');
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', 'attachment; filename="rentabilidad-por-prenda.csv"');
  res.send(csv);
});

module.exports = router;
