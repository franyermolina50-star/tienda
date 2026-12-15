// PIN cifrado + sesiones por dispositivo
const crypto = require('crypto');
const db = require('./db');
const { all, get, run, cfgGet, cfgSet, hoy } = db;

const DIAS_SESION = 60;

function hashPin(pin) {
  const salt = crypto.randomBytes(16).toString('hex');
  const h = crypto.scryptSync(String(pin), salt, 64).toString('hex');
  return salt + ':' + h;
}
function verifyPin(pin, guardado) {
  if (!guardado || !guardado.includes(':')) return false;
  const [salt, h] = guardado.split(':');
  try {
    const t = crypto.scryptSync(String(pin), salt, 64).toString('hex');
    if (t.length !== h.length) return false;
    return crypto.timingSafeEqual(Buffer.from(h, 'hex'), Buffer.from(t, 'hex'));
  } catch (_) {
    return false;
  }
}
async function pinConfigurado() {
  return !!(await get("SELECT valor FROM config WHERE clave = 'pin'"));
}
async function crearPin(pin) {
  await cfgSet('pin', hashPin(pin));
}
async function cambiarPin(nuevo, anterior) {
  const guardado = await cfgGet('pin');
  if (!verifyPin(anterior, guardado)) throw new Error('El PIN actual no es correcto');
  await crearPin(nuevo);
}

async function crearSesion() {
  const token = crypto.randomBytes(32).toString('hex');
  const d = new Date();
  d.setDate(d.getDate() + DIAS_SESION);
  const expira = d.toISOString().slice(0, 10);
  await run('INSERT INTO sesiones (token, creada, expira) VALUES (?, ?, ?)', token, hoy(), expira);
  return token;
}
async function sesionValida(token) {
  if (!token) return false;
  const s = await get('SELECT * FROM sesiones WHERE token = ?', token);
  if (!s) return false;
  if (s.expira < hoy()) {
    await run('DELETE FROM sesiones WHERE token = ?', token);
    return false;
  }
  return true;
}
async function destruirSesion(token) {
  if (token) await run('DELETE FROM sesiones WHERE token = ?', token);
}

function leerCookies(req) {
  const out = {};
  const raw = req.headers.cookie || '';
  raw.split(';').forEach(p => {
    const i = p.indexOf('=');
    if (i > -1) out[p.slice(0, i).trim()] = decodeURIComponent(p.slice(i + 1).trim());
  });
  return out;
}

async function requiereSesion(req, res, next) {
  try {
    const cookies = leerCookies(req);
    const token = cookies.sid;
    if (await sesionValida(token)) {
      req.sid = token;
      return next();
    }
    if (req.path.startsWith('/api/')) return res.status(401).json({ error: 'Sesión expirada' });
    res.redirect('/login');
  } catch (e) {
    next(e);
  }
}

async function requierePin(req, res, next) {
  // Las pantallas de acceso siempre deben estar disponibles
  if (req.path === '/login' || req.path === '/setup') return next();
  try {
    if (!(await pinConfigurado())) return res.redirect('/setup');
    next();
  } catch (e) {
    next(e);
  }
}

// Exige la clave (el mismo PIN de inicio) en el cuerpo de la petición.
// Se usa en TODAS las eliminaciones: si la clave falta o no coincide, responde 401.
async function exigePin(req, res, next) {
  try {
    const pin = req.body && req.body.pin;
    if (!pin || !verifyPin(String(pin), await cfgGet('pin'))) {
      return res.status(401).json({ error: 'La clave es incorrecta' });
    }
    next();
  } catch (e) {
    next(e);
  }
}

/* ---------------- Bloqueo progresivo de intentos (antifuerza bruta) ---------------- */
// 8 intentos fallidos en 15 minutos bloquean esa IP 5 minutos,
// y cada fallo posterior duplica el bloqueo hasta 60 minutos.
const INTENTOS_MAX = 8;
const VENTANA_MS = 15 * 60 * 1000;
const fallos = new Map(); // ip -> { n, ultima, bloqueadoHasta }

function fallosDe(ip) {
  const ahora = Date.now();
  const e = fallos.get(ip);
  if (!e) return null;
  const vencidaVentana = ahora - e.ultima > VENTANA_MS;
  if (vencidaVentana && e.bloqueadoHasta <= ahora) { fallos.delete(ip); return null; }
  return e;
}
function marcaFalloPin(req) {
  const ip = req.ip || 'desconocida';
  const ahora = Date.now();
  // Limpieza ligera: si hay demasiadas IPs, descartar las vencidas
  if (fallos.size > 1000) {
    for (const [k, v] of fallos) {
      if (ahora - v.ultima > VENTANA_MS && v.bloqueadoHasta <= ahora) fallos.delete(k);
    }
  }
  let e = fallosDe(ip) || { n: 0, ultima: ahora, bloqueadoHasta: 0 };
  e.n += 1;
  e.ultima = ahora;
  if (e.n >= INTENTOS_MAX) {
    const minutos = Math.min(60, 5 * Math.pow(2, e.n - INTENTOS_MAX)); // 5, 10, 20, 40, 60
    e.bloqueadoHasta = ahora + minutos * 60000;
  }
  fallos.set(ip, e);
}
function limpiaFallosPin(req) {
  fallos.delete(req.ip || 'desconocida');
}
function bloqueadoPin(req) {
  const e = fallosDe(req.ip || 'desconocida');
  if (!e || e.bloqueadoHasta <= Date.now()) return null;
  return Math.max(1, Math.ceil((e.bloqueadoHasta - Date.now()) / 60000));
}

/* ---------------- Cookies ---------------- */
function cookieSegura() {
  return process.env.COOKIE_SEGURA === '1';
}
function cookieSid(req, token) {
  const s = cookieSegura() || req.secure ? '; Secure' : '';
  return `sid=${token}; HttpOnly; SameSite=Lax; Path=/; Max-Age=${60 * 24 * 3600}${s}`;
}
function cookieBorrar(req) {
  const s = cookieSegura() || req.secure ? '; Secure' : '';
  return `sid=; HttpOnly; SameSite=Lax; Path=/; Max-Age=0${s}`;
}

async function limpiarSesionesViejas() {
  try {
    await run('DELETE FROM sesiones WHERE expira < ?', hoy());
  } catch (_) { /* no bloquear */ }
}
// Se ejecuta cuando la base de datos termina de iniciar
db.listo.then(limpiarSesionesViejas);
setInterval(limpiarSesionesViejas, 24 * 3600 * 1000).unref();

module.exports = {
  hashPin, verifyPin, pinConfigurado, crearPin, cambiarPin,
  crearSesion, sesionValida, destruirSesion, leerCookies, requiereSesion, requierePin, exigePin,
  marcaFalloPin, limpiaFallosPin, bloqueadoPin, cookieSid, cookieBorrar
};
