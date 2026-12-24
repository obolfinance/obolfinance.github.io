// Laboratorio de estrategias: arma reglas de compra y venta con condiciones
// combinables, las prueba en el periodo visible y muestra metricas, las
// operaciones y la curva de capital contra quedarse comprado.
'use strict';

const Lab = (() => {
  const $ = (id) => document.getElementById(id);
  const { fmt, pct, fechaCorta } = App;
  const E = Estrategias;
  let est = { entrada: [], salida: [], stop: null, tp: null, movil: null };
  const MOTIVO = { stop: 'stop', movil: 'stop móvil', tp: 'objetivo', senal: 'señal' };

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
    $('lab-movil').value = est.movil ?? '';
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
    est = { entrada: p.entrada.map((c) => ({ id: c.id, p: { ...c.p } })), salida: p.salida.map((c) => ({ id: c.id, p: { ...c.p } })), stop: p.stop ?? null, tp: p.tp ?? null, movil: p.movil ?? null, nombre: p.nombre };
    $('lab-preset').value = id;
    $('lab-que').textContent = p.que;
    pintar();
    return true;
  }

  // carga reglas armadas afuera (las de la IA) en el editor
  function usar(nueva) {
    est = { entrada: nueva.entrada, salida: nueva.salida, stop: nueva.stop ?? null, tp: nueva.tp ?? null, movil: nueva.movil ?? null };
    marcarPropia(); pintar();
  }

  // ---------------- Prueba ----------------
  // Dibuja los indicadores que usa la estrategia (si no estan ya) y cada
  // operacion, para que se vea por que compro y vendio donde lo hizo.
  const COLOR_TRAZO = ['#f2b544', '#4fc3f7', '#e879f9', '#fb923c', '#67e8f9'];
  let panelesPropios = []; // paneles que abrio el laboratorio: se cierran si la proxima prueba no los usa
  function trazar(e, res) {
    const vistos = new Set(), usa = [];
    let k = 0;
    for (const t of [...e.entrada, ...e.salida].flatMap((c) => (c.serie ? [] : E.trazos(c)))) {
      const def = Indicadores.porId[t.id], p = { ...Indicadores.paramsPorDefecto(t.id), ...t.p };
      const clave = t.id + JSON.stringify(p) + (t.solo ?? '');
      if (vistos.has(clave)) continue;
      vistos.add(clave);
      const ya = App.estado.ind.find((i) => i.id === t.id && Object.keys(p).every((x) => i.p[x] === p[x]));
      if (def.lugar === 'grafico') {
        if (ya) continue;
        const color = COLOR_TRAZO[k++ % COLOR_TRAZO.length];
        const propio = ['sma', 'ema'].includes(t.id) || t.solo != null;
        App.dibujo.agregar({ tipo: 'ind', id: t.id, p, solo: t.solo, color: propio ? color : null });
        App.dibujo.nota(propio ? color : App.COLORES.acento, t.nombre || def.corto(p));
      } else if (ya) { if (panelesPropios.includes(ya.uid)) usa.push(ya.uid); } else usa.push(App.agregarIndicador(t.id, p));
    }
    panelesPropios.filter((u) => !usa.includes(u)).forEach((u) => App.quitarIndicador(u));
    panelesPropios = usa;
    if (res.ops.length || res.posicion) {
      const l = res.ops.slice(-150).map((o) => ({ a: o.desde, b: o.hasta, pa: o.entrada, pb: o.salida }));
      const ult = App.estado.velas[App.estado.velas.length - 1];
      if (res.posicion) l.push({ a: res.posicion.desde, b: ult.time, pa: res.posicion.entrada, pb: ult.close, abierta: true });
      App.dibujo.agregar({ tipo: 'ops', lista: l });
    }
    if (res.posicion?.stop) App.dibujo.nivel(res.posicion.stop, App.COLORES.baja, 'Stop de hoy');
    if (res.posicion?.objetivo) App.dibujo.nivel(res.posicion.objetivo, App.COLORES.sube, 'Objetivo');
  }
  function leerRiesgo() {
    const n = (id) => { const x = parseFloat($(id).value); return isFinite(x) && x > 0 ? x : null; };
    est.stop = n('lab-stop'); est.tp = n('lab-tp'); est.movil = n('lab-movil');
    const com = parseFloat($('lab-com').value);
    return isFinite(com) && com >= 0 ? com / 100 : App.comision();
  }

  // saca los paneles que abrio la ultima prueba (la curva y sus indicadores)
  function soltar() { panelesPropios.forEach((u) => App.quitarIndicador(u)); panelesPropios = []; App.quitarCurva(); }
  function probar() {
    const v = App.estado.velas;
    if (!v.length) { $('lab-res').innerHTML = '<p class="vacio">Elegí un instrumento con histórico.</p>'; return null; }
    const comision = leerRiesgo();
    const desde = App.visibles()[0].time;
    const res = E.correr(v, est, { comision, desde, porAnio: App.porAnio() });
    const nombre = $('lab-preset').value === 'propia' ? 'Estrategia propia' : est.nombre;
    const ts = App.grafico.timeScale(), rango = ts.getVisibleLogicalRange();
    App.dibujo.limpiar();
    trazar(est, res);
    // con muchas operaciones los carteles se pisan: quedan solo las flechas
    App.dibujo.agregarMarcas(res.marcas.length > 20 ? res.marcas.map((x) => ({ ...x, text: '' })) : res.marcas);
    App.mostrarCurva(res, nombre);
    if (rango) ts.setVisibleLogicalRange(rango); // que la prueba no corra el periodo que se probo
    $('lab-res').innerHTML = resumenHTML(res, comision);
    return { res, nombre, comision };
  }

  function resumenHTML(res, comision) {
    const m = res.m;
    const c = (x) => x == null ? '' : x >= 0 ? 'sube' : 'baja';
    const tarjeta = (t, val, cl = '', sub = '') => `<div class="met"><span>${t}</span><b class="${cl}">${val}</b>${sub ? `<small>${sub}</small>` : ''}</div>`;
    const factor = m.factor == null ? '—' : m.factor === Infinity ? '∞' : fmt(m.factor, 2);
    const ops = res.ops.slice(-8).reverse().map((o) => `<tr><td>${fechaCorta(o.desde)}</td><td>${fechaCorta(o.hasta)}</td><td class="${c(o.ret)}">${pct(o.ret * 100)}</td><td>${MOTIVO[o.motivo]}</td></tr>`).join('');
    const gana = m.retorno > m.bh;
    const anios = (res.anios || []).slice(-8);
    const tablaAnios = anios.length > 1 ? `<table class="ops"><thead><tr><th>Año</th><th>Estrategia</th><th>Mantener</th></tr></thead><tbody>${anios.map((a) => `<tr><td>${a.anio}</td><td class="${c(a.estrategia)}">${pct(a.estrategia * 100)}</td><td class="${c(a.mantener)}">${pct(a.mantener * 100)}</td></tr>`).join('')}</tbody></table>` : '';
    return `<p class="res-intro">Período: desde el ${fechaCorta(res.desde)} · comisión ${fmt(comision * 100, 2)}% por operación${res.abierta ? ' · <b>posición abierta al final</b>' : ''}</p>
      <div class="metricas">
        ${tarjeta('Resultado', pct(m.retorno * 100), c(m.retorno), m.anual != null ? `${pct(m.anual * 100)} anual` : '')}
        ${tarjeta('Comprar y mantener', pct(m.bh * 100), c(m.bh), m.bhAnual != null ? `${pct(m.bhAnual * 100)} anual` : '')}
        ${tarjeta('Operaciones', m.operaciones, '', m.duracion != null ? `${fmt(m.duracion, 0)} velas en promedio` : '')}
        ${tarjeta('Aciertos', m.aciertos == null ? '—' : fmt(m.aciertos * 100, 0) + '%')}
        ${tarjeta('Factor de beneficio', factor, m.factor > 1 ? 'sube' : m.factor != null ? 'baja' : '', 'ganancias / pérdidas')}
        ${tarjeta('Peor caída', pct(m.caida * 100), 'baja', m.bhCaida != null ? `mantener: ${pct(m.bhCaida * 100)}` : 'desde un máximo')}
        ${tarjeta('Ratio de Sharpe', m.sharpe == null ? '—' : fmt(m.sharpe, 2), '', m.bhSharpe != null ? `mantener: ${fmt(m.bhSharpe, 2)}` : 'retorno por riesgo')}
        ${tarjeta('Tiempo invertido', fmt(m.exposicion * 100, 0) + '%')}
        ${tarjeta('Ganancia media', m.ganPromedio == null ? '—' : pct(m.ganPromedio * 100), 'sube')}
        ${tarjeta('Pérdida media', m.perdPromedio == null ? '—' : pct(m.perdPromedio * 100), 'baja')}
      </div>
      <p class="res-veredicto">${m.operaciones === 0 ? 'La regla no generó operaciones en este período: probá otro rango o aflojá las condiciones.' : gana ? 'En este período la estrategia le ganó a quedarse comprado.' : 'En este período quedarse comprado rindió más.'}${m.cerradas > 1 && m.sinMejor != null && m.retorno > 0 && m.sinMejor < m.retorno * 0.5 ? ` Ojo: sin su mejor operación el resultado baja a ${pct(m.sinMejor * 100)}.` : ''}${m.operaciones && m.cerradas < 10 ? ` Son solo ${m.cerradas} operaciones cerradas: muy pocas para confiar en el resultado.` : ''}</p>
      ${tablaAnios}
      ${ops ? `<table class="ops"><thead><tr><th>Entrada</th><th>Salida</th><th>Result.</th><th>Motivo</th></tr></thead><tbody>${ops}</tbody></table>` : ''}
      <p class="nota">Simulación con precios pasados: no incluye impuestos ni deslizamiento, y que una regla haya funcionado no asegura que vuelva a funcionar.</p>`;
  }

  // valores iniciales
  cargarPreset('medias');
  document.addEventListener('instrumento-cargado', () => { $('lab-com').value = fmt(App.comision() * 100, 2).replace(',', '.'); $('lab-res').innerHTML = ''; });

  return { verPestana, cargarPreset, usar, probar, soltar, trazar, resumenHTML, MOTIVO, get estrategia() { return est; } };
})();
