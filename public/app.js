/* Utilidades compartidas: avisos, peticiones, fotos y compartir */
(function () {
  const nf = new Intl.NumberFormat('es-CO', { maximumFractionDigits: 0 });

  window.fmt = function (v) { return '$ ' + nf.format(Number(v) || 0); };
  window.fmtNum = function (v) { return nf.format(Number(v) || 0); };

  /* ---------- Avisos ---------- */
  let tTimer = null;
  window.toast = function (msg, esError) {
    const el = document.getElementById('toast');
    if (!el) { alert(msg); return; }
    el.textContent = msg;
    el.className = esError ? 'show err' : 'show';
    clearTimeout(tTimer);
    tTimer = setTimeout(() => { el.className = ''; }, esError ? 4200 : 2600);
  };

  /* ---------- Peticiones JSON ---------- */
  window.api = async function (url, data) {
    const opciones = { method: data ? 'POST' : 'GET', headers: {} };
    if (data) {
      opciones.headers['Content-Type'] = 'application/json';
      opciones.body = JSON.stringify(data);
    }
    let r;
    try { r = await fetch(url, opciones); }
    catch (e) { throw new Error('No hay conexión con el servidor'); }
    const txt = await r.text().catch(() => '');
    let j = null;
    try { j = JSON.parse(txt); } catch (_) { /* sin cuerpo JSON */ }
    if (!r.ok) {
      if (j && j.error) throw new Error(j.error);
      // Si el servidor respondió HTML con el motivo, lo mostramos tal cual
      const m = txt.match(/<p class="err">([\s\S]*?)<\/p>/) || txt.match(/"error"\s*:\s*"([^"]+)"/);
      throw new Error(m ? m[1].replace(/<[^>]+>/g, '').trim() : 'Ocurrió un error (HTTP ' + r.status + ')');
    }
    return j || {};
  };

  /* ---------- Confirmar / avisar en ventana ---------- */
  window.confirmar = function (titulo, mensaje, textoOk) {
    return new Promise(resolve => {
      const bg = document.getElementById('modal-bg');
      const md = document.getElementById('modal');
      md.innerHTML =
        '<h3>' + titulo + '</h3>' +
        '<div class="sub">' + mensaje + '</div>' +
        '<div class="flex" style="gap:9px">' +
        '<button class="btn ghost" style="flex:1" id="m-no">Cancelar</button>' +
        '<button class="btn" style="flex:1" id="m-si">' + (textoOk || 'Aceptar') + '</button>' +
        '</div>';
      bg.classList.add('on');
      const cerrar = v => { bg.classList.remove('on'); resolve(v); };
      md.querySelector('#m-no').onclick = () => cerrar(false);
      md.querySelector('#m-si').onclick = () => cerrar(true);
      bg.onclick = e => { if (e.target === bg) cerrar(false); };
    });
  };

  /* ---------- Fotos: comprimir antes de subir ---------- */
  window.leerFoto = function (input, maxLado, calidad) {
    maxLado = maxLado || 900;
    calidad = calidad || 0.78;
    return new Promise((resolve, reject) => {
      const archivo = input.files && input.files[0];
      if (!archivo) return resolve('');
      // No exigimos el tipo: algunos celulares no lo informan (o traen HEIC)
      const lector = new FileReader();
      lector.onerror = () => reject(new Error('No se pudo leer el archivo de imagen'));
      lector.onload = () => {
        const original = lector.result;
        const sinDecodificar = () => {
          // Respaldo: si el navegador no puede decodificar (p. ej. HEIC),
          // enviamos el archivo tal cual y el servidor guarda el formato real.
          if (/^data:image\//i.test(original) && original.length > 100) return resolve(original);
          reject(new Error('No se pudo leer la imagen. Prueba con otra foto (JPG o PNG) o tómala con la cámara.'));
        };
        const img = new Image();
        img.onerror = sinDecodificar;
        img.onload = () => {
          try {
            let w = img.width, h = img.height;
            if (w > maxLado || h > maxLado) {
              const esc = Math.min(maxLado / w, maxLado / h);
              w = Math.round(w * esc); h = Math.round(h * esc);
            }
            const c = document.createElement('canvas');
            c.width = w; c.height = h;
            const ctx = c.getContext('2d');
            ctx.drawImage(img, 0, 0, w, h);
            resolve(c.toDataURL('image/jpeg', calidad));
          } catch (_) { sinDecodificar(); }
        };
        img.src = original;
      };
      lector.readAsDataURL(archivo);
    });
  };

  /* ---------- Compartir ---------- */
  window.compartirTexto = async function (url) {
    try {
      const r = await fetch(url);
      const j = await r.json();
      if (navigator.share) {
        await navigator.share({ title: 'Recibo', text: j.texto });
        return true;
      }
      await navigator.clipboard.writeText(j.texto);
      toast('Resumen copiado. Pégalo en WhatsApp.');
      return true;
    } catch (e) {
      if (e && e.name === 'AbortError') return false;
      toast('No se pudo compartir: ' + e.message, true);
      return false;
    }
  };

  window.compartirPDF = async function (url, nombre) {
    try {
      const r = await fetch(url);
      if (!r.ok) throw new Error('No se pudo generar el PDF');
      const blob = await r.blob();
      const archivo = new File([blob], (nombre || 'recibo') + '.pdf', { type: 'application/pdf' });
      if (navigator.canShare && navigator.canShare({ files: [archivo] })) {
        await navigator.share({ files: [archivo], title: 'Recibo de venta' });
        return true;
      }
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = archivo.name;
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 4000);
      toast('PDF descargado');
      return true;
    } catch (e) {
      if (e && e.name === 'AbortError') return false;
      toast('No se pudo compartir: ' + e.message, true);
      return false;
    }
  };

  /* ---------- Números de texto a entero ---------- */
  window.aEntero = function (t) {
    const limpio = String(t == null ? '' : t).replace(/[^\d-]/g, '');
    const v = parseInt(limpio, 10);
    return Number.isFinite(v) ? v : 0;
  };

  window.esc = function (s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  };
})();
