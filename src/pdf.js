// Generación de PDFs con pdfkit: recibo de venta y reporte financiero
const PDFDocument = require('pdfkit');
const { moneyPlain, fechaLargo, horaDe } = require('./util');
const { leerFoto } = require('./fotos');

const TINTA = '#111827';
const GRIS = '#6b7280';
const CLARO = '#f3f4f6';
const LINEA = '#e5e7eb';

function crear() {
  return new PDFDocument({ size: 'A4', margin: 50, info: { Producer: 'Tienda de Ropa' }, bufferPages: true });
}
function aBuffer(doc) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    doc.on('data', c => chunks.push(c));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);
    doc.end();
  });
}
function linea(doc, x1, y, x2, color = LINEA, w = 1) {
  doc.save().strokeColor(color).lineWidth(w).moveTo(x1, y).lineTo(x2, y).stroke().restore();
}
async function encabezadoTienda(doc, cfg, numero, etiqueta) {
  const x = doc.page.margins.left;
  const der = doc.page.width - doc.page.margins.right;
  const foto = cfg.logo ? await leerFoto(cfg.logo) : null;
  const logo = foto ? foto.datos : null;
  let y = 50;
  if (logo) {
    try { doc.image(logo, x, y - 6, { width: 46 }); } catch (_) {}
    y += 0;
  }
  const textoX = logo ? x + 60 : x;
  doc.fillColor(TINTA).font('Helvetica-Bold').fontSize(17)
    .text(cfg.nombre_tienda || 'Mi Tienda de Ropa', textoX, y - 4, { width: 300 });
  doc.fillColor(GRIS).font('Helvetica').fontSize(8.5)
    .text([cfg.lema, cfg.direccion, cfg.telefono, cfg.nit ? 'NIT ' + cfg.nit : ''].filter(Boolean).join('  ·  '),
      textoX, y + 18, { width: 320 });
  doc.fillColor(TINTA).font('Helvetica-Bold').fontSize(9)
    .text(etiqueta || (numero ? 'RECIBO DE VENTA' : 'REPORTE FINANCIERO'), der - 160, y - 2, { width: 160, align: 'right' });
  if (numero) {
    doc.fillColor(GRIS).font('Helvetica').fontSize(8)
      .text('No. ' + String(numero).padStart(5, '0'), der - 160, y + 12, { width: 160, align: 'right' });
  }
  return y + 42;
}

