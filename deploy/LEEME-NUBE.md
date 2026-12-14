# ☁️ Tu tienda en la nube (gratis, sin tarjeta, siempre encendida)

Esta guía lleva tu programa de ropa a internet para que lo uses **desde tu celular
en cualquier lugar**, con la computadora apagada, en una dirección HTTPS segura
tipo `https://tienda-ropa.onrender.com`.

| Componente | Qué hace | Costo | Tarjeta |
|---|---|---|---|
| **GitHub** | Guarda el código del programa (como una copia en internet) | $0 | No |
| **Render** | Ejecuta el programa 24/7 con dirección HTTPS | $0 | No |
| **Neon** | Base de datos en la nube (tus ventas, fotos y configuración) | $0 | No |
| **GitHub Actions** | Trabajo automático que mantiene la tienda despierta | $0 | No |

**Costo total: $0 para siempre** dentro de los límites del plan gratuito
(que son muy amplios para una tienda: 0.5 GB de datos, 5 GB de visita al mes).

> ⚠️ **Regla de oro:** desde que la nube esté lista, **la tienda oficial es la
> de la nube**. No registres ventas en tu PC al mismo tiempo: son dos bases
> separadas. Tu PC queda como respaldo y para pruebas.

---

## Resumen del camino (7 pasos)

```
1. Crear cuenta en GitHub      (tú, 2 min, solo correo)
2. Subir el programa a GitHub  (yo, con tu ayuda para entrar)
3. Crear cuenta en Neon        (tú, 3 min, solo correo) → copias una clave
4. Crear cuenta en Render      (tú, 3 min, solo correo) → pegas la clave
5. Migrar tus datos            (yo, con tu PC)
6. Probar desde el celular     (los dos)
7. Encender el mantenimiento   (yo)
```

---

## Paso 1 — Cuenta en GitHub (tú)

1. Entra a **https://github.com** → *Sign up*.
2. Correo, contraseña, usuario (por ejemplo `tu-tienda-2026`).
3. Verifica el correo. **No pide tarjeta.**

## Paso 2 — Subir el programa (yo, con tu ayuda)

1. Abro la consola en tu PC y preparo el repositorio.
2. Cuando haga `git push`, se abrirá una ventana del navegador para que
   **entres con tu usuario de GitHub** (solo tú conoces tu contraseña).
3. Verifico que el código llegó completo.

> El programa excluye `data/` (tus ventas, PIN y fotos) y `backups/` con el
> archivo `.gitignore`: **tus datos nunca se suben a GitHub.**

## Paso 3 — Cuenta en Neon, la base de datos (tú)

1. Entra a **https://neon.tech** → *Sign up* (correo o GitHub, **sin tarjeta**).
2. Elige la región **AWS us-east-1 (N. Virginia)** o la que te recomiende
   (lo importante es que esté en Estados Unidos, cerca de Render).
3. Crea un proyecto con nombre `tienda`.
4. En la pantalla del proyecto copia la **Database URL** (empieza con
   `postgres://...` y termina en `?sslmode=require`). Guárdala en el bloc de
   notas: es la clave para que el programa encuentre tus datos.

## Paso 4 — Cuenta en Render, el servidor (tú)

1. Entra a **https://render.com** → *Get Started for Free* (correo o GitHub,
   **sin tarjeta**).
2. **New + Blueprint** → conecta tu repositorio de GitHub
   (aprueba la ventana que pide permiso).
3. Render lee el archivo `render.yaml` y crea el servicio con todo listo.
   Pulsa **Apply**.
4. Cuando termine, entra a **Environment** (o *Env Vars*) y pega:
   - `DATABASE_URL` = la clave que copiaste de **Neon** (paso 3).
   - `URL_PUBLICA` = la dirección que Render te dio
     (por ejemplo `https://tienda-ropa.onrender.com`).
5. Guarda. Render reinicia el servicio en unos segundos.

**Si Render no ofrece "Blueprint"**, usa *New + Web Service* → conecta el
repositorio y llena a mano:
- Runtime: **Node**
- Build Command: `npm install --omit=dev`
- Start Command: `npm start`
- Plan: **Free**
Y agrega las variables de arriba más `COOKIE_SEGURA=1`,
`TRUST_PROXY=1` y `NODE_VERSION=24`.

