// Socios: registro de las ganancias pagadas a cada persona.
// Es solo un registro de reparto: NO toca utilidad, caja ni capital.
const express = require('express');
const { all, get, run, cfgTodo } = require('../db');
const { render } = require('../render');
const { money, moneyPlain, hoy, leerParam, fechaLargo } = require('../util');
const { exigePin } = require('../auth');
const fin = require('../finanzas');
const pdf = require('../pdf');

const router = express.Router();

async function listaSocios(utilidad) {
  const socios = await all('SELECT * FROM socios WHERE activo = 1 ORDER BY nombre');
  const pagos = await all('SELECT * FROM pagos_socio ORDER BY fecha DESC, id DESC');
  return socios.map(s => {
    const suyos = pagos
      .filter(p => Number(p.socio_id) === Number(s.id))
      .map(p => ({ ...p, fecha_largo: fechaLargo(p.fecha) }));
    const porcentaje = Number(s.porcentaje) || 0;
    const total = suyos.reduce((a, p) => a + (Number(p.monto) || 0), 0);
    const corresponde = Math.round(utilidad * porcentaje / 100);
    return {
      ...s, porcentaje,
      pagos: suyos, total,
      corresponde,
      pendiente: corresponde - total,
      ultimo: suyos.length ? suyos[0].fecha_largo : ''
    };
  });
}

router.get('/socios', async (req, res) => {
  const utilidad = await fin.utilidadHistorica();
  const socios = await listaSocios(utilidad);
  const totalGeneral = socios.reduce((a, s) => a + s.total, 0);
  const totalPct = socios.reduce((a, s) => a + s.porcentaje, 0);
  const mes = hoy().slice(0, 7);
  const ultimoMes = socios.reduce((a, s) => a + s.pagos
    .filter(p => p.fecha.slice(0, 7) === mes)
    .reduce((b, p) => b + (Number(p.monto) || 0), 0), 0);

  await render(req, res, 'socios', {
    titulo: 'Socios', activo: 'socios', cfg: await cfgTodo(),
    socios, totalGeneral, totalPct, utilidad, ultimoMes, money, hoy: hoy()
  });
});

/* ---------- Agregar una persona ---------- */
router.post('/socios', async (req, res) => {
  const nombre = leerParam(req, 'nombre').slice(0, 60);
  if (!nombre) return res.status(400).json({ error: 'Escribe el nombre de la persona' });
  const ya = await get('SELECT id FROM socios WHERE activo = 1 AND LOWER(nombre) = LOWER(?)', nombre);
  if (ya) return res.status(400).json({ error: 'Ese nombre ya está en la lista' });
  const pct = Math.min(100, Math.max(0, parseInt(leerParam(req, 'porcentaje', '0'), 10) || 0));
  const id = (await run('INSERT INTO socios (nombre, porcentaje, creado) VALUES (?, ?, ?)',
    nombre, pct, hoy())).lastInsertRowid;
  res.json({ ok: true, id });
});

/* ---------- Editar el nombre ---------- */
router.post('/socios/:id/editar', async (req, res) => {
  const nombre = leerParam(req, 'nombre').slice(0, 60);
  if (!nombre) return res.status(400).json({ error: 'El nombre no puede quedar vacío' });
  const s = await get('SELECT * FROM socios WHERE id = ?', req.params.id);
  if (!s) return res.status(404).json({ error: 'No existe' });
  const ya = await get('SELECT id FROM socios WHERE activo = 1 AND LOWER(nombre) = LOWER(?) AND id <> ?', nombre, s.id);
  if (ya) return res.status(400).json({ error: 'Ese nombre ya está en la lista' });
  await run('UPDATE socios SET nombre = ? WHERE id = ?', nombre, s.id);
  res.json({ ok: true });
});