/* ---------------- Recibo de venta ---------------- */
async function recibo(venta, items, cfg) {
  const doc = crear();
  doc.info.Title = 'Recibo de venta No. ' + venta.numero;
  const x = doc.page.margins.left;
  const der = doc.page.width - doc.page.margins.right;
  const ancho = der - x;

  let y = await encabezadoTienda(doc, cfg, venta.numero);
  linea(doc, x, y - 12, der, TINTA, 1.5);

  // Datos de la venta
  const colW = ancho / 2;
  const datos = [
    ['Fecha', fechaLargo(venta.fecha) + (horaDe(venta.fecha) ? ' · ' + horaDe(venta.fecha) : '')],
    ['Cliente', venta.cliente || 'Cliente final'],
    ['Teléfono', venta.telefono || '—'],
    ['Método de pago', venta.metodo_pago || 'Efectivo']
  ];
  doc.font('Helvetica');
  datos.forEach((d, i) => {
    const col = i % 2;
    const fila = Math.floor(i / 2);
    const px = x + col * colW;
    const py = y + fila * 30;
    doc.fillColor(GRIS).fontSize(7.5).text(d[0].toUpperCase(), px, py, { characterSpacing: 0.4 });
    doc.fillColor(TINTA).font('Helvetica-Bold').fontSize(10)
      .text(d[1], px, py + 11, { width: colW - 12 });
    doc.font('Helvetica');
  });
  y += 30 * Math.ceil(datos.length / 2) + 16;

  // Tabla (columnas con anclas fijas y espacio entre ellas: nada se solapa)
  doc.rect(x, y, ancho, 22).fill(CLARO);
  doc.fillColor(GRIS).font('Helvetica-Bold').fontSize(7.5);
  const descW = ancho - 315;              // Prenda: de x+10 hasta der-305
  const cDesc = x + 10;
  const cCant = der - 290;                // CANT.: caja de 50  → termina en der-240
  const cUnit = der - 220;                // VR. UNITARIO: caja de 95 → termina en der-125
  const cTot = der - 105;                 // VR. TOTAL: caja de 95 → termina en der-10
  doc.text('PRENDA', cDesc, y + 7, { width: descW });
  doc.text('CANT.', cCant, y + 7, { width: 50, align: 'right' });
  doc.text('VR. UNITARIO', cUnit, y + 7, { width: 95, align: 'right' });
  doc.text('VR. TOTAL', cTot, y + 7, { width: 95, align: 'right' });
  y += 34;

  doc.font('Helvetica').fillColor(TINTA).fontSize(9.5);
  items.forEach(it => {
    if (y > 700) { doc.addPage(); y = 60; }
    doc.font('Helvetica-Bold').fontSize(9.5)
      .text(it.descripcion || 'Prenda', cDesc, y, { width: descW });
    const extra = [it.talla && 'Talla ' + it.talla, it.color].filter(Boolean).join(' · ');
    if (extra) {
      doc.font('Helvetica').fillColor(GRIS).fontSize(8)
        .text(extra, cDesc, y + 12, { width: descW });
    }
    doc.fillColor(TINTA).font('Helvetica').fontSize(9.5);
    doc.text(String(it.cantidad), cCant, y, { width: 50, align: 'right' });
    doc.text(moneyPlain(it.precio_unit), cUnit, y, { width: 95, align: 'right' });
    doc.font('Helvetica-Bold').text(moneyPlain(it.importe), cTot, y, { width: 95, align: 'right' });
    doc.font('Helvetica');
    y += Math.max(26, (extra ? 26 : 20));
    linea(doc, x, y - 8, der);
  });

  // Totales
  const totalAncho = 230;
  const tx = der - totalAncho;
  y += 4;
  const filaTotal = (label, valor, fuerte) => {
    doc.font(fuerte ? 'Helvetica-Bold' : 'Helvetica').fontSize(fuerte ? 11 : 9.5);
    doc.fillColor(fuerte ? TINTA : GRIS).text(label, tx, y, { width: 120 });
    const txt = (valor < 0 ? '− $ ' : '$ ') + moneyPlain(Math.abs(valor));
    doc.fillColor(TINTA).text(txt, tx + 120, y, { width: totalAncho - 120, align: 'right' });
    y += fuerte ? 24 : 18;
  };
  linea(doc, tx, y - 4, der);
  filaTotal('Subtotal', venta.subtotal, false);
  if (venta.descuento > 0) filaTotal('Descuento', -venta.descuento, false);
  filaTotal('TOTAL', venta.total, true);
  linea(doc, tx, y - 12, der, TINTA, 1.5);

  // Notas y pie
  y += 14;
  if (venta.notas) {
    doc.fillColor(GRIS).font('Helvetica-Bold').fontSize(7.5).text('NOTAS', x, y);
    doc.fillColor(TINTA).font('Helvetica').fontSize(9)
      .text(venta.notas, x, y + 11, { width: ancho });
    y += 30;
  }
  const pie = cfg.pie_recibo || '';
  if (pie) {
    doc.fillColor(GRIS).font('Helvetica').fontSize(8.5)
      .text(pie, x, doc.page.height - 90, { width: ancho, align: 'center', lineGap: 2 });
  }
  doc.fillColor(GRIS).fontSize(7.5)
    .text('Documento generado el ' + fechaLargo(venta.fecha) + ' · ' + (cfg.nombre_tienda || ''),
      x, doc.page.height - 62, { width: ancho, align: 'center' });

  return aBuffer(doc);
}

