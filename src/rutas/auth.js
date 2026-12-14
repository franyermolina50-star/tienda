// Acceso: creación de PIN, ingreso y salida
const express = require('express');
const { pinConfigurado, crearPin, cambiarPin, crearSesion, destruirSesion,
  verifyPin, leerCookies, marcaFalloPin, limpiaFallosPin, bloqueadoPin,
  cookieSid, cookieBorrar } = require('../auth');
const { cfgGet, cfgSet } = require('../db');
const { renderSinLayout } = require('../render');

const router = express.Router();

router.get('/setup', async (req, res) => {
  if (await pinConfigurado()) return res.redirect('/login');
  const html = await renderSinLayout(req, res, 'setup', { error: null });
  if (html != null) res.send(html);
});

router.post('/setup', async (req, res) => {
  // Si ya hay PIN configurado, la creación queda cerrada
  if (await pinConfigurado()) return res.redirect('/login');
  const pin = String(req.body.pin || '').trim();
  const confirm = String(req.body.pin2 || '').trim();
  if (!/^\d{4,6}$/.test(pin)) {
    const html = await renderSinLayout(req, res, 'setup', { error: 'El PIN debe tener entre 4 y 6 dígitos numéricos.' });
    if (html == null) return;
    return res.status(400).send(html);
  }
  if (pin !== confirm) {
    const html = await renderSinLayout(req, res, 'setup', { error: 'Los PIN no coinciden. Escríbelos igual.' });
    if (html == null) return;
    return res.status(400).send(html);
  }
  await crearPin(pin);
  const token = await crearSesion();
  res.setHeader('Set-Cookie', cookieSid(req, token));
  res.redirect('/');
});

router.get('/login', async (req, res) => {
  if (!(await pinConfigurado())) return res.redirect('/setup');
  const html = await renderSinLayout(req, res, 'login', { error: null });
  if (html != null) res.send(html);
});

router.post('/login', async (req, res) => {
  // Antifuerza bruta: bloquea la IP después de varios intentos fallidos
  const min = bloqueadoPin(req);
  if (min) {
    const html = await renderSinLayout(req, res, 'login', {
      error: 'Demasiados intentos fallidos. Vuelve a intentarlo en ' + min + (min === 1 ? ' minuto.' : ' minutos.')
    });
    if (html != null) return res.status(429).send(html);
    return;
  }
  const pin = String(req.body.pin || '').trim();
  const guardado = await cfgGet('pin');
  if (!verifyPin(pin, guardado)) {
    marcaFalloPin(req);
    const html = await renderSinLayout(req, res, 'login', { error: 'PIN incorrecto. Intenta de nuevo.' });
    if (html == null) return;
    return res.status(401).send(html);
  }
  limpiaFallosPin(req);
  const token = await crearSesion();
  res.setHeader('Set-Cookie', cookieSid(req, token));
  res.redirect('/');
});

router.post('/logout', async (req, res) => {
  const token = leerCookies(req).sid;
  await destruirSesion(token);
  res.setHeader('Set-Cookie', cookieBorrar(req));
  res.redirect('/login');
});

router.post('/config/pin', async (req, res) => {
  try {
    const min = bloqueadoPin(req);
    if (min) return res.status(429).json({ error: 'Demasiados intentos fallidos. Espera ' + min + (min === 1 ? ' minuto.' : ' minutos.') });
    const anterior = String(req.body.anterior || req.body.actual || '').trim();
    if (!verifyPin(anterior, await cfgGet('pin'))) {
      marcaFalloPin(req);
      return res.status(400).json({ error: 'El PIN actual no es correcto' });
    }
    limpiaFallosPin(req);
    await cambiarPin(String(req.body.nuevo || '').trim(), anterior);
    res.json({ ok: true });
  } catch (e) {
    res.status(400).json({ error: e.message });
  }
});

module.exports = router;