/* ---------- Porcentaje de reparto ---------- */
router.post('/socios/:id/porcentaje', async (req, res) => {
  const s = await get('SELECT * FROM socios WHERE id = ?', req.params.id);
  if (!s) return res.status(404).json({ error: 'No existe' });
  const pct = parseInt(leerParam(req, 'porcentaje', ''), 10);
  if (!Number.isFinite(pct) || pct < 0 || pct > 100) {
    return res.status(400).json({ error: 'El porcentaje debe estar entre 0 y 100' });
  }
  await run('UPDATE socios SET porcentaje = ? WHERE id = ?', pct, s.id);
  res.json({ ok: true, porcentaje: pct });
});

/* ---------- Eliminar persona y sus pagos (pide la clave) ---------- */
router.post('/socios/:id/eliminar', exigePin, async (req, res) => {
  if (!/^\d+$/.test(String(req.params.id))) return res.status(404).json({ error: 'No existe' });
  const s = await get('SELECT * FROM socios WHERE id = ?', req.params.id);
  if (!s) return res.status(404).json({ error: 'No existe' });
  await run('DELETE FROM pagos_socio WHERE socio_id = ?', s.id);
  await run('DELETE FROM socios WHERE id = ?', s.id);
  res.json({ ok: true });
});

/* ---------- Registrar un pago a esa persona ---------- */
router.post('/socios/:id/pagos', async (req, res) => {
  const monto = parseInt(leerParam(req, 'monto', '0'), 10);
  if (!Number.isFinite(monto) || monto <= 0) return res.status(400).json({ error: 'El monto debe ser mayor a cero' });
  const s = await get('SELECT * FROM socios WHERE id = ?', req.params.id);
  if (!s) return res.status(404).json({ error: 'No existe esa persona' });
  const id = (await run('INSERT INTO pagos_socio (socio_id, fecha, monto, nota) VALUES (?,?,?,?)',
    s.id, leerParam(req, 'fecha', hoy()), monto, leerParam(req, 'nota').slice(0, 200))).lastInsertRowid;
  res.json({ ok: true, id });
});

/* ---------- Eliminar un pago (pide la clave) ---------- */
router.post('/pagos/:id/eliminar', exigePin, async (req, res) => {
  if (!/^\d+$/.test(String(req.params.id))) return res.status(404).json({ error: 'No existe' });
  const p = await get('SELECT * FROM pagos_socio WHERE id = ?', req.params.id);
  if (!p) return res.status(404).json({ error: 'No existe' });
  await run('DELETE FROM pagos_socio WHERE id = ?', p.id);
  res.json({ ok: true });
});

/* ---------- Historial en CSV ---------- */
router.get('/socios.csv', async (req, res) => {
  const filas = await all(`
    SELECT s.nombre, p.fecha, p.monto, p.nota
    FROM pagos_socio p JOIN socios s ON s.id = p.socio_id
    ORDER BY p.fecha DESC, p.id DESC`);
  const esc = v => '"' + String(v ?? '').replace(/"/g, '""') + '"';
  let csv = '﻿Persona;Fecha;Monto;Nota\n';
  csv += filas.map(f => [f.nombre, String(f.fecha).slice(0, 10), f.monto, f.nota].map(esc).join(';')).join('\n');
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', 'attachment; filename="pagos-socios.csv"');
  res.send(csv);
});

/* ---------- Historial en PDF ---------- */
router.get('/socios.pdf', async (req, res) => {
  try {
    const utilidad = await fin.utilidadHistorica();
    const socios = await listaSocios(utilidad);
    const buf = await pdf.pagosSocios({
      socios,
      utilidad,
      totalGeneral: socios.reduce((a, s) => a + s.total, 0),
      totalPct: socios.reduce((a, s) => a + s.porcentaje, 0)
    }, await cfgTodo());
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', 'attachment; filename="pagos-socios.pdf"');
    res.send(buf);
  } catch (e) {
    console.error(e);
    res.status(500).send('No se pudo generar el PDF');
  }
});

module.exports = router;