/* ---------------- Reporte financiero ---------------- */
async function reporte(datos, cfg) {
  const doc = crear();
  doc.info.Title = 'Reporte financiero · ' + datos.periodo;
  const x = doc.page.margins.left;
  const der = doc.page.width - doc.page.margins.right;
  const ancho = der - x;

  let y = await encabezadoTienda(doc, cfg, null);
  linea(doc, x, y - 12, der, TINTA, 1.5);

  doc.fillColor(TINTA).font('Helvetica-Bold').fontSize(14)
    .text('Cuenta de resultados', x, y);
  doc.fillColor(GRIS).font('Helvetica').fontSize(9.5)
    .text('Período: ' + datos.periodo, x, y + 20);
  y += 44;

  const bloque = (titulo, filas) => {
    doc.fillColor(GRIS).font('Helvetica-Bold').fontSize(7.5)
      .text(titulo.toUpperCase(), x, y, { characterSpacing: 0.4 });
    y += 16;
    filas.forEach(f => {
      if (y > 720) { doc.addPage(); y = 60; }
      const fuerte = !!f.fuerte;
      doc.font(fuerte ? 'Helvetica-Bold' : 'Helvetica').fontSize(fuerte ? 11 : 10);
      doc.fillColor(fuerte ? TINTA : '#374151').text(f.label, x + (f.indent ? 12 : 0), y, { width: ancho - 130 });
      doc.fillColor(f.tono === 'negativo' ? '#b91c1c' : TINTA)
        .text((f.valor < 0 ? '- ' : '') + '$ ' + moneyPlain(Math.abs(f.valor)), x + ancho - 120, y,
          { width: 120, align: 'right' });
      y += fuerte ? 24 : 19;
      if (f.regla) linea(doc, x, y - 5, der, LINEA);
    });
    y += 12;
  };

  bloque('Ingresos', [
    { label: 'Ventas cobradas (' + datos.unidades + ' prendas)', valor: datos.ingresos },
    { label: 'Menos: costo de mercancía vendida', valor: -datos.cmv, tono: 'negativo', regla: true },
    { label: 'UTILIDAD BRUTA', valor: datos.utilidadBruta, fuerte: true }
  ]);
  bloque('Gastos del período', [
    ...(datos.gastos.length ? datos.gastos.map(g => ({ label: g.descripcion ? g.categoria + ' · ' + g.descripcion : g.categoria, valor: -g.monto, tono: 'negativo', indent: true })) : [{ label: 'Sin gastos registrados', valor: 0 }]),
    { label: 'Total de gastos', valor: -datos.gastosTotal, regla: true },
    { label: 'UTILIDAD NETA', valor: datos.utilidadNeta, fuerte: true }
  ]);
  bloque('Posición', [
    { label: 'Inventario valorado (prendas en stock)', valor: datos.inventario },
    { label: 'Capital aportado por el dueño', valor: datos.capital },
    { label: 'Saldo en caja estimado', valor: datos.caja, fuerte: true }
  ]);

  if (datos.top && datos.top.length) {
    if (y > 640) { doc.addPage(); y = 60; }
    doc.fillColor(GRIS).font('Helvetica-Bold').fontSize(7.5)
      .text('MODELOS MÁS RENTABLES', x, y, { characterSpacing: 0.4 });
    y += 18;
    doc.rect(x, y, ancho, 20).fill(CLARO);
    doc.fillColor(GRIS).font('Helvetica-Bold').fontSize(7.5);
    doc.text('MODELO', x + 8, y + 6, { width: 220 });
    doc.text('UND.', x + 250, y + 6, { width: 50, align: 'right' });
    doc.text('UTILIDAD', x + 310, y + 6, { width: 90, align: 'right' });
    doc.text('MARGEN', x + 410, y + 6, { width: 70, align: 'right' });
    y += 28;
    datos.top.forEach(t => {
      doc.fillColor(TINTA).font('Helvetica').fontSize(9).text(t.nombre, x + 8, y, { width: 230 });
      doc.text(String(t.unidades), x + 250, y, { width: 50, align: 'right' });
      doc.font('Helvetica-Bold').text('$ ' + moneyPlain(t.utilidad), x + 310, y, { width: 90, align: 'right' });
      doc.font('Helvetica').text(t.margen + '%', x + 410, y, { width: 70, align: 'right' });
      y += 20;
      linea(doc, x, y - 5, der);
    });
  }

  doc.fillColor(GRIS).font('Helvetica').fontSize(7.5)
    .text('Reporte generado el ' + fechaLargo(new Date().toISOString().slice(0, 10)) + ' · ' + (cfg.nombre_tienda || ''),
      x, doc.page.height - 62, { width: ancho, align: 'center' });

  return aBuffer(doc);
}

