// Panel de inicio: operación + dinero
const express = require('express');
const { all, cfgTodo } = require('../db');
const { render } = require('../render');
const { hoy, sumarDias, money, moneyPlain, fechaLargo, horaDe } = require('../util');
const fin = require('../finanzas');

const router = express.Router();

router.get('/', async (req, res) => {
  const h = hoy();
  const mesDesde = h.slice(0, 8) + '01';
  const semanaDesde = sumarDias(h, -6);

  const hoyRes = await fin.resumenPeriodo(h, h);
  const semanaRes = await fin.resumenPeriodo(semanaDesde, h);
  const mesRes = await fin.resumenPeriodo(mesDesde, h);
  const pos = await fin.posicion();
  const utilHist = await fin.utilidadHistorica();
  const roi = pos.capital > 0 ? (utilHist / pos.capital) * 100 : 0;

  const top = await fin.topModelos(mesDesde, h, 5);
  const stockBajo = await all(`
    SELECT id, nombre, stock, stock_min, foto FROM modelos
    WHERE activo = 1 AND stock <= stock_min ORDER BY stock ASC LIMIT 8`);
  const totalModelos = (await all('SELECT COUNT(*) AS c FROM modelos WHERE activo = 1'))[0].c;
  const movimientos = await fin.movimientosRecientes(7);
  const prendasRecientes = (await all(`
    SELECT v.id, v.numero, v.fecha, v.total, v.cliente,
      (SELECT IFNULL(SUM(cantidad),0) FROM venta_items WHERE venta_id = v.id) AS unidades
    FROM ventas v WHERE v.estado='pagada' ORDER BY v.fecha DESC LIMIT 5`))
    .map(v => ({ ...v, fecha_largo: fechaLargo(v.fecha), hora: horaDe(v.fecha) }));

  await render(req, res, 'inicio', {
    titulo: 'Inicio', activo: 'inicio', cfg: await cfgTodo(),
    hoyRes, semanaRes, mesRes, pos, utilHist, roi, top, stockBajo,
    totalModelos, movimientos, prendasRecientes,
    money, moneyPlain, fechaLargo, hoy: h
  });
});

module.exports = router;
