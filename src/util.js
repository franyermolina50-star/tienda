// Utilidades generales: dinero, fechas y rangos

function n(v) {
  const x = Number(v);
  return Number.isFinite(x) ? x : 0;
}

// COP sin decimales: $ 1.500.000
const cop = new Intl.NumberFormat('es-CO', { maximumFractionDigits: 0 });
function money(v) { return '$ ' + cop.format(n(v)); }
function moneyPlain(v) { return cop.format(n(v)); }
function pct(v) {
  const x = n(v);
  return (Math.round(x * 10) / 10).toString().replace('.', ',') + '%';
}
function pad(t, l) {
  t = String(t ?? '');
  while (t.length < l) t = '0' + t;
  return t;
}

function hoy() {
  const d = new Date();
  return d.getFullYear() + '-' + pad(d.getMonth() + 1, 2) + '-' + pad(d.getDate(), 2);
}
function ahora() {
  const d = new Date();
  return hoy() + ' ' + pad(d.getHours(), 2) + ':' + pad(d.getMinutes(), 2) + ':' + pad(d.getSeconds(), 2);
}
function hoyLargo() {
  const d = new Date();
  const meses = ['enero','febrero','marzo','abril','mayo','junio','julio','agosto','septiembre','octubre','noviembre','diciembre'];
  return pad(d.getDate(), 2) + ' de ' + meses[d.getMonth()] + ' de ' + d.getFullYear();
}
function fechaLargo(f) {
  if (!f) return '';
  const partes = String(f).slice(0, 10).split('-');
  if (partes.length !== 3) return String(f);
  const meses = ['ene','feb','mar','abr','may','jun','jul','ago','sep','oct','nov','dic'];
  const m = parseInt(partes[1], 10) - 1;
  return partes[2] + ' ' + (meses[m] || partes[1]) + ' ' + partes[0];
}
function horaDe(f) {
  if (!f) return '';
  const p = String(f).split(' ');
  return p[1] ? p[1].slice(0, 5) : '';
}
function sumarDias(f, dias) {
  const [y, m, d] = String(f).split('-').map(Number);
  const dt = new Date(y, m - 1, d);
  dt.setDate(dt.getDate() + dias);
  return dt.getFullYear() + '-' + pad(dt.getMonth() + 1, 2) + '-' + pad(dt.getDate(), 2);
}
function mesDe(f) {
  return String(f).slice(0, 7);
}

// Rango de fechas usado por dashboards y reportes
function rangoFechas(rango, desde, hasta) {
  const h = hoy();
  switch (rango) {
    case 'hoy':
      return { desde: h, hasta: h, etiqueta: 'Hoy', clave: 'hoy' };
    case 'ayer': {
      const a = sumarDias(h, -1);
      return { desde: a, hasta: a, etiqueta: 'Ayer', clave: 'ayer' };
    }
    case 'semana': {
      const d = sumarDias(h, -6);
      return { desde: d, hasta: h, etiqueta: 'Últimos 7 días', clave: 'semana' };
    }
    case 'mes': {
      const d = h.slice(0, 8) + '01';
      return { desde: d, hasta: h, etiqueta: 'Este mes', clave: 'mes' };
    }
    case 'trimestre': {
      const mes = parseInt(h.slice(5, 7), 10);
      const inicio = mes <= 3 ? 1 : mes <= 6 ? 4 : mes <= 9 ? 7 : 10;
      const d = h.slice(0, 4) + '-' + pad(inicio, 2) + '-01';
      return { desde: d, hasta: h, etiqueta: 'Últimos 3 meses', clave: 'trimestre' };
    }
    case 'todo':
      return { desde: '1970-01-01', hasta: h, etiqueta: 'Todo el histórico', clave: 'todo' };
    case 'custom':
      return {
        desde: desde || h,
        hasta: hasta || h,
        etiqueta: (fechaLargo(desde) || '...') + ' — ' + (fechaLargo(hasta) || '...'),
        clave: 'custom'
      };
    default:
      return { desde: h.slice(0, 8) + '01', hasta: h, etiqueta: 'Este mes', clave: 'mes' };
  }
}

function leerParam(req, clave, defecto = '') {
  const v = (req.body && req.body[clave] !== undefined && req.body[clave] !== null)
    ? String(req.body[clave]).trim()
    : (req.query[clave] !== undefined && req.query[clave] !== null ? String(req.query[clave]).trim() : '');
  return v === '' ? defecto : v;
}

module.exports = {
  n, money, moneyPlain, pct, pad, hoy, ahora, hoyLargo, fechaLargo, horaDe, sumarDias, mesDe,
  rangoFechas, leerParam
};
