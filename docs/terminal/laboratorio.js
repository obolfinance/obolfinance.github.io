// Laboratorio de estrategias: arma reglas de compra y venta con condiciones
// combinables, las prueba en el periodo visible y muestra metricas, las
// operaciones y la curva de capital contra quedarse comprado.
'use strict';

const Lab = (() => {
  const $ = (id) => document.getElementById(id);
  const { fmt, pct, fechaCorta } = App;
  const E = Estrategias;
  let est = { entrada: [], salida: [], stop: null, tp: null };

  // ---------------- Pestañas del panel lateral ----------------
  $('pestanas-lat').addEventListener('click', (e) => {
    const b = e.target.closest('button[data-lat]');
    if (b) verPestana(b.dataset.lat);
  });
  function verPestana(cual) {
    document.querySelectorAll('#pestanas-lat button').forEach((x) => x.setAttribute('aria-selected', String(x.dataset.lat === cual)));
    document.querySelectorAll('#pestanas-lat button').forEach((x) => { const v = $('vista-' + x.dataset.lat); if (v) v.hidden = x.dataset.lat !== cual; });
    document.dispatchEvent(new CustomEvent('pestana-lateral', { detail: cual }));
  }

  // ---------------- Editor ----------------
  $('lab-preset').innerHTML = E.PRESETS.map((p) => `<option value="${p.id}">${p.nombre}</option>`).join('') + '<option value="propia">Personalizada</option>';

  function filaCondicion(c, lado, idx) {
    const def = E.condPorId[c.id];
    const opciones = E.CONDICIONES.map((d) => `<option value="${d.id}" ${d.id === c.id ? 'selected' : ''}>${d.texto.replace(/\{\w+\}/g, '…')}</option>`).join('');
    const params = Object.keys(def.params).map((k) => k === 'tipo'
      ? `<label><span>${k}</span><select data-k="${k}"><option ${c.p[k] === 'SMA' ? 'selected' : ''}>SMA</option><option ${c.p[k] === 'EMA' ? 'selected' : ''}>EMA</option></select></label>`
      : `<label><span>${k}</span><input data-k="${k}" type="number" step="any" value="${c.p[k]}"></label>`).join('');
    return `<div class="cond" data-lado="${lado}" data-idx="${idx}">
      <select class="cond-tipo" aria-label="Condición">${opciones}</select>
      <div class="cond-params">${params}</div>
      <p class="cond-texto">${E.textoCond(c)}</p>
      <button class="cond-quitar" type="button" aria-label="Quitar condición">×</button>
    </div>`;
  }
  function pintar() {
    $('lab-entrada').innerHTML = est.entrada.map((c, i) => filaCondicion(c, 'entrada', i)).join('') || '<p class="vacio">Sin condiciones: no va a comprar nunca.</p>';
    $('lab-salida').innerHTML = est.salida.map((c, i) => filaCondicion(c, 'salida', i)).join('') || '<p class="vacio">Sin condiciones: solo sale por stop o take profit.</p>';
    $('lab-stop').value = est.stop ?? '';
    $('lab-tp').value = est.tp ?? '';
  }
  function marcarPropia() { $('lab-preset').value = 'propia'; $('lab-que').textContent = 'Estrategia armada por vos.'; }

  $('vista-lab').addEventListener('change', (e) => {
    const fila = e.target.closest('.cond');
    if (!fila) return;
    const lista = est[fila.dataset.lado], i = +fila.dataset.idx;
    if (e.target.classList.contains('cond-tipo')) lista[i] = E.cond(e.target.value);
    else if (e.target.dataset.k) {
      const k = e.target.dataset.k;
      lista[i].p[k] = k === 'tipo' ? e.target.value : parseFloat(e.target.value) || lista[i].p[k];
    }
    marcarPropia(); pintar();
  });
  $('vista-lab').addEventListener('click', (e) => {
    const q = e.target.closest('.cond-quitar');
    if (q) {
      const fila = q.closest('.cond');
      est[fila.dataset.lado].splice(+fila.dataset.idx, 1);
      marcarPropia(); pintar(); return;
    }
    const a = e.target.closest('.lab-agregar');
    if (a) {
      est[a.dataset.lado].push(E.cond(a.dataset.lado === 'entrada' ? 'rsi_cruza_arriba' : 'rsi_cruza_abajo'));
      marcarPropia(); pintar();
    }
  });
  $('lab-preset').addEventListener('change', (e) => { if (e.target.value !== 'propia') cargarPreset(e.target.value); });
  $('lab-probar').addEventListener('click', () => probar());

  function cargarPreset(id) {
    const p = E.PRESETS.find((x) => x.id === id);
    if (!p) return false;
    est = { entrada: p.entrada.map((c) => ({ id: c.id, p: { ...c.p } })), salida: p.salida.map((c) => ({ id: c.id, p: { ...c.p } })), stop: p.stop ?? null, tp: p.tp ?? null, nombre: p.nombre };
    $('lab-preset').value = id;
    $('lab-que').textContent = p.que;
    pintar();
    return true;
  }

  // ---------------- Prueba ----------------
  function leerRiesgo() {
    const n = (id) => { const x = parseFloat($(id).value); return isFinite(x) && x > 0 ? x : null; };
    est.stop = n('lab-stop'); est.tp = n('lab-tp');
    const com = parseFloat($('lab-com').value);
    return isFinite(com) && com >= 0 ? com / 100 : App.comision();
  }

  function probar() {
    const v = App.estado.velas;
    if (!v.length) { $('lab-res').innerHTML = '<p class="vacio">Elegí un instrumento con histórico.</p>'; return null; }
    const comision = leerRiesgo();
    const desde = App.visibles()[0].time;
    const res = E.correr(v, est, { comision, desde, porAnio: App.porAnio() });
    const nombre = $('lab-preset').value === 'propia' ? 'Estrategia propia' : est.nombre;
    App.dibujo.limpiar();
    App.dibujo.agregarMarcas(res.marcas);
    App.mostrarCurva(res, nombre);
    $('lab-res').innerHTML = resumenHTML(res, comision);
    return { res, nombre, comision };
  }

  function resumenHTML(res, comision) {
    const m = res.m;
    const c = (x) => x == null ? '' : x >= 0 ? 'sube' : 'baja';
    const tarjeta = (t, val, cl = '', sub = '') => `<div class="met"><span>${t}</span><b class="${cl}">${val}</b>${sub ? `<small>${sub}</small>` : ''}</div>`;
    const factor = m.factor == null ? '—' : m.factor === Infinity ? '∞' : fmt(m.factor, 2);
    const ops = res.ops.slice(-8).reverse().map((o) => `<tr><td>${fechaCorta(o.desde)}</td><td>${fechaCorta(o.hasta)}</td><td class="${c(o.ret)}">${pct(o.ret * 100)}</td><td>${{ stop: 'stop', tp: 'objetivo', senal: 'señal' }[o.motivo]}</td></tr>`).join('');
    const gana = m.retorno > m.bh;
    return `<p class="res-intro">Período: desde el ${fechaCorta(res.desde)} · comisión ${fmt(comision * 100, 2)}% por operación${res.abierta ? ' · <b>posición abierta al final</b>' : ''}</p>
      <div class="metricas">
        ${tarjeta('Resultado', pct(m.retorno * 100), c(m.retorno), m.anual != null ? `${pct(m.anual * 100)} anual` : '')}
        ${tarjeta('Comprar y mantener', pct(m.bh * 100), c(m.bh), m.bhAnual != null ? `${pct(m.bhAnual * 100)} anual` : '')}
        ${tarjeta('Operaciones', m.operaciones, '', m.duracion != null ? `${fmt(m.duracion, 0)} velas en promedio` : '')}
        ${tarjeta('Aciertos', m.aciertos == null ? '—' : fmt(m.aciertos * 100, 0) + '%')}
        ${tarjeta('Factor de beneficio', factor, m.factor > 1 ? 'sube' : m.factor != null ? 'baja' : '', 'ganancias / pérdidas')}
        ${tarjeta('Peor caída', pct(m.caida * 100), 'baja', 'desde un máximo')}
        ${tarjeta('Ratio de Sharpe', m.sharpe == null ? '—' : fmt(m.sharpe, 2), '', 'retorno por riesgo')}
        ${tarjeta('Tiempo invertido', fmt(m.exposicion * 100, 0) + '%')}
        ${tarjeta('Ganancia media', m.ganPromedio == null ? '—' : pct(m.ganPromedio * 100), 'sube')}
        ${tarjeta('Pérdida media', m.perdPromedio == null ? '—' : pct(m.perdPromedio * 100), 'baja')}
      </div>
      <p class="res-veredicto">${m.operaciones === 0 ? 'La regla no generó operaciones en este período: probá otro rango o aflojá las condiciones.' : gana ? 'En este período la estrategia le ganó a quedarse comprado.' : 'En este período quedarse comprado rindió más.'}</p>
      ${ops ? `<table class="ops"><thead><tr><th>Entrada</th><th>Salida</th><th>Result.</th><th>Motivo</th></tr></thead><tbody>${ops}</tbody></table>` : ''}
      <p class="nota">Simulación con precios pasados: no incluye impuestos ni deslizamiento, y que una regla haya funcionado no asegura que vuelva a funcionar.</p>`;
  }

  // valores iniciales
  cargarPreset('medias');
  document.addEventListener('instrumento-cargado', () => { $('lab-com').value = fmt(App.comision() * 100, 2).replace(',', '.'); $('lab-res').innerHTML = ''; });

  return { verPestana, cargarPreset, probar, resumenHTML, get estrategia() { return est; } };
})();
