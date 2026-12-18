// Cuenta de Obol en la web: la misma base de usuarios que la app (Supabase).
// Quien se registró en la app entra acá con el mismo mail y contraseña, o con
// Google, o con un link por mail. Requiere cargar antes el SDK de Supabase y
// assets/cuenta.css. Expone window.ObolCuenta.
(function () {
  'use strict';

  var SUPABASE_URL = 'https://fhdkferjbwecrkolluab.supabase.co';
  var SUPABASE_ANON_KEY = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImZoZGtmZXJqYndlY3Jrb2xsdWFiIiwicm9sZSI6ImFub24iLCJpYXQiOjE3ODU3ODk3NDAsImV4cCI6MjEwMTM2NTc0MH0.Np2o-MMBmeDe75cJiq5-MFxmRMRX9HYaVKcCN1C-P_Y';

  var sb = (window.supabase && window.supabase.createClient)
    ? window.supabase.createClient(SUPABASE_URL, SUPABASE_ANON_KEY)
    : null;

  var sesion = null;
  var oyentes = [];
  var listo = false;
  var esperando = [];

  function avisar() {
    oyentes.forEach(function (fn) { try { fn(sesion); } catch (e) { console.error('[Obol] cuenta:', e); } });
  }

  if (sb) {
    sb.auth.getSession().then(function (r) {
      sesion = (r && r.data && r.data.session) || null;
      listo = true;
      esperando.forEach(function (fn) { fn(sesion); });
      esperando = [];
      avisar();
    });
    sb.auth.onAuthStateChange(function (_evento, s) {
      sesion = s || null;
      if (listo) avisar();
    });
  }

  function esc(t) {
    return String(t == null ? '' : t).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }

  // Mensajes de Supabase traducidos a algo que se entienda.
  function traducir(err) {
    var m = String((err && (err.message || err.error_description)) || err || '');
    if (/invalid login credentials/i.test(m)) return 'El mail o la contraseña no coinciden.';
    if (/email not confirmed/i.test(m)) return 'Todavía no confirmaste el mail. Buscá el correo de Obol (fijate en spam).';
    if (/already registered|already been registered/i.test(m)) return 'Ya hay una cuenta con ese mail. Probá ingresar.';
    if (/password should be at least|weak password/i.test(m)) return 'La contraseña tiene que tener al menos 8 caracteres.';
    if (/rate limit|too many/i.test(m)) return 'Demasiados intentos. Esperá unos minutos y probá de nuevo.';
    if (/provider is not enabled/i.test(m)) return 'El ingreso con Google todavía no está habilitado en la web.';
    if (/network|fetch/i.test(m)) return 'No hay conexión con el servidor. Probá de nuevo.';
    return 'No se pudo completar. Probá de nuevo en un rato.';
  }

  var MAIL_OK = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
  var modal = null;

  function cerrar() {
    if (!modal) return;
    modal.remove();
    modal = null;
    document.removeEventListener('keydown', alEscape);
  }
  function alEscape(e) { if (e.key === 'Escape') cerrar(); }

  // modo: 'ingresar' | 'crear' | 'link'
  function abrirIngreso(modo) {
    if (!sb) { alert('No se pudo cargar el sistema de cuentas. Recargá la página.'); return; }
    cerrar();
    modo = modo || 'ingresar';
    modal = document.createElement('div');
    modal.className = 'oc-fondo';
    modal.innerHTML =
      '<div class="oc-caja" role="dialog" aria-modal="true" aria-labelledby="oc-titulo">' +
        '<button type="button" class="oc-cerrar" aria-label="Cerrar">×</button>' +
        '<h2 id="oc-titulo" class="oc-titulo"></h2>' +
        '<p class="oc-bajada">Es la misma cuenta que usás en la app de Obol.</p>' +
        '<div class="oc-pestanas" role="tablist">' +
          '<button type="button" role="tab" data-modo="ingresar">Ingresar</button>' +
          '<button type="button" role="tab" data-modo="crear">Crear cuenta</button>' +
        '</div>' +
        '<form class="oc-form" novalidate>' +
          '<label class="oc-campo oc-solo-crear"><span>Tu nombre</span><input name="nombre" type="text" maxlength="40" autocomplete="nickname"></label>' +
          '<label class="oc-campo"><span>Mail</span><input name="mail" type="email" autocomplete="email" required></label>' +
          '<label class="oc-campo oc-sin-link"><span>Contraseña</span><input name="clave" type="password" minlength="8" autocomplete="current-password"></label>' +
          '<p class="oc-msj" role="status" aria-live="polite"></p>' +
          '<button type="submit" class="oc-principal"></button>' +
        '</form>' +
        '<div class="oc-separador"><span>o</span></div>' +
        '<button type="button" class="oc-google">' +
          '<svg viewBox="0 0 48 48" aria-hidden="true"><path fill="#FFC107" d="M43.6 20.5H42V20H24v8h11.3C33.7 32.7 29.2 36 24 36c-6.6 0-12-5.4-12-12s5.4-12 12-12c3.1 0 5.9 1.2 8 3.1l5.7-5.7C34.1 6.1 29.3 4 24 4 12.9 4 4 12.9 4 24s8.9 20 20 20 20-8.9 20-20c0-1.3-.1-2.4-.4-3.5z"/><path fill="#FF3D00" d="M6.3 14.7l6.6 4.8C14.7 15.1 19 12 24 12c3.1 0 5.9 1.2 8 3.1l5.7-5.7C34.1 6.1 29.3 4 24 4 16.3 4 9.7 8.3 6.3 14.7z"/><path fill="#4CAF50" d="M24 44c5.2 0 9.9-2 13.4-5.2l-6.2-5.2C29.2 35.1 26.7 36 24 36c-5.2 0-9.6-3.3-11.3-8l-6.5 5C9.5 39.6 16.2 44 24 44z"/><path fill="#1976D2" d="M43.6 20.5H42V20H24v8h11.3c-.8 2.2-2.2 4.2-4.1 5.6l6.2 5.2C37 39.2 44 34 44 24c0-1.3-.1-2.4-.4-3.5z"/></svg>' +
          'Seguir con Google</button>' +
        '<button type="button" class="oc-enlace oc-cambiar-link"></button>' +
      '</div>';
    document.body.appendChild(modal);
    document.addEventListener('keydown', alEscape);

    var caja = modal.querySelector('.oc-caja');
    var form = modal.querySelector('.oc-form');
    var msj = modal.querySelector('.oc-msj');
    var btn = modal.querySelector('.oc-principal');
    var cambiarLink = modal.querySelector('.oc-cambiar-link');

    function ponerModo(m) {
      modo = m;
      caja.setAttribute('data-modo', m);
      modal.querySelector('.oc-titulo').textContent =
        m === 'crear' ? 'Creá tu cuenta' : m === 'link' ? 'Entrá con un link' : 'Ingresá a Obol';
      btn.textContent = m === 'crear' ? 'Crear cuenta' : m === 'link' ? 'Mandame el link' : 'Ingresar';
      cambiarLink.textContent = m === 'link' ? 'Prefiero usar mi contraseña' : '¿Olvidaste la contraseña? Entrá con un link por mail';
      modal.querySelectorAll('[data-modo]').forEach(function (b) {
        var activo = b.getAttribute('data-modo') === (m === 'link' ? 'ingresar' : m);
        b.classList.toggle('es-activo', activo);
        b.setAttribute('aria-selected', activo ? 'true' : 'false');
      });
      form.clave.setAttribute('autocomplete', m === 'crear' ? 'new-password' : 'current-password');
      msj.textContent = '';
      msj.className = 'oc-msj';
    }
    function decir(t, bien) {
      msj.textContent = t;
      msj.className = 'oc-msj ' + (bien ? 'es-bien' : 'es-mal');
    }

    modal.addEventListener('click', function (e) { if (e.target === modal) cerrar(); });
    modal.querySelector('.oc-cerrar').addEventListener('click', cerrar);
    modal.querySelectorAll('[data-modo]').forEach(function (b) {
      b.addEventListener('click', function () { ponerModo(b.getAttribute('data-modo')); });
    });
    cambiarLink.addEventListener('click', function () { ponerModo(modo === 'link' ? 'ingresar' : 'link'); });

    modal.querySelector('.oc-google').addEventListener('click', function () {
      sb.auth.signInWithOAuth({ provider: 'google', options: { redirectTo: location.href.split('#')[0] } })
        .then(function (r) { if (r.error) decir(traducir(r.error)); });
    });

    form.addEventListener('submit', function (e) {
      e.preventDefault();
      var mail = (form.mail.value || '').trim().toLowerCase();
      var clave = form.clave.value || '';
      if (!MAIL_OK.test(mail)) { decir('Ese mail no parece válido.'); form.mail.focus(); return; }
      if (modo !== 'link' && clave.length < (modo === 'crear' ? 8 : 1)) {
        decir(modo === 'crear' ? 'La contraseña tiene que tener al menos 8 caracteres.' : 'Escribí tu contraseña.');
        form.clave.focus();
        return;
      }
      btn.disabled = true;
      var volver = location.href.split('#')[0];
      var pedido;
      if (modo === 'ingresar') {
        pedido = sb.auth.signInWithPassword({ email: mail, password: clave });
      } else if (modo === 'crear') {
        var nombre = (form.nombre.value || '').trim().slice(0, 40);
        pedido = sb.auth.signUp({ email: mail, password: clave, options: { data: { full_name: nombre }, emailRedirectTo: volver } });
      } else {
        pedido = sb.auth.signInWithOtp({ email: mail, options: { emailRedirectTo: volver, shouldCreateUser: false } });
      }
      pedido.then(function (r) {
        btn.disabled = false;
        if (r.error) {
          if (modo === 'link' && /signups not allowed|not found/i.test(r.error.message || '')) {
            decir('No hay una cuenta con ese mail. Creala en la pestaña "Crear cuenta".');
          } else {
            decir(traducir(r.error));
          }
          return;
        }
        if (modo === 'ingresar') { cerrar(); return; }
        if (modo === 'crear' && r.data && r.data.session) { cerrar(); return; }
        decir(modo === 'crear'
          ? 'Listo. Te mandamos un mail para confirmar la cuenta (fijate en spam).'
          : 'Listo, revisá tu mail y tocá el link (fijate en spam).', true);
      }, function (err) { btn.disabled = false; decir(traducir(err)); });
    });

    ponerModo(modo);
    setTimeout(function () { (modo === 'crear' ? form.nombre : form.mail).focus(); }, 30);
  }

  window.ObolCuenta = {
    cliente: sb,
    get sesion() { return sesion; },
    // Llama a fn con la sesión apenas se sabe si hay una (y no antes).
    cuandoEste: function (fn) { if (listo) fn(sesion); else esperando.push(fn); },
    alCambiar: function (fn) { oyentes.push(fn); },
    abrirIngreso: abrirIngreso,
    salir: function () { return sb ? sb.auth.signOut() : Promise.resolve(); },
    token: function () {
      if (!sb) return Promise.resolve(null);
      return sb.auth.getSession().then(function (r) { return r.data.session ? r.data.session.access_token : null; });
    },
    esc: esc
  };
})();
