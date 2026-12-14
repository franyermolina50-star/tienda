// Migración de tus datos a la nube (y restauración de respaldos)
//
//   1) Exporta los datos de tu PC a JSON:
//        node deploy/nube.js exportar
//      → crea respaldo-local.json en la carpeta del programa
//
//   2) Sube ese JSON a la nube (necesitas la DATABASE_URL de Neon):
//        $env:DATABASE_URL="postgres://..." ; node deploy/nube.js importar respaldo-local.json
//      También sirve para restaurar un respaldo descargado desde la nube:
//        $env:DATABASE_URL="postgres://..." ; node deploy/nube.js importar respaldo-nube-2026-12-14.json
//
// El importar empieza de cero en la nube y copia tal cual los datos
// (configuración, modelos, ventas, gastos, capital y fotos).
const path = require('path');
const fs = require('fs');

const BASE = path.join(__dirname, '..');
const TABLAS = ['config', 'modelos', 'ventas', 'venta_items', 'compras', 'compra_items',
  'gastos', 'capital', 'sesiones', 'fotos'];
// Tablas cuya clave natural no es el id
const POR_CLAVE = { config: 'clave', fotos: 'clave', sesiones: 'token' };

/* ---------------- Exportar: SQLite local → JSON ---------------- */
async function exportar() {
  const { DatabaseSync } = require('node:sqlite');
  const ruta = path.join(BASE, 'data', 'tienda.db');
  if (!fs.existsSync(ruta)) { console.error('No existe data/tienda.db (¿estás en la carpeta correcta?)'); process.exit(1); }
  const db = new DatabaseSync(ruta);
  const datos = { generado: new Date().toISOString(), origen: 'tienda-local', tablas: {} };
  for (const t of TABLAS) {
    try {
      datos.tablas[t] = db.prepare('SELECT * FROM ' + t).all();
    } catch (_) {
      datos.tablas[t] = [];
    }
  }
  db.close();
  const salida = path.join(BASE, 'respaldo-local.json');
  fs.writeFileSync(salida, JSON.stringify(datos));
  const n = TABLAS.reduce((a, t) => a + (datos.tablas[t] ? datos.tablas[t].length : 0), 0);
  console.log('Listo: ' + path.basename(salida) + ' (' + n + ' registros)');
  console.log('Siguiente paso: subirlo con  node deploy/nube.js importar respaldo-local.json');
}

/* ---------------- Importar: JSON → PostgreSQL (nube) ---------------- */
async function importar(archivo) {
  const url = process.env.DATABASE_URL;
  if (!url) {
    console.error('Falta DATABASE_URL. Ejemplo:');
    console.error('  $env:DATABASE_URL="postgres://..." ; node deploy/nube.js importar respaldo-local.json');
    process.exit(1);
  }
  const ruta = path.resolve(archivo);
  if (!fs.existsSync(ruta)) { console.error('No existe el archivo: ' + ruta); process.exit(1); }
  const datos = JSON.parse(fs.readFileSync(ruta, 'utf8'));
  if (!datos.tablas) { console.error('El archivo no parece un respaldo válido.'); process.exit(1); }

  // Reutiliza la capa de datos de la aplicación (crea el esquema y traduce el SQL)
  const db = require('../src/db');
  await db.listo;

  try {
    // Empezar de cero para que el resultado sea exactamente el respaldo
    for (const t of [...TABLAS].reverse()) {
      await db.run('TRUNCATE TABLE ' + t + ' RESTART IDENTITY');
    }

    let total = 0;
    for (const t of TABLAS) {
      const filas = datos.tablas[t] || [];
      for (const fila of filas) {
        const cols = Object.keys(fila);
        if (!cols.length) continue;
        const valores = cols.map(c => {
          const v = fila[c];
          // Las fotos vienen como Buffer serializado o como Uint8Array en JSON
          if (t === 'fotos' && c === 'datos') {
            if (v && v.type === 'Buffer') return Buffer.from(v.data);
            if (typeof v === 'string') return Buffer.from(v, 'base64');
            if (Array.isArray(v)) return Buffer.from(v);
            if (v && typeof v === 'object') return Buffer.from(Object.keys(v).map(k => v[k]));
            return Buffer.from([]);
          }
          return v === undefined ? null : v;
        });
        const conflicto = POR_CLAVE[t] || 'id';
        const setter = cols.filter(c => c !== conflicto).map(c => c + ' = excluded.' + c).join(', ');
        await db.run(
          'INSERT INTO ' + t + ' (' + cols.join(', ') + ') VALUES (' + cols.map(() => '?').join(', ') + ') ' +
          'ON CONFLICT (' + conflicto + ') DO UPDATE SET ' + (setter || conflicto + ' = excluded.' + conflicto),
          ...valores
        );
        total++;
      }
      if (filas.length) console.log('  ' + t + ': ' + filas.length);
    }

    // Ajustar las secuencias para que los próximos id sigan después del mayor
    for (const t of TABLAS) {
      const r = await db.get('SELECT COALESCE(MAX(id), 0) AS m FROM ' + t);
      const max = Number(r && r.m) || 0;
      await db.run('SELECT setval(pg_get_serial_sequence(?, ?), ?, ?)', t, 'id', Math.max(1, max), max > 0);
    }

    console.log('');
    // Fotos que solo existen como archivos en tu PC (si el respaldo no las trae)
    await db.importarFotosExistentes();

    console.log('Importados ' + total + ' registros a la nube. Tu tienda quedó lista.');
    process.exit(0);
  } catch (e) {
    console.error('Error al importar:', e.message);
    process.exit(1);
  }
}

const modo = process.argv[2];
const archivo = process.argv[3];
if (modo === 'exportar') exportar().catch(e => { console.error(e); process.exit(1); });
else if (modo === 'importar') importar(archivo || 'respaldo-local.json');
else {
  console.log('Uso:');
  console.log('  node deploy/nube.js exportar');
  console.log('  $env:DATABASE_URL="postgres://..." ; node deploy/nube.js importar respaldo-local.json');
}
