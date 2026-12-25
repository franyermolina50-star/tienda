// Servidor principal del programa de ropa
const path = require('path');
const os = require('os');
const express = require('express');
require('express-async-errors'); // Express 4: errores de funciones async → middleware de error
const { cfgTodo, listo } = require('./src/db');
const { leerFoto } = require('./src/fotos');
const { requierePin, requiereSesion } = require('./src/auth');
const { renderSinLayout } = require('./src/render');

const app = express();
const PUERTO = process.env.PORT || 3000;

// En la nube corre detrás del proxy que termina en HTTPS: confiar en él
// permite que las cookies seguras y la IP del cliente se lean bien.
if (process.env.TRUST_PROXY === '1') {
  app.set('trust proxy', 1);
  app.set('env', 'production');
}

// Un error puntual nunca debe apagar el programa
process.on('unhandledRejection', e => console.error('[error capturado]', e));
process.on('uncaughtException', e => console.error('[error capturado]', e));

app.set('view engine', 'ejs');
app.set('views', path.join(__dirname, 'views'));
app.disable('x-powered-by');
app.use(express.json({ limit: '12mb' }));      // fotos en base64
app.use(express.urlencoded({ extended: true, limit: '12mb' }));
app.use(express.static(path.join(__dirname, 'public'), { maxAge: '1h', index: 'index.html' }));

// Fotos (modelos, comprobantes y logo): se sirven desde la base de datos
// para que funcionen igual en tu PC y en la nube.
app.get('/fotos/:archivo', async (req, res) => {
  const f = await leerFoto(req.params.archivo);
  if (!f) return res.status(404).send('Foto no encontrada');
  res.setHeader('Content-Type', f.mime || 'image/jpeg');
  res.setHeader('Cache-Control', 'public, max-age=604800');
  res.send(f.datos);
});

// Ícono del navegador
app.get('/favicon.ico', (req, res) => {
  res.sendFile(path.join(__dirname, 'public', 'icono-192.png'));
});

app.use(requierePin);

// Acceso sin sesión
app.use('/', require('./src/rutas/auth'));

// Todo lo demás requiere PIN
app.use(requiereSesion);
app.use('/', require('./src/rutas/inicio'));
app.use('/', require('./src/rutas/catalogo'));
app.use('/', require('./src/rutas/ventas'));
app.use('/', require('./src/rutas/finanzas'));
app.use('/', require('./src/rutas/socios'));
app.use('/', require('./src/rutas/config'));

// 404
app.use(async (req, res) => {
  const html = await renderSinLayout(req, res, 'error404', { cfg: await cfgTodo() });
  if (html == null) return;
  res.status(404).send(html);
});

// Errores
app.use((err, req, res, next) => {
  console.error(err);
  if (res.headersSent) return next(err);
  if (req.path.startsWith('/api/') || req.method === 'POST') {
    return res.status(500).json({ error: 'Error interno: ' + err.message });
  }
  res.status(500).send('Ocurrió un error: ' + err.message);
});

// IPs de la red local (para mostrar cómo entrar desde el celular)
function ipsRed() {
  const out = [];
  const ifaces = os.networkInterfaces();
  Object.keys(ifaces).forEach(nombre => {
    (ifaces[nombre] || []).forEach(i => {
      if ((i.family === 'IPv4' || i.family === 4) && !i.internal) out.push({ nombre, ip: i.address });
    });
  });
  return out;
}

// Se sirve cuando la base de datos terminó de iniciar (SQLite o PostgreSQL)
listo.then(() => app.listen(PUERTO, '0.0.0.0', async () => {
  const cfg = await cfgTodo();
  const publica = process.env.URL_PUBLICA;
  console.log('');
  console.log('  ' + cfg.nombre_tienda);
  console.log('  -------------------------------------------');
  if (publica) {
    console.log('  EN LA NUBE:      ' + publica);
  } else {
    console.log('  En este PC:      http://localhost:' + PUERTO);
    const redes = ipsRed();
    if (redes.length) {
      console.log('  Desde tu celular (misma WiFi):');
      redes.forEach(r => console.log('                   http://' + r.ip + ':' + PUERTO));
    }
    const ts = redes.find(r => r.ip.startsWith('100.'));
    if (ts) {
      console.log('  Desde cualquier lugar (con Tailscale):');
      console.log('                   http://' + ts.ip + ':' + PUERTO);
    }
  }
  console.log('  -------------------------------------------');
  console.log(process.env.TRUST_PROXY === '1'
    ? '  Corre solo: el sistema lo mantiene encendido.'
    : '  Cierra esta ventana para apagar el programa.');
  console.log('');
}));