/* ---------------- Historial de pagos a socios ---------------- */
async function pagosSocios(datos, cfg) {
  const doc = crear();
  doc.info.Title = 'Pagos a socios';
  const x = doc.page.margins.left;
  const der = doc.page.width - doc.page.margins.right;
  const ancho = der - x;

  let y = await encabezadoTienda(doc, cfg, null, 'PAGOS A SOCIOS');
  linea(doc, x, y - 12, der, TINTA, 1.5);

  doc.fillColor(TINTA).font('Helvetica-Bold').fontSize(14)
    .text('Pagos a socios', x, y);
  doc.fillColor(GRIS).font('Helvetica').fontSize(9.5)
    .text('Reparto de ganancias · generado el ' + fechaLargo(new Date().toISOString().slice(0, 10)), x, y + 20);
  y += 46;

  // Resumen por persona (columnas alineadas al margen derecho de la hoja)
  const cSoc = x + 8;      // nombre
  const cPct = x + 178;    // %        (derecha en x+228)
  const cCor = x + 228;    // corresponde (derecha en x+318)
  const cPag = x + 318;    // pagado     (derecha en x+408)
  const cPen = x + 408;    // pendiente  (derecha en x+495 = der)

  doc.rect(x, y, ancho, 22).fill(CLARO);
  doc.fillColor(GRIS).font('Helvetica-Bold').fontSize(7.5);
  doc.text('SOCIO', cSoc, y + 7, { width: 170 });
  doc.text('PART.', cPct, y + 7, { width: 50, align: 'right' });
  doc.text('CORRESPONDE', cCor, y + 7, { width: 90, align: 'right' });
  doc.text('PAGADO', cPag, y + 7, { width: 90, align: 'right' });
  doc.text('PENDIENTE', cPen, y + 7, { width: 87, align: 'right' });
  y += 32;

  doc.font('Helvetica').fontSize(9.5);
  datos.socios.forEach(s => {
    if (y > 720) { doc.addPage(); y = 60; }
    doc.fillColor(TINTA).font('Helvetica-Bold').text(s.nombre, cSoc, y, { width: 170 });
    doc.font('Helvetica').text(s.porcentaje + '%', cPct, y, { width: 50, align: 'right' });
    doc.text(moneyPlain(s.corresponde), cCor, y, { width: 90, align: 'right' });
    doc.font('Helvetica-Bold').text(moneyPlain(s.total), cPag, y, { width: 90, align: 'right' });
    doc.font('Helvetica')
      .fillColor(s.pendiente > 0 ? '#b91c1c' : GRIS)
      .text(moneyPlain(s.pendiente), cPen, y, { width: 87, align: 'right' });
    y += 24;
    linea(doc, x, y - 6, der);
  });

  // Totales
  y += 6;
  doc.fillColor(GRIS).font('Helvetica').fontSize(9.5)
    .text('Total pagado', cSoc, y, { width: 250 });
  doc.fillColor(TINTA).font('Helvetica-Bold').fontSize(11)
    .text('$ ' + moneyPlain(datos.totalGeneral), cPag, y, { width: 90, align: 'right' });
  y += 26;
  doc.fillColor(GRIS).font('Helvetica').fontSize(9)
    .text('Utilidad de la tienda (histórica): $ ' + moneyPlain(datos.utilidad) +
      '  ·  Reparto asignado: ' + datos.totalPct + '%', x, y, { width: ancho });
  y += 34;

  // Detalle de cada persona
  datos.socios.forEach(s => {
    if (!s.pagos.length) return;
    if (y > 660) { doc.addPage(); y = 60; }
    doc.fillColor(GRIS).font('Helvetica-Bold').fontSize(7.5)
      .text(('PAGOS DE ' + s.nombre).toUpperCase(), x, y, { characterSpacing: 0.4 });
    y += 16;
    s.pagos.forEach(p => {
      if (y > 730) { doc.addPage(); y = 60; }
      doc.fillColor(TINTA).font('Helvetica').fontSize(9)
        .text(fechaLargo(p.fecha), cSoc, y, { width: 110 });
      doc.fillColor(GRIS).text(p.nota || '', x + 125, y, { width: 240 });
      doc.fillColor(TINTA).font('Helvetica-Bold')
        .text('$ ' + moneyPlain(p.monto), x + ancho - 110, y, { width: 110, align: 'right' });
      y += 18;
      linea(doc, x, y - 5, der);
    });
    y += 14;
  });

  if (!datos.socios.some(s => s.pagos.length)) {
    doc.fillColor(GRIS).font('Helvetica').fontSize(9.5)
      .text('Todavía no se han registrado pagos.', x, y, { width: ancho });
  }

  doc.fillColor(GRIS).font('Helvetica').fontSize(7.5)
    .text('Documento generado el ' + fechaLargo(new Date().toISOString().slice(0, 10)) + ' · ' + (cfg.nombre_tienda || ''),
      x, doc.page.height - 62, { width: ancho, align: 'center' });

  return aBuffer(doc);
}

module.exports = { recibo, reporte, pagosSocios };
