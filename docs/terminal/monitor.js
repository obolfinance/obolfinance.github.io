// Espacio "Monitor": varios paneles a la vez, conectados entre si. Tocar un
// instrumento en cualquier panel lo muestra en el grafico del Monitor;
// "abrir" lo lleva a la terminal. Tambien la barra de espacios de abajo y el
// buscador de comandos (Ctrl+K o la tecla `).
'use strict';

const Monitor = (() => {
  const $ = (id) => document.getElementById(id);
  const LC = window.LightweightCharts;
  const { fmt, pct, claseVar, decimales, nombreSym } = App;
  const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const compacto = (n) => !n ? '—' : n >= 1e12 ? fmt(n / 1e12, 1) + ' B' : n >= 1e9 ? fmt(n / 1e9, 1) + ' mil M' : n >= 1e6 ? fmt(n / 1e6, 1) + ' M' : n >= 1e3 ? fmt(n / 1e3, 1) + ' mil' : fmt(n, 0);
  const DIA = 86400;
  const hoyUTC = () => Math.floor(Date.now() / 1000 / DIA) * DIA;

  // ---------------- listas del monitor de cotizaciones ----------------
  const LISTAS_BASE = {
    favs: { nombre: '★ Favoritos' },
    lider: { nombre: 'Panel líder', items: [...PANEL_LIDER].sort().map((sym) => ({ tipo: 'stocks', sym })) },
    bonos: { nombre: 'Bonos US$', items: ['AL29D', 'AL30D', 'AL35D', 'AE38D', 'AL41D', 'GD29D', 'GD30D', 'GD35D', 'GD38D', 'GD41D', 'GD46D'].map((sym) => ({ tipo: 'bonds', sym })) },
    cedears: { nombre: 'CEDEARs', items: ['AAPL', 'MSFT', 'NVDA', 'GOOGL', 'AMZN', 'META', 'TSLA', 'MELI', 'VIST', 'KO', 'SPY', 'QQQ'].map((sym) => ({ tipo: 'cedears', sym })) },
    mundo: { nombre: 'Mundo', items: ['SP500', 'XYZ100', 'JP225', 'GOLD', 'SILVER', 'CL', 'BRENTOIL', 'COPPER', 'EUR', 'JPY', 'TLT', 'EWZ'].map((sym) => ({ tipo: 'mundo', sym })) },
    cripto: { nombre: 'Cripto', items: Datos.CRIPTOS.map((sym) => ({ tipo: 'cripto', sym })) },
  };
  const cfg = {
    listas: {}, propias: [], lista: 'favs', sel: { tipo: 'stocks', sym: 'GGAL' }, rango: '6M',
    activos: { univ: 'stocks', orden: 'monto' }, espacio: 'terminal',
    ...App.leer('obol-monitor', {}),
  };
  const guardar = () => App.escribir('obol-monitor', cfg);
  const nombreLista = (id) => (LISTAS_BASE[id] ? LISTAS_BASE[id].nombre : (cfg.propias.find((p) => p.id === id) || {}).nombre || id);
  function itemsLista(id) {
    if (id === 'favs') return App.estado.favs;
    if (!cfg.listas[id]) cfg.listas[id] = LISTAS_BASE[id] ? LISTAS_BASE[id].items.map((x) => ({ ...x })) : [];
    return cfg.listas[id];
  }
  const idsListas = () => [...Object.keys(LISTAS_BASE), ...cfg.propias.map((p) => p.id)];

  // nombre de la empresa, si lo sabemos
  const SP = new Map(SP500.empresas.map((e) => [e[0].replace('.', ''), e[1]]));
  function nombreDe(tipo, sym) {
    if (tipo === 'stocks') return (CLASIF_AR[sym] || [])[2] || '';
    if (tipo === 'cedears' || tipo === 'eeuu') return SP.get(sym) || (CLASIF_CEDEAR[sym] || [])[2] || '';
    if (tipo === 'indices') return Datos.INDICES[sym] || '';
    if (tipo === 'ratio') return 'Ratio';
    return '';
  }
  const etiqueta = (tipo, sym) => nombreSym(tipo, sym);

  // grafiquito en linea (SVG) para las tablas
  function spark(vals, { invertido = false, w = 86, h = 22 } = {}) {
    if (!vals || vals.length < 2) return '<span class="apag">—</span>';
    const mn = Math.min(...vals), mx = Math.max(...vals), r = mx - mn || 1;
    const pts = vals.map((v, i) => `${(i / (vals.length - 1) * w).toFixed(1)},${(h - 1 - (v - mn) / r * (h - 2)).toFixed(1)}`).join(' ');
    const sube = vals[vals.length - 1] >= vals[0];
    const color = sube !== invertido ? 'var(--sube)' : 'var(--baja)';
    return `<svg class="spark" viewBox="0 0 ${w} ${h}" width="${w}" height="${h}" aria-hidden="true"><polyline points="${pts}" fill="none" stroke="${color}" stroke-width="1.4" stroke-linejoin="round"/></svg>`;
  }

  // ---------------- dolar CCL para pasar a dolares ----------------
  let ccl = null;
  async function contextoCCL() {
    if (ccl && Date.now() - ccl.t < 120000) return ccl;
    const [hist, dol] = await Promise.all([Datos.cclHistorico(), Datos.dolares().catch(() => [])]);
    const hoy = (dol.find((d) => d.casa === 'contadoconliqui') || {}).venta || hist[hist.length - 1].valor;
    const previos = hist.filter((x) => x.time < hoyUTC());
    ccl = { t: Date.now(), hist, hoy, ayer: previos.length ? previos[previos.length - 1].valor : hoy };
    return ccl;
  }
  function cclAl(t) {
    const h = ccl.hist;
    let lo = 0, hi = h.length - 1, r = null;
    while (lo <= hi) { const m = (lo + hi) >> 1; if (h[m].time <= t + DIA - 1) { r = h[m].valor; lo = m + 1; } else hi = m - 1; }
    return r;
  }

  // ======================= ESTRUCTURA =======================
  const PANELES_HTML = `
    <section class="mp mp-graf" aria-label="Gráfico">
      <header class="mp-cab"><h2>Gráfico</h2><b id="mg-sym"></b><span class="mp-nombre" id="mg-nombre"></span>
        <span class="mp-precio" id="mg-precio"></span>
        <span class="mp-acc"><span class="grupo" id="mg-rango">${['1M', '3M', '6M', '1A', '5A', 'Todo'].map((r) => `<button data-rango="${r}">${r}</button>`).join('')}</span>
        <button class="mp-link" id="mg-abrir" type="button">Abrir en la terminal ↗</button></span></header>
      <div class="mp-cuerpo mg-cuerpo"><div class="mg-lienzo" id="mg-lienzo"></div><div class="mg-pie" id="mg-pie"></div></div>
    </section>
    <section class="mp mp-cot" aria-label="Monitor de cotizaciones">
      <header class="mp-cab"><h2>Monitor de cotizaciones</h2></header>
      <div class="mp-tabs" id="mc-tabs" role="tablist"></div>
      <div class="mp-cuerpo" id="mc-tabla"></div>
      <form class="mp-agregar" id="mc-form"><input id="mc-nuevo" placeholder="Agregar a la lista: GGAL, AL30D, AAPL, BTC, AL30/AL30D…" aria-label="Agregar instrumento" autocomplete="off"><button class="enviar sec">Agregar</button></form>
    </section>
    <section class="mp mp-macro" aria-label="Macro Argentina">
      <header class="mp-cab"><h2>Macro Argentina</h2><span class="mp-nombre">últimos 12 meses</span></header>
      <div class="mp-cuerpo" id="mm-cuerpo"><p class="vacio">Cargando indicadores…</p></div>
    </section>
    <section class="mp mp-mundo" aria-label="Mercados del mundo">
      <header class="mp-cab"><h2>Mercados del mundo</h2><span class="mp-nombre">en US$ · día y en el año</span></header>
      <div class="mp-cuerpo" id="mw-cuerpo"><p class="vacio">Cargando…</p></div>
    </section>
    <section class="mp mp-act" aria-label="Más operados">
      <header class="mp-cab"><h2>Ranking</h2>
        <span class="mp-acc"><span class="grupo" id="ma-orden">${[['monto', 'Más operados'], ['suben', 'Suben'], ['bajan', 'Bajan']].map(([k, n]) => `<button data-orden="${k}">${n}</button>`).join('')}</span>
        <select id="ma-univ" aria-label="Universo">${[['stocks', 'Acciones'], ['cedears', 'CEDEARs'], ['bonds', 'Bonos'], ['ons', 'ONs'], ['eeuu', 'EEUU'], ['cripto', 'Cripto']].map(([k, n]) => `<option value="${k}">${n}</option>`).join('')}</select></span></header>
      <div class="mp-cuerpo" id="ma-tabla"></div>
    </section>
    <section class="mp mp-mapa" aria-label="Mapa del panel líder">
      <header class="mp-cab"><h2>Mapa · panel líder</h2><span class="mp-nombre">hoy</span><span class="mp-acc"><button class="mp-link" id="mp-mapa-abrir" type="button">Mapa completo ↗</button></span></header>
      <div class="mp-cuerpo"><div class="mini-mapa" id="mini-mapa"></div></div>
    </section>`;

  let armado = false;
  function armar() {
    if (armado) return;
    armado = true;
    $('monitor').innerHTML = PANELES_HTML;
    $('mg-rango').addEventListener('click', (e) => { const b = e.target.closest('[data-rango]'); if (b) { cfg.rango = b.dataset.rango; guardar(); pintarGrafico(); } });
    $('mg-abrir').addEventListener('click', () => abrirEnTerminal(cfg.sel.tipo, cfg.sel.sym));
    $('mp-mapa-abrir').addEventListener('click', () => Mercado.abrir('mapa'));
    $('mc-tabs').addEventListener('click', clicTabs);
    $('mc-tabs').addEventListener('dblclick', renombrarLista);
    $('mc-form').addEventListener('submit', agregarALista);
    $('ma-orden').addEventListener('click', (e) => { const b = e.target.closest('[data-orden]'); if (b) { cfg.activos.orden = b.dataset.orden; guardar(); pintarActivos(); } });
    $('ma-univ').addEventListener('change', (e) => { cfg.activos.univ = e.target.value; guardar(); pintarActivos(); });
    // tocar una fila la muestra en el grafico; el boton de abrir la lleva a la terminal
    $('monitor').addEventListener('click', (e) => {
      const q = e.target.closest('[data-quitar]');
      if (q) { quitarDeLista(q.dataset.quitar); return; }
      const ab = e.target.closest('[data-abrir]');
      if (ab) { const [t, ...s] = ab.dataset.abrir.split(':'); abrirEnTerminal(t, s.join(':')); return; }
      const f = e.target.closest('[data-sel]');
      if (f) { const [t, ...s] = f.dataset.sel.split(':'); seleccionar(t, s.join(':')); }
    });
    $('monitor').addEventListener('dblclick', (e) => {
      const f = e.target.closest('[data-sel]');
      if (f) { const [t, ...s] = f.dataset.sel.split(':'); abrirEnTerminal(t, s.join(':')); }
    });
    new ResizeObserver(() => { if (cfg.espacio === 'monitor') pintarMiniMapa(); }).observe($('mini-mapa'));
  }

  // ======================= ESPACIOS =======================
  function mostrar(espacio) {
    cfg.espacio = espacio; guardar();
    const enMonitor = espacio === 'monitor';
    if (enMonitor) armar();
    $('monitor').hidden = !enMonitor;
    document.querySelector('.tablero').hidden = enMonitor;
    document.querySelectorAll('#espacios [data-espacio]').forEach((b) => b.setAttribute('aria-selected', String(b.dataset.espacio === espacio)));
    if (enMonitor) pintarTodo(true);
  }
  function abrirEnTerminal(tipo, sym) {
    mostrar('terminal');
    if (!$('esp').hidden) Mercado.cerrar();
    App.cargar(tipo, sym);
  }
  $('espacios').addEventListener('click', (e) => {
    const b = e.target.closest('[data-espacio]');
    if (b) mostrar(b.dataset.espacio);
    if (e.target.closest('#abrir-paleta')) abrirPaleta();
  });

  function pintarTodo(recargar = false) {
    pintarListas(); pintarActivos(); pintarMiniMapa();
    if (recargar) { pintarGrafico(); pintarMacro(); pintarMundo(); }
  }
  document.addEventListener('paneles', () => { if (cfg.espacio === 'monitor') { pintarTablaLista(); pintarActivos(); pintarMiniMapa(); pintarCabeceraGrafico(); } });
  document.addEventListener('favoritos', () => { if (cfg.espacio === 'monitor' && cfg.lista === 'favs') pintarTablaLista(); });
  // cripto en vivo: se actualizan solo las celdas que cambian
  document.addEventListener('precio', (e) => {
    if (cfg.espacio !== 'monitor' || !e.detail) return;
    const t = e.detail;
    document.querySelectorAll(`#monitor [data-vivo="cripto:${t.sym}"]`).forEach((fila) => actualizarFila(fila, t.precio, t.var));
    if (cfg.sel.tipo === 'cripto' && cfg.sel.sym === t.sym) pintarCabeceraGrafico();
  });

  // ======================= GRAFICO =======================
  let grafico = null, serie = null, cargaGraf = 0;
  const DIAS_RANGO = { '1M': 31, '3M': 92, '6M': 183, '1A': 366, '5A': 1830, Todo: Infinity };
  function seleccionar(tipo, sym) {
    cfg.sel = { tipo, sym }; guardar();
    document.querySelectorAll('#monitor .sel').forEach((x) => x.classList.remove('sel'));
    document.querySelectorAll(`#monitor [data-sel="${CSS.escape(tipo + ':' + sym)}"]`).forEach((x) => x.classList.add('sel'));
    pintarGrafico();
  }
  function pintarCabeceraGrafico() {
    const { tipo, sym } = cfg.sel;
    $('mg-sym').textContent = etiqueta(tipo, sym);
    $('mg-nombre').textContent = nombreDe(tipo, sym);
    const c = App.cotizacion(tipo, sym);
    $('mg-precio').innerHTML = c ? `${fmt(c.precio, decimales(c.precio))} <span class="${claseVar(c.var)}">${pct(c.var)}</span>` : '';
  }
  async function pintarGrafico() {
    const { tipo, sym } = cfg.sel;
    document.querySelectorAll('#mg-rango button').forEach((b) => b.classList.toggle('activo', b.dataset.rango === cfg.rango));
    pintarCabeceraGrafico();
    if (!grafico) {
      grafico = LC.createChart($('mg-lienzo'), {
        autoSize: true,
        layout: { background: { type: 'solid', color: 'transparent' }, textColor: '#9aa0c8', fontFamily: 'Nunito, system-ui, sans-serif' },
        grid: { vertLines: { color: 'rgba(38,42,82,.5)' }, horzLines: { color: 'rgba(38,42,82,.5)' } },
        rightPriceScale: { borderVisible: false }, timeScale: { borderVisible: false },
        crosshair: { mode: 0 }, handleScroll: false, handleScale: false,
      });
    }
    const n = ++cargaGraf;
    $('mg-pie').textContent = 'Cargando…';
    let v;
    try {
      v = tipo === 'ratio' ? await App.historicoRatio(sym) : await Datos.historico(tipo, sym, tipo === 'cripto' ? '1d' : null);
    } catch (_) { v = []; }
    if (n !== cargaGraf) return;
    const desde = Date.now() / 1000 - DIAS_RANGO[cfg.rango] * DIA;
    const d = v.filter((x) => x.time >= desde && x.close > 0);
    if (serie) { grafico.removeSeries(serie); serie = null; }
    if (d.length < 2) { $('mg-pie').textContent = 'Sin historia para este instrumento.'; return; }
    const sube = d[d.length - 1].close >= d[0].close;
    serie = grafico.addAreaSeries({
      lineColor: sube ? '#2bc48a' : '#f0566c', lineWidth: 2,
      topColor: sube ? 'rgba(43,196,138,.28)' : 'rgba(240,86,108,.28)', bottomColor: 'rgba(0,0,0,0)',
      priceLineVisible: true, lastValueVisible: true,
    });
    serie.setData(d.map((x) => ({ time: x.time, value: x.close })));
    grafico.timeScale().fitContent();
    const max = Math.max(...d.map((x) => x.high || x.close)), min = Math.min(...d.map((x) => x.low || x.close));
    const r = (d[d.length - 1].close / d[0].close - 1) * 100;
    $('mg-pie').innerHTML = `${cfg.rango === 'Todo' ? 'Toda la historia' : 'Últimos ' + cfg.rango}: <b class="${claseVar(r)}">${pct(r)}</b> · máximo ${fmt(max, decimales(max))} · mínimo ${fmt(min, decimales(min))}${v.fuente ? ` · ${esc(v.fuente)}` : ''} · doble clic en cualquier fila para abrirla en la terminal`;
  }

  // ======================= MONITOR DE COTIZACIONES =======================
  function pintarListas() {
    const ids = idsListas();
    if (!ids.includes(cfg.lista)) cfg.lista = 'favs';
    $('mc-tabs').innerHTML = ids.map((id) => `<button role="tab" data-lista="${id}" aria-selected="${id === cfg.lista}" title="${cfg.propias.some((p) => p.id === id) ? 'Doble clic para renombrar' : ''}">${esc(nombreLista(id))}</button>`).join('')
      + '<button class="mp-tab-mas" data-lista="+" title="Nueva lista" aria-label="Nueva lista">+</button>';
    pintarTablaLista();
  }
  function clicTabs(e) {
    const b = e.target.closest('[data-lista]');
    if (!b) return;
    if (b.dataset.lista === '+') {
      const id = 'p' + Date.now().toString(36);
      cfg.propias.push({ id, nombre: 'Lista ' + (cfg.propias.length + 1) });
      cfg.listas[id] = [];
      cfg.lista = id;
    } else cfg.lista = b.dataset.lista;
    guardar(); pintarListas();
    if (b.dataset.lista === '+') $('mc-nuevo').focus();
  }
  function renombrarLista(e) {
    const b = e.target.closest('[data-lista]');
    const p = b && cfg.propias.find((x) => x.id === b.dataset.lista);
    if (!p) return;
    const nuevo = window.prompt('Nombre de la lista (vacío para borrarla):', p.nombre);
    if (nuevo === null) return;
    if (!nuevo.trim()) { cfg.propias = cfg.propias.filter((x) => x !== p); delete cfg.listas[p.id]; cfg.lista = 'favs'; } else p.nombre = nuevo.trim().slice(0, 24);
    guardar(); pintarListas();
  }
  function pintarTablaLista() {
    if (!armado) return;
    const items = itemsLista(cfg.lista);
    const bid = !['cripto'].includes(cfg.lista);
    $('mc-tabla').innerHTML = items.length ? `<table class="tabla compacta"><thead><tr><th>Ticker</th><th>Último</th><th>Var.</th>${bid ? '<th class="pv">Compra</th><th class="pv">Venta</th>' : ''}<th>Monto</th><th></th></tr></thead><tbody>
      ${items.map((x) => {
    const c = App.cotizacion(x.tipo, x.sym) || {};
    const clave = `${x.tipo}:${x.sym}`;
    return `<tr data-sel="${esc(clave)}" data-vivo="${esc(clave)}" class="${cfg.sel.tipo === x.tipo && cfg.sel.sym === x.sym ? 'sel' : ''}" tabindex="0">
          <td><b>${esc(etiqueta(x.tipo, x.sym))}</b><small class="mp-sub">${esc(nombreDe(x.tipo, x.sym))}</small></td>
          <td class="p">${c.precio ? fmt(c.precio, decimales(c.precio)) : '—'}</td><td class="c ${claseVar(c.var)}">${pct(c.var)}</td>
          ${bid ? `<td class="pv">${c.compra > 0 ? fmt(c.compra, decimales(c.compra)) : '—'}</td><td class="pv">${c.venta > 0 ? fmt(c.venta, decimales(c.venta)) : '—'}</td>` : ''}
          <td>${c.monto ? compacto(c.monto) : '—'}</td>
          <td class="mp-quitar"><button type="button" data-quitar="${esc(clave)}" aria-label="Quitar ${esc(x.sym)} de la lista" title="Quitar">×</button></td></tr>`;
  }).join('')}</tbody></table>` : `<p class="vacio">${cfg.lista === 'favs' ? 'Todavía no tenés favoritos: agregalos acá abajo o con la ★ de la terminal.' : 'Lista vacía: agregá instrumentos acá abajo.'}</p>`;
    // los precios que cambiaron desde la ultima vez parpadean
    document.querySelectorAll('#mc-tabla [data-vivo]').forEach((fila) => {
      const p = (App.cotizacion(...partir(fila.dataset.vivo)) || {}).precio;
      const antes = precioPrevio.get(fila.dataset.vivo);
      if (antes && p && p !== antes) destellar(fila, p > antes);
      if (p) precioPrevio.set(fila.dataset.vivo, p);
    });
  }
  const partir = (clave) => { const [t, ...s] = clave.split(':'); return [t, s.join(':')]; };
  const precioPrevio = new Map();
  function destellar(fila, sube) {
    fila.classList.remove('flash-sube', 'flash-baja');
    void fila.offsetWidth; // reinicia la animacion
    fila.classList.add(sube ? 'flash-sube' : 'flash-baja');
  }
  function actualizarFila(fila, precio, v) {
    const p = fila.querySelector('.p'), c = fila.querySelector('.c');
    if (!p) return;
    const antes = precioPrevio.get(fila.dataset.vivo);
    p.textContent = fmt(precio, decimales(precio));
    if (c) { c.textContent = pct(v); c.className = 'c ' + claseVar(v); }
    if (antes && antes !== precio) destellar(fila, precio > antes);
    precioPrevio.set(fila.dataset.vivo, precio);
  }
  // Acepta un ticker, un nombre conocido o un ratio "A/B".
  function resolver(texto) {
    const q = texto.trim();
    if (q.includes('/')) {
      const [a, b] = q.split('/').map((x) => App.buscarSimbolo(x.trim()));
      return a && b ? { tipo: 'ratio', sym: App.symRatio(a, b) } : null;
    }
    return App.buscarSimbolo(q) || buscarPorNombre(q)[0] || null;
  }
  function agregarALista(e) {
    e.preventDefault();
    const inp = $('mc-nuevo');
    const x = resolver(inp.value);
    if (!x) { inp.classList.add('error'); inp.title = 'No encontré ese instrumento'; return; }
    inp.classList.remove('error'); inp.value = '';
    if (cfg.lista === 'favs') App.alternarFav(x.tipo, x.sym, true);
    else {
      const l = itemsLista(cfg.lista);
      if (!l.some((y) => y.tipo === x.tipo && y.sym === x.sym)) l.push(x);
      guardar();
    }
    pintarTablaLista();
    seleccionar(x.tipo, x.sym);
  }
  function quitarDeLista(clave) {
    const [tipo, sym] = partir(clave);
    if (cfg.lista === 'favs') App.alternarFav(tipo, sym, false);
    else { cfg.listas[cfg.lista] = itemsLista(cfg.lista).filter((y) => !(y.tipo === tipo && y.sym === sym)); guardar(); }
    pintarTablaLista();
  }

  // ======================= RANKING =======================
  const esEspecieDolar = (lista, f) => (/[DC]$/.test(f.sym) && lista.some((g) => g.sym === f.sym.slice(0, -1)))
    || (/D$/.test(f.sym) && lista.some((g) => g !== f && g.sym.slice(0, 3) === f.sym.slice(0, 3) && g.precio > f.precio * 100));
  function pintarActivos() {
    if (!armado) return;
    const { univ, orden } = cfg.activos;
    $('ma-univ').value = univ;
    document.querySelectorAll('#ma-orden button').forEach((b) => b.classList.toggle('activo', b.dataset.orden === orden));
    const lista = App.estado.paneles[univ] || [];
    let filas = lista.filter((f) => f.precio > 0 && f.var != null && (univ === 'cripto' || !esEspecieDolar(lista, f)));
    const hayMonto = filas.some((f) => f.monto > 0);
    let aviso = '';
    if (orden === 'monto') {
      if (hayMonto) filas.sort((a, b) => b.monto - a.monto);
      else { filas.sort((a, b) => Math.abs(b.var) - Math.abs(a.var)); aviso = 'Todavía no hay volumen hoy: ordenado por la variación más grande.'; }
    } else {
      // las que casi no operan pueden tener variaciones de un solo trade
      if (hayMonto) { const umbral = [...filas].sort((a, b) => b.monto - a.monto)[Math.min(40, filas.length - 1)]?.monto || 0; filas = filas.filter((f) => f.monto >= umbral); }
      filas.sort((a, b) => (orden === 'suben' ? b.var - a.var : a.var - b.var));
    }
    filas = filas.slice(0, 25);
    $('ma-tabla').innerHTML = !filas.length ? '<p class="vacio">Cargando el panel…</p>' : `${aviso ? `<p class="esp-nota mp-aviso">${aviso}</p>` : ''}
      <table class="tabla compacta"><thead><tr><th>Ticker</th><th>Último</th><th>Var.</th><th>Monto</th><th></th></tr></thead><tbody>
      ${filas.map((f) => { const clave = `${univ}:${f.sym}`; return `<tr data-sel="${esc(clave)}" data-vivo="${esc(clave)}" tabindex="0" class="${cfg.sel.tipo === univ && cfg.sel.sym === f.sym ? 'sel' : ''}">
        <td><b>${esc(etiqueta(univ, f.sym))}</b><small class="mp-sub">${esc(nombreDe(univ, f.sym))}</small></td>
        <td class="p">${fmt(f.precio, decimales(f.precio))}</td><td class="c ${claseVar(f.var)}">${pct(f.var)}</td><td>${f.monto ? compacto(f.monto) : '—'}</td>
        <td class="mp-quitar"><button type="button" data-abrir="${esc(clave)}" title="Abrir en la terminal" aria-label="Abrir ${esc(f.sym)} en la terminal">↗</button></td></tr>`; }).join('')}</tbody></table>`;
  }

  // ======================= MINI MAPA =======================
  function pintarMiniMapa() {
    const caja = $('mini-mapa');
    if (!caja || !armado || cfg.espacio !== 'monitor') return;
    const lista = App.estado.paneles.stocks || [];
    const filas = lista.filter((f) => PANEL_LIDER.has(f.sym) && f.precio > 0);
    if (!filas.length) { caja.innerHTML = '<p class="vacio">Cargando…</p>'; return; }
    const hayMonto = filas.some((f) => f.monto > 0);
    const total = filas.reduce((s, f) => s + (f.monto || 0), 0);
    const items = filas.map((f) => ({ ...f, v: hayMonto ? Math.max(f.monto || 0, total * 0.01) : 1 })).sort((a, b) => b.v - a.v);
    const W = caja.clientWidth, H = caja.clientHeight;
    caja.innerHTML = Mercado.treemap(items, 0, 0, W, H).map((r) => {
      const f = Math.max(9, Math.min(22, Math.sqrt(r.w * r.h) / 4.5, r.w / (r.sym.length * 0.7)));
      return `<button class="mapa-celda" data-sel="stocks:${esc(r.sym)}" style="left:${r.x}px;top:${r.y}px;width:${r.w}px;height:${r.h}px;background:${Mercado.colorVar(r.var, 3)}" title="${esc(r.sym)} ${pct(r.var)}">
        ${r.w > 26 && r.h > 14 ? `<b style="font-size:${f.toFixed(1)}px">${esc(r.sym)}</b>` : ''}${r.w > 44 && r.h > f + 16 ? `<small>${pct(r.var)}</small>` : ''}</button>`;
    }).join('');
  }

  // ======================= MERCADOS DEL MUNDO =======================
  // Precio, dia y tendencia salen de Hyperliquid (contratos perpetuos que
  // siguen a cada indice, materia prima o moneda; operan 24/7). Su historia
  // arranca en marzo de 2026: mientras no llegue al 1 de enero, el rendimiento
  // del año sale del CEDEAR del ETF que lo replica, pasado a dolares con el CCL.
  // [nombre, CEDEAR del ETF o null, mercado de Hyperliquid o null]
  const MUNDO = [
    ['Estados Unidos', [['S&P 500', 'SPY', 'SP500'], ['Nasdaq 100', 'QQQ', 'XYZ100'], ['Dow Jones', 'DIA', null], ['Russell 2000', 'IWM', null], ['Bonos del Tesoro 20+ años', null, 'TLT']]],
    ['Resto del mundo', [['Mundo', 'ACWI', null], ['Emergentes', 'EEM', null], ['Brasil', 'EWZ', 'EWZ'], ['Japón (Nikkei)', 'EWJ', 'JP225'], ['China', 'FXI', null], ['Corea', null, 'KR200'], ['India', null, 'NIFTY']]],
    ['Materias primas', [['Oro', 'GLD', 'GOLD'], ['Plata', 'SLV', 'SILVER'], ['Petróleo WTI', 'USO', 'CL'], ['Cobre', null, 'COPPER']]],
    ['Monedas', [['Euro (EUR/USD)', null, 'EUR'], ['Dólar/yen (USD/JPY)', null, 'JPY']]],
  ];
  let mundoCache = null;
  // Cada dato del panel espera como mucho unos segundos: si una fuente tarda,
  // esa celda queda en "—" y el resto se muestra igual.
  const conLimite = (p, ms, siNo) => Promise.race([p, new Promise((r) => setTimeout(() => r(siNo), ms))]);
  async function pintarMundo() {
    if (mundoCache && Date.now() - mundoCache.t < 600000) { $('mw-cuerpo').innerHTML = mundoCache.html; return; }
    try {
      await contextoCCL();
      const enero = Date.UTC(new Date().getUTCFullYear(), 0, 1) / 1000;
      const vCCL = ccl.hoy / ccl.ayer - 1;
      const cotiz = (tipo, sym) => App.cotizacion(tipo, sym) || {};
      // rendimiento en dolares de un CEDEAR (precio en pesos / CCL)
      async function filaCedear(sym, nombre) {
        const c = cotiz('cedears', sym);
        let v = [];
        try { v = await conLimite(Datos.historico('cedears', sym, null), 12000, []); } catch (_) { /* sin historia */ }
        const ref = [...v].reverse().find((x) => x.time < enero);
        const dia = c.var != null ? ((1 + c.var / 100) / (1 + vCCL) - 1) * 100 : null;
        const anio = ref && c.precio ? ((c.precio / ccl.hoy) / (ref.close / cclAl(ref.time)) - 1) * 100 : null;
        const sp = v.slice(-63).map((x) => x.close / (cclAl(x.time) || ccl.hoy));
        return { clave: `cedears:${sym}`, nombre, sub: `${sym} · CEDEAR`, dia, anio, sp };
      }
      async function filaSerie(clave, nombre, sub, v, actual, varDia, { invertido = false, puntos = false } = {}) {
        const ref = [...v].reverse().find((x) => x.time < enero);
        const valor = (x) => (x.close ?? x.valor);
        const anio = ref && actual != null ? (puntos ? actual - valor(ref) : (actual / valor(ref) - 1) * 100) : null;
        return { clave, nombre, sub, dia: varDia, anio, sp: v.slice(-63).map(valor), invertido, puntos };
      }
      const hl = await conLimite(Datos.panelMundo().catch(() => []), 12000, []);
      async function filaMundo(nombre, ced, coin) {
        const base = ced ? await filaCedear(ced, nombre) : null;
        const vivo = coin && hl.find((f) => f.sym === coin);
        if (!vivo) return base;
        const v = await conLimite(Datos.historico('mundo', coin).catch(() => []), 12000, []);
        const ref = [...v].reverse().find((x) => x.time < enero);
        const anio = ref ? (vivo.precio / ref.close - 1) * 100 : base ? base.anio : null;
        const viaCedear = !ref && base && base.anio != null;
        return {
          clave: `mundo:${coin}`, nombre, dia: vivo.var, anio, sp: v.slice(-63).map((x) => x.close),
          sub: `${fmt(vivo.precio, vivo.precio < 10 ? 4 : 2)} · Hyperliquid${viaCedear ? ` · año vía ${ced}` : ''}`,
        };
      }
      const grupos = (await Promise.all(MUNDO.map(async ([g, l]) => [g, (await Promise.all(l.map(([n, c, h]) => filaMundo(n, c, h)))).filter(Boolean)])))
        .filter(([, filas]) => filas.length);
      // Argentina y cripto
      const merval = cotiz('indices', 'M');
      const [hM, hBTC, hETH, rp] = await Promise.all([
        Datos.historico('indices', 'M', null).catch(() => []), Datos.historico('cripto', 'BTCUSDT', '1d').catch(() => []),
        Datos.historico('cripto', 'ETHUSDT', '1d').catch(() => []), Datos.serieArgDatos('finanzas/indices/riesgo-pais').catch(() => []),
      ].map((p) => conLimite(p, 12000, [])));
      const mervalUSD = hM.map((x) => ({ time: x.time, close: x.close / (cclAl(x.time) || ccl.hoy) }));
      const btc = cotiz('cripto', 'BTCUSDT'), eth = cotiz('cripto', 'ETHUSDT');
      const rpUlt = rp[rp.length - 1], rpPrev = rp[rp.length - 2];
      const arg = [
        await filaSerie('indices:M', 'S&P Merval', merval.precio ? `${fmt(merval.precio, 0)} pts${App.cierreViejo(merval) ? ' · al ' + App.cierreViejo(merval) : ''}` : 'sin dato', mervalUSD,
          merval.precio ? merval.precio / ccl.hoy : null, merval.var != null ? ((1 + merval.var / 100) / (1 + vCCL) - 1) * 100 : null),
        await filaSerie('', 'Dólar CCL', `$ ${fmt(ccl.hoy, 2)}`, ccl.hist.map((x) => ({ time: x.time, close: x.valor })), ccl.hoy, vCCL * 100, { invertido: true }),
        rpUlt ? await filaSerie('', 'Riesgo país', `${fmt(rpUlt.valor, 0)} pb`, rp, rpUlt.valor, rpPrev ? rpUlt.valor - rpPrev.valor : null, { invertido: true, puntos: true }) : null,
      ].filter(Boolean);
      const cripto = [
        await filaSerie('cripto:BTCUSDT', 'Bitcoin', btc.precio ? `US$ ${fmt(btc.precio, 0)}` : 'BTC', hBTC, btc.precio, btc.var),
        await filaSerie('cripto:ETHUSDT', 'Ethereum', eth.precio ? `US$ ${fmt(eth.precio, 0)}` : 'ETH', hETH, eth.precio, eth.var),
      ];
      const todos = [['Argentina', arg], ...grupos, ['Cripto', cripto]];
      const val = (x, puntos, inv) => x == null ? '—' : `<span class="${claseVar(inv ? -x : x)}">${puntos ? (x > 0 ? '+' : '') + fmt(x, 0) + ' pb' : pct(x)}</span>`;
      const html = `<table class="tabla compacta mw"><thead><tr><th>Mercado</th><th>3 meses</th><th>Día</th><th>En el año</th></tr></thead>
        ${todos.map(([g, filas]) => `<tbody><tr class="mw-grupo"><th colspan="4">${esc(g)}</th></tr>
          ${filas.map((f) => `<tr ${f.clave ? `data-sel="${esc(f.clave)}" tabindex="0"` : ''}><td><b>${esc(f.nombre)}</b><small class="mp-sub">${esc(f.sub)}</small></td>
            <td>${spark(f.sp, { invertido: f.invertido })}</td><td>${val(f.dia, f.puntos, f.invertido)}</td><td>${val(f.anio, f.puntos, f.invertido)}</td></tr>`).join('')}</tbody>`).join('')}
        </table><p class="esp-nota mp-aviso">Índices, materias primas y monedas: precio de los contratos perpetuos de Hyperliquid, que operan 24/7 (no es la cotización oficial). Donde no hay contrato, o para el rendimiento del año mientras su historia no llegue a enero, CEDEAR del ETF pasado a dólares con el CCL. Merval en dólares CCL. Riesgo país y CCL en rojo cuando suben.</p>`;
      mundoCache = { t: Date.now(), html };
      if ($('mw-cuerpo')) $('mw-cuerpo').innerHTML = html;
    } catch (e) {
      $('mw-cuerpo').innerHTML = '<p class="vacio">No pude leer las cotizaciones. Probá de nuevo en un rato.</p>';
    }
  }

  // ======================= MACRO ARGENTINA =======================
  async function pintarMacro() {
    const desde = Date.now() / 1000 - 366 * DIA;
    const [infl, ia, rp, ofi, tasa] = await Promise.all([
      Datos.serieArgDatos('finanzas/indices/inflacion'), Datos.serieArgDatos('finanzas/indices/inflacionInteranual'),
      Datos.serieArgDatos('finanzas/indices/riesgo-pais'), Datos.serieArgDatos('cotizaciones/dolares/oficial', 'venta'),
      Datos.serieArgDatos('finanzas/tasas/depositos30Dias'),
    ].map((p) => p.catch(() => [])));
    await contextoCCL().catch(() => null);
    const ccl12 = ccl ? ccl.hist.filter((x) => x.time >= desde) : [];
    // brecha CCL / oficial por fecha
    const ofiPorDia = new Map(ofi.map((x) => [x.time, x.valor]));
    const brecha = ccl12.filter((x) => ofiPorDia.has(x.time)).map((x) => ({ time: x.time, valor: (x.valor / ofiPorDia.get(x.time) - 1) * 100 }));
    const fecha = (t, mes) => new Date(t * 1000).toLocaleDateString('es-AR', mes ? { month: 'short', year: 'numeric', timeZone: 'UTC' } : { day: '2-digit', month: '2-digit', timeZone: 'UTC' });
    const tarjeta = (nombre, serieT, formato, { mensual = false, invertido = false, cambio = 'pct', ventana = desde } = {}) => {
      const s = serieT.filter((x) => x.time >= (mensual ? Date.now() / 1000 - 731 * DIA : ventana));
      if (!s.length) return '';
      const u = s[s.length - 1], p = s[0];
      const dif = cambio === 'pct' ? (u.valor / p.valor - 1) * 100 : u.valor - p.valor;
      // pct: variacion %; pp: puntos porcentuales; abs: en la misma unidad que el dato
      const txtDif = cambio === 'pct' ? pct(dif) : cambio === 'pp' ? `${dif > 0 ? '+' : ''}${fmt(dif, 1)} pp` : `${dif > 0 ? '+' : ''}${formato(dif)}`;
      return `<div class="mm-tarjeta"><div class="mm-cab"><span>${nombre}</span><small>${fecha(u.time, mensual)}</small></div>
        <b>${formato(u.valor)}</b><div class="mm-pie">${spark(s.map((x) => x.valor), { invertido, w: 120, h: 26 })}<small class="${claseVar(invertido ? -dif : dif)}" title="Cambio ${mensual ? 'en 24 meses' : 'en 12 meses'}">${txtDif} <i>${mensual ? '24m' : '12m'}</i></small></div></div>`;
    };
    const ultimoMes = infl.length ? infl[infl.length - 1] : null;
    $('mm-cuerpo').innerHTML = `<div class="mm-grilla">
      ${tarjeta('Inflación mensual', infl, (x) => fmt(x, 1) + '%', { mensual: true, invertido: true, cambio: 'pp' })}
      ${tarjeta('Inflación interanual', ia, (x) => fmt(x, 1) + '%', { mensual: true, invertido: true, cambio: 'pp' })}
      ${tarjeta('Riesgo país', rp, (x) => fmt(x, 0) + ' pb', { invertido: true, cambio: 'abs' })}
      ${tarjeta('Dólar CCL', ccl12, (x) => '$ ' + fmt(x, 0), { invertido: true })}
      ${tarjeta('Brecha CCL / oficial', brecha, (x) => fmt(x, 1) + '%', { invertido: true, cambio: 'pp' })}
      ${tarjeta('Tasa a 30 días (TNA)', tasa.map((x) => ({ ...x, valor: x.valor * 100 })), (x) => fmt(x, 1) + '%', { cambio: 'pp' })}
    </div><p class="esp-nota mp-aviso">Fuentes: INDEC y BCRA vía ArgentinaDatos, DolarApi. ${ultimoMes ? `Último dato de inflación: ${fecha(ultimoMes.time, true)}.` : ''} En rojo lo que empeora.</p>`;
  }

  // ======================= BUSCADOR DE COMANDOS =======================
  // ---- copia de seguridad de la configuracion ----
  // Todo lo que la terminal guarda en el navegador (favoritos, dibujos, listas,
  // alertas, filtros) en un archivo, para pasarlo a otra computadora. Solo las
  // claves de la terminal; los calculos guardados (obol-met-*) se rehacen solos.
  const CLAVES_CONFIG = ['obol-terminal', 'obol-dibujos', 'obol-alertas', 'obol-mapa', 'obol-monitor', 'obol-ahorro', 'obol-agenda', 'obol-scripts'];
  function exportarConfig() {
    const datos = {};
    for (const k of CLAVES_CONFIG) { const v = localStorage.getItem(k); if (v != null) datos[k] = v; }
    const h = new Date(), fecha = `${h.getFullYear()}-${String(h.getMonth() + 1).padStart(2, '0')}-${String(h.getDate()).padStart(2, '0')}`;
    const archivo = JSON.stringify({ app: 'obol-terminal', version: 1, fecha, datos }, null, 1);
    const url = URL.createObjectURL(new Blob([archivo], { type: 'application/json' }));
    const a = document.createElement('a');
    a.href = url; a.download = `obol-terminal-config-${fecha}.json`; a.click();
    setTimeout(() => URL.revokeObjectURL(url), 5000);
  }
  function importarConfig() {
    const inp = document.createElement('input');
    inp.type = 'file'; inp.accept = 'application/json,.json';
    inp.addEventListener('change', async () => {
      const f = inp.files[0];
      if (!f) return;
      try {
        if (f.size > 5e6) throw new Error('grande');
        const j = JSON.parse(await f.text());
        if (j?.app !== 'obol-terminal' || !j.datos || typeof j.datos !== 'object') throw new Error('formato');
        const validas = Object.entries(j.datos).filter(([k, v]) => {
          if (!CLAVES_CONFIG.includes(k) || typeof v !== 'string') return false;
          try { JSON.parse(v); return true; } catch (_) { return false; }
        });
        if (!validas.length) throw new Error('vacio');
        if (!confirm(`Se va a reemplazar tu configuración actual por la del ${String(j.fecha || '').slice(0, 10).split('-').reverse().join('/')} (${validas.length} partes). ¿Seguimos?`)) return;
        for (const [k, v] of validas) localStorage.setItem(k, v);
        location.reload();
      } catch (_) {
        alert('Ese archivo no es una copia de seguridad de la terminal de Obol.');
      }
    });
    inp.click();
  }

  const COMANDOS = [
    ['Exportar mi configuración (copia de seguridad)', 'copia seguridad backup exportar guardar configuracion favoritos dibujos', exportarConfig],
    ['Importar configuración', 'copia seguridad backup importar restaurar configuracion', importarConfig],
    ['Liquidez: Fed, M2 y pesos en la calle', 'liquidez m2 fed balance base monetaria reservas dinero emision', () => Mercado.abrir('liquidez')],
    ['Obol Script: mis indicadores y estrategias', 'script codigo programar indicador propio estrategia editor lenguaje', () => { mostrar('terminal'); Lab.verPestana('scripts'); }],
    ['Ir a la terminal', 'terminal grafico principal', () => mostrar('terminal')],
    ['Ir al Monitor', 'monitor paneles tablero', () => mostrar('monitor')],
    ['Mapa de calor', 'mapa calor heatmap sectores', () => Mercado.abrir('mapa')],
    ['Screener', 'screener filtros buscar rsi medias', () => Mercado.abrir('screener')],
    ['Dólar implícito (MEP y CCL)', 'dolar mep ccl implicito cable', () => Mercado.abrir('dolar')],
    ['Bonos: TIR y curva', 'bonos tir duration curva soberanos', () => Mercado.abrir('bonos')],
    ['Curva en pesos: LECAP, CER y dollar linked', 'lecap boncap boncer cer tasa fija dollar linked inflacion implicita breakeven devaluacion pesos', () => Mercado.abrir('pesos')],
    ['Calendario del inversor', 'calendario agenda indec inflacion ipc fed fomc vencimientos cupones pagos feriados opciones', () => Mercado.abrir('agenda')],
    ['Dónde rinde mi plata', 'plazo fijo tasas bancos billeteras fondos money market mercado pago uala stablecoin usdt rendimiento ahorro donde invierto', () => Mercado.abrir('ahorro')],
    ['Opciones', 'opciones calls puts griegas estrategias', () => Mercado.abrir('opciones')],
    ['Multigráfico', 'multigrafico cuatro graficos', () => Mercado.abrir('multi')],
    ['Correlación', 'correlacion matriz', () => Mercado.abrir('correlacion')],
    ['Estacionalidad', 'estacionalidad meses', () => Mercado.abrir('estacionalidad')],
    ['Alertas de precio', 'alertas avisos notificaciones', () => Mercado.abrir('alertas')],
    ['Comparar y ratios', 'comparar ratio superponer', () => { mostrar('terminal'); $('abrir-comp').click(); }],
    ['Replay', 'replay practicar velas', () => { mostrar('terminal'); $('abrir-replay').click(); }],
    ['Indicadores', 'indicadores rsi macd bollinger', () => { mostrar('terminal'); document.querySelector('[data-abrir-ind], #abrir-ind')?.click(); }],
    ['Ver en dólares CCL', 'usd dolares ccl moneda', () => { mostrar('terminal'); App.setMoneda('USD'); }],
    ['Ver en pesos', 'ars pesos moneda', () => { mostrar('terminal'); App.setMoneda('ARS'); }],
  ];
  const sinAcentos = (s) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
  // instrumentos por ticker o por nombre de la empresa
  function buscarPorNombre(q) {
    const t = sinAcentos(q.trim());
    if (t.length < 3) return [];
    const out = [];
    for (const [sym, [, , nombre]] of Object.entries(CLASIF_AR)) if (sinAcentos(nombre).includes(t)) out.push({ tipo: 'stocks', sym });
    for (const [sym, nombre] of SP) if (sinAcentos(nombre).includes(t)) out.push({ tipo: (App.estado.paneles.cedears || []).some((f) => f.sym === sym) ? 'cedears' : 'eeuu', sym });
    return out;
  }
  function resultados(q) {
    const t = q.trim();
    const out = [];
    if (!t) return COMANDOS.slice(0, 8).map(([n, , fn]) => ({ n, fn, tipo: 'Comando' }));
    const T = t.toUpperCase(), st = sinAcentos(t);
    const vistos = new Set();
    const agregar = (x, prioridad) => {
      const k = x.tipo + ':' + x.sym;
      if (vistos.has(k)) return;
      vistos.add(k);
      out.push({ n: etiqueta(x.tipo, x.sym), sub: nombreDe(x.tipo, x.sym), tipo: App.NOMBRE_TIPO[x.tipo] || x.tipo, x, prioridad });
    };
    if (t.includes('/')) { const r = resolver(t); if (r) agregar(r, 0); }
    const exacto = App.buscarSimbolo(T);
    if (exacto) agregar(exacto, 0);
    for (const tipo of ['stocks', 'cedears', 'bonds', 'letras', 'ons', 'eeuu', 'cripto', 'indices']) {
      for (const f of App.estado.paneles[tipo] || []) if (f.sym.startsWith(T)) agregar({ tipo, sym: f.sym }, 1 + f.sym.length / 100);
    }
    buscarPorNombre(t).forEach((x) => agregar(x, 2));
    const cmds = COMANDOS.filter(([n, k]) => sinAcentos(n + ' ' + k).includes(st)).map(([n, , fn]) => ({ n, fn, tipo: 'Comando', prioridad: 0.5 }));
    return [...out, ...cmds].sort((a, b) => a.prioridad - b.prioridad).slice(0, 12);
  }
  let paletaRes = [], paletaI = 0;
  function abrirPaleta() {
    $('paleta').hidden = false;
    $('paleta-q').value = '';
    pintarPaleta();
    $('paleta-q').focus();
  }
  const cerrarPaleta = () => { $('paleta').hidden = true; };
  function pintarPaleta() {
    paletaRes = resultados($('paleta-q').value);
    paletaI = Math.min(paletaI, Math.max(0, paletaRes.length - 1));
    $('paleta-lista').innerHTML = paletaRes.length ? paletaRes.map((r, i) => `<li role="option" data-i="${i}" aria-selected="${i === paletaI}">
      <b>${esc(r.n)}</b>${r.sub ? `<span>${esc(r.sub)}</span>` : ''}<small>${esc(r.tipo)}</small></li>`).join('')
      : '<li class="vacio">Sin resultados. Probá con un ticker (GGAL), un nombre (Galicia) o una herramienta (bonos).</li>';
  }
  function ejecutar(r) {
    if (!r) return;
    cerrarPaleta();
    if (r.fn) { r.fn(); return; }
    if (cfg.espacio === 'monitor') seleccionar(r.x.tipo, r.x.sym);
    else { if (!$('esp').hidden) Mercado.cerrar(); App.cargar(r.x.tipo, r.x.sym); }
  }
  $('paleta-q').addEventListener('input', () => { paletaI = 0; pintarPaleta(); });
  $('paleta-q').addEventListener('keydown', (e) => {
    if (e.key === 'ArrowDown') { paletaI = Math.min(paletaI + 1, paletaRes.length - 1); pintarPaleta(); e.preventDefault(); }
    else if (e.key === 'ArrowUp') { paletaI = Math.max(paletaI - 1, 0); pintarPaleta(); e.preventDefault(); }
    else if (e.key === 'Enter') { ejecutar(paletaRes[paletaI]); e.preventDefault(); }
    else if (e.key === 'Escape') cerrarPaleta();
  });
  $('paleta-lista').addEventListener('click', (e) => { const li = e.target.closest('[data-i]'); if (li) ejecutar(paletaRes[+li.dataset.i]); });
  $('paleta').addEventListener('click', (e) => { if (e.target === $('paleta')) cerrarPaleta(); });
  document.addEventListener('keydown', (e) => {
    const escribiendo = /^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement?.tagName) || document.activeElement?.isContentEditable;
    if ((e.key === 'k' || e.key === 'K') && (e.ctrlKey || e.metaKey)) { e.preventDefault(); abrirPaleta(); }
    else if (e.key === '`' && !escribiendo) { e.preventDefault(); abrirPaleta(); }
  });

  // arranque: vuelve al espacio donde estabas
  if (cfg.espacio === 'monitor') setTimeout(() => mostrar('monitor'), 0);

  return { mostrar, seleccionar, abrirPaleta };
})();
