// Motor de contabilidad: ingresos, costo de ventas, gastos, capital, caja e inventario
const { all, get } = require('./db');

function n(v) { return Number(v) || 0; }

/* Período: ventas cobradas, costo de lo vendido y gastos */
async function resumenPeriodo(desde, hasta) {
  const v = await get(`
    SELECT COUNT(*) AS ventas, IFNULL(SUM(total),0) AS ingresos,
           IFNULL(SUM(costo_total),0) AS cmv, IFNULL(SUM(descuento),0) AS descuentos
    FROM ventas WHERE estado = 'pagada' AND substr(fecha,1,10) BETWEEN ? AND ?`, desde, hasta) || {};
  const u = await get(`
    SELECT IFNULL(SUM(cantidad),0) AS unidades FROM venta_items i
    JOIN ventas ve ON ve.id = i.venta_id
    WHERE ve.estado = 'pagada' AND substr(ve.fecha,1,10) BETWEEN ? AND ?`, desde, hasta) || {};
  const g = await all(`
    SELECT categoria, IFNULL(SUM(monto),0) AS monto FROM gastos
    WHERE substr(fecha,1,10) BETWEEN ? AND ? GROUP BY categoria ORDER BY monto DESC`, desde, hasta);
  const gastosTotal = g.reduce((a, r) => a + n(r.monto), 0);
  const compras = await get(`
    SELECT COUNT(*) AS compras, IFNULL(SUM(total),0) AS total FROM compras
    WHERE substr(fecha,1,10) BETWEEN ? AND ?`, desde, hasta) || {};

  const ingresos = n(v.ingresos);
  const cmv = n(v.cmv);
  const utilidadBruta = ingresos - cmv;
  const utilidadNeta = utilidadBruta - gastosTotal;
  const margenBruto = ingresos > 0 ? (utilidadBruta / ingresos) * 100 : 0;
  const margenNeto = ingresos > 0 ? (utilidadNeta / ingresos) * 100 : 0;

  return {
    desde, hasta,
    ventas: n(v.ventas), ingresos, cmv, descuentos: n(v.descuentos),
    unidades: n(u.unidades),
    gastos: g, gastosTotal,
    compras: n(compras.compras), comprasTotal: n(compras.total),
    utilidadBruta, utilidadNeta, margenBruto, margenNeto,
    ticketPromedio: n(v.ventas) > 0 ? Math.round(ingresos / n(v.ventas)) : 0
  };
}

/* Posición: capital, inventario y saldo de caja (histórico completo) */
async function posicion() {
  const cap = await get(`
    SELECT IFNULL(SUM(CASE WHEN tipo='aporte' THEN monto ELSE -monto END),0) AS capital FROM capital`) || {};
  // Inventario valorado a precio de venta (lo que vale la mercancía si se vende)
  const inv = await get(`SELECT IFNULL(SUM(stock * precio),0) AS valor, IFNULL(SUM(stock),0) AS und
                   FROM modelos WHERE activo = 1`) || {};
  const cobrado = await get(`SELECT IFNULL(SUM(total),0) AS t FROM ventas WHERE estado='pagada'`) || {};
  const comprado = await get(`SELECT IFNULL(SUM(total),0) AS t FROM compras`) || {};
  const gastado = await get(`SELECT IFNULL(SUM(monto),0) AS t FROM gastos`) || {};
  const capital = n(cap.capital);
  const caja = capital + n(cobrado.t) - n(comprado.t) - n(gastado.t);
  return {
    capital, inventario: n(inv.valor), inventarioUnd: n(inv.und),
    ventasHistoricas: n(cobrado.t), comprasHistoricas: n(comprado.t),
    gastosHistoricos: n(gastado.t), caja
  };
}

/* Utilidad acumulada (histórico) para el ROI */
async function utilidadHistorica() {
  const v = await get(`SELECT IFNULL(SUM(total),0) AS ingresos, IFNULL(SUM(costo_total),0) AS cmv
                 FROM ventas WHERE estado='pagada'`) || {};
  const g = await get(`SELECT IFNULL(SUM(monto),0) AS t FROM gastos`) || {};
  return n(v.ingresos) - n(v.cmv) - n(g.t);
}

