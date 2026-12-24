// Pantalla: lista de instrumentos, grafico con indicadores y paneles,
// herramientas de dibujo, cinta de cotizaciones y panel de mercado.
// Expone `App` para el asistente y el laboratorio de estrategias.
'use strict';

const App = (() => {
  const LC = window.LightweightCharts;
  const $ = (id) => document.getElementById(id);
  const COLORES = {
    fondo: '#131530', texto: '#8f93bd', grilla: '#1d2045', linea: '#262a52',
    sube: '#2bc48a', baja: '#f0566c', acento: '#8b8ef8', aviso: '#f2b544',
    ma20: '#f2b544', ma50: '#4fc3f7', ma200: '#e879f9', bb: '#8b8ef8',
  };
  const PALETA = ['#f2b544', '#4fc3f7', '#e879f9', '#fb923c', '#67e8f9', '#f472b6', '#a3e635', '#c4b5fd'];

  const NOMBRE_TIPO = {
    indices: 'Índice', stocks: 'Acción', bonds: 'Bono', letras: 'Letra', ons: 'ON',
    cedears: 'CEDEAR', eeuu: 'EEUU', mundo: 'Mundo', cripto: 'Cripto', ratio: 'Ratio',
  };
  const TIPOS_AR = ['indices', 'stocks', 'bonds', 'letras', 'ons', 'cedears', 'eeuu', 'mundo'];
  const MAX_FILAS = 300; // las listas largas muestran los mas operados; el buscador recorre todo

  // Lo que se guarda en el navegador: indicadores, tipo de grafico, escala,
  // rango, moneda, comparaciones, favoritos y el ultimo instrumento abierto.
  // Los dibujos van aparte, uno por instrumento.
  const leer = (clave, def) => { try { return JSON.parse(localStorage.getItem(clave) || 'null') ?? def; } catch (_) { return def; } };
  const escribir = (clave, valor) => { try { localStorage.setItem(clave, JSON.stringify(valor)); } catch (_) { /* sin almacenamiento */ } };
  const guardado = leer('obol-terminal', {});
  const guardar = () => escribir('obol-terminal', {
    ind: estado.ind.map(({ id, p }) => ({ id, p })), tipoGrafico: estado.tipoGrafico, log: estado.log,
    rango: estado.rango, moneda: estado.moneda, ajustar: estado.ajustar, comparar: estado.comparar.map(({ tipo, sym }) => ({ tipo, sym })),
    favs: estado.favs, ultimo: { tipo: estado.tipo, sym: estado.sym, intervalo: estado.intervalo },
  });

  const estado = {
    tipo: 'stocks', sym: 'GGAL', intervalo: 'd',
    crudas: [], velas: [], paneles: {}, rango: guardado.rango ?? 365,
    tipoGrafico: guardado.tipoGrafico || 'velas', moneda: guardado.moneda || 'ARS', log: !!guardado.log, ajustar: !!guardado.ajustar,
    ind: [], herramienta: null, comparar: [], replay: null,
    favs: Array.isArray(guardado.favs) ? guardado.favs : [
      { tipo: 'indices', sym: 'M' }, { tipo: 'stocks', sym: 'GGAL' }, { tipo: 'stocks', sym: 'YPFD' },
      { tipo: 'bonds', sym: 'AL30D' }, { tipo: 'ratio', sym: 'bonds:AL30/bonds:AL30D' }, { tipo: 'cripto', sym: 'BTCUSDT' },
    ],
  };
  let uidInd = 0;

  const fmt = (n, dec = 2) => n == null || Number.isNaN(n) ? '—'
    : n.toLocaleString('es-AR', { minimumFractionDigits: dec, maximumFractionDigits: dec });
  const decimales = (p) => p < 1 ? 5 : p < 10 ? 4 : p < 100000 ? 2 : 0;
  const pct = (n) => n == null || !isFinite(n) ? '—' : (n > 0 ? '+' : '') + fmt(n, 2) + '%';
  const claseVar = (n) => n > 0 ? 'sube' : n < 0 ? 'baja' : '';
  const nombreSym = (tipo, sym) => tipo === 'cripto' ? sym.replace(/(USDT|ARS)$/, '/$1')
    : tipo === 'indices' ? (Datos.INDICES[sym] || sym)
    : tipo === 'mundo' ? (Datos.NOMBRE_MUNDO[sym] || sym)
    : tipo === 'ratio' ? patasRatio(sym).map((p) => nombreSym(p.tipo, p.sym)).join(' / ') : sym;
  // Un ratio se guarda como "tipo:SIMBOLO/tipo:SIMBOLO" (ej. "stocks:GGAL/stocks:BMA").
  const patasRatio = (sym) => sym.split('/').map((p) => { const [tipo, s] = p.split(':'); return { tipo, sym: s }; });
  const symRatio = (a, b) => `${a.tipo}:${a.sym}/${b.tipo}:${b.sym}`;
  // Instrumentos que ya cotizan en dolares: Wall Street, y las especies D
  // (MEP) y C (cable) de bonos, ONs y CEDEARs.
  const enDolares = (tipo, sym) => {
    if (tipo === 'eeuu' || tipo === 'mundo') return true;
    if (!/[DC]$/.test(sym) || ['indices', 'stocks', 'cripto', 'ratio'].includes(tipo)) return false;
    if (tipo === 'ons') return true;
    return (estado.paneles[tipo] || []).some((f) => f.sym === sym.slice(0, -1));
  };
  const usdNativo = () => enDolares(estado.tipo, estado.sym);
  // data912 trae solo el cierre de EEUU: esas series se dibujan como linea
  const tipoEfectivo = () => estado.soloCierre && !['linea', 'area'].includes(estado.tipoGrafico) ? 'linea' : estado.tipoGrafico;
  const fechaCorta = (t) => new Date(t * 1000).toLocaleDateString('es-AR', { day: '2-digit', month: '2-digit', year: '2-digit', timeZone: 'UTC' });
  const esIntradiario = () => estado.tipo === 'cripto' && !['1d', '1w'].includes(estado.intervalo);
  const esSemanal = () => ['w', '1w'].includes(estado.intervalo);
  const porAnio = () => ({ '15m': 35040, '1h': 8760, '4h': 2190, '1d': 365, '1w': 52, d: 252, w: 52 }[estado.intervalo] || 252);
  const comision = () => estado.tipo === 'cripto' ? 0.001 : 0.005;
  const moneda = () => estado.tipo === 'ratio' ? '' : estado.moneda === 'USD' || usdNativo() ? 'US$ '
    : estado.tipo === 'cripto' || estado.tipo === 'indices' ? '' : '$ ';
  // precio y variacion del dia de cualquier instrumento, con lo que hay en los paneles
  function cotizacion(tipo, sym) {
    if (tipo === 'ratio') {
      const [a, b] = patasRatio(sym).map((p) => cotizacion(p.tipo, p.sym));
      if (!a || !b || !b.precio) return null;
      return { precio: a.precio / b.precio, var: ((1 + (a.var || 0) / 100) / (1 + (b.var || 0) / 100) - 1) * 100 };
    }
    return (estado.paneles[tipo] || []).find((f) => f.sym === sym) || null;
  }

  // ---------------- Grafico principal ----------------
  const opcionesBase = {
    autoSize: true,
    layout: { background: { type: 'solid', color: COLORES.fondo }, textColor: COLORES.texto, fontFamily: 'Nunito, system-ui, sans-serif' },
    grid: { vertLines: { color: COLORES.grilla }, horzLines: { color: COLORES.grilla } },
    rightPriceScale: { borderColor: COLORES.linea, minimumWidth: 78 },
    timeScale: { borderColor: COLORES.linea, rightOffset: 6 },
    crosshair: { mode: LC.CrosshairMode.Normal },
    localization: { locale: 'es-AR' },
  };
  const grafico = LC.createChart($('lienzo'), opcionesBase);
  let principal = null;
  const volumenSerie = grafico.addHistogramSeries({ priceFormat: { type: 'volume' }, priceScaleId: 'vol', lastValueVisible: false, priceLineVisible: false });
  grafico.priceScale('vol').applyOptions({ scaleMargins: { top: 0.84, bottom: 0 } });

  function crearPrincipal() {
    if (principal) grafico.removeSeries(principal);
    const t = tipoEfectivo();
    if (t === 'barras') principal = grafico.addBarSeries({ upColor: COLORES.sube, downColor: COLORES.baja });
    else if (t === 'linea') principal = grafico.addLineSeries({ color: COLORES.acento, lineWidth: 2 });
    else if (t === 'area') principal = grafico.addAreaSeries({ lineColor: COLORES.acento, topColor: 'rgba(139,142,248,.35)', bottomColor: 'rgba(139,142,248,0)', lineWidth: 2 });
    else principal = grafico.addCandlestickSeries({ upColor: COLORES.sube, downColor: COLORES.baja, borderVisible: false, wickUpColor: COLORES.sube, wickDownColor: COLORES.baja });
  }
  const datosPrincipal = (v) => {
    const t = tipoEfectivo();
    if (t === 'linea' || t === 'area') return v.map((x) => ({ time: x.time, value: x.close }));
    return t === 'heikin' ? Indicadores.heikinAshi(v) : v;
  };
  function pintarPrincipal() {
    const v = estado.velas;
    if (!v.length) { principal.setData([]); return; }
    const prec = decimales(v[v.length - 1].close);
    principal.applyOptions({ priceFormat: { type: 'price', precision: prec, minMove: 1 / 10 ** prec } });
    principal.setData(datosPrincipal(v));
  }
  crearPrincipal();

  // ---------------- Paneles (osciladores abajo del grafico) ----------------
  // Cada panel es un grafico aparte sincronizado con el principal. Tiene una
  // serie invisible con todas las fechas para que los indices coincidan.
  const panes = new Map(); // uid -> { el, chart, series, base, niveles }
  let sincronizando = false;
  function sincronizarDesde(origen, listo = () => true) {
    origen.timeScale().subscribeVisibleLogicalRangeChange((r) => {
      if (sincronizando || !r || !listo()) return;
      sincronizando = true;
      for (const c of [grafico, ...[...panes.values()].map((p) => p.chart)]) if (c !== origen) c.timeScale().setVisibleLogicalRange(r);
      sincronizando = false;
    });
  }
  sincronizarDesde(grafico);

  function crearPane(uid, titulo, { cerrable = true, editable = true } = {}) {
    const el = document.createElement('div');
    el.className = 'pane';
    el.innerHTML = `<div class="pane-cab"><span class="pane-titulo"></span>
      ${editable ? '<button class="pane-btn" data-accion="editar" title="Parámetros" aria-label="Parámetros">⚙</button>' : ''}
      ${cerrable ? '<button class="pane-btn" data-accion="quitar" title="Quitar" aria-label="Quitar">×</button>' : ''}</div>
      <div class="pane-lienzo"></div>`;
    el.querySelector('.pane-titulo').textContent = titulo;
    el.dataset.uid = uid;
    $('paneles').appendChild(el);
    const chart = LC.createChart(el.querySelector('.pane-lienzo'), { ...opcionesBase, timeScale: { ...opcionesBase.timeScale, visible: false } });
    const base = chart.addLineSeries({ color: 'rgba(0,0,0,0)', lastValueVisible: false, priceLineVisible: false, crosshairMarkerVisible: false });
    const pane = { el, chart, series: [], base, extras: [] };
    panes.set(uid, pane);
    // Al cargarle datos, un panel nuevo avisa su rango por defecto (las ultimas
    // velas) y arrastraba al grafico: se perdia el rango elegido y el backtest
    // siguiente corria sobre otro periodo. Recien manda cuando ya copio el del grafico.
    let listo = false;
    sincronizarDesde(chart, () => listo);
    requestAnimationFrame(() => requestAnimationFrame(() => {
      if (panes.get(uid) !== pane) return;
      const r = grafico.timeScale().getVisibleLogicalRange();
      if (r) chart.timeScale().setVisibleLogicalRange(r);
      requestAnimationFrame(() => { listo = true; });
    }));
    return pane;
  }
  function quitarPane(uid) {
    const p = panes.get(uid);
    if (!p) return;
    p.chart.remove(); p.el.remove(); panes.delete(uid);
  }
  $('paneles').addEventListener('click', (e) => {
    const b = e.target.closest('.pane-btn');
    if (!b) return;
    const uid = b.closest('.pane').dataset.uid;
    if (uid === 'curva') { quitarPane('curva'); return; }
    if (b.dataset.accion === 'quitar') quitarIndicador(+uid);
    else abrirParametros(+uid);
  });

  // ---------------- Indicadores ----------------
  const ctxInd = () => ({ intradiario: esIntradiario(), semanal: esSemanal(), porAnio: porAnio() });
  const seriesOverlay = new Map(); // uid -> series[]
  // marcas sobre las velas: las del dibujo/laboratorio y las de los scripts
  let marcasDibujo = [];
  let cursorTrazo = null, firmaTrazos = ''; // capa de trazos libres (ver mas abajo)
  const marcasInd = new Map(); // uid -> marcas[]
  function aplicarMarcas() {
    if (!principal) return;
    const todas = [...marcasDibujo];
    marcasInd.forEach((l) => todas.push(...l));
    principal.setMarkers(todas.sort((a, b) => a.time - b.time));
  }

  function crearSerie(chart, s) {
    let serie;
    if (s.tipo === 'histograma') {
      serie = chart.addHistogramSeries({ priceLineVisible: false, lastValueVisible: false });
    } else {
      serie = chart.addLineSeries({
        color: s.color, lineWidth: s.ancho ?? 1.5,
        lineStyle: s.punteada ? LC.LineStyle.Dashed : LC.LineStyle.Solid,
        lineType: s.escalon ? LC.LineType.WithSteps : LC.LineType.Simple,
        lineVisible: !s.puntos, pointMarkersVisible: !!s.puntos, pointMarkersRadius: 1.5,
        priceLineVisible: false, lastValueVisible: !!s.etiqueta, crosshairMarkerVisible: false,
        title: s.etiqueta ? s.titulo || '' : '',
      });
    }
    serie.setData(s.datos);
    return serie;
  }

  function pintarIndicador(inst) {
    const def = Indicadores.porId[inst.id];
    const v = estado.velas;
    if (def.lugar === 'volumen') { pintarVolumen(); return; }
    if (def.lugar === 'perfil') { $('perfil').hidden = false; pintarPerfil(); return; }
    if (!v.length) return;
    const res = def.calc(v, inst.p, { ...ctxInd(), color: inst.color });
    if (res.marcas || marcasInd.has(inst.uid)) {
      if (res.marcas?.length) marcasInd.set(inst.uid, res.marcas); else marcasInd.delete(inst.uid);
      aplicarMarcas();
    }
    if (def.lugar === 'grafico') {
      (seriesOverlay.get(inst.uid) || []).forEach((s) => grafico.removeSeries(s));
      seriesOverlay.set(inst.uid, res.series.map((s) => crearSerie(grafico, s)));
    } else {
      let pane = panes.get(inst.uid);
      if (!pane) pane = crearPane(inst.uid, def.corto(inst.p));
      pane.el.querySelector('.pane-titulo').textContent = def.corto(inst.p);
      pane.series.forEach((s) => pane.chart.removeSeries(s));
      pane.base.setData(v.map((x) => ({ time: x.time })));
      pane.series = res.series.map((s) => crearSerie(pane.chart, s));
      if (def.niveles && pane.series[0]) {
        const ref = pane.series.find((s) => s.seriesType() === 'Line') || pane.series[0];
        def.niveles.forEach((n) => ref.createPriceLine({ price: Guion.valorDe(n, inst.p), color: COLORES.linea, lineStyle: LC.LineStyle.Dashed, lineWidth: 1, axisLabelVisible: false }));
      }
      const r = grafico.timeScale().getVisibleLogicalRange();
      if (r) pane.chart.timeScale().setVisibleLogicalRange(r);
    }
  }
  function pintarIndicadores() {
    estado.ind.forEach(pintarIndicador);
    if (!estado.ind.some((i) => i.id === 'vol')) volumenSerie.setData([]);
    if (!estado.ind.some((i) => i.id === 'perfil')) $('perfil').hidden = true;
    pintarLeyenda();
  }
  function pintarVolumen() {
    volumenSerie.setData(estado.velas.map((x) => ({
      time: x.time, value: x.volume, color: x.close >= x.open ? 'rgba(43,196,138,.35)' : 'rgba(240,86,108,.35)',
    })));
  }

  // La nube de Ichimoku agrega 26 velas a futuro y corria el tramo visible: el
  // analisis siguiente se hacia sobre otro periodo.
  function conservarRango(id, hacer) {
    const ts = grafico.timeScale(), r = id === 'ichimoku' ? ts.getVisibleLogicalRange() : null;
    hacer();
    if (r) ts.setVisibleLogicalRange(r);
  }
  function agregarIndicador(id, p = {}) {
    const def = Indicadores.porId[id];
    if (!def) return null;
    if ((def.lugar === 'volumen' || def.lugar === 'perfil') && estado.ind.some((i) => i.id === id)) return estado.ind.find((i) => i.id === id).uid;
    const usados = estado.ind.filter((i) => Indicadores.porId[i.id].lugar === 'grafico').length;
    const inst = { uid: ++uidInd, id, p: { ...Indicadores.paramsPorDefecto(id), ...p }, color: PALETA[usados % PALETA.length] };
    estado.ind.push(inst);
    conservarRango(id, () => pintarIndicador(inst));
    pintarLeyenda(); pintarModalInd(); guardar();
    return inst.uid;
  }
  function quitarIndicador(uidOId) {
    const lista = typeof uidOId === 'number' ? estado.ind.filter((i) => i.uid === uidOId) : estado.ind.filter((i) => i.id === uidOId);
    for (const inst of lista) {
      conservarRango(inst.id, () => (seriesOverlay.get(inst.uid) || []).forEach((s) => grafico.removeSeries(s)));
      seriesOverlay.delete(inst.uid);
      if (marcasInd.delete(inst.uid)) aplicarMarcas();
      quitarPane(inst.uid);
      estado.ind = estado.ind.filter((i) => i !== inst);
      if (inst.id === 'vol') volumenSerie.setData([]);
      if (inst.id === 'perfil') $('perfil').hidden = true;
    }
    pintarLeyenda(); pintarModalInd(); guardar();
    return lista.length > 0;
  }
  const tieneIndicador = (id) => estado.ind.some((i) => i.id === id);

  function pintarLeyenda() {
    const chips = estado.ind.filter((i) => ['grafico', 'volumen', 'perfil'].includes(Indicadores.porId[i.id].lugar)).map((i) => {
      const def = Indicadores.porId[i.id];
      return `<button class="chip-ind" data-uid="${i.uid}" title="Tocá para cambiar parámetros"><i style="background:${def.lugar === 'grafico' ? i.color : COLORES.texto}"></i>${def.corto(i.p)}<span data-quitar="${i.uid}" aria-label="Quitar">×</span></button>`;
    });
    const notas = dibujo.leyenda.map((l) => `<span class="nota-ley"><i style="background:${l.color}"></i>${l.texto}</span>`);
    const comp = estado.comparar.length && estado.velas.length
      ? [`<span class="nota-ley comp-ley" title="Rendimiento en el tramo visible">${nombreSym(estado.tipo, estado.sym)} <b class="${claseVar(estado.rendVisible)}">${pct(estado.rendVisible)}</b></span>`,
        ...estado.comparar.map((c, i) => `<button class="chip-ind comp-ley" data-quitar-comp="${i}" title="Quitar comparación"><i style="background:${c.color}"></i>${nombreSym(c.tipo, c.sym)} <b class="${claseVar(c.rend)}">${c.error ? 'sin datos' : pct(c.rend)}</b><span aria-hidden="true">×</span></button>`)]
      : [];
    $('leyenda').innerHTML = [...comp, ...chips, ...notas].join('') || '<span class="nota-ley">Agregá indicadores o pedile algo al asistente.</span>';
  }
  $('leyenda').addEventListener('click', (e) => {
    const qc = e.target.closest('[data-quitar-comp]');
    if (qc) { quitarComparacion(+qc.dataset.quitarComp); return; }
    const q = e.target.closest('[data-quitar]');
    if (q) { quitarIndicador(+q.dataset.quitar); return; }
    const c = e.target.closest('.chip-ind');
    if (c) abrirParametros(+c.dataset.uid);
  });

  // ---- menu de indicadores ----
  function pintarModalInd() {
    const q = $('ind-buscar').value.trim().toLowerCase();
    const cats = ['Mis scripts', 'Tendencia', 'Momento', 'Volatilidad', 'Volumen'];
    $('ind-lista').innerHTML = cats.map((cat) => {
      const items = Indicadores.CAT.filter((d) => d.cat === cat && (!q || d.nombre.toLowerCase().includes(q) || d.id.includes(q)));
      if (!items.length) return '';
      return `<h3>${cat}</h3>` + items.map((d) => `<button class="ind-item" data-id="${d.id}"><span>${d.nombre}</span><small>${d.lugar === 'panel' ? 'panel abajo' : 'sobre el gráfico'}</small></button>`).join('');
    }).join('') || '<p class="vacio">No hay indicadores con ese nombre.</p>';
    $('ind-activos').innerHTML = estado.ind.length
      ? '<h3>Activos</h3><div class="activos-chips">' + estado.ind.map((i) => `<button class="chip-ind" data-uid="${i.uid}">${Indicadores.porId[i.id].corto(i.p)}<span data-quitar="${i.uid}" aria-label="Quitar">×</span></button>`).join('') + '</div>'
      : '';
  }
  const abrirModal = (id) => { $(id).hidden = false; };
  const cerrarModal = (id) => { $(id).hidden = true; };
  $('abrir-ind').addEventListener('click', () => { pintarModalInd(); abrirModal('modal-ind'); $('ind-buscar').focus(); });
  $('ind-buscar').addEventListener('input', pintarModalInd);
  $('ind-lista').addEventListener('click', (e) => { const b = e.target.closest('.ind-item'); if (b) agregarIndicador(b.dataset.id); });
  $('ind-activos').addEventListener('click', (e) => {
    const q = e.target.closest('[data-quitar]');
    if (q) { quitarIndicador(+q.dataset.quitar); return; }
    const c = e.target.closest('.chip-ind');
    if (c) abrirParametros(+c.dataset.uid);
  });
  document.querySelectorAll('.modal').forEach((m) => m.addEventListener('click', (e) => {
    if (e.target === m || e.target.closest('[data-cerrar]')) m.hidden = true;
  }));

  // ---- parametros ----
  let editando = null;
  function abrirParametros(uid) {
    const inst = estado.ind.find((i) => i.uid === uid);
    if (!inst) return;
    editando = inst;
    const def = Indicadores.porId[inst.id];
    $('param-titulo').textContent = def.nombre;
    $('param-campos').innerHTML = (def.params || []).map((p) => p.opciones
      ? `<label class="campo"><span>${p.nombre}</span><select name="${p.k}">${p.opciones.map((o) => `<option ${o === inst.p[p.k] ? 'selected' : ''}>${o}</option>`).join('')}</select></label>`
      : `<label class="campo"><span>${p.nombre}</span><input name="${p.k}" type="number" step="any" value="${inst.p[p.k]}"></label>`).join('')
      || '<p class="vacio">Este indicador no tiene parámetros.</p>';
    abrirModal('modal-param');
  }
  $('form-param').addEventListener('submit', (e) => {
    e.preventDefault();
    if (!editando) return;
    const def = Indicadores.porId[editando.id];
    for (const p of def.params || []) {
      const el = $('form-param').elements[p.k];
      if (!el) continue;
      if (p.opciones) editando.p[p.k] = el.value;
      else { const n = parseFloat(el.value); if (isFinite(n) && (n > 0 || def.libre)) editando.p[p.k] = n; }
    }
    pintarIndicador(editando); pintarLeyenda(); pintarModalInd(); guardar();
    cerrarModal('modal-param');
  });
  $('param-quitar').addEventListener('click', () => { if (editando) quitarIndicador(editando.uid); cerrarModal('modal-param'); });

  // ---------------- Perfil de volumen ----------------
  function pintarPerfil() {
    const cv = $('perfil');
    if (cv.hidden || !estado.velas.length) return;
    const inst = estado.ind.find((i) => i.id === 'perfil');
    const filas = Math.max(8, Math.min(80, inst ? inst.p.filas : 30));
    const caja = $('lienzo').getBoundingClientRect();
    const dpr = window.devicePixelRatio || 1;
    cv.width = caja.width * dpr; cv.height = caja.height * dpr;
    cv.style.width = caja.width + 'px'; cv.style.height = caja.height + 'px';
    const g = cv.getContext('2d');
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.clearRect(0, 0, caja.width, caja.height);
    const v = visibles();
    const lo = Math.min(...v.map((x) => x.low)), hi = Math.max(...v.map((x) => x.high));
    if (!(hi > lo)) return;
    const paso = (hi - lo) / filas;
    const vol = new Array(filas).fill(0), volSube = new Array(filas).fill(0);
    for (const x of v) {
      // el volumen de cada vela se reparte entre las filas que toco
      const a = Math.max(0, Math.floor((x.low - lo) / paso)), b = Math.min(filas - 1, Math.floor((x.high - lo) / paso));
      const parte = x.volume / (b - a + 1);
      for (let f = a; f <= b; f++) { vol[f] += parte; if (x.close >= x.open) volSube[f] += parte; }
    }
    const max = Math.max(...vol);
    const poc = vol.indexOf(max);
    // area de valor: 70% del volumen alrededor del POC
    const total = vol.reduce((s, x) => s + x, 0);
    let a = poc, b = poc, acum = vol[poc];
    while (acum < total * 0.7 && (a > 0 || b < filas - 1)) {
      const abajo = a > 0 ? vol[a - 1] : -1, arriba = b < filas - 1 ? vol[b + 1] : -1;
      if (arriba >= abajo) acum += vol[++b]; else acum += vol[--a];
    }
    const escala = grafico.priceScale('right').width();
    const anchoMax = (caja.width - escala) * 0.28;
    const derecha = caja.width - escala;
    for (let f = 0; f < filas; f++) {
      const y1 = principal.priceToCoordinate(lo + paso * (f + 1)), y2 = principal.priceToCoordinate(lo + paso * f);
      if (y1 == null || y2 == null) continue;
      const alto = Math.max(1, y2 - y1 - 1);
      const ancho = (vol[f] / max) * anchoMax, anchoSube = (volSube[f] / max) * anchoMax;
      const enArea = f >= a && f <= b;
      g.fillStyle = enArea ? 'rgba(43,196,138,.38)' : 'rgba(43,196,138,.16)';
      g.fillRect(derecha - ancho, y1, anchoSube, alto);
      g.fillStyle = enArea ? 'rgba(240,86,108,.38)' : 'rgba(240,86,108,.16)';
      g.fillRect(derecha - ancho + anchoSube, y1, ancho - anchoSube, alto);
    }
    const yPoc = principal.priceToCoordinate(lo + paso * (poc + 0.5));
    if (yPoc != null) {
      g.strokeStyle = COLORES.aviso; g.lineWidth = 1.5; g.setLineDash([5, 4]);
      g.beginPath(); g.moveTo(0, yPoc); g.lineTo(derecha, yPoc); g.stroke(); g.setLineDash([]);
      g.fillStyle = COLORES.aviso; g.font = '600 11px Nunito, sans-serif';
      g.fillText('POC', 6, yPoc - 4);
    }
    perfilInfo = { poc: lo + paso * (poc + 0.5), vaAlto: lo + paso * (b + 1), vaBajo: lo + paso * a };
  }
  let perfilInfo = null;
  grafico.timeScale().subscribeVisibleLogicalRangeChange(() => { if (!$('perfil').hidden) requestAnimationFrame(pintarPerfil); });
  new ResizeObserver(() => { if (!$('perfil').hidden) requestAnimationFrame(pintarPerfil); }).observe($('lienzo'));

  // ---------------- Dibujos (asistente y manuales) ----------------
  // Se guardan como especificaciones y se vuelven a pintar si cambia el tipo
  // de grafico. Cambiar de instrumento o de moneda los borra.
  const medicion = { a: null, b: null, arrastrando: false, clave: '' }; // ver "Medicion de un periodo"
  const capaMed = $('medicion');
  // Los dibujos se guardan por instrumento y moneda (los precios cambian si se
  // pasa a dolares) y vuelven a aparecer al abrirlo de nuevo.
  const claveDibujos = () => `${estado.tipo}:${estado.sym}:${estado.moneda}${conAjuste() ? ':pagos' : ''}`;
  const dibujosGuardados = leer('obol-dibujos', {});
  const guardarDibujos = () => {
    if (estado.replay) return; // en replay se practica: no pisa lo guardado
    const k = claveDibujos();
    if (dibujo.objetos.length || dibujo.leyenda.length) dibujosGuardados[k] = { objetos: dibujo.objetos, leyenda: dibujo.leyenda };
    else delete dibujosGuardados[k];
    escribir('obol-dibujos', dibujosGuardados);
  };
  let aMano = false; // true mientras el usuario dibuja con las herramientas
  const dibujo = {
    objetos: [], leyenda: [], vivos: { series: [], precios: [], panes: [] },
    agregar(o) { if (aMano) o.mio = true; this.objetos.push(o); this.pintar(); guardarDibujos(); },
    // al cambiar de instrumento: se sacan del grafico sin borrar lo guardado
    reiniciar() { this.objetos = []; this.leyenda = []; this.pintar(); pintarLeyenda(); borrarMedicion(); },
    restaurar() {
      const g = dibujosGuardados[claveDibujos()];
      if (!g) return;
      const ultimo = estado.velas.length ? estado.velas[estado.velas.length - 1].time : 0;
      // en replay no se muestran dibujos hechos con datos "del futuro"
      this.objetos = g.objetos.filter((o) => !o.puntos || o.puntos[0].time <= ultimo);
      this.leyenda = g.leyenda || [];
      this.pintar(); pintarLeyenda();
    },
    linea(puntos, color, { punteada = false, ancho = 2, panel = null } = {}) {
      const p = puntos.filter((x, i, a) => i === 0 || x.time > a[i - 1].time);
      if (p.length >= 2) this.agregar({ tipo: 'linea', puntos: p, color, punteada, ancho, panel });
    },
    nivel(precio, color, titulo, punteada = true) { this.agregar({ tipo: 'nivel', precio, color, titulo, punteada }); },
    agregarMarcas(lista) { this.agregar({ tipo: 'marcas', lista }); },
    nota(color, texto) { this.leyenda.push({ color, texto }); pintarLeyenda(); guardarDibujos(); },
    // Los analisis, estrategias y planes se pisan entre si, pero lo que el
    // usuario dibujo a mano queda. todo = true borra tambien eso.
    limpiar(todo = false) {
      const mios = todo ? [] : this.objetos.filter((o) => o.mio), ts = grafico.timeScale();
      // un indicador con velas a futuro (Ichimoku) corre la vista al irse
      const r = this.objetos.some((o) => o.tipo === 'ind') ? ts.getVisibleLogicalRange() : null;
      this.reiniciar();
      if (mios.length) { this.objetos = mios; this.pintar(); }
      if (r) ts.setVisibleLogicalRange(r);
      guardarDibujos();
    },
    pintar() {
      const vivos = this.vivos;
      vivos.series.forEach(({ chart, s }) => { try { chart.removeSeries(s); } catch (_) { /* panel ya cerrado */ } });
      vivos.precios.forEach((p) => { try { principal.removePriceLine(p); } catch (_) { /* serie reemplazada */ } });
      vivos.series = []; vivos.precios = [];
      const marcas = [];
      for (const o of this.objetos) {
        if (o.tipo === 'linea') {
          let chart = grafico;
          if (o.panel) {
            const inst = estado.ind.find((i) => i.id === o.panel);
            const pane = inst && panes.get(inst.uid);
            if (!pane) continue;
            chart = pane.chart;
          }
          const s = chart.addLineSeries({ color: o.color, lineWidth: o.ancho, lineStyle: o.punteada ? LC.LineStyle.Dashed : LC.LineStyle.Solid, priceLineVisible: false, lastValueVisible: false, crosshairMarkerVisible: false });
          s.setData(o.puntos.map((p) => ({ time: p.time, value: p.value })));
          vivos.series.push({ chart, s });
        } else if (o.tipo === 'nivel') {
          vivos.precios.push(principal.createPriceLine({ price: o.precio, color: o.color, lineWidth: 1.5, title: o.titulo || '', axisLabelVisible: true, lineStyle: o.punteada ? LC.LineStyle.Dashed : LC.LineStyle.Solid }));
        } else if (o.tipo === 'ind') {
          // indicador dibujado por una estrategia o un plan: se calcula de nuevo
          // en cada pintada y se va con los demas dibujos
          const def = Indicadores.porId[o.id];
          if (!def || !estado.velas.length) continue;
          const r = def.calc(estado.velas, { ...Indicadores.paramsPorDefecto(o.id), ...o.p }, { ...ctxInd(), color: o.color });
          (o.solo != null ? [r.series[o.solo]] : r.series).filter(Boolean).forEach((x) => vivos.series.push({ chart: grafico, s: crearSerie(grafico, o.color ? { ...x, color: o.color } : x) }));
        } else if (o.tipo === 'marcas') marcas.push(...o.lista);
      }
      marcasDibujo = marcas;
      aplicarMarcas();
      firmaTrazos = '';
      if (medicion.a != null) requestAnimationFrame(pintarMedicion);
    },
  };

  // ---- herramientas manuales ----
  let primerPunto = null;
  const AVISOS = {
    linea: 'Línea de tendencia: hacé clic en dos puntos del gráfico.',
    horizontal: 'Línea horizontal: hacé clic en el precio.',
    fibo: 'Fibonacci: clic en el inicio del tramo y después en el final.',
    medir: 'Medir: mantené apretado y arrastrá hasta el final del período. Atajo: Shift + arrastrar.',
    replay: 'Replay: hacé clic en la vela desde donde querés arrancar.',
    rect: 'Rectángulo: clic en una esquina y después en la opuesta.',
    canal: 'Canal paralelo: dos clics para la línea base y uno para el otro borde.',
    posicion: 'Posición: clic en el precio de entrada.',
    texto: 'Texto: hacé clic donde lo querés poner.',
  };
  function elegirHerramienta(h) {
    if (h === 'borrar') { dibujo.limpiar(true); h = null; }
    estado.herramienta = estado.herramienta === h ? null : h;
    primerPunto = null;
    if (estado.herramienta === 'medir') borrarMedicion(); // que la tarjeta vieja no tape donde se empieza
    document.querySelectorAll('#dibujo button').forEach((b) => b.classList.toggle('activo', b.dataset.herr === estado.herramienta));
    $('abrir-replay').classList.toggle('activo', estado.herramienta === 'replay' || !!estado.replay);
    $('aviso-herr').hidden = !estado.herramienta;
    $('aviso-herr').textContent = AVISOS[estado.herramienta] || '';
    $('lienzo').classList.toggle('dibujando', !!estado.herramienta);
  }
  $('dibujo').addEventListener('click', (e) => { const b = e.target.closest('button[data-herr]'); if (b) elegirHerramienta(b.dataset.herr); });
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape') { elegirHerramienta(null); borrarMedicion();document.querySelectorAll('.modal').forEach((m) => { m.hidden = true; }); } });

  // punto del grafico (tiempo y precio) bajo el mouse; a la derecha de la
  // ultima vela sigue contando velas hacia el futuro
  function puntoGrafico(param) {
    const v = estado.velas;
    if (!param.point || !v.length) return null;
    let time = param.time;
    if (time == null && param.logical != null) {
      const idx = Math.round(param.logical);
      const paso = v.length > 1 ? v[v.length - 1].time - v[v.length - 2].time : 86400;
      if (idx >= 0 && idx < v.length) time = v[idx].time;
      else if (idx >= v.length) time = v[v.length - 1].time + (idx - v.length + 1) * paso;
    }
    const precio = principal.coordinateToPrice(param.point.y);
    return time == null || precio == null ? null : { time, value: precio };
  }
  const PUNTOS_HERR = { linea: 2, fibo: 2, rect: 2, posicion: 2, canal: 3, texto: 1, horizontal: 1 };
  const SIGUIENTE = {
    linea: ['Ahora el segundo punto.'], fibo: ['Ahora el final del tramo.'], rect: ['Ahora la esquina opuesta.'],
    canal: ['Ahora el segundo punto de la línea base.', 'Ahora un punto del otro borde del canal.'],
    posicion: ['Ahora el precio del stop (debajo para una compra, arriba para una venta en corto).'],
  };
  grafico.subscribeClick((param) => {
    const h = estado.herramienta;
    if (!h) return;
    const punto = puntoGrafico(param);
    if (!punto) return;
    const v = estado.velas;
    if (h === 'replay') { elegirHerramienta(null); empezarReplay(v.findIndex((x) => x.time === punto.time)); return; }
    if (!PUNTOS_HERR[h]) return;
    if (!primerPunto) primerPunto = [];
    primerPunto.push(punto);
    if (primerPunto.length < PUNTOS_HERR[h]) {
      $('aviso-herr').textContent = SIGUIENTE[h][primerPunto.length - 1];
      return;
    }
    const pts = primerPunto;
    primerPunto = null;
    let [a, b] = pts;
    aMano = true;
    try {
    if (h === 'horizontal') dibujo.nivel(a.value, COLORES.aviso, '', false);
    else if (h === 'linea') {
      if (a.time > b.time) [a, b] = [b, a];
      if (a.time !== b.time) dibujo.linea([a, b], COLORES.aviso, { ancho: 2 });
    } else if (h === 'fibo') {
      [0, 0.236, 0.382, 0.5, 0.618, 0.786, 1].forEach((r) => dibujo.nivel(b.value - r * (b.value - a.value), r === 0.5 || r === 0.618 ? COLORES.aviso : COLORES.acento, fmt(r * 100, 1) + '%', r !== 0 && r !== 1));
    } else if (h === 'rect') {
      if (a.time !== b.time) dibujo.agregar({ tipo: 'rect', puntos: [a, b] });
    } else if (h === 'canal') {
      if (a.time > b.time) [a, b] = [b, a];
      if (a.time !== b.time) dibujo.agregar({ tipo: 'canal', puntos: [a, b, pts[2]] });
    } else if (h === 'posicion') {
      if (a.value !== b.value) dibujo.agregar({ tipo: 'posicion', puntos: [a, b], rr: 2 });
    } else if (h === 'texto') { pedirTexto(a, param.point); return; }
    } finally { aMano = false; }
    elegirHerramienta(null);
  });

  // ---- Trazos libres: rectangulo, canal paralelo, texto y posicion ----
  // Se pintan en un canvas propio encima del grafico, convirtiendo
  // tiempo/precio a pixeles cada vez que cambia la vista.
  const FORMAS = new Set(['rect', 'canal', 'texto', 'posicion', 'ops']);
  const capaTrazos = $('trazos');
  grafico.subscribeCrosshairMove((param) => {
    const antes = cursorTrazo;
    cursorTrazo = primerPunto && primerPunto.length && FORMAS.has(estado.herramienta) ? puntoGrafico(param) : null;
    if (antes || cursorTrazo) firmaTrazos = '';
  });
  // indice (con decimales hacia el futuro) de un tiempo
  function indiceDe(t) {
    const v = estado.velas;
    const n = v.length;
    if (!n) return null;
    if (t >= v[n - 1].time) { const paso = n > 1 ? v[n - 1].time - v[n - 2].time : 86400; return n - 1 + (t - v[n - 1].time) / paso; }
    if (t <= v[0].time) return 0;
    let lo = 0, hi = n - 1;
    while (hi - lo > 1) { const m = (lo + hi) >> 1; if (v[m].time <= t) lo = m; else hi = m; }
    return lo + (t - v[lo].time) / (v[hi].time - v[lo].time);
  }
  const xDe = (t) => { const i = indiceDe(t); return i == null ? null : grafico.timeScale().logicalToCoordinate(i); };
  const yDe = (p) => principal.priceToCoordinate(p);
  // resultado de una posicion: que toco primero despues de la entrada
  function resultadoPosicion(o) {
    const [a, b] = o.puntos;
    const larga = b.value < a.value, riesgo = Math.abs(a.value - b.value);
    const objetivo = o.objetivo ?? (larga ? a.value + o.rr * riesgo : a.value - o.rr * riesgo);
    let toco = null, cuando = null;
    for (const x of estado.velas) {
      if (x.time <= a.time) continue;
      const stop = larga ? x.low <= b.value : x.high >= b.value;
      const obj = larga ? x.high >= objetivo : x.low <= objetivo;
      if (stop || obj) { toco = stop ? 'stop' : 'objetivo'; cuando = x.time; break; } // si toca los dos en la misma vela, se asume el stop
    }
    return { larga, objetivo, toco, cuando };
  }
  function pintarTrazos() {
    const caja = $('lienzo').getBoundingClientRect();
    const dpr = window.devicePixelRatio || 1;
    const objs = dibujo.objetos.filter((o) => FORMAS.has(o.tipo));
    const previa = primerPunto && cursorTrazo && FORMAS.has(estado.herramienta) ? { tipo: estado.herramienta, puntos: [...primerPunto, cursorTrazo], rr: 2, previa: true } : null;
    if (previa && previa.tipo === 'canal' && previa.puntos.length === 2) previa.puntos.push(previa.puntos[1]);
    if (previa && previa.tipo === 'texto') previa.tipo = null;
    const lista = previa && previa.tipo ? [...objs, previa] : objs;
    const r = grafico.timeScale().getVisibleLogicalRange();
    const firma = [caja.width, caja.height, r?.from, r?.to, principal.priceToCoordinate(1), principal.priceToCoordinate(1000), lista.length, previa ? JSON.stringify(previa.puntos) : '', estado.velas.length].join('|');
    if (firma === firmaTrazos) return;
    firmaTrazos = firma;
    if (capaTrazos.width !== Math.round(caja.width * dpr) || capaTrazos.height !== Math.round(caja.height * dpr)) {
      capaTrazos.width = Math.round(caja.width * dpr); capaTrazos.height = Math.round(caja.height * dpr);
      capaTrazos.style.width = caja.width + 'px'; capaTrazos.style.height = caja.height + 'px';
    }
    const g = capaTrazos.getContext('2d');
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.clearRect(0, 0, caja.width, caja.height);
    if (!lista.length || !estado.velas.length) return;
    // que no se dibuje encima de la escala de precios
    const ancho = caja.width - grafico.priceScale('right').width();
    g.save(); g.beginPath(); g.rect(0, 0, ancho, caja.height); g.clip();
    const etiqueta = (texto, x, y, fondo, color = '#fff') => {
      g.font = '700 11px Nunito, sans-serif';
      const w = g.measureText(texto).width + 10;
      x = Math.max(2, Math.min(x, ancho - w - 2)); // que no se corte contra la escala
      g.fillStyle = fondo; g.beginPath(); g.roundRect(x, y - 9, w, 18, 4); g.fill();
      g.fillStyle = color; g.fillText(texto, x + 5, y + 4);
    };
    for (const o of lista) {
      g.globalAlpha = o.previa ? 0.6 : 1;
      if (o.tipo === 'ops') {
        // una linea por operacion: verde si gano, roja si perdio, punteada si sigue abierta
        for (const op of o.lista) {
          const x1 = xDe(op.a), x2 = xDe(op.b), y1 = yDe(op.pa), y2 = yDe(op.pb);
          if ([x1, x2, y1, y2].some((z) => z == null) || x2 < 0 || x1 > ancho) continue;
          g.strokeStyle = g.fillStyle = op.pb >= op.pa ? COLORES.sube : COLORES.baja;
          g.lineWidth = 2; g.setLineDash(op.abierta ? [5, 4] : []);
          g.beginPath(); g.moveTo(x1, y1); g.lineTo(x2, y2); g.stroke(); g.setLineDash([]);
          g.globalAlpha = 0.07; g.fillRect(x1, 0, x2 - x1, caja.height); g.globalAlpha = 1;
        }
        continue;
      }
      const P = o.puntos.map((p) => ({ x: xDe(p.time), y: yDe(p.value) }));
      if (P.some((p) => p.x == null || p.y == null)) continue;
      if (o.tipo === 'rect') {
        const [a, b] = P;
        g.fillStyle = o.color ? o.color + '1f' : 'rgba(139,142,248,.12)'; g.strokeStyle = o.color || COLORES.acento; g.lineWidth = 1.5;
        g.fillRect(Math.min(a.x, b.x), Math.min(a.y, b.y), Math.abs(b.x - a.x), Math.abs(b.y - a.y));
        g.strokeRect(Math.min(a.x, b.x), Math.min(a.y, b.y), Math.abs(b.x - a.x), Math.abs(b.y - a.y));
        const [pa, pb] = o.puntos;
        const velas = Math.round(Math.abs(indiceDe(pb.time) - indiceDe(pa.time)));
        etiqueta(o.texto || `${pct((pb.value / pa.value - 1) * 100)} · ${velas} velas`, Math.min(a.x, b.x), Math.min(a.y, b.y) - 12, 'rgba(91,95,240,.9)');
      } else if (o.tipo === 'canal') {
        const [a, b, c] = P;
        // desplazamiento vertical del borde paralelo, medido en el tiempo del tercer punto
        const pendiente = (b.y - a.y) / ((b.x - a.x) || 1);
        const dy = c.y - (a.y + pendiente * (c.x - a.x));
        g.fillStyle = 'rgba(242,181,68,.09)';
        g.beginPath(); g.moveTo(a.x, a.y); g.lineTo(b.x, b.y); g.lineTo(b.x, b.y + dy); g.lineTo(a.x, a.y + dy); g.closePath(); g.fill();
        g.strokeStyle = COLORES.aviso; g.lineWidth = 2;
        g.beginPath(); g.moveTo(a.x, a.y); g.lineTo(b.x, b.y); g.moveTo(a.x, a.y + dy); g.lineTo(b.x, b.y + dy); g.stroke();
        g.setLineDash([4, 4]); g.lineWidth = 1;
        g.beginPath(); g.moveTo(a.x, a.y + dy / 2); g.lineTo(b.x, b.y + dy / 2); g.stroke(); g.setLineDash([]);
      } else if (o.tipo === 'texto') {
        g.font = '700 12.5px Nunito, sans-serif';
        const w = g.measureText(o.texto).width + 12;
        g.fillStyle = 'rgba(19,21,48,.88)'; g.strokeStyle = COLORES.aviso; g.lineWidth = 1;
        g.beginPath(); g.roundRect(P[0].x, P[0].y - 11, w, 22, 5); g.fill(); g.stroke();
        g.fillStyle = COLORES.aviso; g.fillText(o.texto, P[0].x + 6, P[0].y + 4.5);
      } else if (o.tipo === 'posicion') {
        const [a, b] = P;
        const res = resultadoPosicion(o);
        const yObj = yDe(res.objetivo);
        if (yObj == null) continue;
        const xFin = b.x - a.x > 30 ? b.x : a.x + Math.max(90, 25 * (grafico.timeScale().options().barSpacing || 6));
        g.fillStyle = 'rgba(43,196,138,.16)'; g.fillRect(a.x, Math.min(a.y, yObj), xFin - a.x, Math.abs(yObj - a.y));
        g.fillStyle = 'rgba(240,86,108,.16)'; g.fillRect(a.x, Math.min(a.y, b.y), xFin - a.x, Math.abs(b.y - a.y));
        g.strokeStyle = COLORES.texto; g.lineWidth = 1.5;
        g.beginPath(); g.moveTo(a.x, a.y); g.lineTo(xFin, a.y); g.stroke();
        const [pa, pb] = o.puntos;
        const pctObj = (res.objetivo / pa.value - 1) * 100, pctStop = (pb.value / pa.value - 1) * 100;
        const arriba = Math.min(yObj, b.y), abajo = Math.max(yObj, b.y);
        const tObj = `Objetivo ${fmt(res.objetivo, decimales(res.objetivo))} (${pct(pctObj)})`;
        const tStop = `Stop ${fmt(pb.value, decimales(pb.value))} (${pct(pctStop)})`;
        etiqueta(res.larga ? tObj : tStop, a.x + 4, arriba + 12, res.larga ? 'rgba(43,196,138,.9)' : 'rgba(240,86,108,.9)');
        etiqueta(res.larga ? tStop : tObj, a.x + 4, abajo - 12, res.larga ? 'rgba(240,86,108,.9)' : 'rgba(43,196,138,.9)');
        if (!o.previa) {
          const final = res.toco === 'objetivo' ? `Tocó el objetivo el ${fechaCorta(res.cuando)}` : res.toco === 'stop' ? `Tocó el stop el ${fechaCorta(res.cuando)}` : o.plan ? 'plan, todavía sin activar' : 'Sigue abierta';
          etiqueta(`${res.larga ? 'Compra' : 'Venta en corto'} · riesgo/beneficio 1:${fmt(o.objetivo != null ? Math.abs(o.objetivo - pa.value) / Math.abs(pa.value - pb.value) : o.rr, 1)} · ${final}`, a.x + 4, res.larga ? abajo + 14 : arriba - 14, 'rgba(19,21,48,.92)', res.toco === 'objetivo' ? COLORES.sube : res.toco === 'stop' ? COLORES.baja : COLORES.texto);
        }
      }
    }
    g.restore();
    g.globalAlpha = 1;
  }
  (function bucleTrazos() { try { pintarTrazos(); } catch (_) { /* grafico recreandose */ } requestAnimationFrame(bucleTrazos); })();

  // texto: un campito flotante donde se hizo clic
  function pedirTexto(punto, xy) {
    const ent = document.createElement('input');
    ent.className = 'trazo-texto'; ent.maxLength = 80; ent.placeholder = 'Escribí y apretá Enter';
    ent.style.left = xy.x + 'px'; ent.style.top = (xy.y - 14) + 'px';
    $('lienzo').appendChild(ent);
    ent.focus();
    let listo = false;
    const cerrar = (ok) => {
      if (listo) return; listo = true;
      const t = ent.value.trim();
      ent.remove();
      if (ok && t) dibujo.agregar({ tipo: 'texto', puntos: [punto], texto: t, mio: true });
      elegirHerramienta(null);
    };
    ent.addEventListener('keydown', (e) => { e.stopPropagation(); if (e.key === 'Enter') cerrar(true); if (e.key === 'Escape') cerrar(false); });
    ent.addEventListener('blur', () => cerrar(true));
  }
  // Ctrl+Z: deshace el ultimo dibujo
  document.addEventListener('keydown', (e) => {
    if (!(e.ctrlKey || e.metaKey) || e.key.toLowerCase() !== 'z' || e.shiftKey) return;
    if (e.target.closest('input, textarea, select, [contenteditable]')) return;
    if (!dibujo.objetos.length) return;
    e.preventDefault();
    dibujo.objetos.pop(); dibujo.pintar(); guardarDibujos();
    avisoBreve('Deshice el último dibujo.');
  });

  // ---- Medicion de un periodo: mantener apretado y arrastrar ----
  // Con Shift + arrastrar en cualquier momento, o con la regla de la barra.
  // La caja va del cierre de la primera vela al de la ultima, y la tarjeta
  // resume que paso en ese tramo.
  const lienzoEl = $('lienzo');
  const puntoDe = (e) => {
    const r = lienzoEl.getBoundingClientRect();
    const p = e.touches ? e.touches[0] || e.changedTouches[0] : e;
    return { x: p.clientX - r.left, y: p.clientY - r.top };
  };
  function velaEn(x) {
    const v = estado.velas;
    const l = grafico.timeScale().coordinateToLogical(x);
    if (l == null || !v.length) return null;
    return Math.max(0, Math.min(v.length - 1, Math.round(l)));
  }
  const quiereMedir = (e) => e.shiftKey || estado.herramienta === 'medir';
  function empezarMedicion(e) {
    if (e.target.closest('.med-tarjeta')) return;
    if (e.type === 'mousedown' && (e.button !== 0 || !quiereMedir(e))) return;
    if (e.type === 'touchstart' && estado.herramienta !== 'medir') return;
    const i = velaEn(puntoDe(e).x);
    if (i == null) return;
    // que el grafico no se desplace mientras se mide
    e.stopPropagation(); e.preventDefault();
    Object.assign(medicion, { a: i, b: i, arrastrando: true });
    $('aviso-herr').hidden = true;
    pintarMedicion();
  }
  function moverMedicion(e) {
    if (!medicion.arrastrando) return;
    const i = velaEn(puntoDe(e).x);
    if (i != null && i !== medicion.b) { medicion.b = i; pintarMedicion(); }
    if (e.cancelable) e.preventDefault();
  }
  function terminarMedicion() {
    if (!medicion.arrastrando) return;
    medicion.arrastrando = false;
    if (medicion.a === medicion.b) borrarMedicion();
    if (estado.herramienta === 'medir') elegirHerramienta(null);
  }
  function borrarMedicion() {
    Object.assign(medicion, { a: null, b: null, arrastrando: false, clave: '' });
    capaMed.hidden = true;
  }
  lienzoEl.addEventListener('mousedown', empezarMedicion, true);
  lienzoEl.addEventListener('touchstart', empezarMedicion, { capture: true, passive: false });
  window.addEventListener('mousemove', moverMedicion);
  window.addEventListener('touchmove', moverMedicion, { passive: false });
  window.addEventListener('mouseup', terminarMedicion);
  window.addEventListener('touchend', terminarMedicion);
  grafico.timeScale().subscribeVisibleLogicalRangeChange(() => { if (medicion.a != null) requestAnimationFrame(pintarMedicion); });
  new ResizeObserver(() => { if (medicion.a != null) requestAnimationFrame(pintarMedicion); }).observe(lienzoEl);

  function estadisticasPeriodo(ia, ib) {
    const v = estado.velas.slice(ia, ib + 1);
    const ini = v[0], fin = v[v.length - 1];
    let max = ini, min = ini, pico = ini.close, piso = ini.close, caida = 0, suba = 0, volumen = 0;
    for (const x of v) {
      if (x.high > max.high) max = x;
      if (x.low < min.low) min = x;
      pico = Math.max(pico, x.close); piso = Math.min(piso, x.close);
      caida = Math.min(caida, (x.close / pico - 1) * 100);
      suba = Math.max(suba, (x.close / piso - 1) * 100);
      volumen += x.volume || 0;
    }
    const rend = [];
    for (let i = 1; i < v.length; i++) rend.push(Math.log(v[i].close / v[i - 1].close));
    const n = rend.length;
    const media = n ? rend.reduce((s, r) => s + r, 0) / n : 0;
    const desvio = n > 1 ? Math.sqrt(rend.reduce((s, r) => s + (r - media) ** 2, 0) / (n - 1)) : 0;
    const seg = fin.time - ini.time;
    const dias = seg / 86400;
    return {
      ini, fin, velas: v.length - 1, seg, max, min,
      cambio: (fin.close / ini.close - 1) * 100, dif: fin.close - ini.close,
      rango: (max.high / min.low - 1) * 100, caida, suba,
      vol: n > 1 ? desvio * Math.sqrt(porAnio()) * 100 : null,
      alcistas: n ? rend.filter((r) => r > 0).length / n * 100 : null,
      mejor: n ? (Math.exp(Math.max(...rend)) - 1) * 100 : null,
      peor: n ? (Math.exp(Math.min(...rend)) - 1) * 100 : null,
      anual: dias >= 60 ? ((fin.close / ini.close) ** (365 / dias) - 1) * 100 : null,
      volumen, volProm: v.length ? volumen / v.length : 0,
    };
  }
  const duracion = (seg) => {
    const d = seg / 86400;
    if (d < 1) return `${fmt(seg / 3600, 0)} h`;
    if (d < 60) return `${fmt(d, 0)} días`;
    if (d < 730) return `${fmt(d / 30.44, 1)} meses`;
    return `${fmt(d / 365.25, 1)} años`;
  };
  const fechaMed = (t) => esIntradiario()
    ? new Date(t * 1000).toLocaleString('es-AR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false }).replace(',', '')
    : fechaCorta(t);
  const compacto = (n) => n >= 1e9 ? fmt(n / 1e9, 1) + ' mil M' : n >= 1e6 ? fmt(n / 1e6, 1) + ' M' : n >= 1e3 ? fmt(n / 1e3, 1) + ' mil' : fmt(n, 0);

  function pintarMedicion() {
    const v = estado.velas;
    if (medicion.a == null || !v.length || Math.max(medicion.a, medicion.b) >= v.length) { capaMed.hidden = true; return; }
    const ia = Math.min(medicion.a, medicion.b), ib = Math.max(medicion.a, medicion.b);
    const ts = grafico.timeScale();
    const x1 = ts.logicalToCoordinate(ia), x2 = ts.logicalToCoordinate(ib);
    const y1 = principal.priceToCoordinate(v[ia].close), y2 = principal.priceToCoordinate(v[ib].close);
    if ([x1, x2, y1, y2].some((n) => n == null)) { capaMed.hidden = true; return; }
    capaMed.hidden = false;
    const sube = v[ib].close >= v[ia].close;
    const caja = $('med-caja');
    caja.className = 'med-caja ' + (sube ? 'med-sube' : 'med-baja');
    Object.assign(caja.style, {
      left: Math.min(x1, x2) + 'px', width: Math.max(2, Math.abs(x2 - x1)) + 'px',
      top: Math.min(y1, y2) + 'px', height: Math.max(2, Math.abs(y2 - y1)) + 'px',
    });
    $('med-borde-1').style.left = x1 + 'px';
    $('med-borde-2').style.left = x2 + 'px';
    const clave = `${estado.sym}|${ia}|${ib}|${v.length}`;
    const tarjeta = $('med-tarjeta');
    if (clave !== medicion.clave) { medicion.clave = clave; tarjeta.innerHTML = htmlMedicion(ia, ib); compararConDolar(ia, ib, clave); }
    // la tarjeta va donde no tape la caja: al costado, arriba o abajo
    const ancho = lienzoEl.clientWidth - grafico.priceScale('right').width(), alto = lienzoEl.clientHeight - 28;
    const tw = tarjeta.offsetWidth, th = tarjeta.offsetHeight;
    const cx1 = Math.min(x1, x2), cx2 = Math.max(x1, x2), cy1 = Math.min(y1, y2), cy2 = Math.max(y1, y2);
    const medio = Math.max(4, Math.min(ancho - tw - 4, (cx1 + cx2 - tw) / 2));
    const enY = (y) => Math.max(4, Math.min(alto - th, y));
    const opciones = [
      [cx2 + 12, enY(cy1), cx2 + 12 + tw <= ancho],
      [cx1 - tw - 12, enY(cy1), cx1 - tw - 12 >= 0],
      [medio, cy1 - th - 10, cy1 - th - 10 >= 4],
      [medio, cy2 + 10, cy2 + 10 + th <= alto],
    ];
    const [left, top] = opciones.find((o) => o[2]) || [4, 4];
    tarjeta.style.left = left + 'px';
    tarjeta.style.top = top + 'px';
  }

  function htmlMedicion(ia, ib) {
    const s = estadisticasPeriodo(ia, ib);
    const m = moneda();
    const p = (x) => m + fmt(x, decimales(Math.abs(x)));
    const fila = (n, val, cls = '') => val == null ? '' : `<dt>${n}</dt><dd class="${cls}">${val}</dd>`;
    const signo = (x) => (x > 0 ? '+' : x < 0 ? '-' : '') + p(Math.abs(x));
    return `<div class="med-cab"><b class="${claseVar(s.cambio)}">${pct(s.cambio)}</b><span>${signo(s.dif)}</span>
        <button class="med-cerrar" type="button" aria-label="Cerrar medición" title="Cerrar (Esc)">×</button></div>
      <div class="med-fechas">${fechaMed(s.ini.time)} → ${fechaMed(s.fin.time)} · ${s.velas} velas · ${duracion(s.seg)}</div>
      <dl>
        ${fila('Máximo', `${p(s.max.high)} <small>${fechaMed(s.max.time)}</small>`)}
        ${fila('Mínimo', `${p(s.min.low)} <small>${fechaMed(s.min.time)}</small>`)}
        ${fila('Rango máx/mín', pct(s.rango))}
        ${fila('Peor caída', pct(s.caida), 'baja')}
        ${fila('Mayor suba', pct(s.suba), 'sube')}
        ${s.velas >= 2 ? fila('Volatilidad anual', s.vol == null ? null : fmt(s.vol, 1) + '%') : ''}
        ${s.velas >= 2 ? fila('Velas en alza', fmt(s.alcistas, 0) + '%') : ''}
        ${fila('Mejor / peor vela', s.mejor == null ? null : `<span class="sube">${pct(s.mejor)}</span> / <span class="baja">${pct(s.peor)}</span>`)}
        ${fila('Anualizado', s.anual == null ? null : pct(s.anual), claseVar(s.anual))}
        ${s.volumen > 0 ? fila('Volumen', `${compacto(s.volumen)} <small>prom. ${compacto(s.volProm)}</small>`) : ''}
        <dt class="med-ccl" hidden>En dólares CCL</dt><dd class="med-ccl" hidden></dd>
      </dl>`;
  }
  // En pesos, la pregunta obligada: ¿le gano al dolar?
  async function compararConDolar(ia, ib, clave) {
    if (estado.tipo === 'cripto' || estado.moneda === 'USD' || usdNativo()) return;
    try {
      const ccl = await Datos.cclHistorico();
      const en = (t) => { let r = null; for (const c of ccl) { if (c.time > t) break; r = c.valor; } return r; };
      const v = estado.velas, d1 = en(v[ia].time), d2 = en(v[ib].time);
      if (medicion.clave !== clave || !d1 || !d2) return;
      const dolar = (d2 / d1 - 1) * 100;
      const real = ((v[ib].close / d2) / (v[ia].close / d1) - 1) * 100;
      document.querySelectorAll('#med-tarjeta .med-ccl').forEach((el) => { el.hidden = false; });
      $('med-tarjeta').querySelector('dd.med-ccl').innerHTML = `<span class="${claseVar(real)}">${pct(real)}</span> <small>CCL ${pct(dolar)}</small>`;
    } catch (_) { /* sin CCL: la fila queda oculta */ }
  }
  capaMed.addEventListener('click', (e) => { if (e.target.closest('.med-cerrar')) borrarMedicion(); });

  // ---------------- Visibles y rango ----------------
  function visibles() {
    const v = estado.velas;
    const r = grafico.timeScale().getVisibleLogicalRange();
    if (!r) return v.slice(-250);
    const desde = Math.max(0, Math.floor(r.from)), hasta = Math.min(v.length - 1, Math.ceil(r.to));
    const sel = v.slice(desde, hasta + 1);
    return sel.length >= 30 ? sel : v.slice(-Math.min(v.length, 120));
  }
  function aplicarRango() {
    const v = estado.velas;
    if (!v.length) return;
    const ts = grafico.timeScale();
    const fin = v[v.length - 1].time;
    const dias = estado.rango;
    if (!dias || fin - dias * 86400 <= v[0].time) ts.fitContent();
    else ts.setVisibleRange({ from: fin - dias * 86400, to: fin });
  }

  // Hace lugar a la derecha de la ultima vela sin mover el comienzo de lo
  // visible (de ahi sale el periodo de los analisis). Devuelve cuantas velas.
  function verFuturo() {
    const ts = grafico.timeScale(), r = ts.getVisibleLogicalRange(), n = estado.velas.length - 1;
    if (!r) return 20;
    const margen = Math.max(14, Math.round((n - r.from) * 0.22));
    if (r.to < n + margen) ts.setVisibleLogicalRange({ from: r.from, to: n + margen });
    return margen;
  }

  // ---------------- Bonos: precio con los pagos incluidos ----------------
  const esSoberano = (tipo, sym) => tipo === 'bonds' && RentaFija.serieDe(sym) != null;
  const conAjuste = () => estado.ajustar && esSoberano(estado.tipo, estado.sym);
  // `v`: diaria y en la moneda en que opera la especie
  async function conPagos(tipo, sym, v) {
    if (!esSoberano(tipo, sym) || !v.length) return v;
    let cambio = () => 1;
    if (!/[DC]$/.test(sym)) {
      const ccl = await Datos.cclHistorico();
      cambio = (t) => { let lo = 0, hi = ccl.length - 1; while (lo < hi) { const m = (lo + hi + 1) >> 1; if (ccl[m].time <= t) lo = m; else hi = m - 1; } return ccl[lo].valor; };
    }
    return Object.assign(RentaFija.ajustar(v, sym, cambio), { fuente: v.fuente, soloCierre: v.soloCierre });
  }
  async function setAjuste(on) {
    if (!esSoberano(estado.tipo, estado.sym)) return false;
    estado.ajustar = !!on;
    await cargar(estado.tipo, estado.sym, estado.intervalo);
    return true;
  }
  $('b-aj').addEventListener('click', () => setAjuste(!estado.ajustar));
  // velas diarias de cualquier instrumento, para comparar sin tocar el grafico
  async function velasDe(tipo, sym, { usd = false, pagos = true } = {}) {
    let v = tipo === 'ratio' ? await historicoRatio(sym) : await Datos.historico(tipo, sym, tipo === 'cripto' ? '1d' : null);
    if (pagos) v = await conPagos(tipo, sym, v);
    if (usd && !['cripto', 'ratio'].includes(tipo) && !enDolares(tipo, sym)) v = await aDolares(v);
    return v;
  }

  // ---------------- Moneda (pesos o dolares CCL) ----------------
  async function convertir(v) {
    if (estado.moneda !== 'USD' || estado.tipo === 'cripto' || estado.tipo === 'ratio' || usdNativo()) return v;
    return aDolares(v);
  }
  async function setMoneda(m) {
    if ((estado.tipo === 'cripto' || usdNativo()) && m === 'USD') return false;
    estado.moneda = m;
    $('b-ars').classList.toggle('activo', m === 'ARS');
    $('b-usd').classList.toggle('activo', m === 'USD');
    await cargar(estado.tipo, estado.sym, estado.intervalo);
    return true;
  }
  $('b-ars').addEventListener('click', () => setMoneda('ARS'));
  $('b-usd').addEventListener('click', () => setMoneda('USD'));
  function setLog(on) {
    estado.log = on ?? !estado.log;
    grafico.priceScale('right').applyOptions({ mode: estado.log ? LC.PriceScaleMode.Logarithmic : LC.PriceScaleMode.Normal });
    $('b-log').classList.toggle('activo', estado.log); guardar();
  }
  $('b-log').addEventListener('click', () => setLog());
  function setTipoGrafico(t) {
    estado.tipoGrafico = t;
    $('tipo-grafico').value = t;
    crearPrincipal(); pintarPrincipal(); dibujo.pintar(); guardar();
  }
  $('tipo-grafico').value = estado.tipoGrafico;
  $('tipo-grafico').addEventListener('change', (e) => setTipoGrafico(e.target.value));

  // ---------------- Curva de capital (laboratorio) ----------------
  function mostrarCurva(res, nombre) {
    quitarPane('curva');
    const pane = crearPane('curva', `Capital: ${nombre} vs. comprar y mantener (base 100)`, { editable: false });
    pane.base.setData(estado.velas.map((x) => ({ time: x.time })));
    pane.series = [
      crearSerie(pane.chart, { tipo: 'linea', datos: res.curvaBH, color: COLORES.texto, ancho: 1.5, etiqueta: true, titulo: 'Mantener' }),
      crearSerie(pane.chart, { tipo: 'linea', datos: res.curva, color: COLORES.aviso, ancho: 2, etiqueta: true, titulo: 'Estrategia' }),
    ];
    pane.el.classList.add('pane-curva');
    const r = grafico.timeScale().getVisibleLogicalRange();
    if (r) pane.chart.timeScale().setVisibleLogicalRange(r);
  }

  // ---------------- Ratios ----------------
  // Cociente vela a vela entre dos instrumentos, solo en las fechas que
  // tienen los dos. Sirve como cualquier instrumento: indicadores, figuras,
  // estrategias. Ej.: AL30/AL30D es el dolar MEP implicito.
  async function historicoRatio(sym) {
    const [a, b] = patasRatio(sym);
    const [va, vb] = await Promise.all([Datos.historico(a.tipo, a.sym), Datos.historico(b.tipo, b.sym)]);
    const porFecha = new Map(vb.map((x) => [x.time, x]));
    const out = [];
    for (const x of va) {
      const y = porFecha.get(x.time);
      if (!y || !y.open || !y.close) continue;
      const o = x.open / y.open, c = x.close / y.close;
      out.push({ time: x.time, open: o, close: c, high: Math.max(o, c, x.high / y.high), low: Math.min(o, c, x.low / y.low), volume: 0 });
    }
    const fuentes = [...new Set([va.fuente, vb.fuente].filter(Boolean))].join(' y ') || 'data912';
    return Object.assign(out, { fuente: fuentes, soloCierre: !!(va.soloCierre || vb.soloCierre) });
  }

  // ---------------- Comparar ----------------
  // Otros instrumentos superpuestos y llevados a la misma base que el
  // principal en la primera vela visible: asi se ve quien rindio mas en el
  // tramo sin cambiar la escala (los indicadores siguen funcionando).
  const COLORES_COMP = ['#f472b6', '#67e8f9', '#a3e635', '#fb923c'];
  async function serieComparable(c) {
    let v = c.tipo === 'ratio' ? await historicoRatio(c.sym) : await Datos.historico(c.tipo, c.sym, c.tipo === 'cripto' ? '1d' : null);
    if (estado.ajustar) v = await conPagos(c.tipo, c.sym, v);
    if (estado.moneda === 'USD' && !['cripto', 'ratio', 'eeuu'].includes(c.tipo) && !enDolares(c.tipo, c.sym)) v = await aDolares(v);
    return v;
  }
  async function agregarComparacion(tipo, sym) {
    if (tipo === estado.tipo && sym === estado.sym) return false;
    if (estado.comparar.some((c) => c.tipo === tipo && c.sym === sym)) return true;
    if (estado.comparar.length >= 4) quitarComparacion(0); // como mucho 4 a la vez
    const usados = new Set(estado.comparar.map((c) => c.color));
    const c = { tipo, sym, color: COLORES_COMP.find((x) => !usados.has(x)) || COLORES_COMP[0] };
    estado.comparar.push(c);
    guardar();
    await pintarComparaciones(true);
    return true;
  }
  function quitarComparacion(i) {
    const [c] = estado.comparar.splice(i, 1);
    if (c && c.serie) { grafico.removeSeries(c.serie); seriesComparadas.delete(c.serie); }
    guardar(); pintarLeyenda();
  }
  async function pintarComparaciones(recargar = false) {
    const v = estado.velas;
    // series de comparaciones que ya no estan
    for (const s of seriesComparadas) if (!estado.comparar.some((c) => c.serie === s)) grafico.removeSeries(s);
    seriesComparadas.clear();
    if (!estado.comparar.length || !v.length) { pintarLeyenda(); return; }
    if (recargar) {
      await Promise.all(estado.comparar.map(async (c) => {
        try { c.datos = await serieComparable(c); c.error = false; } catch (_) { c.datos = []; c.error = true; }
      }));
    }
    const r = grafico.timeScale().getVisibleLogicalRange();
    const i0 = Math.max(0, Math.min(v.length - 1, r ? Math.ceil(r.from) : 0));
    const i1 = Math.max(0, Math.min(v.length - 1, r ? Math.floor(r.to) : v.length - 1));
    const t0 = v[i0].time, base = v[i0].close;
    estado.rendVisible = (v[i1].close / base - 1) * 100;
    for (const c of estado.comparar) {
      // Se alinea a las fechas del principal (el ultimo dato a esa fecha), asi
      // no se suman al eje los fines de semana de cripto ni fechas sueltas, y
      // en replay no se ve nada del futuro.
      const d = [];
      const src = c.datos || [];
      for (let j = -1, k = 0; k < v.length; k++) {
        while (j + 1 < src.length && src[j + 1].time <= v[k].time) j++;
        if (j >= 0 && v[k].time - src[j].time <= 7 * 86400) d.push({ time: v[k].time, close: src[j].close });
      }
      const ref = d.find((x) => x.time >= t0);
      if (!ref) { c.rend = null; if (c.serie) c.serie.setData([]); continue; }
      const k = base / ref.close;
      if (!c.serie) c.serie = grafico.addLineSeries({ color: c.color, lineWidth: 2, priceLineVisible: false, lastValueVisible: true, crosshairMarkerVisible: false, title: nombreSym(c.tipo, c.sym) });
      c.serie.setData(d.map((x) => ({ time: x.time, value: x.close * k })));
      const fin = [...d].reverse().find((x) => x.time <= v[i1].time);
      c.rend = fin ? (fin.close / ref.close - 1) * 100 : null;
      seriesComparadas.add(c.serie);
    }
    pintarLeyenda();
  }
  const seriesComparadas = new Set();
  let compPendiente = false;
  grafico.timeScale().subscribeVisibleLogicalRangeChange(() => {
    if (!estado.comparar.length || compPendiente) return;
    compPendiente = true;
    requestAnimationFrame(() => { compPendiente = false; pintarComparaciones(); });
  });
  async function aDolares(v) {
    const ccl = await Datos.cclHistorico();
    let j = 0;
    return v.filter((x) => x.time >= ccl[0].time).map((x) => {
      while (j < ccl.length - 1 && ccl[j + 1].time <= x.time) j++;
      const d = ccl[j].valor;
      return { ...x, open: x.open / d, high: x.high / d, low: x.low / d, close: x.close / d };
    });
  }

  // ---- ventana de comparar y ratios ----
  const PRESETS_RATIO = [
    ['Dólar MEP implícito', 'bonds:AL30/bonds:AL30D', 'Pesos que se pagan por cada dólar comprando AL30 y vendiendo AL30D.'],
    ['Dólar CCL implícito', 'bonds:AL30/bonds:AL30C', 'Lo mismo, contra la especie cable (dólares afuera).'],
    ['Brecha CCL / MEP', 'bonds:AL30D/bonds:AL30C', 'Cuánto más caro está el cable que el MEP.'],
    ['Ley NY vs. ley local', 'bonds:GD30D/bonds:AL30D', 'El premio que paga el mercado por la ley de Nueva York.'],
    ['Galicia vs. Macro', 'stocks:GGAL/stocks:BMA', 'Fuerza relativa entre los dos bancos más grandes.'],
    ['YPF vs. Pampa', 'stocks:YPFD/stocks:PAMP', 'Petróleo contra energía eléctrica.'],
    ['Merval vs. S&P 500', 'indices:M/cedears:SPY', 'Argentina contra Wall Street, ambos en pesos.'],
    ['Ethereum vs. Bitcoin', 'cripto:ETHUSDT/cripto:BTCUSDT', 'Si ETH le gana o le pierde a BTC.'],
  ];
  function pintarModalComp() {
    const q = $('comp-buscar').value.trim();
    const enc = q ? buscarSimbolo(q) : null;
    const nombre = nombreSym(estado.tipo, estado.sym);
    $('comp-resultado').innerHTML = !q ? '<p class="vacio">Escribí un ticker: GGAL, AL30D, SPY, BTC, MERVAL…</p>'
      : !enc ? `<p class="vacio">No encuentro "${q.replace(/[<>&"]/g, '')}".</p>`
      : `<div class="comp-acciones"><b>${nombreSym(enc.tipo, enc.sym)}</b> <small>${NOMBRE_TIPO[enc.tipo]}</small>
          <button class="enviar" data-comp="superponer">Superponer a ${nombre}</button>
          <button class="enviar sec" data-comp="ratio">Ver ratio ${nombre} / ${nombreSym(enc.tipo, enc.sym)}</button></div>`;
    $('comp-activas').innerHTML = estado.comparar.length
      ? '<h3>Superpuestos</h3><div class="activos-chips">' + estado.comparar.map((c, i) => `<button class="chip-ind" data-quitar-comp="${i}"><i style="background:${c.color}"></i>${nombreSym(c.tipo, c.sym)}<span aria-label="Quitar">×</span></button>`).join('') + '</div>'
      : '';
    $('comp-presets').innerHTML = PRESETS_RATIO.map(([n, s, d]) => `<button class="ind-item" data-ratio="${s}"><span>${n} <small class="mono">${nombreSym('ratio', s)}</small></span><small>${d}</small></button>`).join('');
  }
  $('abrir-comp').addEventListener('click', () => { $('comp-buscar').value = ''; pintarModalComp(); abrirModal('modal-comp'); $('comp-buscar').focus(); });
  $('comp-buscar').addEventListener('input', pintarModalComp);
  $('modal-comp').addEventListener('click', async (e) => {
    const q = $('comp-buscar').value.trim();
    const enc = q ? buscarSimbolo(q) : null;
    const b = e.target.closest('[data-comp]');
    if (b && enc) {
      cerrarModal('modal-comp');
      if (b.dataset.comp === 'superponer') await agregarComparacion(enc.tipo, enc.sym);
      else cargar('ratio', symRatio({ tipo: estado.tipo === 'ratio' ? patasRatio(estado.sym)[0].tipo : estado.tipo, sym: estado.tipo === 'ratio' ? patasRatio(estado.sym)[0].sym : estado.sym }, enc));
      return;
    }
    const r = e.target.closest('[data-ratio]');
    if (r) { cerrarModal('modal-comp'); cargar('ratio', r.dataset.ratio); return; }
    const qc = e.target.closest('[data-quitar-comp]');
    if (qc) { quitarComparacion(+qc.dataset.quitarComp); pintarModalComp(); }
  });

  // ---------------- Replay ----------------
  // Volver a una fecha y avanzar vela por vela sin ver lo que vino despues.
  // Todo (indicadores, asistente, laboratorio, medicion) trabaja solo con las
  // velas ya mostradas.
  function empezarReplay(idx) {
    const todas = estado.velas;
    if (idx < 30 || idx >= todas.length - 1) { avisoBreve('Elegí una vela con historia antes y velas después.'); return; }
    estado.replay = { todas, i: idx, timer: null, velocidad: 1 };
    dibujo.reiniciar();
    pasoReplay(0);
    $('replay').hidden = false;
    grafico.timeScale().scrollToRealTime();
  }
  function pasoReplay(n) {
    const r = estado.replay;
    if (!r) return;
    r.i = Math.min(r.todas.length - 1, r.i + n);
    estado.velas = r.todas.slice(0, r.i + 1);
    pintarPrincipal();
    pintarIndicadores();
    if (!$('perfil').hidden) pintarPerfil();
    if (estado.comparar.length) pintarComparaciones();
    actualizarCabecera();
    const t = estado.velas[estado.velas.length - 1].time;
    $('replay-fecha').textContent = esIntradiario() ? new Date(t * 1000).toLocaleString('es-AR') : fechaCorta(t);
    $('replay-resto').textContent = `faltan ${r.todas.length - 1 - r.i} velas`;
    if (r.i >= r.todas.length - 1) pausarReplay();
  }
  function reproducirReplay() {
    const r = estado.replay;
    if (!r) return;
    if (r.timer) { pausarReplay(); return; }
    r.timer = setInterval(() => pasoReplay(1), 900 / r.velocidad);
    $('replay-play').textContent = '⏸'; $('replay-play').setAttribute('aria-label', 'Pausar');
  }
  function pausarReplay() {
    const r = estado.replay;
    if (r && r.timer) { clearInterval(r.timer); r.timer = null; }
    $('replay-play').textContent = '▶'; $('replay-play').setAttribute('aria-label', 'Reproducir');
  }
  function salirReplay(repintar = true) {
    const r = estado.replay;
    if (!r) return;
    pausarReplay();
    estado.velas = r.todas;
    estado.replay = null;
    $('replay').hidden = true;
    if (repintar) {
      pintarPrincipal(); pintarIndicadores(); actualizarCabecera(); dibujo.restaurar();
      if (estado.comparar.length) pintarComparaciones();
      if (!$('perfil').hidden) pintarPerfil();
    }
  }
  $('abrir-replay').addEventListener('click', () => {
    if (estado.replay) { salirReplay(); return; }
    elegirHerramienta('replay');
  });
  $('replay').addEventListener('click', (e) => {
    const b = e.target.closest('button');
    if (!b) return;
    if (b.id === 'replay-play') reproducirReplay();
    else if (b.id === 'replay-mas') pasoReplay(1);
    else if (b.id === 'replay-mas10') pasoReplay(10);
    else if (b.id === 'replay-salir') salirReplay();
  });
  $('replay-vel').addEventListener('change', (e) => {
    const r = estado.replay;
    if (!r) return;
    r.velocidad = +e.target.value;
    if (r.timer) { pausarReplay(); reproducirReplay(); }
  });
  document.addEventListener('keydown', (e) => {
    if (!estado.replay || e.target.closest('input, textarea, select')) return;
    if (e.key === 'ArrowRight') { e.preventDefault(); pasoReplay(e.shiftKey ? 10 : 1); }
    else if (e.key === ' ') { e.preventDefault(); reproducirReplay(); }
  });
  function avisoBreve(texto) {
    const a = $('aviso-herr');
    a.textContent = texto; a.hidden = false;
    clearTimeout(avisoBreve.t);
    avisoBreve.t = setTimeout(() => { if (!estado.herramienta) a.hidden = true; }, 2600);
  }

  // ---------------- Favoritos ----------------
  const esFav = (tipo, sym) => estado.favs.some((f) => f.tipo === tipo && f.sym === sym);
  function pintarEstrella() {
    const b = $('b-fav');
    const on = esFav(estado.tipo, estado.sym);
    b.classList.toggle('activo', on);
    b.textContent = on ? '★' : '☆';
    b.setAttribute('aria-label', on ? 'Quitar de favoritos' : 'Agregar a favoritos');
    b.title = b.getAttribute('aria-label');
  }
  // agrega o quita un favorito (lo usan la estrella y el Monitor)
  function alternarFav(tipo, sym, poner = !esFav(tipo, sym)) {
    if (!poner) estado.favs = estado.favs.filter((f) => !(f.tipo === tipo && f.sym === sym));
    else if (!esFav(tipo, sym)) estado.favs.push({ tipo, sym });
    pintarEstrella(); guardar();
    if (estado.tipoLista === 'favs') pintarLista();
    document.dispatchEvent(new CustomEvent('favoritos'));
  }
  $('b-fav').addEventListener('click', () => alternarFav(estado.tipo, estado.sym));

  // ---------------- Carga de un instrumento ----------------
  let velaVivo = null;
  let cargaActual = 0;
  async function cargar(tipo, sym, intervalo) {
    const id = ++cargaActual;
    estado.tipo = tipo; estado.sym = sym;
    estado.intervalo = intervalo || (tipo === 'cripto' ? '1d' : 'd');
    const fijo = tipo === 'cripto' || tipo === 'ratio' || enDolares(tipo, sym); // ya cotiza en dolares, o es un cociente
    if (fijo && estado.moneda === 'USD') { estado.moneda = 'ARS'; }
    $('b-ars').classList.toggle('activo', estado.moneda === 'ARS' && !fijo);
    $('b-usd').classList.toggle('activo', estado.moneda === 'USD');
    $('b-usd').disabled = fijo;
    $('b-ars').disabled = fijo;
    $('b-aj').hidden = !esSoberano(tipo, sym);
    $('b-aj').classList.toggle('activo', conAjuste());
    if (velaVivo) { velaVivo.cerrar(); velaVivo = null; }
    if (estado.replay) salirReplay(false);
    dibujo.reiniciar();
    quitarPane('curva');
    pintarIntervalos();
    marcarSeleccion();
    $('inst-nombre').textContent = nombreSym(tipo, sym);
    pintarEstrella();
    guardar();
    const fuente = (f, extra = '') => {
      $('inst-fuente').innerHTML = tipo === 'cripto'
        ? '<span class="vivo">En vivo</span> · Binance'
        : `${NOMBRE_TIPO[tipo]} · ${f}${tipo === 'indices' ? '' : ' · con demora'} · ${esSemanal() ? 'semanal' : 'diario'}${extra}`
          + (estado.moneda === 'USD' && !fijo ? ' · <b class="usd">en dólares CCL</b>' : '')
          + (enDolares(tipo, sym) ? ' · en dólares' : '') + (conAjuste() ? ' · <b class="usd">con pagos</b>' : '');
    };
    fuente(tipo === 'indices' ? 'BYMA' : 'data912');
    const cartel = document.createElement('div');
    cartel.className = 'cargando-grafico'; cartel.textContent = 'Cargando ' + nombreSym(tipo, sym) + '…';
    $('lienzo').appendChild(cartel);
    try {
      let v;
      if (tipo === 'cripto') v = await Datos.velasCripto(sym, estado.intervalo);
      else if (tipo === 'ratio') {
        v = await historicoRatio(sym);
        if (esSemanal()) v = Object.assign(semanal(v), { fuente: v.fuente, soloCierre: v.soloCierre });
      } else {
        v = await Datos.historicoAR(tipo, sym);
        if (conAjuste()) v = await conPagos(tipo, sym, v);
        if (esSemanal()) v = semanal(v);
      }
      if (id !== cargaActual) return;
      if (!v.length) throw new Error('sin datos');
      if (v.fuente) fuente(v.fuente, v.fuente === 'BYMA' && tipo !== 'indices' ? ' · últimos 2 años'
        : v.soloCierre ? ' · solo cierres' : '');
      if (!!v.soloCierre !== !!estado.soloCierre) { estado.soloCierre = !!v.soloCierre; crearPrincipal(); }
      estado.crudas = v;
      estado.velas = await convertir(v);
      if (id !== cargaActual) return;
      pintarPrincipal();
      grafico.applyOptions({ timeScale: { timeVisible: esIntradiario() } });
      pintarIndicadores();
      aplicarRango();
      actualizarCabecera();
      dibujo.restaurar();
      pintarComparaciones(true);
      // el grafico aplica el rango en el proximo cuadro; hasta entonces
      // `visibles()` devolveria el rango del instrumento anterior
      await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
      if (!$('perfil').hidden) pintarPerfil();
      if (tipo === 'cripto') {
        velaVivo = Datos.velaEnVivo(sym, estado.intervalo, (vela) => {
          if (id !== cargaActual || estado.replay) return;
          const vs = estado.velas, ult = vs[vs.length - 1];
          if (vela.time === ult.time) vs[vs.length - 1] = vela;
          else if (vela.time > ult.time) vs.push(vela);
          else return;
          const t = estado.tipoGrafico;
          if (t === 'heikin') principal.update(Indicadores.heikinAshi(vs.slice(-60)).pop());
          else principal.update(t === 'linea' || t === 'area' ? { time: vela.time, value: vela.close } : vela);
          if (tieneIndicador('vol')) volumenSerie.update({ time: vela.time, value: vela.volume, color: vela.close >= vela.open ? 'rgba(43,196,138,.35)' : 'rgba(240,86,108,.35)' });
          actualizarCabecera();
        });
      }
      document.dispatchEvent(new CustomEvent('instrumento-cargado'));
    } catch (e) {
      if (id !== cargaActual) return;
      estado.velas = []; estado.crudas = [];
      principal.setData([]); volumenSerie.setData([]);
      $('inst-precio').textContent = '';
      $('inst-var').className = 'inst-var';
      $('inst-var').textContent = tipo === 'indices' || /Failed to fetch|404|502/.test(e.message)
        ? (window.OBOL_WEB
          ? 'No pude traer el histórico de BYMA. Probá de nuevo en un rato.'
          : 'No se pudo leer el histórico. Los datos de BYMA necesitan el servidor de la terminal (servidor.py).')
        : 'No hay histórico disponible para este instrumento.';
    } finally {
      cartel.remove();
    }
  }

  function semanal(v) {
    const out = [];
    for (const x of v) {
      const d = new Date(x.time * 1000);
      const lunes = x.time - ((d.getUTCDay() + 6) % 7) * 86400;
      const u = out[out.length - 1];
      if (u && u.time === lunes) {
        u.high = Math.max(u.high, x.high); u.low = Math.min(u.low, x.low); u.close = x.close; u.volume += x.volume;
      } else out.push({ ...x, time: lunes });
    }
    return out;
  }

  function actualizarCabecera() {
    const v = estado.velas;
    const ultimo = v.length ? v[v.length - 1].close : null;
    if (estado.replay) { // en replay el "hoy" es la ultima vela mostrada
      const ant = v.length > 1 ? v[v.length - 2].close : null;
      $('inst-precio').textContent = ultimo == null ? '' : moneda() + fmt(ultimo, decimales(ultimo));
      const r = ant ? (ultimo / ant - 1) * 100 : null;
      $('inst-var').textContent = r == null ? '' : `${pct(r)} el ${fechaCorta(v[v.length - 1].time)}`;
      $('inst-var').className = 'inst-var ' + claseVar(r);
      return;
    }
    const fila = cotizacion(estado.tipo, estado.sym);
    const precio = estado.tipo === 'cripto' || estado.moneda === 'USD' ? ultimo : fila ? fila.precio : ultimo;
    const variacion = fila ? fila.var : null;
    $('inst-precio').textContent = precio == null ? '' : moneda() + fmt(precio, decimales(precio));
    const iv = $('inst-var');
    iv.textContent = variacion == null ? '' : pct(variacion) + (estado.tipo === 'cripto' ? ' 24 h' : ' hoy');
    iv.className = 'inst-var ' + claseVar(variacion);
  }

  function pintarIntervalos() {
    const ops = estado.tipo === 'cripto'
      ? [['15m', '15m'], ['1h', '1h'], ['4h', '4h'], ['1D', '1d'], ['1S', '1w']]
      : [['1D', 'd'], ['1S', 'w']];
    $('intervalos').innerHTML = ops.map(([t, v]) =>
      `<button data-int="${v}" class="${v === estado.intervalo ? 'activo' : ''}">${t}</button>`).join('');
  }

  // ---------------- Lista ----------------
  const filtroTexto = () => $('buscar').value.trim().toUpperCase();
  function pintarLista() {
    const tipo = estado.tipoLista || 'stocks';
    if (tipo === 'favs') { pintarFavoritos(); return; }
    const todas = estado.paneles[tipo] || [];
    const q = filtroTexto();
    // ordenadas por monto operado: lo mas liquido arriba
    const orden = tipo === 'cripto' || tipo === 'indices' || tipo === 'mundo' ? todas
      : [...todas].sort((a, b) => (b.monto || 0) - (a.monto || 0));
    const coinciden = q ? orden.filter((f) => f.sym.includes(q) || nombreSym(tipo, f.sym).toUpperCase().includes(q)) : orden;
    // primero los que empiezan con lo buscado
    if (q) coinciden.sort((a, b) => (b.sym.startsWith(q) - a.sym.startsWith(q)) || (b.sym === q) - (a.sym === q));
    const filas = coinciden.slice(0, MAX_FILAS);
    $('filas').innerHTML = filas.map((f) => `
      <button class="fila" role="option" data-sym="${f.sym}" aria-selected="${tipo === estado.tipo && f.sym === estado.sym}">
        <span class="s">${nombreSym(tipo, f.sym)}</span>
        <span class="p">${fmt(f.precio, decimales(f.precio))}</span>
        <span class="c ${claseVar(f.var)}">${pct(f.var)}</span>
      </button>`).join('') || `<p class="lista-pie">${todas.length ? 'Sin resultados.'
        : estado.sinPaneles && tipo !== 'cripto' && tipo !== 'mundo'
          ? 'No pude traer los precios del mercado argentino (data912). Suele pasar con un bloqueador de anuncios, un antivirus o la red de una oficina: probá desactivarlo para obolfinance.com.ar o recargá en un rato.'
          : 'Cargando…'}</p>`;
    const n = (x) => x.toLocaleString('es-AR');
    $('lista-pie').textContent = tipo === 'cripto' ? 'Precios en vivo de Binance. Variación de las últimas 24 h.'
      : tipo === 'indices' ? 'Datos de BYMA, actualizados cada 5 minutos.'
      : tipo === 'mundo' ? 'Contratos perpetuos de Hyperliquid que siguen a cada índice, materia prima o moneda. Operan 24/7: no son la cotización oficial.'
      : q ? `${n(coinciden.length)} de ${n(todas.length)} coinciden${coinciden.length > MAX_FILAS ? `; se ven los ${MAX_FILAS} más operados` : ''}.`
      : !todas.length ? ''
      : todas.length > MAX_FILAS ? `Los ${MAX_FILAS} más operados de ${n(todas.length)}. Buscá para ver el resto.`
      : `${n(todas.length)} instrumentos, de más a menos operado.`;
  }
  function pintarFavoritos() {
    const q = filtroTexto();
    const filas = estado.favs.filter((f) => !q || nombreSym(f.tipo, f.sym).toUpperCase().includes(q));
    $('filas').innerHTML = filas.map((f) => {
      const c = cotizacion(f.tipo, f.sym);
      const p = c ? c.precio : null;
      return `<button class="fila" role="option" data-tipo="${f.tipo}" data-sym="${f.sym}" aria-selected="${f.tipo === estado.tipo && f.sym === estado.sym}">
        <span class="s">${nombreSym(f.tipo, f.sym)}<small class="fila-tipo">${NOMBRE_TIPO[f.tipo]}</small></span>
        <span class="p">${p == null ? '…' : fmt(p, decimales(p))}</span>
        <span class="c ${claseVar(c?.var)}">${c ? pct(c.var) : ''}</span>
      </button>`;
    }).join('') || '<p class="lista-pie">Todavía no tenés favoritos. Abrí un instrumento y tocá la ☆ al lado del nombre.</p>';
    $('lista-pie').textContent = 'Tus favoritos. Se guardan en este navegador.';
  }
  function marcarSeleccion() {
    document.querySelectorAll('.fila').forEach((b) =>
      b.setAttribute('aria-selected', String((b.dataset.tipo || estado.tipoLista || 'stocks') === estado.tipo && b.dataset.sym === estado.sym)));
  }
  function tickCripto(t) {
    const lista = estado.paneles.cripto;
    if (!lista) return;
    const f = lista.find((x) => x.sym === t.sym);
    if (!f) return;
    const antes = f.precio;
    f.precio = t.precio; f.var = t.var;
    if (estado.tipoLista === 'cripto') {
      const b = document.querySelector(`.fila[data-sym="${t.sym}"]`);
      if (b && antes !== t.precio) {
        b.querySelector('.p').textContent = fmt(t.precio, decimales(t.precio));
        const c = b.querySelector('.c');
        c.textContent = pct(t.var); c.className = 'c ' + claseVar(t.var);
        b.classList.remove('destello-sube', 'destello-baja');
        void b.offsetWidth;
        b.classList.add(t.precio > antes ? 'destello-sube' : 'destello-baja');
      }
    }
    pintarCintaCripto(t);
    if (estado.tipo === 'cripto' && estado.sym === t.sym) actualizarCabecera();
    document.dispatchEvent(new CustomEvent('precio', { detail: { tipo: 'cripto', sym: t.sym, precio: t.precio, var: t.var } }));
  }

  // ---------------- Cinta y mercado ----------------
  const cinta = { fijos: [], cripto: {} };
  // fecha del ultimo cierre de un indice si no es de hoy (BYMA publica con atraso)
  const cierreViejo = (f) => {
    if (!f.fecha || f.fecha >= Math.floor(Date.now() / 86400000) * 86400) return '';
    return new Date(f.fecha * 1000).toLocaleDateString('es-AR', { day: '2-digit', month: '2-digit', timeZone: 'UTC' });
  };
  function pintarCinta() {
    const item = (n, v, c = '') => `<span class="cinta-item"><span class="n">${n}</span><span class="v ${c}">${v}</span></span>`;
    const cr = ['BTCUSDT', 'ETHUSDT', 'USDTARS'].map((s) => cinta.cripto[s]).filter(Boolean)
      .map((t) => item(nombreSym('cripto', t.sym), `${fmt(t.precio, t.precio > 1000 ? 0 : 2)} <small class="${claseVar(t.var)}">${pct(t.var)}</small>`));
    const ind = (estado.paneles.indices || []).map((f) =>
      item(nombreSym('indices', f.sym), `${fmt(f.precio, 0)} <small class="${claseVar(f.var)}">${pct(f.var)}</small>${cierreViejo(f) ? ` <small class="apag" title="BYMA todavía no publicó cierres posteriores">al ${cierreViejo(f)}</small>` : ''}`));
    $('cinta').innerHTML = [...ind, ...cinta.fijos, ...cr].join('') || '<span class="cinta-cargando">Cargando cotizaciones…</span>';
  }
  function pintarCintaCripto(t) {
    if (!['BTCUSDT', 'ETHUSDT', 'USDTARS'].includes(t.sym)) return;
    cinta.cripto[t.sym] = t;
    clearTimeout(pintarCintaCripto.t);
    pintarCintaCripto.t = setTimeout(pintarCinta, 300);
  }
  async function cargarMercado() {
    const [dol, rp, inf] = await Promise.allSettled([Datos.dolares(), Datos.riesgoPais(), Datos.inflacion()]);
    const item = (n, v) => `<span class="cinta-item"><span class="n">${n}</span><span class="v">${v}</span></span>`;
    cinta.fijos = [];
    if (dol.status === 'fulfilled') {
      const porCasa = Object.fromEntries(dol.value.map((d) => [d.casa, d]));
      const oficial = porCasa.oficial?.venta;
      const orden = [['oficial', 'Oficial'], ['mayorista', 'Mayorista'], ['blue', 'Blue'], ['bolsa', 'MEP'], ['contadoconliqui', 'CCL'], ['cripto', 'Cripto'], ['tarjeta', 'Tarjeta']];
      $('dolares').innerHTML = orden.filter(([c]) => porCasa[c]).map(([c, n]) => {
        const v = porCasa[c].venta;
        const brecha = oficial && c !== 'oficial' ? pct((v / oficial - 1) * 100) : '';
        return `<div class="r"><span class="n">${n}</span><span class="v">$ ${fmt(v, 2)}</span><span class="b">${brecha}</span></div>`;
      }).join('');
      for (const [c, n] of [['oficial', 'Oficial'], ['blue', 'Blue'], ['bolsa', 'MEP'], ['contadoconliqui', 'CCL']]) {
        if (porCasa[c]) cinta.fijos.push(item(n, '$ ' + fmt(porCasa[c].venta, 0)));
      }
    } else $('dolares').textContent = 'No se pudo leer DolarApi.';
    const macro = [];
    if (rp.status === 'fulfilled') {
      cinta.fijos.push(item('Riesgo país', fmt(rp.value.valor, 0)));
      macro.push(`<div class="r"><span class="n">Riesgo país</span><span class="v">${fmt(rp.value.valor, 0)} pb</span></div><div class="f">al ${rp.value.fecha.split('-').reverse().join('/')}</div>`);
    }
    if (inf.status === 'fulfilled') {
      const m = inf.value.mensual;
      const mes = new Date(m.fecha + 'T12:00:00Z').toLocaleDateString('es-AR', { month: 'long', year: 'numeric', timeZone: 'UTC' });
      macro.push(`<div class="r"><span class="n">Inflación mensual</span><span class="v">${fmt(m.valor, 1)}%</span></div><div class="f">${mes} · INDEC</div>`);
      macro.push(`<div class="r"><span class="n">Últimos 12 meses</span><span class="v">${fmt(inf.value.interanual, 1)}%</span></div><div class="f">acumulada</div>`);
    }
    $('macro').innerHTML = macro.join('') || 'No se pudieron leer los datos macro.';
    pintarCinta();
  }
  function pintarMovers() {
    const todas = estado.paneles.stocks || [];
    const syms = new Set(todas.map((f) => f.sym));
    const esCopia = (s) => (/(\.D|D|C)$/.test(s) && syms.has(s.replace(/(\.D|D|C)$/, '')));
    const acc = todas.filter((f) => f.vol > 0 && !esCopia(f.sym));
    if (!acc.length) return;
    const orden = [...acc].sort((a, b) => b.var - a.var);
    const r = (f) => `<div class="r"><span class="n">${f.sym}</span><span class="v">${fmt(f.precio, 2)}</span><span class="c ${claseVar(f.var)}">${pct(f.var)}</span></div>`;
    $('movers').innerHTML = [...orden.slice(0, 4), ...orden.slice(-4).reverse()].map(r).join('');
  }
  async function cargarPaneles() {
    const tipos = TIPOS_AR;
    const res = await Promise.allSettled(tipos.map((t) => t === 'indices' ? Datos.panelIndices() : Datos.panel(t)));
    res.forEach((r, i) => { if (r.status === 'fulfilled' && r.value.length) estado.paneles[tipos[i]] = r.value; });
    // Sin ninguna lista de data912: suele ser un bloqueador, un antivirus o la red.
    estado.sinPaneles = !tipos.some((t) => t !== 'indices' && t !== 'mundo' && (estado.paneles[t] || []).length);
    pintarLista(); pintarMovers(); pintarCinta();
    if (estado.tipo !== 'cripto') actualizarCabecera();
    document.dispatchEvent(new CustomEvent('paneles'));
  }

  // ---------------- Eventos ----------------
  $('pestanas').addEventListener('click', (e) => {
    const b = e.target.closest('button[data-tipo]');
    if (!b) return;
    document.querySelectorAll('#pestanas button').forEach((x) => x.setAttribute('aria-selected', String(x === b)));
    estado.tipoLista = b.dataset.tipo;
    $('buscar').value = '';
    pintarLista();
  });
  $('buscar').addEventListener('input', pintarLista);
  $('filas').addEventListener('click', (e) => {
    const b = e.target.closest('.fila');
    if (b) cargar(b.dataset.tipo || estado.tipoLista || 'stocks', b.dataset.sym);
  });
  $('intervalos').addEventListener('click', (e) => {
    const b = e.target.closest('button[data-int]');
    if (b) cargar(estado.tipo, estado.sym, b.dataset.int);
  });
  $('rangos').addEventListener('click', (e) => {
    const b = e.target.closest('button[data-rango]');
    if (!b) return;
    setRango(+b.dataset.rango);
  });
  function setRango(dias) {
    estado.rango = dias;
    document.querySelectorAll('#rangos button').forEach((x) => x.classList.toggle('activo', +x.dataset.rango === dias));
    aplicarRango(); guardar();
  }

  // `amplia`: tambien busca en letras, ONs y Wall Street. El asistente la usa
  // solo si el ticker vino en mayusculas o con numeros, porque entre 3.000
  // tickers de EEUU hay muchas palabras comunes (ON, ALL, SEE...).
  function buscarSimbolo(palabra, { amplia = true } = {}) {
    const p = palabra.toUpperCase();
    const ALIAS = { MERVAL: 'M', MERV: 'M', 'S&P MERVAL': 'M', BITCOIN: 'BTCUSDT', BTC: 'BTCUSDT', ETHEREUM: 'ETHUSDT', ETH: 'ETHUSDT', SOLANA: 'SOLUSDT',
      DOGE: 'DOGEUSDT', DOGECOIN: 'DOGEUSDT', XRP: 'XRPUSDT', BNB: 'BNBUSDT', CARDANO: 'ADAUSDT', USDT: 'USDTARS', GALICIA: 'GGAL', YPF: 'YPFD',
      PAMPA: 'PAMP', TERNIUM: 'TXAR', ALUAR: 'ALUA', APPLE: 'AAPL', MICROSOFT: 'MSFT', NVIDIA: 'NVDA',
      TESLA: 'TSLA', MERCADOLIBRE: 'MELI', AMAZON: 'AMZN', GOOGLE: 'GOOGL', SUPERVIELLE: 'SUPV', LOMA: 'LOMA' };
    const s = ALIAS[p] || p;
    if (Datos.CRIPTOS.includes(s)) return { tipo: 'cripto', sym: s };
    if (Datos.INDICES[s] && s !== p) return { tipo: 'indices', sym: s };
    for (const tipo of amplia ? ['stocks', 'cedears', 'bonds', 'letras', 'ons', 'eeuu', 'mundo'] : ['stocks', 'cedears', 'bonds']) {
      if ((estado.paneles[tipo] || []).some((f) => f.sym === s)) return { tipo, sym: s };
    }
    return null;
  }

  setInterval(() => { $('reloj').textContent = new Date().toLocaleTimeString('es-AR', { hour: '2-digit', minute: '2-digit', second: '2-digit' }); }, 1000);

  // ---------------- Arranque ----------------
  (async () => {
    pintarIntervalos();
    const iniciales = Array.isArray(guardado.ind) && guardado.ind.length ? guardado.ind
      : [{ id: 'vol' }, { id: 'sma', p: { n: 50 } }, { id: 'sma', p: { n: 200 } }];
    for (const i of iniciales) if (Indicadores.porId[i.id]) agregarIndicador(i.id, i.p || {});
    cargarMercado();
    Datos.panelCripto().then((l) => {
      estado.paneles.cripto = l;
      l.forEach(pintarCintaCripto);
      if (estado.tipoLista === 'cripto') pintarLista();
    }).catch(() => {});
    Datos.tickerCripto(tickCripto);
    if (estado.log) setLog(true);
    document.querySelectorAll('#rangos button').forEach((x) => x.classList.toggle('activo', +x.dataset.rango === estado.rango));
    if (Array.isArray(guardado.comparar)) estado.comparar = guardado.comparar.slice(0, 4).map((c, i) => ({ ...c, color: COLORES_COMP[i] }));
    // El grafico no espera a las listas: si data912 tarda o esta bloqueado,
    // el historico igual puede llegar por BYMA.
    const listas = cargarPaneles();
    const u = guardado.ultimo;
    if (u && u.tipo && u.sym) cargar(u.tipo, u.sym, u.intervalo);
    else cargar('stocks', 'GGAL');
    await listas;
    setInterval(cargarPaneles, 60000);
    setInterval(cargarMercado, 5 * 60000);
  })();

  return {
    get grafico() { return grafico; },
    estado, dibujo, visibles, cargar, agregarIndicador, quitarIndicador, tieneIndicador, buscarSimbolo, pintarIndicadores, pintarModalInd,
    setMoneda, setLog, setTipoGrafico, setRango, mostrarCurva, quitarCurva: () => quitarPane('curva'), porAnio, comision, moneda, perfil: () => perfilInfo,
    fmt, pct, fechaCorta, decimales, nombreSym, COLORES, NOMBRE_TIPO, esIntradiario, claseVar,
    agregarComparacion, quitarComparacion, empezarReplay, salirReplay, pasoReplay, cotizacion, patasRatio, symRatio,
    enDolares, aDolares, historicoRatio, esSoberano, conAjuste, setAjuste, velasDe, verFuturo, leer, escribir, avisoBreve, cierreViejo, alternarFav, esFav,
  };
})();
