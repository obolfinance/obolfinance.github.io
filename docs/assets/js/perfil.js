// Página de perfil: lee y muestra el mismo perfil que la app (tablas profiles y
// user_progress de Supabase). Desde la web solo se cambia la skin del chanchito;
// XP, racha y liga se ganan jugando en la app.
(function () {
  'use strict';

  var C = window.ObolCuenta;
  var pf = document.getElementById('pf');
  if (!C || !pf) return;

  // Cuántas preguntas a la IA quedan hoy (endpoint de Modal, ver ia/obol_ia.py).
  var IA_USO_URL = 'https://ignacio-tejero-07--obol-asistente-api.us-east.modal.run/uso';
  var LIMITE_IA = 20;

  // Mismas opciones y textos que la app (store/characterStore.ts y i18n es.json).
  var OPCIONES = {
    hat: [['none', '✕', 'Ninguno'], ['tophat', '🎩', 'Elegante'], ['cap', '🧢', 'Gorra'], ['crown', '👑', 'Corona'], ['graduation', '🎓', 'Graduado']],
    glasses: [['none', '✕', 'Ninguno'], ['sunglasses', '🕶️', 'Sol'], ['reading', '👓', 'Lectura'], ['monocle', '🧐', 'Monóculo']],
    extra: [['none', '✕', 'Ninguno'], ['moneybag', '💰', 'Plata'], ['phone', '📱', 'Celular'], ['coffee', '☕', 'Café'], ['briefcase', '💼', 'Maletín']],
    bg_color: [['white', '#FFFFFF', 'Blanco'], ['indigo', '#EEF2FF', 'Índigo'], ['green', '#DCFCE7', 'Verde'], ['amber', '#FEF3C7', 'Ámbar'], ['rose', '#FFE4E6', 'Rosa'], ['sky', '#E0F2FE', 'Cielo']]
  };
  // 'chart' ya no se ofrece pero puede venir guardado de antes.
  var VALIDOS = {
    hat: ['none', 'tophat', 'cap', 'crown', 'graduation'],
    glasses: ['none', 'sunglasses', 'reading', 'monocle'],
    extra: ['none', 'moneybag', 'phone', 'coffee', 'briefcase', 'chart'],
    bg_color: ['white', 'indigo', 'green', 'amber', 'rose', 'sky']
  };
  var LIGAS = ['Liga Bronce', 'Liga Plata', 'Liga Oro', 'Liga Diamante'];

  var Skins = window.ObolSkins;
  var archivoSkin = Skins.archivo;
  // Si todavía no se corrió supabase-skins-especiales.sql, la base no tiene las
  // columnas de edición limitada: no se muestran ni se guardan.
  var hayEspeciales = false;
  var conseguidas = [];   // skins_especiales como están en la base

  var $ = function (id) { return document.getElementById(id); };
  var nf = new Intl.NumberFormat('es-AR');
  var uid = null;
  var guardada = null;  // skin como está en la base
  var elegida = null;   // skin que se está armando

  function ponerEstado(e) { pf.setAttribute('data-estado', e); }

  function mostrarSkin(s) {
    var img = $('pf-skin');
    var src = './assets/skins/' + archivoSkin(s) + '.jpg';
    if (img.getAttribute('src') === src) return;
    var fig = $('pf-avatar');
    fig.classList.add('es-cambiando');
    var nueva = new Image();
    nueva.onload = nueva.onerror = function () { img.src = src; fig.classList.remove('es-cambiando'); };
    nueva.src = src;
  }

  function igual(a, b) {
    return a && b && a.hat === b.hat && a.glasses === b.glasses && a.extra === b.extra && a.bg_color === b.bg_color &&
      (a.skin_especial || null) === (b.skin_especial || null);
  }

  function pintarOpciones() {
    document.querySelectorAll('.pf-opciones').forEach(function (cont) {
      var campo = cont.getAttribute('data-campo');
      cont.textContent = '';
      OPCIONES[campo].forEach(function (op) {
        var b = document.createElement('button');
        b.type = 'button';
        b.className = 'pf-op';
        b.setAttribute('data-valor', op[0]);
        var marca = document.createElement('span');
        if (campo === 'bg_color') { marca.className = 'pf-muestra'; marca.style.background = op[1]; }
        else { marca.className = 'pf-emoji'; marca.textContent = op[1]; marca.setAttribute('aria-hidden', 'true'); }
        b.appendChild(marca);
        b.appendChild(document.createTextNode(op[2]));
        b.addEventListener('click', function () {
          elegida[campo] = op[0];
          elegida.skin_especial = null; // tocar un accesorio común saca la especial
          marcarOpciones();
          mostrarSkin(elegida);
        });
        cont.appendChild(b);
      });
    });
  }

  // Edición limitada: se ven las que se pueden conseguir hoy y las que ya son tuyas.
  function especialesVisibles() {
    if (!hayEspeciales) return [];
    return Skins.especiales.filter(function (e) { return conseguidas.indexOf(e.id) >= 0 || Skins.disponible(e.id); });
  }
  function pintarEspeciales() {
    var vis = especialesVisibles(), caja = $('pf-especial'), cont = $('pf-esp-opciones');
    caja.hidden = !vis.length;
    cont.textContent = '';
    if (!vis.length) return;
    $('pf-esp-edicion').textContent = vis[0].edicion;
    vis.forEach(function (e) {
      var b = document.createElement('button');
      b.type = 'button';
      b.className = 'pf-esp';
      b.setAttribute('data-valor', e.id);
      var img = document.createElement('img');
      img.src = './assets/skins/especial_' + e.id + '.jpg';
      img.alt = '';
      img.width = 120; img.height = 120;
      img.loading = 'lazy';
      b.appendChild(img);
      var t = document.createElement('span');
      t.textContent = e.label;
      b.appendChild(t);
      b.addEventListener('click', function () {
        // Tocar la que ya está elegida la saca.
        elegida.skin_especial = elegida.skin_especial === e.id ? null : e.id;
        marcarOpciones();
        mostrarSkin(elegida);
      });
      cont.appendChild(b);
    });
  }

  function marcarOpciones() {
    document.querySelectorAll('.pf-esp').forEach(function (b) {
      b.setAttribute('aria-pressed', b.getAttribute('data-valor') === elegida.skin_especial ? 'true' : 'false');
    });
    var vis = especialesVisibles();
    if (vis.length) {
      var disp = vis.filter(function (e) { return Skins.disponible(e.id); })[0];
      $('pf-esp-nota').textContent = elegida.skin_especial
        ? 'La elegiste: tocala de nuevo para volver a tu chanchito de siempre.'
        : disp
          ? 'Elegila antes del ' + disp.hastaTexto + ' y es tuya para siempre. Después ya no se consigue.'
          : 'Es tuya para siempre: la conseguiste mientras estuvo disponible.';
    }
    document.querySelectorAll('.pf-opciones').forEach(function (cont) {
      var campo = cont.getAttribute('data-campo');
      var actual = campo === 'extra' && elegida.extra === 'chart' ? 'none' : elegida[campo];
      cont.querySelectorAll('.pf-op').forEach(function (b) {
        b.setAttribute('aria-pressed', b.getAttribute('data-valor') === actual ? 'true' : 'false');
      });
    });
    var cambio = !igual(elegida, guardada);
    $('pf-guardar').disabled = !cambio;
    var est = $('pf-estado');
    if (cambio) { est.textContent = 'Tenés cambios sin guardar.'; est.className = 'pf-estado'; }
  }

  function lunesUTC() {
    var d = new Date();
    var dia = (d.getUTCDay() + 6) % 7;
    d.setUTCDate(d.getUTCDate() - dia);
    return d.toISOString().slice(0, 10);
  }

  function error(t) {
    var e = $('pf-error');
    if (!t) { e.hidden = true; return; }
    e.textContent = t;
    e.hidden = false;
  }

  function cargar(sesion) {
    uid = sesion.user.id;
    var meta = sesion.user.user_metadata || {};
    $('pf-mail').textContent = sesion.user.email || '';
    var sb = C.cliente;
    Promise.all([
      // '*' (es el perfil propio) para no fallar si las columnas de edición limitada todavía no existen.
      sb.from('profiles').select('*').eq('id', uid).maybeSingle(),
      sb.from('user_progress').select('total_xp, level, streak, weekly_xp, week_start, division').eq('user_id', uid).maybeSingle()
    ]).then(function (r) {
      var perfil = r[0].data || {}, prog = r[1].data || {};
      if (r[0].error || r[1].error) {
        console.error('[Obol] perfil:', r[0].error || r[1].error);
        error('No pudimos traer todo tu perfil. Recargá la página en un rato.');
      }
      var nombre = (perfil.display_name || meta.full_name || meta.name || (sesion.user.email || '').split('@')[0] || 'Usuario').trim();
      $('pf-nombre').textContent = nombre;

      guardada = {
        hat: VALIDOS.hat.indexOf(perfil.hat) >= 0 ? perfil.hat : 'none',
        glasses: VALIDOS.glasses.indexOf(perfil.glasses) >= 0 ? perfil.glasses : 'none',
        extra: VALIDOS.extra.indexOf(perfil.extra) >= 0 ? perfil.extra : 'none',
        bg_color: VALIDOS.bg_color.indexOf(perfil.bg_color) >= 0 ? perfil.bg_color : 'white',
        skin_especial: Skins.especial(perfil.skin_especial) ? perfil.skin_especial : null
      };
      hayEspeciales = Array.isArray(perfil.skins_especiales);
      conseguidas = hayEspeciales ? perfil.skins_especiales.filter(function (id) { return !!Skins.especial(id); }) : [];
      pintarEspeciales();
      elegida = Object.assign({}, guardada);
      pintarOpciones();
      marcarOpciones();
      $('pf-estado').textContent = '';
      mostrarSkin(elegida);

      $('pf-xp').textContent = nf.format(prog.total_xp || 0);
      $('pf-nivel').textContent = nf.format(prog.level || 1);
      var racha = prog.streak || 0;
      $('pf-racha').textContent = nf.format(racha);
      $('pf-racha-l').textContent = racha === 1 ? 'día de racha' : 'días de racha';
      $('pf-semana').textContent = nf.format(prog.week_start === lunesUTC() ? (prog.weekly_xp || 0) : 0);
      var div = Math.max(0, Math.min(3, prog.division || 0));
      var liga = $('pf-liga');
      liga.textContent = LIGAS[div];
      liga.setAttribute('data-div', String(div));

      ponerEstado('sesion');
      cargarUsoIA(sesion.access_token);
      cargarMonedas(uid);
    });
  }

  // Monedas Obol: las de la app más las ganadas en Ciudad Obol. Si en este
  // navegador quedaron monedas de la ciudad sin acreditar, se suman acá.
  function cargarMonedas(de) {
    var M = window.ObolMonedasCiudad;
    if (!M) return;
    M.saldo(C.cliente, de).then(function (s) {
      if (!s || uid !== de) return;
      pintarMonedas(s);
      if (s.ciudad === null) return;
      M.enviar(C.cliente).then(function (r) {
        if (!r || !r.acreditadas || uid !== de) return;
        var antes = s.saldo;
        s.ciudad = r.total;
        s.saldo = Math.max(0, s.app + s.ciudad - s.gastadas);
        pintarMonedas(s, antes);
        $('pf-mon-sumo').textContent = r.acreditadas === 1
          ? 'Se sumó 1 moneda que ganaste en Ciudad Obol.'
          : 'Se sumaron ' + nf.format(r.acreditadas) + ' monedas que ganaste en Ciudad Obol.';
      });
    });
  }
  function monedas(n) { return nf.format(n) + (n === 1 ? ' moneda' : ' monedas'); }
  function pintarMonedas(s, desde) {
    var n = $('pf-mon-n');
    $('pf-monedas').hidden = false;
    $('pf-mon-l').textContent = s.saldo === 1 ? 'moneda Obol' : 'monedas Obol';
    var t = s.app || s.ciudad
      ? 'Ganaste ' + monedas(s.app) + ' en la app' + (s.ciudad ? ' y ' + nf.format(s.ciudad) + ' en Ciudad Obol' : '') + '.'
      : 'Todavía no ganaste monedas. Hacé una lección en la app o salí a pasear por la ciudad.';
    if (s.gastadas) t += ' Gastaste ' + nf.format(s.gastadas) + ' en la tienda.';
    $('pf-mon-det').textContent = t;
    var quieto = window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (desde == null || quieto || desde === s.saldo) { n.textContent = nf.format(s.saldo); return; }
    var t0 = performance.now(), dura = 900;
    (function paso(t1) {
      var k = Math.min(1, Math.max(0, (t1 - t0) / dura)), e = 1 - Math.pow(1 - k, 3);
      n.textContent = nf.format(Math.round(desde + (s.saldo - desde) * e));
      if (k < 1) requestAnimationFrame(paso);
    })(t0);
    var m = $('pf-monedas');
    m.classList.remove('es-suma'); void m.offsetWidth; m.classList.add('es-suma');
  }

  function cargarUsoIA(token) {
    fetch(IA_USO_URL, { headers: { Authorization: 'Bearer ' + token } })
      .then(function (r) { return r.ok ? r.json() : null; })
      .then(function (d) {
        if (!d || typeof d.usadas !== 'number') return;
        var lim = d.limite || LIMITE_IA;
        $('pf-ia-uso').textContent = d.usadas + ' de ' + lim;
        $('pf-ia-barra').style.width = Math.min(100, (d.usadas / lim) * 100) + '%';
      })
      .catch(function () { /* sin dato: queda el guion */ });
  }

  $('pf-guardar').addEventListener('click', function () {
    if (!uid || igual(elegida, guardada)) return;
    var btn = this, est = $('pf-estado');
    btn.disabled = true;
    est.textContent = 'Guardando…';
    est.className = 'pf-estado';
    var cambios = { hat: elegida.hat, glasses: elegida.glasses, extra: elegida.extra, bg_color: elegida.bg_color };
    var nuevasConseguidas = conseguidas;
    if (hayEspeciales) {
      cambios.skin_especial = elegida.skin_especial || null;
      if (elegida.skin_especial && conseguidas.indexOf(elegida.skin_especial) < 0) {
        nuevasConseguidas = conseguidas.concat([elegida.skin_especial]);
      }
      cambios.skins_especiales = nuevasConseguidas;
    }
    C.cliente.from('profiles').update(cambios).eq('id', uid).select('id').then(function (r) {
      if (r.error || !r.data || !r.data.length) {
        console.error('[Obol] guardar skin:', r.error);
        est.textContent = 'No se pudo guardar. Probá de nuevo.';
        est.className = 'pf-estado es-mal';
        btn.disabled = false;
        return;
      }
      guardada = Object.assign({}, elegida);
      conseguidas = nuevasConseguidas;
      est.textContent = 'Guardado. Lo vas a ver en la app la próxima vez que la abras.';
      est.className = 'pf-estado es-bien';
    });
  });

  $('pf-salir').addEventListener('click', function () { C.salir(); });
  $('pf-ingresar').addEventListener('click', function () { C.abrirIngreso('ingresar'); });
  $('pf-crear').addEventListener('click', function () { C.abrirIngreso('crear'); });

  window.addEventListener('beforeunload', function (e) {
    if (elegida && guardada && !igual(elegida, guardada)) { e.preventDefault(); e.returnValue = ''; }
  });

  function alCambiar(sesion) {
    error(null);
    if (sesion) {
      if (sesion.user.id !== uid) cargar(sesion);
    } else {
      uid = null; guardada = elegida = null;
      $('pf-monedas').hidden = true;
      $('pf-mon-sumo').textContent = '';
      $('pf-skin').src = './assets/skins/none_x_x_none.jpg';
      ponerEstado('anonimo');
    }
  }
  C.cuandoEste(alCambiar);
  C.alCambiar(alCambiar);
})();