/* Rentabilidad por prenda en un período */
async function porPrenda(desde, hasta) {
  const filas = await all(`
    SELECT i.descripcion AS nombre,
           i.precio_unit AS precio_prom,
           i.costo_unit AS costo_prom,
           IFNULL(SUM(i.cantidad),0) AS unidades,
           IFNULL(SUM(i.importe),0) AS ingresos,
           IFNULL(SUM(i.cantidad * i.costo_unit),0) AS costo,
           IFNULL(SUM(i.utilidad),0) AS utilidad
    FROM venta_items i
    JOIN ventas ve ON ve.id = i.venta_id
    WHERE ve.estado = 'pagada' AND substr(ve.fecha,1,10) BETWEEN ? AND ?
    GROUP BY i.descripcion, i.precio_unit, i.costo_unit
    ORDER BY utilidad DESC`, desde, hasta);
  return filas.map(r => ({
    ...r,
    unidades: n(r.unidades), ingresos: n(r.ingresos), costo: n(r.costo),
    utilidad: n(r.utilidad),
    margen: n(r.ingresos) > 0 ? (n(r.utilidad) / n(r.ingresos)) * 100 : 0
  }));
}

/* Top modelos por utilidad */
async function topModelos(desde, hasta, limite = 5) {
  return (await porPrenda(desde, hasta)).slice(0, limite);
}

/* Movimientos de caja del período (ventas − compras − gastos) */
async function flujoCaja(desde, hasta) {
  const res = await resumenPeriodo(desde, hasta);
  const retiros = await get(`SELECT IFNULL(SUM(monto),0) AS t FROM capital
                       WHERE tipo='retiro' AND substr(fecha,1,10) BETWEEN ? AND ?`, desde, hasta) || {};
  const aportes = await get(`SELECT IFNULL(SUM(monto),0) AS t FROM capital
                       WHERE tipo='aporte' AND substr(fecha,1,10) BETWEEN ? AND ?`, desde, hasta) || {};
  return {
    ventas: res.ingresos,
    compras: res.comprasTotal,
    gastos: res.gastosTotal,
    aportes: n(aportes.t),
    retiros: n(retiros.t),
    neto: res.ingresos + n(aportes.t) - res.comprasTotal - res.gastosTotal - n(retiros.t)
  };
}

/* Inventario valorado por modelo */
async function inventario() {
  const filas = await all(`
    SELECT id, sku, nombre, color, tallas, precio, costo, stock, stock_min
    FROM modelos WHERE activo = 1 ORDER BY nombre`);
  // valor = precio de venta × stock (costo queda solo para el CMV)
  return filas.map(r => ({ ...r, costo: n(r.costo), stock: n(r.stock), valor: n(r.precio) * n(r.stock) }));
}

/* Movimientos recientes (ventas, compras, gastos) para el panel */
async function movimientosRecientes(limite = 8) {
  const ventas = await all(`
    SELECT 'venta' AS tipo, 'Recibo No. ' || CAST(numero AS TEXT) AS titulo, fecha, total AS monto, '' AS extra
    FROM ventas WHERE estado='pagada' ORDER BY fecha DESC LIMIT ?`, limite);
  const compras = await all(`
    SELECT 'compra' AS tipo, 'Compra · ' || CAST(proveedor AS TEXT) AS titulo, fecha, total AS monto, '' AS extra
    FROM compras ORDER BY fecha DESC LIMIT ?`, limite);
  const gastos = await all(`
    SELECT 'gasto' AS tipo, categoria AS titulo, fecha, monto, descripcion AS extra
    FROM gastos ORDER BY fecha DESC LIMIT ?`, limite);
  return [...ventas, ...compras, ...gastos]
    .sort((a, b) => String(b.fecha).localeCompare(String(a.fecha)))
    .slice(0, limite);
}

/* Pagos a socios en un período (solo registro: no toca la contabilidad) */
async function pagosSocios(desde, hasta) {
  const detalle = await all(`
    SELECT s.nombre, IFNULL(SUM(p.monto),0) AS monto, COUNT(*) AS pagos
    FROM pagos_socio p
    JOIN socios s ON s.id = p.socio_id
    WHERE substr(p.fecha,1,10) BETWEEN ? AND ?
    GROUP BY s.nombre ORDER BY monto DESC`, desde, hasta);
  return {
    detalle: detalle.map(r => ({ ...r, monto: n(r.monto), pagos: n(r.pagos) })),
    total: detalle.reduce((a, r) => a + n(r.monto), 0)
  };
}

module.exports = {
  resumenPeriodo, posicion, utilidadHistorica, porPrenda, topModelos,
  flujoCaja, inventario, movimientosRecientes, pagosSocios, n
};