## Paso 5 — Migrar tus datos al sitio nuevo (yo)

En tu PC, con la nube ya funcionando:

```powershell
node deploy/nube.js exportar
$env:DATABASE_URL="postgres://...tu-clave-de-neon..."
node deploy/nube.js importar respaldo-local.json
```

Esto copia **exactamente** lo que tienes hoy: configuración de la tienda,
modelos con sus fotos, ventas, gastos, capital y el PIN. Nada se pierde.

## Paso 6 — Probar desde el celular (los dos)

1. Abre la dirección HTTPS en el celular.
2. Entra con tu PIN.
3. Crea una venta de prueba, descarga el PDF, bórrala.
4. En el navegador del celular: **Compartir → Agregar a pantalla de inicio**
   (iPhone: *Compartir* → *Agregar a pantalla de inicio*; Android: menú ⋮ →
   *Instalar aplicación*). Queda con ícono propio y se abre a pantalla
   completa, como una app.

## Paso 7 — Mantenerla despierta (yo)

Render duerme los servicios gratuitos a los 15 minutos sin visitas.
El trabajo `.github/workflows/levantar.yml` abre la tienda cada 10 minutos
desde GitHub (gratis). Solo falta indicarle la dirección:

1. En GitHub → tu repositorio → **Settings → Secrets and variables → Actions**
   → pestaña **Variables** → **New repository variable**:
   - Nombre: `URL_TIENDA`
   - Valor: `https://tu-servicio.onrender.com` (sin `/login` al final)
2. Pestaña **Actions** → activar los trabajos si GitHub los pregunta.

---

## Copias de seguridad

- **En la nube:** entra a *Configuración* → **Descargar respaldo**. Te da un
  archivo `respaldo-nube-AAAA-MM-DD.json` con todo (fotos incluidas).
  Descárgalo a tu celular o PC cada cierto tiempo.
- **Para restaurarlo** (si algún día pasa algo):
  ```powershell
  $env:DATABASE_URL="postgres://..."
  node deploy/nube.js importar respaldo-nube-2026-12-14.json
  ```
- Neon conserva tus datos mientras la cuenta exista; el JSON es tu red de
  seguridad extra.

## Actualizar el programa

Cuando yo haga mejoras: se suben a GitHub (`git push`) y **Render las
despliega solo** en 1–2 minutos. Tus datos no se tocan.

## Límites y costos reales

| Concepto | Límite gratis | Tu uso real |
|---|---|---|
| Neon: almacenamiento | 0.5 GB | ~10–50 MB con años de ventas |
| Render: visitas de salida | 5 GB/mes | decenas de MB con pocas personas |
| Render: horas encendido | 750 h/mes | 744 h (24/7) ✓ alcanza |
| GitHub Actions | 2000 min/mes | ~700 min (1 ping cada 10 min) ✓ |

Si algún día la tienda crece mucho, el siguiente paso natural es un VPS de
~US$12/año (ver al final).

## Si algo sale mal

| Síntoma | Qué revisar |
|---|---|
| Render dice "Build failed" | En *Logs* busca el error y pásamelo |
| "Application failed to respond" | Revisa que `DATABASE_URL` esté bien pegado |
| Página de error 500 | En *Logs* está el motivo; en Configuración puedes descargar el respaldo |
| Se duerme (tarda en abrir) | Falta el trabajo de GitHub o la variable `URL_TIENDA` |
| Neon "compute is paused" | Normal: se despierta solo al primer consulta (~1 s) |

## Seguridad incluida

- PIN con bloqueo tras intentos fallidos (duplica el tiempo).
- Cookie de sesión `HttpOnly` + `Secure` (solo HTTPS).
- Contraseñas/PIN guardados con scrypt + sal.
- Solo el PIN da acceso: sin él, ni siquiera se ve el catálogo.

---

## Opción B — Tu propia máquina virtual (si algún día cambias de idea)

El flujo con Oracle/VPS sigue documentado en los archivos `deploy/`
(`instalar.sh`, `subir.ps1`, etc.). Básicamente: creas una VM, ejecutas
`instalar.sh` dentro y luego desde tu PC:

```powershell
powershell -ExecutionPolicy Bypass -File deploy\subir.ps1 -Ip <IP> -Llave <ruta-de-la-llave>
```

Con Render **no necesitas nada de eso**: no hay máquina que mantener.
