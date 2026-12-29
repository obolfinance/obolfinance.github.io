// Monedas Obol que se ganan jugando en Ciudad Obol. Cada 10 ladrillos ganados
// suman una moneda, hasta 60 por día. Acá se cuentan en este navegador y se
// mandan a la cuenta; el tope lo vuelve a controlar la base
// (función sumar_monedas_ciudad). Lo usan la ciudad y la página Mi cuenta, así
// que lo ganado sin sesión se acredita al ingresar en cualquiera de las dos.
// Expone window.ObolMonedasCiudad.
(function () {
  'use strict';

  var CLAVE = 'obol-ciudad-monedas';
  var LADRILLOS = 10, TOPE = 60;
  var enviando = null, sinBase = false;

  function hoy() { return new Date().toLocaleDateString('en-CA'); }
  function entero(v) { v = Math.floor(Number(v)); return isFinite(v) && v > 0 ? v : 0; }

  // resto: ladrillos que todavía no completan una moneda. hoy: monedas de hoy.
  // espera: ganadas y todavía sin mandar. lote: lo que se está mandando, con su
  // número para que la base no lo sume dos veces. lleno: día en que la base
  // dijo que se llegó al tope.
  function leer() {
    var g = {};
    try { g = JSON.parse(localStorage.getItem(CLAVE)) || {}; } catch (e) { /* se empieza de cero */ }
    var d = hoy(), l = g.lote;
    return {
      dia: d,
      hoy: g.dia === d ? Math.min(TOPE, entero(g.hoy)) : 0,
      resto: Math.min(LADRILLOS - 1, entero(g.resto)),
      espera: Math.min(TOPE, entero(g.espera)),
      lote: l && typeof l.id === 'string' && entero(l.n) ? { id: l.id, n: Math.min(TOPE, entero(l.n)) } : null,
      lleno: g.lleno === d ? d : '',
      vio: !!g.vio
    };
  }
  function guardar(g) { try { localStorage.setItem(CLAVE, JSON.stringify(g)); } catch (e) { /* sin lugar: se pierde solo la cuenta */ } }

  function nuevoId() {
    var a = new Uint8Array(12);
    crypto.getRandomValues(a);
    return Array.prototype.map.call(a, function (b) { return ('0' + b.toString(16)).slice(-2); }).join('');
  }

  // Suma ladrillos ganados. Devuelve cuántas monedas nuevas dieron.
  function sumar(ladrillos) {
    var g = leer(), t = g.resto + entero(ladrillos), pend = g.espera + (g.lote ? g.lote.n : 0);
    var n = Math.max(0, Math.min(Math.floor(t / LADRILLOS), TOPE - g.hoy, TOPE - pend));
    g.resto = t % LADRILLOS;
    g.hoy += n;
    g.espera += n;
    guardar(g);
    return n;
  }

  // Manda lo que espera. Devuelve { total, hoy, acreditadas } o null si no había
  // nada para mandar o no se pudo (queda guardado para la próxima).
  function enviar(sb) {
    if (enviando) return enviando;
    var g = leer();
    if (!sb || sinBase || g.lleno || (!g.lote && !g.espera)) return Promise.resolve(null);
    if (!g.lote) { g.lote = { id: nuevoId(), n: g.espera }; g.espera = 0; guardar(g); }
    var lote = g.lote;
    enviando = Promise.resolve(sb.rpc('sumar_monedas_ciudad', { p_lote: lote.id, p_cantidad: lote.n })).then(function (r) {
      enviando = null;
      if (r.error || !r.data) {
        // La función todavía no está en la base: no se insiste.
        if (r.error && /PGRST202|42883/.test(r.error.code || '')) sinBase = true;
        return null;
      }
      var s = leer(), ac = entero(r.data.acreditadas);
      if (s.lote && s.lote.id === lote.id) { s.lote = null; s.espera = Math.min(TOPE, s.espera + Math.max(0, lote.n - ac)); }
      if (entero(r.data.hoy) >= TOPE) { s.lleno = s.dia; s.hoy = TOPE; }
      guardar(s);
      return { total: entero(r.data.total), hoy: entero(r.data.hoy), acreditadas: ac };
    }, function () { enviando = null; return null; });
    return enviando;
  }

  // El saldo completo de la cuenta. ciudad queda en null si la tabla no está.
  function saldo(sb, uid) {
    return Promise.all([
      sb.from('monedas_usuario').select('ganadas, gastadas').eq('user_id', uid).maybeSingle(),
      sb.from('monedas_ciudad').select('total').eq('user_id', uid).maybeSingle()
    ]).then(function (r) {
      if (r[0].error) return null;
      var a = r[0].data || {}, app = entero(a.ganadas), gastadas = entero(a.gastadas);
      var ciudad = r[1].error ? null : entero(r[1].data && r[1].data.total);
      return { app: app, gastadas: gastadas, ciudad: ciudad, saldo: Math.max(0, app + (ciudad || 0) - gastadas) };
    }, function () { return null; });
  }

  window.ObolMonedasCiudad = {
    LADRILLOS: LADRILLOS,
    TOPE: TOPE,
    sumar: sumar,
    enviar: enviar,
    saldo: saldo,
    // hoy: monedas de hoy. espera: ganadas y sin acreditar en la cuenta.
    estado: function () { var g = leer(); return { hoy: g.hoy, espera: g.espera + (g.lote ? g.lote.n : 0), resto: g.resto, vio: g.vio }; },
    marcarVista: function () { var g = leer(); g.vio = true; guardar(g); }
  };
})();
