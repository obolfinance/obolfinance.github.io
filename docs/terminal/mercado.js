// Espacio "Mercado": herramientas que miran muchos instrumentos a la vez.
// Mapa de calor, screener, dolar implicito, bonos, opciones, multigrafico,
// correlacion, estacionalidad y alertas. Se abre encima de la terminal.
'use strict';

const Mercado = (() => {
  const $ = (id) => document.getElementById(id);
  const LC = window.LightweightCharts;
  const { fmt, pct, claseVar, decimales, nombreSym } = App;
  const C = Indicadores.calc;
  const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const num = (x, d = 2) => (x == null || !isFinite(x) ? '—' : fmt(x, d));
  const compacto = (n) => !n ? '—' : n >= 1e12 ? fmt(n / 1e12, 1) + ' B' : n >= 1e9 ? fmt(n / 1e9, 1) + ' mil M' : n >= 1e6 ? fmt(n / 1e6, 1) + ' M' : n >= 1e3 ? fmt(n / 1e3, 1) + ' mil' : fmt(n, 0);

  const PESTANAS = [
    ['mapa', 'Mapa de calor'], ['screener', 'Screener'], ['dolar', 'Dólar implícito'], ['bonos', 'Bonos'], ['pesos', 'Curva en pesos'], ['ahorro', 'Dónde rinde'], ['agenda', 'Calendario'], ['liquidez', 'Liquidez'],
    ['opciones', 'Opciones'], ['multi', 'Multigráfico'], ['correlacion', 'Correlación'],
    ['estacionalidad', 'Estacionalidad'], ['alertas', 'Alertas'],
  ];
  // Grupos solo para ordenar la barra de pestañas (el orden de PESTANAS no cambia).
  const GRUPOS = [
    ['Acciones', ['mapa', 'screener']],
    ['Pesos y bonos', ['ahorro', 'pesos', 'bonos', 'dolar']],
    ['Análisis', ['multi', 'correlacion', 'estacionalidad', 'opciones']],
    ['Macro', ['liquidez', 'agenda']],
    ['', ['alertas']],
  ];
  let actual = 'mapa';
  const cuerpo = () => $('esp-cuerpo');

  function pestanasHtml() {
    const nombre = Object.fromEntries(PESTANAS);
    // cada grupo va junto: si no entra, baja entero al renglón siguiente
    return GRUPOS.map(([g, ids], i) => '<span class="esp-g">' +
      (i ? '<span class="esp-div" aria-hidden="true"></span>' : '') +
      (g ? `<span class="esp-grupo" aria-hidden="true">${g}</span>` : '') +
      ids.map((id) => `<button role="tab" data-esp="${id}" aria-selected="${id === actual}">${nombre[id]}</button>`).join('') +
      '</span>'
    ).join('');
  }

  function abrir(pestana = actual) {
    actual = pestana;
    $('esp').hidden = false;
    $('esp-tabs').innerHTML = pestanasHtml();
    document.dispatchEvent(new CustomEvent('mercado-abierto', { detail: actual }));
    cerrarMulti();
    cuerpo().scrollTop = 0;
    VISTAS[actual]();
  }
  function cerrar() { $('esp').hidden = true; cerrarMulti(); document.dispatchEvent(new CustomEvent('mercado-cerrado')); }
  // abrir un instrumento en el grafico principal desde cualquier herramienta
  function ir(tipo, sym) { cerrar(); App.cargar(tipo, sym); }

  $('abrir-mercado').addEventListener('click', () => abrir());
  $('esp-cerrar').addEventListener('click', cerrar);
  $('esp').addEventListener('click', (e) => {
    if (e.target === $('esp')) { cerrar(); return; }
    const t = e.target.closest('[data-esp]');
    if (t) { abrir(t.dataset.esp); return; }
    const a = e.target.closest('[data-ir]');
    if (a) { const [tipo, ...s] = a.dataset.ir.split(':'); ir(tipo, s.join(':')); }
  });
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !$('esp').hidden) cerrar(); });

  // especies "D" (MEP) y "C" (cable) que repiten a la principal
  const esCopia = (lista, s) => /[DC]$/.test(s) && lista.some((f) => f.sym === s.slice(0, -1));

  // ======================= MAPA DE CALOR =======================
  // Tres universos. Las acciones argentinas y los CEDEARs se agrupan por
  // sector e industria (clasificacion.js) y tienen rendimientos por periodo,
  // en pesos o en dolares CCL, calculados de la historia diaria. El S&P 500
  // va como Finviz: sector e industria GICS, tamano por capitalizacion.
  const UNIVERSOS = {
    stocks: { nombre: 'Acciones argentinas', tipo: 'stocks', tamanos: ['prom', 'monto', 'igual'], periodos: true },
    cedears: { nombre: 'CEDEARs', tipo: 'cedears', tamanos: ['prom', 'monto', 'igual'], periodos: true },
    sp500: { nombre: 'S&P 500', tipo: 'eeuu', tamanos: ['cap', 'monto', 'igual'], periodos: false },
  };
  const TAMANOS = { cap: 'Capitalización', prom: 'Volumen promedio', monto: 'Monto de hoy', igual: 'Igual' };
  // periodo: [nombre, % con el color mas fuerte, dias hacia atras]
  const PERIODOS = {
    dia: ['Día', 3, 0], sem: ['Semana', 6, 7], mes: ['Mes', 10, 30], tri: ['3 meses', 20, 91],
    ytd: ['En el año', 40, null], anio: ['12 meses', 60, 365],
  };
  const PANELES = { todas: 'Todas', lider: 'Panel líder', general: 'Panel general' };
  const SECTOR_ES = {
    'Information Technology': 'Tecnología', 'Health Care': 'Salud', Financials: 'Finanzas',
    'Consumer Discretionary': 'Consumo discrecional', 'Communication Services': 'Comunicaciones',
    Industrials: 'Industria', 'Consumer Staples': 'Consumo básico', Energy: 'Energía',
    Utilities: 'Servicios públicos', 'Real Estate': 'Inmobiliario', Materials: 'Materiales',
  };
  const mapaCfg = { universo: 'stocks', tamano: {}, periodo: 'dia', moneda: 'ARS', panel: 'todas', ...App.leer('obol-mapa', {}) };
  const guardarMapa = () => App.escribir('obol-mapa', mapaCfg);
  const univ = () => UNIVERSOS[mapaCfg.universo];
  const periodo = () => (univ().periodos ? mapaCfg.periodo : 'dia');
  const enUSD = () => univ().periodos && mapaCfg.moneda === 'USD';
  const tamanoMapa = () => {
    const ok = univ().tamanos;
    return ok.includes(mapaCfg.tamano[mapaCfg.universo]) ? mapaCfg.tamano[mapaCfg.universo] : ok[0];
  };
  const escala = () => PERIODOS[periodo()][1];

  // Treemap "squarified": rectangulos lo mas cuadrados posible.
  function treemap(items, x, y, w, h) {
    const out = [];
    const total = items.reduce((s, i) => s + i.v, 0);
    if (!total || w <= 0 || h <= 0) return out;
    let resto = items.map((i) => ({ ...i, a: i.v * w * h / total }));
    while (resto.length) {
      const lado = Math.min(w, h);
      const peor = (f) => {
        const s = f.reduce((a, b) => a + b.a, 0);
        const mx = Math.max(...f.map((r) => r.a)), mn = Math.min(...f.map((r) => r.a));
        return Math.max(lado * lado * mx / (s * s), s * s / (lado * lado * mn));
      };
      const fila = [resto[0]];
      let i = 1;
      while (i < resto.length && peor([...fila, resto[i]]) <= peor(fila)) fila.push(resto[i++]);
      const s = fila.reduce((a, b) => a + b.a, 0);
      if (w >= h) {
        const ancho = s / h; let yy = y;
        for (const r of fila) { const alto = r.a / ancho; out.push({ ...r, x, y: yy, w: ancho, h: alto }); yy += alto; }
        x += ancho; w -= ancho;
      } else {
        const alto = s / w; let xx = x;
        for (const r of fila) { const ancho = r.a / alto; out.push({ ...r, x: xx, y, w: ancho, h: alto }); xx += ancho; }
        y += alto; h -= alto;
      }
      resto = resto.slice(i);
    }
    return out;
  }
  // de rojo a gris (0) a verde; la escala depende del periodo
  function colorVar(v, e = escala()) {
    if (v == null || !isFinite(v)) return 'rgb(52,55,82)';
    const t = Math.min(Math.abs(v) / e, 1) ** 0.6;
    const [a, b] = v >= 0 ? [[52, 55, 82], [22, 163, 98]] : [[52, 55, 82], [214, 48, 70]];
    return `rgb(${a.map((x, i) => Math.round(x + (b[i] - x) * t)).join(',')})`;
  }

  // ---- metricas de la historia diaria (se calculan una vez por dia) ----
  const DIA = 86400;
  const hoyUTC = () => Math.floor(Date.now() / 1000 / DIA) * DIA;
  const fechaHoy = () => new Date().toISOString().slice(0, 10);
  const claveMet = (tipo) => `obol-met-${tipo}-${fechaHoy()}`;
  try { // las de dias anteriores no sirven mas
    for (const k of Object.keys(localStorage)) if (k.startsWith('obol-met-') && !k.endsWith(fechaHoy())) localStorage.removeItem(k);
  } catch (_) { /* sin almacenamiento */ }
  const metMem = {};
  const metEnCurso = {};
  const metricas = (tipo) => metMem[tipo] || (metMem[tipo] = App.leer(claveMet(tipo), {}));

  // Cierre de referencia de cada periodo, volumen promedio y la serie corta
  // para el grafiquito. Se descarta la vela de hoy (puede estar a medias).
  function resumirHistoria(v) {
    const hoy = hoyUTC();
    const h = v.filter((x) => x.time < hoy && x.close > 0);
    if (!h.length) return null;
    const antesDe = (t) => { for (let i = h.length - 1; i >= 0; i--) if (h[i].time <= t) return [h[i].time, h[i].close]; return null; };
    const enero = Date.UTC(new Date().getUTCFullYear(), 0, 1) / 1000;
    const refs = { ytd: antesDe(enero - 1) };
    for (const [k, [, , dias]] of Object.entries(PERIODOS)) if (dias) refs[k] = antesDe(hoy - dias * DIA);
    const ult = h.slice(-20);
    const volProm = ult.reduce((s, x) => s + x.close * (x.volume || 0), 0) / ult.length;
    const ultimo = h[h.length - 1];
    return { refs, prev: [ultimo.time, ultimo.close], volProm, spark: h.slice(-63).map((x) => +x.close.toPrecision(6)) };
  }
  function calcularMetricas(tipo, syms, alAvanzar) {
    if (metEnCurso[tipo]) return metEnCurso[tipo];
    const m = metricas(tipo);
    const cola = syms.filter((s) => !(s in m));
    if (!cola.length) return Promise.resolve(m);
    const total = cola.length;
    let hechos = 0;
    const trabajo = async () => {
      while (cola.length) {
        const s = cola.shift();
        try { m[s] = resumirHistoria(await Datos.historico(tipo, s, null)); } catch (_) { m[s] = null; }
        hechos++;
        alAvanzar(hechos, total);
      }
    };
    metEnCurso[tipo] = Promise.all([0, 1, 2].map(trabajo)).then(() => {
      App.escribir(claveMet(tipo), m);
      delete metEnCurso[tipo];
      return m;
    });
    return metEnCurso[tipo];
  }

  // dolar CCL de hoy y su historia, para pasar rendimientos a dolares
  let usdCtx = null;
  async function contextoUSD() {
    if (usdCtx && Date.now() - usdCtx.t < 120000) return usdCtx;
    const [hist, dol] = await Promise.all([Datos.cclHistorico(), Datos.dolares().catch(() => [])]);
    const hoy = (dol.find((d) => d.casa === 'contadoconliqui') || {}).venta || hist[hist.length - 1].valor;
    usdCtx = { t: Date.now(), hist, hoy };
    return usdCtx;
  }
  function cclAl(t) { // ultimo valor del CCL en o antes de t
    const h = usdCtx.hist;
    let lo = 0, hi = h.length - 1, r = null;
    while (lo <= hi) { const m = (lo + hi) >> 1; if (h[m].time <= t + DIA - 1) { r = h[m].valor; lo = m + 1; } else hi = m - 1; }
    return r;
  }
  // rendimiento en % de una fila en el periodo y la moneda elegidos
  function rendimiento(r, per = periodo(), usd = enUSD()) {
    if (per === 'dia') {
      if (r.var == null || !usd) return r.var;
      const prev = r.met ? r.met.prev[0] : hoyUTC() - DIA;
      const c0 = cclAl(prev);
      return c0 ? ((1 + r.var / 100) * c0 / usdCtx.hoy - 1) * 100 : null;
    }
    const ref = r.met && r.met.refs[per];
    if (!ref || !r.precio) return null;
    if (!usd) return (r.precio / ref[1] - 1) * 100;
    const c0 = cclAl(ref[0]);
    return c0 ? ((r.precio / usdCtx.hoy) / (ref[1] / c0) - 1) * 100 : null;
  }

  // especies "D" (MEP) y "C" (cable) que repiten a la principal, y las que
  // estan en dolares con otro nombre (TECOD, TGN4D, BMA.D): mismas tres
  // letras que una especie en pesos que vale mas de 100 veces mas
  const esEspecieDolar = (lista, f) => esCopia(lista, f.sym)
    || (/D$/.test(f.sym) && lista.some((g) => g !== f && g.sym.slice(0, 3) === f.sym.slice(0, 3) && g.precio > f.precio * 100));
  const SP_POR_SYM = new Map(SP500.empresas.map((e) => [e[0].replace('.', ''), e]));

  // Filas del universo, sin metricas todavia.
  async function filasBase() {
    const u = mapaCfg.universo;
    if (u === 'sp500') {
      let vivo = App.estado.paneles.eeuu;
      if (!vivo || !vivo.length) vivo = await Datos.panel('eeuu').catch(() => []);
      const porSym = new Map(vivo.map((f) => [f.sym, f]));
      return SP500.empresas.map(([sym, nombre, sector, industria, acciones, p0, v0]) => {
        const f = porSym.get(sym);
        const precio = f ? f.precio : p0;
        return {
          sym, nombre, sector: SECTOR_ES[sector] || sector, industria, precio,
          var: f ? f.var : v0, cap: precio * acciones, monto: f ? f.monto : 0, enVivo: !!f,
        };
      });
    }
    const lista = App.estado.paneles[u] || [];
    let filas = lista.filter((f) => f.precio > 0 && !esEspecieDolar(lista, f));
    if (u === 'stocks') {
      if (mapaCfg.panel === 'lider') filas = filas.filter((f) => PANEL_LIDER.has(f.sym));
      if (mapaCfg.panel === 'general') filas = filas.filter((f) => !PANEL_LIDER.has(f.sym));
      return filas.map((f) => {
        const [sector, industria, nombre] = CLASIF_AR[f.sym] || ['Otras', 'Sin clasificar', f.sym];
        return { ...f, sector, industria, nombre };
      });
    }
    // CEDEARs: los 100 mas operados hoy; si todavia no hay volumen, los de
    // mayor capitalizacion del S&P 500 mas los conocidos de afuera del indice
    const capSP = (s) => (SP_POR_SYM.has(s) ? SP_POR_SYM.get(s)[4] * SP_POR_SYM.get(s)[5] : 0);
    const conocido = (s) => SP_POR_SYM.has(s) || CLASIF_CEDEAR[s] || ETF_CEDEAR.has(s);
    filas = filas.some((f) => f.monto > 0)
      ? filas.sort((a, b) => (b.monto || 0) - (a.monto || 0)).slice(0, 100)
      : filas.filter((f) => conocido(f.sym)).sort((a, b) => capSP(b.sym) - capSP(a.sym)).slice(0, 100);
    return filas.map((f) => {
      const sp = SP_POR_SYM.get(f.sym), otro = CLASIF_CEDEAR[f.sym];
      const [sector, industria, nombre] = ETF_CEDEAR.has(f.sym) ? ['ETFs', 'ETFs', f.sym]
        : sp ? [sp[2], sp[3], sp[1]] : otro || ['Otros', 'Otros', f.sym];
      return { ...f, sector: SECTOR_ES[sector] || sector, industria, nombre };
    });
  }

  function vistaMapa() {
    const u = mapaCfg.universo, tam = tamanoMapa(), per = periodo();
    const grupo = (id, opciones, actualV, attr) => `<span class="grupo" id="${id}">${Object.entries(opciones).map(([k, n]) => `<button data-${attr}="${k}" class="${actualV === k ? 'activo' : ''}">${n}</button>`).join('')}</span>`;
    cuerpo().innerHTML = `
      <div class="esp-barra">
        ${grupo('mapa-univ', Object.fromEntries(Object.entries(UNIVERSOS).map(([k, x]) => [k, x.nombre])), u, 'univ')}
        ${u === 'stocks' ? `<span class="campo-linea">Panel ${grupo('mapa-panel', PANELES, mapaCfg.panel, 'panel')}</span>` : ''}
        ${univ().periodos ? `<span class="campo-linea">Período ${grupo('mapa-per', Object.fromEntries(Object.entries(PERIODOS).map(([k, x]) => [k, x[0]])), per, 'per')}</span>
          <span class="campo-linea">Moneda ${grupo('mapa-mon', { ARS: 'Pesos', USD: 'Dólar CCL' }, mapaCfg.moneda, 'mon')}</span>` : ''}
        <span class="campo-linea">Tamaño ${grupo('mapa-tam', Object.fromEntries(univ().tamanos.map((t) => [t, TAMANOS[t]])), tam, 'tam')}</span>
      </div>
      <div class="esp-barra">
        <span class="esp-nota" id="mapa-resumen"></span>
        <span class="esp-nota mapa-prog" id="mapa-prog"></span>
        <span class="mapa-escala" id="mapa-escala" aria-label="Escala de colores"></span>
      </div>
      <div class="mapa" id="mapa"></div>
      <div class="mapa-tip" id="mapa-tip" hidden></div>
      <p class="esp-nota">${u === 'sp500'
        ? `Las ${SP500.empresas.length} empresas del S&P 500 agrupadas por sector e industria (GICS). Precio y variación de data912, con demora; acciones en circulación al ${SP500.fecha}.`
        : `Volumen promedio: monto operado por día en las últimas 20 ruedas. Los rendimientos van del cierre de referencia al precio de ahora${mapaCfg.moneda === 'USD' ? ', pasados a dólares con el CCL de cada fecha' : ''}. Tocá un cuadro para abrir el gráfico.`}</p>`;
    const al = (id, attr, fn) => $(id) && $(id).addEventListener('click', (e) => {
      const b = e.target.closest(`[data-${attr}]`);
      if (b) { e.preventDefault(); fn(b.dataset[attr]); guardarMapa(); vistaMapa(); }
    });
    al('mapa-univ', 'univ', (v) => { mapaCfg.universo = v; });
    al('mapa-panel', 'panel', (v) => { mapaCfg.panel = v; });
    al('mapa-per', 'per', (v) => { mapaCfg.periodo = v; });
    al('mapa-mon', 'mon', (v) => { mapaCfg.moneda = v; });
    al('mapa-tam', 'tam', (v) => { mapaCfg.tamano[mapaCfg.universo] = v; });
    const caja = $('mapa');
    caja.addEventListener('mousemove', moverTip);
    caja.addEventListener('mouseleave', () => { $('mapa-tip').hidden = true; tipSym = null; });
    requestAnimationFrame(pintarMapa);
  }

  let datosMapa = [];
  let pintadas = 0;
  let tamEfectivo = 'igual';
  async function pintarMapa() {
    if (!$('mapa')) return;
    const sello = ++pintadas;
    const u = mapaCfg.universo, tipo = univ().tipo;
    const base = await filasBase();
    if (sello !== pintadas || !$('mapa')) return;
    if (!base.length) { $('mapa').innerHTML = '<p class="vacio">Cargando el panel…</p>'; return; }
    let met = null, calculando = false;
    if (univ().periodos) {
      met = metricas(tipo);
      if (base.some((r) => !(r.sym in met))) {
        calculando = true;
        calcularMetricas(tipo, base.map((r) => r.sym), (n, t) => {
          if ($('mapa-prog') && mapaCfg.universo === u) $('mapa-prog').textContent = `Calculando rendimientos y volumen promedio: ${n} de ${t}…`;
        }).then(() => { if (mapaCfg.universo === u && !$('esp').hidden && actual === 'mapa') pintarMapa(); });
      }
      if (enUSD()) await contextoUSD().catch(() => null);
      if (sello !== pintadas || !$('mapa')) return;
    }
    $('mapa-prog').textContent = calculando ? $('mapa-prog').textContent || 'Calculando rendimientos…' : '';
    const usdOk = !enUSD() || usdCtx;
    // tamano: si falta el dato (antes de operar o mientras se calcula el
    // promedio) se usa el que haya y se avisa
    let tam = tamanoMapa(), aviso = '';
    const hayMonto = base.some((r) => r.monto > 0);
    if (tam === 'prom' && calculando) { tam = hayMonto ? 'monto' : 'igual'; aviso = 'mientras calcula, tamaño por ' + (hayMonto ? 'monto de hoy' : 'igual'); }
    if (tam === 'monto' && !hayMonto) { tam = u === 'sp500' ? 'cap' : 'igual'; aviso = 'todavía no hay volumen hoy: tamaño ' + (u === 'sp500' ? 'por capitalización' : 'igual'); }
    tamEfectivo = tam;
    let filas = base.map((r) => {
      const m = met ? met[r.sym] : null;
      const fila = { ...r, met: m, volProm: m ? m.volProm : 0 };
      fila.rend = usdOk ? rendimiento(fila) : null;
      fila.v = tam === 'igual' ? 1 : tam === 'cap' ? r.cap : tam === 'prom' ? fila.volProm : r.monto;
      fila.peso = fila.v; // el tamano real, antes del piso que agranda a los chicos
      return fila;
    });
    if (tam !== 'igual' && tam !== 'cap') { // que los chicos se vean
      filas = filas.filter((f) => f.v > 0);
      const piso = filas.reduce((s, f) => s + f.v, 0) * 0.004;
      filas.forEach((f) => { f.v = Math.max(f.v, piso); });
    }
    if (!filas.length) { $('mapa').innerHTML = '<p class="vacio">Sin datos para este tamaño.</p>'; return; }
    datosMapa = filas;
    resumenMapa(filas, aviso);
    const e = escala(), pasos = [-1, -2 / 3, -1 / 3, 0, 1 / 3, 2 / 3, 1].map((k) => k * e);
    $('mapa-escala').innerHTML = pasos.map((p) => `<i style="background:${colorVar(p)}">${p > 0 ? '+' : ''}${fmt(p, e < 10 ? 0 : 0)}%</i>`).join('');
    dibujarMapa(filas);
  }
  function dibujarMapa(filas) {
    const caja = $('mapa');
    const porSector = new Map();
    for (const f of filas) {
      if (!porSector.has(f.sector)) porSector.set(f.sector, new Map());
      const inds = porSector.get(f.sector), k = f.industria || '';
      if (!inds.has(k)) inds.set(k, []);
      inds.get(k).push(f);
    }
    const suma = (a) => a.reduce((s, x) => s + x.v, 0);
    const W = caja.clientWidth, H = caja.clientHeight;
    const sectores = [...porSector].map(([n, inds]) => {
      const it = [...inds].map(([ni, emp]) => ({ n: ni, emp: emp.sort((a, b) => b.v - a.v), v: suma(emp) })).sort((a, b) => b.v - a.v);
      return { n, it, v: it.reduce((s, x) => s + x.v, 0) };
    }).sort((a, b) => b.v - a.v);
    const tipo = univ().tipo;
    let html = '';
    for (const s of treemap(sectores, 0, 0, W, H)) {
      const cab = s.h > 40 && s.w > 60 ? 17 : 0;
      const varSec = promedioPonderado(s.it.flatMap((x) => x.emp));
      if (cab) html += `<div class="mapa-sector" style="left:${s.x}px;top:${s.y}px;width:${s.w}px">${esc(s.n)} <span class="${claseVar(varSec)}">${pct(varSec)}</span></div>`;
      const unaSola = s.it.length === 1;
      for (const ind of treemap(s.it, s.x, s.y + cab, s.w, s.h - cab)) {
        const cabI = !unaSola && ind.n && ind.h > 46 && ind.w > 70 ? 13 : 0;
        if (cabI) html += `<div class="mapa-industria" style="left:${ind.x}px;top:${ind.y}px;width:${ind.w}px" title="${esc(ind.n)}">${esc(ind.n)}</div>`;
        for (const r of treemap(ind.emp, ind.x, ind.y + cabI, ind.w, ind.h - cabI)) html += celdaMapa(r, tipo);
      }
    }
    caja.innerHTML = html;
  }
  function celdaMapa(r, tipo) {
    const lado = Math.min(r.w, r.h);
    const fuente = Math.max(9, Math.min(34, Math.sqrt(r.w * r.h) / 4.2, r.w / (r.sym.length * 0.68)));
    const verSym = r.w > 22 && r.h > 13, verVar = r.w > 38 && r.h > fuente * 1.25 + 14;
    return `<button class="mapa-celda${lado < 6 ? ' mini' : ''}" data-ir="${tipo}:${esc(r.sym)}" data-sym="${esc(r.sym)}"
      style="left:${r.x}px;top:${r.y}px;width:${r.w}px;height:${r.h}px;background:${colorVar(r.rend)}" aria-label="${esc(r.sym)} ${pct(r.rend)}">
      ${verSym ? `<b style="font-size:${fuente.toFixed(1)}px">${esc(r.sym)}</b>` : ''}${verVar ? `<small style="font-size:${Math.max(9.5, fuente * 0.45).toFixed(1)}px">${pct(r.rend)}</small>` : ''}</button>`;
  }
  // rendimiento del grupo ponderado por el tamano de cada empresa
  // Con tamano "igual" se usa la mediana: un papel que casi no opera y tiene
  // un dato raro no puede mover el promedio de todo el grupo.
  function promedioPonderado(emp) {
    const ok = emp.filter((e) => e.rend != null && isFinite(e.rend));
    if (!ok.length) return null;
    if (ok.every((e) => e.peso === ok[0].peso)) {
      const o = ok.map((e) => e.rend).sort((a, b) => a - b), m = o.length >> 1;
      return o.length % 2 ? o[m] : (o[m - 1] + o[m]) / 2;
    }
    let s = 0, p = 0;
    for (const e of ok) { s += e.rend * e.peso; p += e.peso; }
    return p ? s / p : null;
  }
  function resumenMapa(filas, aviso) {
    const sube = filas.filter((f) => f.rend > 0).length, baja = filas.filter((f) => f.rend < 0).length;
    const prom = promedioPonderado(filas);
    const u = mapaCfg.universo;
    let txt;
    if (u === 'sp500') txt = `S&P 500 (estimado por capitalización) <b class="${claseVar(prom)}">${pct(prom)}</b>`;
    else {
      const per = PERIODOS[periodo()][0].toLowerCase(), mon = enUSD() ? 'en dólares CCL' : 'en pesos';
      txt = `${per === 'día' ? 'Hoy' : 'Rendimiento ' + (per === 'en el año' ? 'en el año' : 'a ' + per)} ${mon}, ${tamEfectivo === 'igual' ? 'mediana' : 'promedio ponderado'} <b class="${claseVar(prom)}">${pct(prom)}</b>`;
      const merval = u === 'stocks' && periodo() === 'dia' && !enUSD() && (App.estado.paneles.indices || []).find((x) => x.sym === 'M');
      if (merval) txt += ` · S&P Merval${App.cierreViejo(merval) ? ' al ' + App.cierreViejo(merval) : ''} <b class="${claseVar(merval.var)}">${pct(merval.var)}</b>`;
    }
    $('mapa-resumen').innerHTML = `${txt} · <span class="sube">${sube} suben</span> · <span class="baja">${baja} bajan</span>${aviso ? ` · <b>${aviso}</b>` : ''}`;
  }

  // Cartel al pasar el mouse.
  let tipSym = null;
  const sparkCache = new Map();
  function moverTip(e) {
    const celda = e.target.closest('.mapa-celda');
    const tip = $('mapa-tip');
    if (!celda) { tip.hidden = true; tipSym = null; return; }
    const sym = celda.dataset.sym;
    if (sym !== tipSym) {
      tipSym = sym;
      const r = datosMapa.find((x) => x.sym === sym);
      if (!r) return;
      const hermanas = r.industria ? datosMapa.filter((x) => x.industria === r.industria && x.sector === r.sector && x.sym !== sym).sort((a, b) => b.v - a.v).slice(0, 6) : [];
      const moneda = mapaCfg.universo === 'sp500' ? 'US$' : '$';
      const tabla = univ().periodos && r.met ? `<div class="tip-rends">${Object.entries(PERIODOS).map(([k, [n]]) => {
        const x = rendimiento(r, k);
        return `<span${k === periodo() ? ' class="actual"' : ''}><small>${n}</small><b class="${claseVar(x)}">${pct(x)}</b></span>`;
      }).join('')}</div>` : '';
      tip.innerHTML = `
        <div class="tip-cab"><b>${esc(sym)}</b><span>${esc(r.nombre || '')}</span></div>
        <div class="tip-ruta">${esc(r.sector)}${r.industria && r.industria !== r.sector ? ' › ' + esc(r.industria) : ''}${PANEL_LIDER.has(sym) && mapaCfg.universo === 'stocks' ? ' · panel líder' : ''}</div>
        <div class="tip-precio"><b>${moneda} ${fmt(r.precio, decimales(r.precio))}</b><span class="${claseVar(r.var)}">${pct(r.var)} hoy</span></div>
        <canvas class="tip-graf" id="tip-graf" width="260" height="64"></canvas>
        ${tabla ? `${tabla}<div class="tip-nota">${enUSD() ? 'en dólares CCL' : 'en pesos'}</div>` : ''}
        <dl class="tip-datos">${r.cap ? `<dt>Capitalización</dt><dd>US$ ${compacto(r.cap)}</dd>` : ''}${r.volProm ? `<dt>Vol. promedio 20 ruedas</dt><dd>$ ${compacto(r.volProm)}</dd>` : ''}${r.monto ? `<dt>Monto de hoy</dt><dd>${moneda} ${compacto(r.monto)}</dd>` : ''}${r.enVivo === false ? '<dt>Precio</dt><dd>sin dato en vivo</dd>' : ''}</dl>
        ${hermanas.length ? `<div class="tip-hermanas">${hermanas.map((h) => `<span><b>${esc(h.sym)}</b> <i class="${claseVar(h.rend)}">${pct(h.rend)}</i></span>`).join('')}</div>` : ''}`;
      tip.hidden = false;
      dibujarSpark(sym, r.met && r.met.spark);
    }
    const caja = $('mapa').getBoundingClientRect(), tw = tip.offsetWidth, th = tip.offsetHeight;
    let x = e.clientX + 16, y = e.clientY + 16;
    if (x + tw > window.innerWidth - 8) x = e.clientX - tw - 16;
    if (y + th > window.innerHeight - 8) y = Math.max(caja.top, e.clientY - th - 16);
    tip.style.left = x + 'px'; tip.style.top = y + 'px';
  }
  async function dibujarSpark(sym, guardada) {
    const tipo = univ().tipo;
    let serie = guardada;
    if (!serie) {
      const clave = tipo + ':' + sym;
      if (!sparkCache.has(clave)) {
        sparkCache.set(clave, Datos.historico(tipo, sym, null).then((v) => v.slice(-63).map((x) => x.close)).catch(() => []));
      }
      serie = await sparkCache.get(clave);
    }
    const cv = $('tip-graf');
    if (!cv || tipSym !== sym) return;
    const ctx = cv.getContext('2d'), W = cv.width, H = cv.height;
    ctx.clearRect(0, 0, W, H);
    if (!serie || serie.length < 2) { ctx.fillStyle = '#8a8fb5'; ctx.font = '11px sans-serif'; ctx.fillText('Sin historia', 6, H / 2); return; }
    const mn = Math.min(...serie), mx = Math.max(...serie), rango = mx - mn || 1;
    const px = (i) => 2 + (i / (serie.length - 1)) * (W - 4), py = (v) => 4 + (1 - (v - mn) / rango) * (H - 8);
    const sube = serie[serie.length - 1] >= serie[0];
    const color = sube ? '#2bc48a' : '#f0566c';
    ctx.beginPath();
    serie.forEach((v, i) => (i ? ctx.lineTo(px(i), py(v)) : ctx.moveTo(px(i), py(v))));
    ctx.strokeStyle = color; ctx.lineWidth = 1.6; ctx.stroke();
    ctx.lineTo(px(serie.length - 1), H); ctx.lineTo(px(0), H); ctx.closePath();
    const g = ctx.createLinearGradient(0, 0, 0, H);
    g.addColorStop(0, sube ? 'rgba(43,196,138,.28)' : 'rgba(240,86,108,.28)'); g.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = g; ctx.fill();
    ctx.fillStyle = '#8a8fb5'; ctx.font = '10px sans-serif';
    ctx.fillText(`3 meses ${pct((serie[serie.length - 1] / serie[0] - 1) * 100)}`, 6, 12);
  }
  new ResizeObserver(() => { if (actual === 'mapa' && !$('esp').hidden) pintarMapa(); }).observe(document.body);
  // con el mapa abierto, se repinta cuando llegan precios nuevos
  document.addEventListener('paneles', () => { if (actual === 'mapa' && !$('esp').hidden) pintarMapa(); });

  // ======================= SCREENER =======================
  const FILTROS = [
    ['sobreventa', 'RSI bajo 30', 'sobrevendida'], ['sobrecompra', 'RSI arriba de 70', 'sobrecomprada'],
    ['sobre200', 'Arriba de la media de 200', '> SMA200'], ['bajo200', 'Abajo de la media de 200', '< SMA200'],
    ['dorado', 'Cruce dorado (10 ruedas)', 'cruce dorado'], ['muerte', 'Cruce de la muerte (10 ruedas)', 'cruce muerte'],
    ['maximo', 'En máximos de 52 semanas', 'máx. 52s'], ['minimo', 'Cerca de mínimos de 52 semanas', 'mín. 52s'],
    ['volumen', 'Volumen 2× el promedio', 'volumen 2×'], ['macdArriba', 'MACD cruzó al alza (5 ruedas)', 'MACD ↑'],
    ['macdAbajo', 'MACD cruzó a la baja (5 ruedas)', 'MACD ↓'], ['stGiro', 'Supertrend giró alcista (5 ruedas)', 'Supertrend ↑'],
  ];
  const scr = { univ: 'stocks', filtros: new Set(), res: new Map(), orden: ['a1', -1], cargando: false, univCargado: null };
  function universoScreener() {
    if (scr.univ === 'cripto') return Datos.CRIPTOS.filter((s) => s !== 'USDTARS').map((sym) => ({ tipo: 'cripto', sym }));
    const lista = App.estado.paneles[scr.univ] || [];
    let f = lista.filter((x) => x.monto > 0 && !esCopia(lista, x.sym)).sort((a, b) => b.monto - a.monto);
    if (scr.univ === 'cedears') f = f.slice(0, 120);
    return f.map((x) => ({ tipo: scr.univ, sym: x.sym }));
  }
  function analizarScreener(v, porAnio) {
    const n = v.length;
    if (n < 60) return null;
    const c = v.map((x) => x.close), ult = c[n - 1];
    const ret = (k) => (n > k ? (ult / c[n - 1 - k] - 1) * 100 : null);
    const mes = Math.round(porAnio / 12);
    const r = C.rsi(v, 14), s50 = C.sma(c, 50), s200 = C.sma(c, 200), m = C.macd(v), st = C.supertrend(v, 10, 3);
    const cruzo = (a, b, dias, arriba) => {
      for (let i = Math.max(1, n - dias); i < n; i++) {
        if (a[i] == null || b[i] == null || a[i - 1] == null || b[i - 1] == null) continue;
        if (arriba ? a[i - 1] <= b[i - 1] && a[i] > b[i] : a[i - 1] >= b[i - 1] && a[i] < b[i]) return true;
      }
      return false;
    };
    const ventana = v.slice(-Math.min(n, porAnio) - 1, -1);
    const max52 = Math.max(...ventana.map((x) => x.high)), min52 = Math.min(...ventana.map((x) => x.low));
    const vols = v.slice(-21, -1).map((x) => x.volume || 0), vprom = vols.reduce((s, x) => s + x, 0) / (vols.length || 1);
    const rsi = r[n - 1], d200 = s200[n - 1] ? (ult / s200[n - 1] - 1) * 100 : null;
    const giro = st.dir.slice(-6).some((d, i, a) => i > 0 && a[i - 1] === -1 && d === 1);
    const senales = new Set();
    if (rsi != null && rsi < 30) senales.add('sobreventa');
    if (rsi != null && rsi > 70) senales.add('sobrecompra');
    if (d200 != null) senales.add(d200 >= 0 ? 'sobre200' : 'bajo200');
    if (cruzo(s50, s200, 10, true)) senales.add('dorado');
    if (cruzo(s50, s200, 10, false)) senales.add('muerte');
    if (ult >= max52) senales.add('maximo');
    if (ult <= min52 * 1.03) senales.add('minimo');
    if (vprom > 0 && v[n - 1].volume > 2 * vprom) senales.add('volumen');
    if (cruzo(m.linea, m.senal, 5, true)) senales.add('macdArriba');
    if (cruzo(m.linea, m.senal, 5, false)) senales.add('macdAbajo');
    if (giro) senales.add('stGiro');
    return { ult, m1: ret(mes), m3: ret(mes * 3), a1: ret(porAnio), rsi, d200, senales, fecha: v[n - 1].time };
  }
  async function correrScreener() {
    const lista = universoScreener();
    if (!lista.length) { $('scr-estado').textContent = 'Todavía no cargó el panel; probá en unos segundos.'; return; }
    scr.cargando = true; scr.res.clear(); scr.univCargado = scr.univ;
    const porAnio = scr.univ === 'cripto' ? 365 : 252;
    let hechos = 0;
    const cola = [...lista];
    const trabajador = async () => {
      while (cola.length) {
        const it = cola.shift();
        try {
          const v = await Datos.historico(it.tipo, it.sym, it.tipo === 'cripto' ? '1d' : null);
          const a = analizarScreener(v, porAnio);
          if (a) scr.res.set(it.sym, { ...it, ...a });
        } catch (_) { /* sin historico: queda afuera */ }
        hechos++;
        if ($('scr-estado')) $('scr-estado').textContent = `Analizando ${hechos} de ${lista.length}…`;
        if (hechos % 10 === 0) pintarTablaScreener();
      }
    };
    await Promise.all(Array.from({ length: 6 }, trabajador));
    scr.cargando = false;
    pintarTablaScreener();
  }
  function vistaScreener() {
    cuerpo().innerHTML = `
      <div class="esp-barra">
        <div class="grupo" id="scr-univ">
          ${[['stocks', 'Acciones argentinas'], ['cedears', 'CEDEARs (120 más operados)'], ['cripto', 'Cripto']].map(([u, n]) => `<button data-univ="${u}" class="${scr.univ === u ? 'activo' : ''}">${n}</button>`).join('')}
        </div>
        <span class="esp-nota" id="scr-estado"></span>
      </div>
      <div class="scr-filtros" id="scr-filtros">
        ${FILTROS.map(([id, n]) => `<button class="chip-filtro${scr.filtros.has(id) ? ' activo' : ''}" data-filtro="${id}" aria-pressed="${scr.filtros.has(id)}">${n}</button>`).join('')}
      </div>
      <div class="tabla-caja" id="scr-tabla"></div>`;
    $('scr-univ').addEventListener('click', (e) => {
      const b = e.target.closest('[data-univ]');
      if (!b || scr.cargando) return;
      scr.univ = b.dataset.univ; vistaScreener();
    });
    $('scr-filtros').addEventListener('click', (e) => {
      const b = e.target.closest('[data-filtro]');
      if (!b) return;
      const id = b.dataset.filtro;
      if (scr.filtros.has(id)) scr.filtros.delete(id); else scr.filtros.add(id);
      b.classList.toggle('activo'); b.setAttribute('aria-pressed', scr.filtros.has(id));
      pintarTablaScreener();
    });
    $('scr-tabla').addEventListener('click', (e) => {
      const th = e.target.closest('[data-orden]');
      if (!th) return;
      const k = th.dataset.orden;
      scr.orden = [k, scr.orden[0] === k ? -scr.orden[1] : -1];
      pintarTablaScreener();
    });
    if (scr.univCargado !== scr.univ || !scr.res.size) correrScreener(); else pintarTablaScreener();
  }
  function pintarTablaScreener() {
    const caja = $('scr-tabla');
    if (!caja) return;
    const panel = App.estado.paneles[scr.univ] || [];
    const filas = [...scr.res.values()].filter((r) => [...scr.filtros].every((f) => r.senales.has(f))).map((r) => {
      const p = panel.find((x) => x.sym === r.sym);
      return { ...r, precio: p ? p.precio : r.ult, dia: p ? p.var : null };
    });
    const [k, dir] = scr.orden;
    filas.sort((a, b) => ((a[k] ?? -Infinity) > (b[k] ?? -Infinity) ? 1 : -1) * dir);
    const etiqueta = Object.fromEntries(FILTROS.map(([id, , e]) => [id, e]));
    const col = (id, n) => `<th data-orden="${id}" class="${k === id ? 'ord' : ''}" aria-sort="${k === id ? (dir < 0 ? 'descending' : 'ascending') : 'none'}">${n}${k === id ? (dir < 0 ? ' ↓' : ' ↑') : ''}</th>`;
    if (!scr.cargando && $('scr-estado')) $('scr-estado').textContent = `${filas.length} de ${scr.res.size} cumplen${scr.filtros.size ? ' todos los filtros elegidos' : ''}. Tocá una fila para abrir el gráfico.`;
    caja.innerHTML = `<table class="tabla">
      <thead><tr>${col('sym', 'Ticker')}${col('precio', 'Último')}${col('dia', 'Día')}${col('m1', '1 mes')}${col('m3', '3 meses')}${col('a1', '1 año')}${col('rsi', 'RSI')}${col('d200', 'vs. SMA200')}<th>Señales</th></tr></thead>
      <tbody>${filas.map((r) => `<tr data-ir="${r.tipo}:${esc(r.sym)}" tabindex="0">
        <td><b>${esc(nombreSym(r.tipo, r.sym))}</b></td><td>${fmt(r.precio, decimales(r.precio))}</td>
        <td class="${claseVar(r.dia)}">${pct(r.dia)}</td><td class="${claseVar(r.m1)}">${pct(r.m1)}</td>
        <td class="${claseVar(r.m3)}">${pct(r.m3)}</td><td class="${claseVar(r.a1)}">${pct(r.a1)}</td>
        <td class="${r.rsi < 30 ? 'sube' : r.rsi > 70 ? 'baja' : ''}">${num(r.rsi, 0)}</td><td class="${claseVar(r.d200)}">${pct(r.d200)}</td>
        <td class="senales">${[...r.senales].filter((s) => !['sobre200', 'bajo200'].includes(s)).map((s) => `<span class="senal s-${s}">${etiqueta[s]}</span>`).join('')}</td>
      </tr>`).join('') || `<tr><td colspan="9" class="vacio">${scr.cargando ? 'Analizando…' : 'Ninguno cumple todos los filtros. Probá sacando alguno.'}</td></tr>`}</tbody></table>`;
  }

  // ======================= DOLAR IMPLICITO =======================
  async function vistaDolar() {
    cuerpo().innerHTML = '<p class="vacio">Leyendo cotizaciones…</p>';
    const [ccl, mep, dol] = await Promise.allSettled([Datos.cclImplicito(), Datos.mepImplicito(), Datos.dolares()]);
    if (actual !== 'dolar' || $('esp').hidden) return;
    const mediana = (a) => { const s = [...a].sort((x, y) => x - y); return s.length ? s[Math.floor(s.length / 2)] : null; };
    const vistos = new Set();
    const cclF = ccl.status === 'fulfilled' ? ccl.value.filter((r) => r.CCL_mark > 0 && !vistos.has(r.ticker_ar) && vistos.add(r.ticker_ar)).sort((a, b) => b.ars_volume - a.ars_volume) : [];
    const mepF = mep.status === 'fulfilled' ? mep.value.filter((r) => r.mark > 0).sort((a, b) => b.v_ars - a.v_ars) : [];
    const refCCL = mediana(cclF.slice(0, 20).map((r) => r.CCL_mark));
    const al30 = mepF.find((r) => r.ticker === 'AL30');
    const refMEP = al30 ? al30.mark : mediana(mepF.slice(0, 10).map((r) => r.mark));
    const oficial = dol.status === 'fulfilled' ? (dol.value.find((d) => d.casa === 'oficial') || {}).venta : null;
    const tarjeta = (n, v, sub) => `<div class="dato"><span>${n}</span><b>${v == null ? '—' : '$ ' + fmt(v, 2)}</b><small>${sub || ''}</small></div>`;
    const top = (lista, campoVal, campoVol, n) => lista.slice(0, n).map((r) => r[campoVal]);
    // un precio 4% fuera de la referencia suele ser un ultimo viejo: no compite
    const extremos = (vals, ref) => { const ok = vals.filter((v) => !ref || Math.abs(v / ref - 1) < 0.04); return { min: Math.min(...ok), max: Math.max(...ok) }; };
    const eC = extremos(top(cclF, 'CCL_mark', 'ars_volume', 20), refCCL);
    const eM = extremos(top(mepF, 'mark', 'v_ars', 15), refMEP);
    const marca = (v, e) => v === e.min ? '<span class="senal s-dorado">más barato</span>' : v === e.max ? '<span class="senal s-muerte">más caro</span>' : '';
    cuerpo().innerHTML = `
      <div class="datos-fila">
        ${tarjeta('MEP (AL30)', refMEP, 'pesos por dólar en tu cuenta local')}
        ${tarjeta('CCL de referencia', refCCL, 'mediana de las 20 especies más operadas')}
        <div class="dato"><span>Brecha CCL / MEP</span><b>${refCCL && refMEP ? pct((refCCL / refMEP - 1) * 100) : '—'}</b><small>cuánto más caro sale el dólar afuera</small></div>
        ${tarjeta('Oficial (BNA)', oficial, oficial && refMEP ? `brecha con el MEP ${pct((refMEP / oficial - 1) * 100)}` : '')}
      </div>
      <p class="esp-texto">Cada especie que cotiza en pesos y en dólares tiene su propio dólar implícito: pesos que pagás por cada dólar comprando en pesos y vendiendo en dólares. <b>Para dolarizarte conviene el más bajo; para pasar a pesos, el más alto.</b> Mirá el volumen: en las especies poco operadas el precio puede no ser real. Para ver la evolución, abrí el ratio <button class="link" data-ir="ratio:bonds:AL30/bonds:AL30D">AL30 / AL30D</button>.</p>
      <div class="dos-col">
        <div><h3 class="esp-h3">MEP implícito <small>bonos y CEDEARs, por volumen</small></h3>
          <div class="tabla-caja"><table class="tabla"><thead><tr><th>Especie</th><th>Tipo</th><th>MEP</th><th>vs. AL30</th><th>Volumen US$</th><th></th></tr></thead><tbody>
          ${mepF.slice(0, 30).map((r) => `<tr><td><b>${esc(r.ticker)}</b></td><td>${r.panel === 'bonds' ? 'Bono' : 'CEDEAR'}</td><td>${fmt(r.mark, 2)}</td><td class="${claseVar(-(r.mark / refMEP - 1))}">${pct((r.mark / refMEP - 1) * 100)}</td><td>${compacto(r.v_usd)}</td><td>${marca(r.mark, eM)}</td></tr>`).join('')}
          </tbody></table></div></div>
        <div><h3 class="esp-h3">CCL implícito <small>acciones con ADR y CEDEARs, por volumen</small></h3>
          <div class="tabla-caja"><table class="tabla"><thead><tr><th>Local</th><th>Afuera</th><th>CCL</th><th>vs. referencia</th><th>Volumen $</th><th></th></tr></thead><tbody>
          ${cclF.slice(0, 30).map((r) => `<tr><td><b>${esc(r.ticker_ar)}</b></td><td>${esc(r.ticker_usa)}</td><td>${fmt(r.CCL_mark, 2)}</td><td class="${claseVar(-(r.CCL_mark / refCCL - 1))}">${pct((r.CCL_mark / refCCL - 1) * 100)}</td><td>${compacto(r.ars_volume)}</td><td>${marca(r.CCL_mark, eC)}</td></tr>`).join('')}
          </tbody></table></div></div>
      </div>
      <p class="esp-nota">Fuente: data912, con demora. "Más barato" y "más caro" se marcan entre las especies más operadas.</p>`;
  }

  // ======================= BONOS =======================
  let especieBonos = 'D';
  function vistaBonos() {
    const panel = App.estado.paneles.bonds || [];
    const liq = RentaFija.liquidacion();
    const filas = RentaFija.BONOS.map((b) => {
      const esp = b.ticker + especieBonos;
      const p = panel.find((f) => f.sym === esp);
      const a = p ? RentaFija.analizar(b.serie, p.precio, liq) : null;
      return { ...b, esp, p, a };
    });
    const fecha = (s) => s.split('-').reverse().join('/');
    cuerpo().innerHTML = `
      <div class="esp-barra">
        <div class="grupo" id="bon-esp">
          <button data-esp-b="D" class="${especieBonos === 'D' ? 'activo' : ''}">Precio MEP (especie D)</button>
          <button data-esp-b="C" class="${especieBonos === 'C' ? 'activo' : ''}">Precio cable (especie C)</button>
        </div>
        <span class="esp-nota">Soberanos en dólares del canje 2020. Liquidación ${fecha(liq)} (T+1). TIR efectiva anual.</span>
      </div>
      <div class="dos-col bonos">
        <div class="tabla-caja"><table class="tabla">
          <thead><tr><th>Bono</th><th>Ley</th><th>Precio US$</th><th>Día</th><th>TIR</th><th>Duration mod.</th><th>Paridad</th><th>Valor técnico</th><th>Rend. corriente</th><th>Próximo pago</th></tr></thead>
          <tbody>${filas.map((f) => `<tr data-ir="bonds:${f.esp}" tabindex="0">
            <td><b>${f.esp}</b></td><td>${f.ley === 'NY' ? 'Nueva York' : 'Argentina'}</td>
            <td>${f.p ? fmt(f.p.precio, 2) : '—'}</td><td class="${claseVar(f.p?.var)}">${f.p ? pct(f.p.var) : ''}</td>
            <td><b>${f.a ? fmt(f.a.tir * 100, 2) + '%' : '—'}</b></td><td>${f.a ? fmt(f.a.modificada, 2) : '—'}</td>
            <td>${f.a ? fmt(f.a.paridad * 100, 1) + '%' : '—'}</td><td>${f.a ? fmt(f.a.valorTecnico, 2) : '—'}</td>
            <td>${f.a ? fmt(f.a.rendCorriente * 100, 2) + '%' : '—'}</td>
            <td>${f.a ? `${fecha(f.a.proximo.fecha)} · US$ ${fmt(f.a.proximo.total, 2)}` : '—'}</td></tr>`).join('')}</tbody>
        </table></div>
        <div class="curva-caja"><h3 class="esp-h3">Curva soberana <small>TIR contra duration</small></h3><canvas id="curva-bonos"></canvas>
          <p class="esp-nota"><i class="pt pt-ny"></i> ley Nueva York (GD) &nbsp; <i class="pt pt-local"></i> ley argentina (AL/AE). La distancia entre las dos curvas es el premio que el mercado le pide a la ley local.</p></div>
      </div>
      <p class="esp-nota">Valores por cada 100 de valor nominal original. Flujos según prospecto, verificados contra IOL. Las LECAPs, BONCAPs, BONCER y dollar linked están en la pestaña <button class="link" data-esp="pesos">Curva en pesos</button>.</p>`;
    $('bon-esp').addEventListener('click', (e) => {
      const b = e.target.closest('[data-esp-b]');
      if (b) { especieBonos = b.dataset.espB; vistaBonos(); }
    });
    requestAnimationFrame(() => pintarCurva(filas.filter((f) => f.a)));
  }
  function pintarCurva(filas) {
    const cv = $('curva-bonos');
    if (!cv || !filas.length) return;
    const dpr = window.devicePixelRatio || 1, W = cv.clientWidth, H = cv.clientHeight;
    cv.width = W * dpr; cv.height = H * dpr;
    const g = cv.getContext('2d');
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    const m = { l: 44, r: 14, t: 12, b: 30 };
    const xs = filas.map((f) => f.a.modificada), ys = filas.map((f) => f.a.tir * 100);
    const x0 = 0, x1 = Math.ceil(Math.max(...xs) + 0.5);
    const y0 = Math.floor(Math.min(...ys) - 1), y1 = Math.ceil(Math.max(...ys) + 1);
    const X = (x) => m.l + (x - x0) / (x1 - x0) * (W - m.l - m.r), Y = (y) => H - m.b - (y - y0) / (y1 - y0) * (H - m.t - m.b);
    g.font = '11px Nunito, sans-serif'; g.fillStyle = '#8f93bd'; g.strokeStyle = '#1d2045'; g.lineWidth = 1;
    for (let y = y0; y <= y1; y++) { g.beginPath(); g.moveTo(m.l, Y(y)); g.lineTo(W - m.r, Y(y)); g.stroke(); g.fillText(y + '%', 6, Y(y) + 4); }
    for (let x = 0; x <= x1; x++) { g.fillText(String(x), X(x) - 3, H - m.b + 16); }
    g.fillText('duration modificada (años)', W / 2 - 60, H - 4);
    for (const [ley, color] of [['NY', '#8b8ef8'], ['local', '#f2b544']]) {
      const pts = filas.filter((f) => f.ley === ley).sort((a, b) => a.a.modificada - b.a.modificada);
      if (pts.length >= 2) { // ajuste TIR = a + b ln(duration)
        const lx = pts.map((p) => Math.log(p.a.modificada)), ly = pts.map((p) => p.a.tir * 100);
        const mx = lx.reduce((s, x) => s + x, 0) / lx.length, my = ly.reduce((s, x) => s + x, 0) / ly.length;
        const b = lx.reduce((s, x, i) => s + (x - mx) * (ly[i] - my), 0) / (lx.reduce((s, x) => s + (x - mx) ** 2, 0) || 1);
        const a = my - b * mx;
        g.strokeStyle = color; g.globalAlpha = 0.45; g.setLineDash([4, 4]); g.beginPath();
        for (let x = Math.min(...pts.map((p) => p.a.modificada)); x <= Math.max(...pts.map((p) => p.a.modificada)); x += 0.05) {
          const y = a + b * Math.log(x);
          if (x === Math.min(...pts.map((p) => p.a.modificada))) g.moveTo(X(x), Y(y)); else g.lineTo(X(x), Y(y));
        }
        g.stroke(); g.setLineDash([]); g.globalAlpha = 1;
      }
      for (const p of pts) {
        g.fillStyle = color; g.beginPath(); g.arc(X(p.a.modificada), Y(p.a.tir * 100), 4.5, 0, Math.PI * 2); g.fill();
        g.fillStyle = '#e6e7f6'; g.fillText(p.ticker, X(p.a.modificada) + 7, Y(p.a.tir * 100) + (ley === 'NY' ? -6 : 13));
      }
    }
  }

  // ======================= CURVA EN PESOS =======================
  // Tasa fija, CER y dollar linked, y lo que el mercado descuenta de
  // inflacion y de dolar oficial al cruzarlos (pesos.js hace las cuentas).
  const fechaCorta = (s) => { const [a, m, d] = s.split('-'); return `${d}/${m}/${a.slice(2)}`; };
  const pctN = (x, d = 2) => (x == null || !isFinite(x) ? '—' : fmt(x * 100, d) + '%');
  const pocoOperado = (p) => p && (p.vol || 0) * p.precio / 100 < 20e6;
  async function vistaPesos() {
    cuerpo().innerHTML = '<p class="vacio">Leyendo CER y dólar mayorista…</p>';
    const ctx = await Pesos.contexto();
    if (actual !== 'pesos' || $('esp').hidden) return;
    const buscar = (t) => {
      for (const tipo of ['letras', 'bonds']) {
        const f = (App.estado.paneles[tipo] || []).find((x) => x.sym === t);
        if (f) return { ...f, tipo };
      }
      return null;
    };
    const a = Pesos.analizar(buscar, ctx);
    if (![...a.fija, ...a.cer, ...a.dl].some((x) => x.p)) {
      cuerpo().innerHTML = '<p class="vacio">Todavía no llegaron los precios de letras y bonos. Probá de nuevo en unos segundos.</p>';
      return;
    }
    const ordenar = (l) => [...l].sort((x, y) => x.dias - y.dias);
    const fija = ordenar(a.fija), cer = ordenar(a.cer), dl = ordenar(a.dl);
    const liquida = (l) => l.find((x) => x.r && !pocoOperado(x.p));
    const corta = liquida(fija);
    const be = a.breakeven[0];
    const devPorT = new Map(a.devaluacion.map((x) => [x.t, x]));
    const dev = a.devaluacion.find((x) => !pocoOperado(dl.find((d) => d.t === x.t)?.p)) || a.devaluacion[0];
    const marcaPoco = (p) => (pocoOperado(p) ? ' <span class="senal s-muerte" title="Menos de $20 millones operados hoy: el precio puede no ser representativo">poco operado</span>' : '');
    const celdaVar = (p) => `<td class="${claseVar(p?.var)}">${p ? pct(p.var) : ''}</td>`;
    const fila = (x, celdas) => `<tr${x.p ? ` data-ir="${x.p.tipo}:${x.t}" tabindex="0"` : ''}><td><b>${x.t}</b>${marcaPoco(x.p)}</td>${celdas}</tr>`;
    const origen = (vivo, dato) => `${fechaCorta(dato.fecha)}${vivo ? "" : " (foto guardada)"}`;

    cuerpo().innerHTML = `
      <div class="datos-fila">
        <div class="dato"><span>Tasa fija corta</span><b>${corta ? pctN(corta.r.tem) + ' TEM' : '—'}</b><small>${corta ? `${corta.t}, ${corta.dias} días · TIREA ${pctN(corta.r.tirea, 1)}` : ''}</small></div>
        <div class="dato"><span>Inflación que descuenta</span><b>${be ? pctN(be.mensual) + ' por mes' : '—'}</b><small>${be ? `hasta ${fechaCorta(be.vence)} (${be.t} contra tasa fija)` : 'no hay plazos comparables'}</small></div>
        <div class="dato"><span>Dólar de equilibrio</span><b>${dev ? '$ ' + fmt(dev.dolar, 0) : '—'}</b><small>${dev ? `al ${fechaCorta(dev.vence)} · ${pctN(dev.mensual)} por mes (${dev.t})` : ''}</small></div>
        <div class="dato"><span>CER de referencia · A3500</span><b>${fmt(ctx.cer.valor, 2)} · $ ${fmt(ctx.a3500.valor, 2)}</b><small>CER del ${origen(ctx.cerVivo, ctx.cer)} · A3500 del ${origen(ctx.a3500Vivo, ctx.a3500)}</small></div>
      </div>
      <p class="esp-texto">Hay tres maneras de prestarle pesos al Tesoro: a <b>tasa fija</b> (sabés cuántos pesos cobrás), ajustando por <b>CER</b> (cobrás la inflación más un plus) o <b>dollar linked</b> (cobrás lo que valgan tantos dólares al oficial). Comparando las tres al mismo plazo se ve qué espera el mercado: si creés que la inflación va a ser <b>mayor</b> que la de equilibrio conviene CER, si va a ser menor conviene tasa fija. Con el dólar, igual: si el oficial termina arriba del de equilibrio, gana el dollar linked.</p>
      <div class="dos-col">
        <div class="curva-caja"><h3 class="esp-h3">Tasa fija <small>LECAP y BONCAP · rendimiento contra plazo</small></h3>
          <canvas id="curva-fija" class="curva-pesos"></canvas>
          <div class="tabla-caja"><table class="tabla"><thead><tr><th>Especie</th><th>Tipo</th><th>Vence</th><th>Días</th><th>Precio</th><th>Día</th><th>TNA</th><th>TEM</th><th>TIREA</th></tr></thead><tbody>
          ${fija.map((x) => fila(x, `<td>${x.clase}</td><td>${fechaCorta(x.vence)}</td><td>${x.dias}</td><td>${x.p ? fmt(x.p.precio, 3) : '—'}</td>${celdaVar(x.p)}<td>${pctN(x.r?.tna)}</td><td>${pctN(x.r?.tem)}</td><td><b>${pctN(x.r?.tirea)}</b></td>`)).join('')}
          </tbody></table></div></div>
        <div class="curva-caja"><h3 class="esp-h3">CER <small>BONCER cero cupón · tasa real contra plazo</small></h3>
          <canvas id="curva-cer" class="curva-pesos"></canvas>
          <div class="tabla-caja"><table class="tabla"><thead><tr><th>Especie</th><th>Vence</th><th>Días</th><th>Precio</th><th>Día</th><th>Valor técnico</th><th>Paridad</th><th>TIR real</th></tr></thead><tbody>
          ${cer.map((x) => fila(x, `<td>${fechaCorta(x.vence)}</td><td>${x.dias}</td><td>${x.p ? fmt(x.p.precio, 2) : '—'}</td>${celdaVar(x.p)}<td>${fmt(x.vtHoy, 2)}</td><td>${x.p ? fmt(x.p.precio / x.vtHoy * 100, 1) + '%' : '—'}</td><td><b>${pctN(x.r?.tirea)}</b></td>`)).join('')}
          </tbody></table></div></div>
      </div>
      <div class="dos-col">
        <div><h3 class="esp-h3">Inflación de equilibrio <small>la que deja igual CER y tasa fija</small></h3>
          <div class="tabla-caja"><table class="tabla"><thead><tr><th>BONCER</th><th>Vence</th><th>Tasa fija al plazo</th><th>TIR real</th><th>Inflación anual</th><th>Por mes</th></tr></thead><tbody>
          ${a.breakeven.map((x) => `<tr><td><b>${x.t}</b></td><td>${fechaCorta(x.vence)}</td><td>${pctN(x.fija)}</td><td>${pctN(x.real)}</td><td>${pctN(x.anual, 1)}</td><td><b>${pctN(x.mensual)}</b></td></tr>`).join('') || '<tr><td colspan="6" class="vacio">Ninguna BONCER vence dentro del tramo de tasa fija.</td></tr>'}
          </tbody></table></div>
          <p class="esp-nota">Solo los plazos que cubre la curva de tasa fija (hasta ${fechaCorta(ordenar(fija.filter((f) => f.r)).slice(-1)[0]?.vence || Pesos.FIJA.slice(-1)[0].vence)}); más allá habría que extrapolar. El CER llega con unos 10 días hábiles de atraso, así que es una aproximación.</p></div>
        <div><h3 class="esp-h3">Dollar linked <small>pagan dólares al oficial (A3500)</small></h3>
          <div class="tabla-caja"><table class="tabla"><thead><tr><th>Especie</th><th>Vence</th><th>Precio $</th><th>En US$</th><th>TIR en US$</th><th>Dólar de equilibrio</th><th>Devaluación por mes</th></tr></thead><tbody>
          ${dl.map((x) => { const d = devPorT.get(x.t); return fila(x, `<td>${fechaCorta(x.vence)}</td><td>${x.p ? fmt(x.p.precio, 0) : '—'}</td><td>${x.usd ? fmt(x.usd, 2) : '—'}</td><td>${pctN(x.r?.tirea)}</td><td>${d ? '$ ' + fmt(d.dolar, 0) : '—'}</td><td><b>${d ? pctN(d.mensual) : '—'}</b></td>`); }).join('')}
          </tbody></table></div>
          <p class="esp-nota">Dólar de equilibrio: el A3500 al vencimiento con el que da lo mismo tasa fija que dollar linked. Hoy el A3500 está en $ ${fmt(ctx.a3500.valor, 2)}.</p></div>
      </div>
      <p class="esp-nota">Precios de data912 con demora; liquidación ${fechaCorta(a.liq)} (T+1). Pagos finales y bases CER según el Tesoro, verificados contra IOL. TNA = rendimiento directo anualizado en forma simple; TEM = efectiva mensual; TIREA = efectiva anual. Tocá una fila para ver el gráfico.</p>`;

    requestAnimationFrame(() => {
      const puntos = (l, campo = 'tirea') => l.filter((x) => x.r).map((x) => ({ x: x.dias, y: x.r[campo] * 100, label: x.t, poco: pocoOperado(x.p) }));
      pintarDispersion('curva-fija', [{ color: '#8b8ef8', puntos: puntos(fija) }]);
      pintarDispersion('curva-cer', [{ color: '#f2b544', puntos: puntos(cer) }]);
    });
  }
  // Puntos (plazo en dias, rendimiento en %) con un ajuste logaritmico.
  function pintarDispersion(id, series) {
    const cv = $(id);
    const todos = series.flatMap((s) => s.puntos);
    if (!cv || !todos.length) return;
    const dpr = window.devicePixelRatio || 1, W = cv.clientWidth, H = cv.clientHeight;
    cv.width = W * dpr; cv.height = H * dpr;
    const g = cv.getContext('2d');
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    const m = { l: 44, r: 16, t: 14, b: 30 };
    const xs = todos.map((p) => p.x), ys = todos.map((p) => p.y);
    const x1 = Math.ceil((Math.max(...xs) + 15) / 90) * 90;
    const rango = Math.max(...ys) - Math.min(...ys);
    const pasoY = rango > 12 ? 4 : rango > 5 ? 2 : 1;
    const y0 = Math.floor((Math.min(...ys) - pasoY / 2) / pasoY) * pasoY, y1 = Math.ceil((Math.max(...ys) + pasoY / 2) / pasoY) * pasoY;
    const X = (x) => m.l + x / x1 * (W - m.l - m.r), Y = (y) => H - m.b - (y - y0) / (y1 - y0) * (H - m.t - m.b);
    g.font = '11px Nunito, sans-serif'; g.lineWidth = 1;
    for (let y = y0; y <= y1; y += pasoY) { g.strokeStyle = '#1d2045'; g.beginPath(); g.moveTo(m.l, Y(y)); g.lineTo(W - m.r, Y(y)); g.stroke(); g.fillStyle = '#8f93bd'; g.fillText(y + '%', 6, Y(y) + 4); }
    for (let x = 0; x <= x1; x += 90) { g.fillStyle = '#8f93bd'; g.fillText(x === 0 ? 'hoy' : Math.round(x / 30.4) + 'm', X(x) - 6, H - m.b + 16); }
    for (const s of series) {
      const pts = [...s.puntos].sort((a, b) => a.x - b.x);
      const firmes = pts.filter((p) => !p.poco);
      if (firmes.length >= 3) { // ajuste y = a + b ln(x) con las especies con volumen
        const lx = firmes.map((p) => Math.log(p.x)), ly = firmes.map((p) => p.y);
        const mx = lx.reduce((t, v) => t + v, 0) / lx.length, my = ly.reduce((t, v) => t + v, 0) / ly.length;
        const b = lx.reduce((t, v, i) => t + (v - mx) * (ly[i] - my), 0) / (lx.reduce((t, v) => t + (v - mx) ** 2, 0) || 1);
        const a = my - b * mx;
        g.strokeStyle = s.color; g.globalAlpha = 0.45; g.setLineDash([4, 4]); g.beginPath();
        const desde = firmes[0].x, hasta = firmes[firmes.length - 1].x;
        for (let x = desde; x <= hasta; x += 3) { const y = a + b * Math.log(x); if (x === desde) g.moveTo(X(x), Y(y)); else g.lineTo(X(x), Y(y)); }
        g.stroke(); g.setLineDash([]); g.globalAlpha = 1;
      }
      for (const p of pts) {
        g.globalAlpha = p.poco ? 0.4 : 1;
        g.fillStyle = s.color; g.beginPath(); g.arc(X(p.x), Y(p.y), 4.5, 0, Math.PI * 2); g.fill();
        g.globalAlpha = 1;
      }
    }
    // etiquetas: la primera posicion alrededor del punto que no pisa otra
    // etiqueta, otro punto ni el borde; si ninguna sirve, no se escribe
    const ocupado = todos.map((p) => ({ x: X(p.x) - 5, y: Y(p.y) - 5, w: 10, h: 10 }));
    const choca = (r) => r.x < m.l || r.x + r.w > W - 2 || r.y < 0 || r.y + r.h > H - m.b ||
      ocupado.some((o) => r.x < o.x + o.w && o.x < r.x + r.w && r.y < o.y + o.h && o.y < r.y + r.h);
    g.fillStyle = '#e6e7f6';
    for (const p of [...todos].sort((a, b) => a.x - b.x)) {
      const w = g.measureText(p.label).width, h = 12, cx = X(p.x), cy = Y(p.y);
      const opciones = [[7, -h - 3], [7, 3], [-w - 7, -h - 3], [-w - 7, 3], [-w / 2, -h - 8], [-w / 2, 7]];
      const lugar = opciones.map(([dx, dy]) => ({ x: cx + dx, y: cy + dy, w, h })).find((r) => !choca(r));
      if (!lugar) continue;
      ocupado.push(lugar);
      g.globalAlpha = p.poco ? 0.5 : 1;
      g.fillText(p.label, lugar.x, lugar.y + h - 2);
      g.globalAlpha = 1;
    }
  }

  // ======================= DONDE RINDE =======================
  // Para un monto y un plazo: cuanto cobras en cada lugar, todo llevado al
  // mismo periodo, y cuanto queda despues de la inflacion que descuenta el
  // mercado. ahorro.js junta los datos y hace las cuentas.
  const TIPOS_AHORRO = { pf: 'Plazo fijo', fci: 'Fondos money market', app: 'Billeteras y exchanges', lecap: 'Letras del Tesoro', bono: 'Bonos en dólares' };
  const ah = { monto: { ARS: 1000000, USD: 1000 }, dias: 30, moneda: 'ARS', ocultos: [], todas: false, ...App.leer('obol-ahorro', {}) };
  const guardarAhorro = () => App.escribir('obol-ahorro', ah);
  let ahDatos = null;
  async function vistaAhorro() {
    cuerpo().innerHTML = `
      <div class="esp-barra">
        <div class="grupo" id="ah-moneda">
          <button data-m="ARS" class="${ah.moneda === 'ARS' ? 'activo' : ''}">Tengo pesos</button>
          <button data-m="USD" class="${ah.moneda === 'USD' ? 'activo' : ''}">Tengo dólares</button>
        </div>
        <label class="campo-linea">Monto <span id="ah-signo">${ah.moneda === 'ARS' ? '$' : 'US$'}</span> <input id="ah-monto" type="text" inputmode="numeric" value="${fmt(ah.monto[ah.moneda], 0)}" style="width:120px" aria-label="Monto a invertir"></label>
        <div class="grupo" id="ah-dias" aria-label="Plazo">
          ${[30, 60, 90, 180, 365].map((d) => `<button data-d="${d}" class="${ah.dias === d ? 'activo' : ''}">${d === 365 ? '1 año' : d + ' días'}</button>`).join('')}
        </div>
        <div class="scr-filtros" id="ah-tipos"></div>
      </div>
      <div id="ah-res"><p class="vacio">Leyendo tasas de bancos, fondos y billeteras…</p></div>`;
    $('ah-moneda').addEventListener('click', (e) => {
      const b = e.target.closest('[data-m]'); if (!b) return;
      ah.moneda = b.dataset.m; guardarAhorro(); vistaAhorro();
    });
    $('ah-dias').addEventListener('click', (e) => {
      const b = e.target.closest('[data-d]'); if (!b) return;
      ah.dias = +b.dataset.d; guardarAhorro();
      $('ah-dias').querySelectorAll('button').forEach((x) => x.classList.toggle('activo', x === b));
      pintarAhorro();
    });
    $('ah-monto').addEventListener('input', (e) => {
      const v = Number(e.target.value.replace(/\D/g, ''));
      e.target.classList.toggle('error', !(v > 0));
      if (v > 0) { ah.monto[ah.moneda] = v; guardarAhorro(); pintarAhorro(); }
    });
    $('ah-monto').addEventListener('blur', (e) => { e.target.value = fmt(ah.monto[ah.moneda], 0); e.target.classList.remove('error'); });
    $('ah-tipos').addEventListener('click', (e) => {
      const b = e.target.closest('[data-tipo]'); if (!b) return;
      const t = b.dataset.tipo;
      ah.ocultos = ah.ocultos.includes(t) ? ah.ocultos.filter((x) => x !== t) : [...ah.ocultos, t];
      guardarAhorro(); pintarAhorro();
    });
    $('ah-res').addEventListener('click', (e) => {
      if (e.target.closest('#ah-todas')) { ah.todas = !ah.todas; guardarAhorro(); pintarAhorro(); }
    });

    const [datos, ctx, dol] = await Promise.all([
      Ahorro.traer(), Pesos.contexto(), Datos.dolares().catch(() => []),
    ]);
    if (actual !== 'ahorro' || $('esp').hidden) return;
    ahDatos = { datos, ctx, mep: (dol.find((x) => x.casa === 'bolsa') || {}).venta || null };
    pintarAhorro();
  }

  function contextoAhorro() {
    const buscar = (t) => {
      for (const tipo of ['letras', 'bonds']) {
        const f = (App.estado.paneles[tipo] || []).find((x) => x.sym === t);
        if (f) return { ...f, tipo };
      }
      return null;
    };
    const pesos = Pesos.analizar(buscar, ahDatos.ctx);
    // los dos soberanos que vencen antes, uno de cada ley, a precio MEP
    const liq = RentaFija.liquidacion();
    const bonos = RentaFija.BONOS.map((b) => {
      const p = (App.estado.paneles.bonds || []).find((f) => f.sym === b.ticker + 'D');
      const a = p ? RentaFija.analizar(b.serie, p.precio, liq) : null;
      return a ? { ticker: b.ticker + 'D', ley: b.ley, tir: a.tir, vence: a.vence } : null;
    }).filter(Boolean).sort((a, b) => a.vence.localeCompare(b.vence));
    const bonosUSD = ['NY', 'local'].map((l) => bonos.find((b) => b.ley === l)).filter(Boolean);
    return { pesos, bonosUSD };
  }

  function pintarAhorro() {
    const res = $('ah-res');
    if (!res || !ahDatos) return;
    const { datos, mep } = ahDatos;
    const extra = contextoAhorro();
    const monto = ah.monto[ah.moneda], dias = ah.dias, ars = ah.moneda === 'ARS';
    const todas = Ahorro.opciones(datos, { monto, dias, moneda: ah.moneda }, extra);
    const presentes = Object.keys(TIPOS_AHORRO).filter((t) => todas.some((o) => o.tipo === t));
    $('ah-tipos').innerHTML = presentes.map((t) => `<button class="chip-filtro${ah.ocultos.includes(t) ? '' : ' activo'}" data-tipo="${t}" aria-pressed="${!ah.ocultos.includes(t)}">${TIPOS_AHORRO[t]}</button>`).join('');
    const lista = todas.filter((o) => !ah.ocultos.includes(o.tipo));
    const visibles = ah.todas ? lista : lista.slice(0, 20);
    const signo = ars ? '$ ' : 'US$ ';
    const dinero = (v) => signo + fmt(v, ars ? 0 : 2);

    // inflacion que descuenta el mercado al plazo mas parecido
    const be = extra.pesos.breakeven.length ? extra.pesos.breakeven.reduce((a, b) => (Math.abs(b.dias - dias) < Math.abs(a.dias - dias) ? b : a)) : null;
    const inflPeriodo = be ? (1 + be.mensual) ** (dias / 30) - 1 : null;
    const real = (o) => (ars && inflPeriodo != null ? (1 + o.r) / (1 + inflPeriodo) - 1 : null);
    const confiable = (o) => !o.sospechosa;
    const enPesos = ars ? todas : Ahorro.opciones(datos, { monto: ah.monto.ARS, dias, moneda: 'ARS' }, extra);
    const mejorPF = enPesos.find((o) => o.tipo === 'pf');
    const mejorLiquida = todas.find((o) => confiable(o) && /inmediata/.test(o.liquidez));
    const mejorUSD = !ars ? todas.find((o) => confiable(o) && /inmediata/.test(o.liquidez)) : null;
    // la barra arranca en el peor de la lista: asi se ven las diferencias
    const maxR = Math.max(...visibles.map((o) => o.r)), minR = Math.min(...visibles.map((o) => o.r));
    const ancho = (r) => (maxR > minR ? 12 + 88 * (r - minR) / (maxR - minR) : 100);
    const plazoTxt = dias === 365 ? 'un año' : `${dias} días`;

    const tarjetas = ars ? `
        <div class="dato"><span>Mejor plazo fijo</span><b>${mejorPF ? pctN(mejorPF.tasa) + ' TNA' : '—'}</b><small>${mejorPF ? `${esc(mejorPF.nombre)} · ganás ${dinero(mejorPF.ganancia)}` : 'sin datos'}</small></div>
        <div class="dato"><span>Mejor con plata disponible</span><b>${mejorLiquida ? pctN(mejorLiquida.tasa) + ' ' + mejorLiquida.tasaTipo : '—'}</b><small>${mejorLiquida ? `${esc(mejorLiquida.nombre)} · la sacás cuando quieras` : ''}</small></div>
        <div class="dato"><span>Inflación que descuenta el mercado</span><b>${be ? pctN(be.mensual) + ' por mes' : '—'}</b><small>${be ? `${pctN(inflPeriodo, 1)} en ${plazoTxt} (BONCER contra tasa fija)` : 'sin plazos comparables'}</small></div>
        <div class="dato"><span>Dólar MEP de empate</span><b>${mep && mejorPF ? '$ ' + fmt(mep * (1 + mejorPF.r), 0) : '—'}</b><small>${mep ? `hoy $ ${fmt(mep, 0)}: si en ${plazoTxt} está más abajo, el plazo fijo le ganó al dólar` : 'sin cotización del MEP'}</small></div>`
      : `
        <div class="dato"><span>Mejor con dólares disponibles</span><b>${mejorUSD ? pctN(mejorUSD.tasa) + ' ' + mejorUSD.tasaTipo : '—'}</b><small>${mejorUSD ? `${esc(mejorUSD.nombre)} · ganás ${dinero(mejorUSD.ganancia)}` : ''}</small></div>
        <div class="dato"><span>Soberano más corto</span><b>${extra.bonosUSD[0] ? pctN(extra.bonosUSD[0].tir) + ' TIR' : '—'}</b><small>${extra.bonosUSD.map((b) => `${b.ticker} ${pctN(b.tir, 1)}`).join(' · ')}</small></div>
        <div class="dato"><span>Dólar MEP</span><b>${mep ? '$ ' + fmt(mep, 2) : '—'}</b><small>${mep ? `tus ${dinero(monto)} son $ ${fmt(monto * mep, 0)}` : ''}</small></div>
        <div class="dato"><span>Pasarte a pesos</span><b>${mep && mejorPF ? '$ ' + fmt(mep * (1 + mejorPF.r) / (1 + (mejorUSD ? mejorUSD.r : 0)), 0) : '—'}</b><small>${mejorPF ? `si en ${plazoTxt} el MEP está más abajo, convenía pasar a pesos y hacer plazo fijo en ${esc(mejorPF.nombre)}${mejorUSD ? ` antes que dejarlos en ${esc(mejorUSD.nombre)}` : ''}` : ''}</small></div>`;

    res.innerHTML = `
      <div class="datos-fila">${tarjetas}</div>
      <p class="esp-texto">Cada lugar informa la tasa a su manera (TNA, TEA, TIR). Acá todo está llevado a lo mismo: <b>cuánto cobrás en ${plazoTxt} con ${dinero(monto)}</b>. ${ars ? 'La columna "Le gana a la inflación" usa la inflación que el propio mercado espera, no una opinión.' : 'Rendir más casi siempre significa más riesgo: fijate de quién depende que te devuelvan la plata.'}</p>
      <div class="tabla-caja"><table class="tabla ahorro">
        <thead><tr><th>#</th><th class="txt">Dónde</th><th class="txt">Tipo</th><th>Tasa</th><th>Rinde en ${plazoTxt}</th><th>Ganás</th>${ars ? '<th>Le gana a la inflación</th>' : ''}<th class="txt">Disponibilidad</th><th class="txt">Riesgo</th></tr></thead>
        <tbody>${visibles.map((o, i) => { const rr = real(o); return `<tr${o.ir ? ` data-ir="${o.ir}" tabindex="0"` : ''}>
          <td>${i + 1}</td>
          <td class="txt"><b>${esc(o.nombre)}</b>${o.detalle ? `<br><small class="apagado">${esc(o.detalle)}</small>` : ''}</td>
          <td class="txt">${TIPOS_AHORRO[o.tipo]}</td>
          <td title="${o.nota ? esc(o.nota) : ''}">${pctN(o.tasa)} <small class="apagado">${o.tasaTipo}</small></td>
          <td><div class="ah-barra"><i style="width:${ancho(o.r).toFixed(1)}%"></i><span>${pctN(o.r)}</span></div></td>
          <td><b>${dinero(o.ganancia)}</b></td>
          ${ars ? `<td class="${rr == null ? '' : rr >= 0 ? 'sube' : 'baja'}">${rr == null ? '—' : (rr >= 0 ? '+' : '') + pctN(rr)}</td>` : ''}
          <td class="txt">${esc(o.liquidez)}</td>
          <td class="txt">${esc(o.riesgo)}${o.sospechosa ? ' <span class="senal s-muerte" title="Paga mucho más que el resto de las plataformas: averiguá de dónde sale ese rendimiento antes de poner plata">tasa fuera de lo normal</span>' : ''}</td>
        </tr>`; }).join('') || `<tr><td colspan="9" class="vacio">${datos.fallas ? 'No se pudieron leer las tasas. Probá de nuevo en un rato.' : 'No hay opciones con estos filtros.'}</td></tr>`}</tbody>
      </table></div>
      ${lista.length > 20 ? `<button class="link" id="ah-todas">${ah.todas ? 'Ver solo las 20 mejores' : `Ver las ${lista.length}`}</button>` : ''}
      <p class="esp-nota">Plazo fijo: tasa que cada banco informa al BCRA para ese plazo y monto; si no publica una para el plazo elegido, se toma la de 30 días renovada. Fondos: variación de la cuotaparte del último día hábil, anualizada (cambia día a día). Billeteras y exchanges: tasa que publica cada plataforma. Letras y bonos: rendimiento al precio de hoy, si los tenés hasta el vencimiento. No incluye impuestos ni comisiones. Fuentes: BCRA y CAFCI vía ArgentinaDatos, data912. Es información, no una recomendación.</p>`;
  }

  // ======================= CALENDARIO =======================
  // Lo que viene: datos del INDEC, la Fed, vencimientos, pagos de bonos,
  // opciones y feriados (agenda.js). Se puede bajar como .ics.
  const ag = { dias: 90, ocultos: [], importantes: false, ...App.leer('obol-agenda', {}) };
  const guardarAgenda = () => App.escribir('obol-agenda', ag);
  const DIAS_SEM = ['domingo', 'lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado'];
  const MESES_N = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
  let agLista = null;
  async function vistaAgenda() {
    cuerpo().innerHTML = `
      <div class="esp-barra">
        <div class="grupo" id="ag-dias">${[30, 90, 180, 365].map((d) => `<button data-d="${d}" class="${ag.dias === d ? 'activo' : ''}">${d === 365 ? '1 año' : d + ' días'}</button>`).join('')}</div>
        <label class="campo-linea"><input type="checkbox" id="ag-imp" ${ag.importantes ? 'checked' : ''}> Solo lo importante</label>
        <div class="scr-filtros" id="ag-tipos">${Object.entries(Agenda.TIPOS).map(([t, n]) => `<button class="chip-filtro${ag.ocultos.includes(t) ? '' : ' activo'}" data-tipo="${t}" aria-pressed="${!ag.ocultos.includes(t)}"><i class="ag-punto ag-${t}"></i>${n}</button>`).join('')}</div>
        <button class="chip" id="ag-ics" title="Baja un archivo que se abre con Google Calendar, Outlook o el calendario del teléfono">Agregar a mi calendario (.ics)</button>
      </div>
      <div id="ag-res"><p class="vacio">Armando el calendario…</p></div>`;
    $('ag-dias').addEventListener('click', (e) => { const b = e.target.closest('[data-d]'); if (!b) return; ag.dias = +b.dataset.d; guardarAgenda(); vistaAgenda(); });
    $('ag-imp').addEventListener('change', (e) => { ag.importantes = e.target.checked; guardarAgenda(); pintarAgenda(); });
    $('ag-tipos').addEventListener('click', (e) => {
      const b = e.target.closest('[data-tipo]'); if (!b) return;
      const t = b.dataset.tipo;
      ag.ocultos = ag.ocultos.includes(t) ? ag.ocultos.filter((x) => x !== t) : [...ag.ocultos, t];
      b.classList.toggle('activo'); b.setAttribute('aria-pressed', !ag.ocultos.includes(t));
      guardarAgenda(); pintarAgenda();
    });
    $('ag-ics').addEventListener('click', () => {
      const lista = filtrarAgenda();
      if (!lista.length) return;
      const url = URL.createObjectURL(new Blob([Agenda.ics(lista)], { type: 'text/calendar' }));
      const a = document.createElement('a');
      a.href = url; a.download = 'obol-calendario-inversor.ics'; a.click();
      setTimeout(() => URL.revokeObjectURL(url), 5000);
      App.aviso?.(`Se bajó el calendario con ${lista.length} eventos`);
    });
    const [res, infl] = await Promise.all([Agenda.eventos(ag.dias), Datos.inflacion().catch(() => null)]);
    if (actual !== 'agenda' || $('esp').hidden) return;
    agLista = { ...res, infl };
    pintarAgenda();
  }
  const filtrarAgenda = () => (agLista ? agLista.lista.filter((e) => !ag.ocultos.includes(e.tipo) && (!ag.importantes || e.imp >= 2)) : []);

  function pintarAgenda() {
    const res = $('ag-res');
    if (!res || !agLista) return;
    const lista = filtrarAgenda();
    const hoy = agLista.desde;
    const manana = new Date(Date.parse(hoy) + 864e5).toISOString().slice(0, 10);
    const cuando = (f) => {
      const d = new Date(f + 'T12:00:00Z');
      const base = `${DIAS_SEM[d.getUTCDay()]} ${d.getUTCDate()} de ${MESES_N[d.getUTCMonth()]}`;
      return f === hoy ? `Hoy, ${base}` : f === manana ? `Mañana, ${base}` : base.charAt(0).toUpperCase() + base.slice(1);
    };
    const falta = (f) => { const n = Math.round((Date.parse(f) - Date.parse(hoy)) / 864e5); return n === 0 ? 'hoy' : n === 1 ? 'mañana' : `en ${n} días`; };
    const proximo = (pred) => agLista.lista.find(pred);
    const tarjeta = (titulo, e, nombre, extra = '') => `<div class="dato ag-dato"><span>${titulo}</span><b>${e ? esc(nombre(e)) : '—'}</b><small>${e ? `${falta(e.fecha)} · ${Agenda.fechaLarga(e.fecha)}${e.hora ? ' ' + e.hora : ''}${extra}` : 'nada en este período'}</small></div>`;
    // lo de hoy que ya se publico queda atenuado
    const ahora = new Date(), horaAhora = `${String(ahora.getHours()).padStart(2, '0')}:${String(ahora.getMinutes()).padStart(2, '0')}`;
    const pasado = (e) => e.fecha === hoy && e.hora && e.hora <= horaAhora;
    const ipc = proximo((e) => e.clave === 'ipc' && !pasado(e));
    const ultIPC = agLista.infl?.mensual;
    // el ultimo dato oficial, para leer el IPC que viene con contexto
    const notaIPC = ultIPC ? ` · el último dio ${fmt(ultIPC.valor, 1)}%` : '';
    const porDia = new Map();
    for (const e of lista) { const l = porDia.get(e.fecha) || []; l.push(e); porDia.set(e.fecha, l); }
    const hasta = AGENDA_FIJA?.hasta?.INDEC;
    res.innerHTML = `
      <div class="datos-fila">
        ${tarjeta('Próximo dato de inflación', ipc, (e) => 'IPC de ' + e.detalle.replace(/ de \d{4}$/, '').toLowerCase(), notaIPC)}
        ${tarjeta('Próxima decisión de la Fed', proximo((e) => e.clave === 'fomc' && !pasado(e)), (e) => 'Tasas en EE.UU.')}
        ${tarjeta('Próximo pago de bonos en dólares', proximo((e) => e.tipo === 'bonos'), () => 'Renta y amortización GD/AL')}
        ${tarjeta('Próximo feriado', proximo((e) => e.tipo === 'feriado'), (e) => e.titulo.replace('Feriado: ', ''))}
      </div>
      <div class="agenda">${[...porDia].map(([f, l]) => `
        <section class="ag-dia${agLista.feriados.has(f) ? ' ag-cerrado' : ''}">
          <h3 class="ag-fecha">${cuando(f)}${agLista.feriados.has(f) ? ' <span class="senal">mercado cerrado</span>' : ''}</h3>
          ${l.map((e) => `<div class="ag-ev ag-${e.tipo}${e.imp >= 3 ? ' ag-alta' : ''}${pasado(e) ? ' ag-pasado' : ''}"${e.ir ? ` data-ir="${e.ir}" tabindex="0" role="button"` : ''}>
            <span class="ag-hora">${e.hora || ''}${pasado(e) ? '<br><small>publicado</small>' : ''}</span>
            <span class="ag-tipo">${Agenda.TIPOS[e.tipo]}</span>
            <span class="ag-txt"><b>${esc(e.titulo)}</b>${e.detalle ? ` <small>${esc(e.detalle)}</small>` : ''}${e.clave === 'ipc' && ultIPC ? ` <small>· el último dato fue ${fmt(ultIPC.valor, 1)}%</small>` : ''}</span>
            <span class="ag-imp" title="Importancia para el mercado">${'●'.repeat(e.imp)}${'○'.repeat(3 - e.imp)}</span>
          </div>`).join('')}
        </section>`).join('') || '<p class="vacio">No hay eventos con estos filtros.</p>'}</div>
      <p class="esp-nota">Fuentes: calendario de difusión del INDEC y de la Reserva Federal (foto del ${Agenda.fechaLarga(AGENDA_FIJA.generado)}; el INDEC tiene publicado hasta el ${hasta ? Agenda.fechaLarga(hasta) : '—'}), feriados de ArgentinaDatos, pagos de bonos según prospecto, vencimientos según cada emisión. Horas de Argentina. Los pagos que caen en feriado o fin de semana se hacen el día hábil siguiente.</p>`;
  }

  // ======================= OPCIONES =======================
  const BASES = { GFG: 'GGAL', YPF: 'YPFD', COM: 'COME', PAM: 'PAMP', ALU: 'ALUA', TRA: 'TRAN', EDN: 'EDN', MET: 'METR', TXA: 'TXAR', BHI: 'BHIP', BYM: 'BYMA', TGN: 'TGNO4', TGS: 'TGSU2' };
  const MESES = { EN: 1, FE: 2, MR: 3, AB: 4, MY: 5, JN: 6, JU: 6, JL: 7, AG: 8, SE: 9, OC: 10, NO: 11, DI: 12 };
  const LETRA = { E: [1], F: [2], M: [3, 5], A: [4, 8], J: [6, 7], S: [9], O: [10], N: [11], D: [12] };
  // vencimiento: tercer viernes del mes
  function tercerViernes(anio, mes) {
    const d = new Date(Date.UTC(anio, mes - 1, 1));
    const primero = (5 - d.getUTCDay() + 7) % 7 + 1;
    return new Date(Date.UTC(anio, mes - 1, primero + 14, 17));
  }
  function proximoVenc(meses) {
    const hoy = new Date();
    let mejor = null;
    for (const m of meses) for (const a of [hoy.getFullYear(), hoy.getFullYear() + 1]) {
      const v = tercerViernes(a, m);
      if (v > hoy && (!mejor || v < mejor)) mejor = v;
    }
    return mejor;
  }
  function parsearOpcion(r) {
    const m = /^([A-Z]{3})([CV])(\d+(?:\.\d+)?)([A-Z]{1,2})$/.exec(r.symbol);
    if (!m || !BASES[m[1]]) return null;
    const cod = m[4];
    const venc = proximoVenc(cod.length === 2 && MESES[cod] ? [MESES[cod]] : LETRA[cod[0]] || []);
    if (!venc) return null;
    return { sym: r.symbol, base: m[1], tipo: m[2], K: +m[3], venc, ult: r.c, compra: r.px_bid, venta: r.px_ask, vol: r.v, var: r.pct_change };
  }
  // normal acumulada (Abramowitz-Stegun)
  function N(x) {
    const t = 1 / (1 + 0.2316419 * Math.abs(x));
    const d = 0.3989423 * Math.exp(-x * x / 2);
    const p = d * t * (0.3193815 + t * (-0.3565638 + t * (1.781478 + t * (-1.821256 + t * 1.330274))));
    return x > 0 ? 1 - p : p;
  }
  function bs(tipo, S, K, T, r, s) {
    if (T <= 0 || s <= 0) return Math.max(0, tipo === 'C' ? S - K : K - S);
    const d1 = (Math.log(S / K) + (r + s * s / 2) * T) / (s * Math.sqrt(T)), d2 = d1 - s * Math.sqrt(T);
    return tipo === 'C' ? S * N(d1) - K * Math.exp(-r * T) * N(d2) : K * Math.exp(-r * T) * N(-d2) - S * N(-d1);
  }
  function griegas(tipo, S, K, T, r, s) {
    if (!(T > 0 && s > 0)) return {};
    const d1 = (Math.log(S / K) + (r + s * s / 2) * T) / (s * Math.sqrt(T));
    const fi = Math.exp(-d1 * d1 / 2) / Math.sqrt(2 * Math.PI);
    return { delta: tipo === 'C' ? N(d1) : N(d1) - 1, gamma: fi / (S * s * Math.sqrt(T)), vega: S * fi * Math.sqrt(T) / 100 };
  }
  function volImplicita(tipo, precio, S, K, T, r) {
    if (!(precio > 0) || T <= 0) return null;
    const intr = Math.max(0, tipo === 'C' ? S - K * Math.exp(-r * T) : K * Math.exp(-r * T) - S);
    if (precio <= intr + 1e-9) return null;
    let lo = 0.01, hi = 5;
    if (bs(tipo, S, K, T, r, hi) < precio) return null;
    for (let i = 0; i < 80; i++) { const mid = (lo + hi) / 2; if (bs(tipo, S, K, T, r, mid) > precio) hi = mid; else lo = mid; }
    return (lo + hi) / 2;
  }
  const op = { base: 'GFG', venc: null, tna: null, lista: [], estrategia: 'bullcall', patas: null };
  const precioRef = (o) => (o.compra > 0 && o.venta > 0 ? (o.compra + o.venta) / 2 : o.ult);
  async function vistaOpciones() {
    cuerpo().innerHTML = '<p class="vacio">Leyendo la cadena de opciones…</p>';
    const [ops, tasa] = await Promise.allSettled([Datos.opciones(), op.tna == null ? Datos.tasaPesos() : Promise.resolve(null)]);
    if (actual !== 'opciones' || $('esp').hidden) return;
    if (op.tna == null) op.tna = tasa.status === 'fulfilled' && tasa.value ? tasa.value.valor : 0.25;
    op.lista = ops.status === 'fulfilled' ? ops.value.map(parsearOpcion).filter(Boolean) : [];
    pintarOpciones();
  }
  function pintarOpciones() {
    const bases = [...new Set(op.lista.map((o) => o.base))].sort((a, b) => op.lista.filter((o) => o.base === b).length - op.lista.filter((o) => o.base === a).length);
    if (!bases.includes(op.base)) op.base = bases[0];
    const deBase = op.lista.filter((o) => o.base === op.base);
    const vencs = [...new Set(deBase.map((o) => +o.venc))].sort((a, b) => a - b);
    if (!vencs.includes(op.venc)) op.venc = vencs[0];
    const cadena = deBase.filter((o) => +o.venc === op.venc);
    const subyacente = BASES[op.base];
    const S = (App.estado.paneles.stocks || []).find((f) => f.sym === subyacente)?.precio;
    const T = Math.max(0, (op.venc - Date.now()) / (365 * 86400000));
    const r = Math.log(1 + op.tna * 30 / 365) * 365 / 30; // TNA a 30 dias -> tasa continua
    const strikes = [...new Set(cadena.map((o) => o.K))].sort((a, b) => a - b);
    const atm = S ? strikes.reduce((m, k) => (Math.abs(k - S) < Math.abs(m - S) ? k : m), strikes[0]) : null;
    // itm: "en el dinero" (call con base abajo del precio, put con base arriba)
    const celda = (o, itm) => {
      const cls = itm ? ' class="itm"' : '';
      if (!o) return `<td${cls}></td><td${cls}></td><td${cls}></td><td${cls}></td><td${cls}></td>`;
      const vi = S ? volImplicita(o.tipo, precioRef(o), S, o.K, T, r) : null;
      const gr = vi ? griegas(o.tipo, S, o.K, T, r, vi) : {};
      return `<td${cls}>${o.ult > 0 ? num(o.ult, 2) : "—"}</td><td${cls}><span class="apag">${o.compra > 0 ? num(o.compra, 2) : '—'} / ${o.venta > 0 ? num(o.venta, 2) : '—'}</span></td><td${cls}>${o.vol ? compacto(o.vol) : '—'}</td><td${cls}>${vi ? fmt(vi * 100, 0) + '%' : '—'}</td><td${cls}>${gr.delta != null ? fmt(gr.delta, 2) : '—'}</td>`;
    };
    const dias = Math.max(0, Math.round(T * 365));
    cuerpo().innerHTML = `
      <div class="esp-barra">
        <label class="campo-linea">Subyacente <select id="op-base">${bases.map((b) => `<option value="${b}"${b === op.base ? ' selected' : ''}>${BASES[b]} (${op.lista.filter((o) => o.base === b).length})</option>`).join('')}</select></label>
        <label class="campo-linea">Vencimiento <select id="op-venc">${vencs.map((v) => `<option value="${v}"${v === op.venc ? ' selected' : ''}>${new Date(v).toLocaleDateString('es-AR', { day: '2-digit', month: 'short', year: 'numeric', timeZone: 'UTC' })}</option>`).join('')}</select></label>
        <label class="campo-linea">Tasa (TNA) <input id="op-tna" type="number" step="0.5" min="0" value="${fmt(op.tna * 100, 1).replace(',', '.')}" style="width:64px">%</label>
        <span class="esp-nota">${subyacente} $ ${S ? fmt(S, 2) : '—'} · faltan ${dias} días · tasa inicial: depósitos a 30 días (BCRA)</span>
      </div>
      <div class="dos-col opciones">
        <div class="tabla-caja"><table class="tabla cadena">
          <thead><tr><th colspan="5" class="cab-call">CALLS (compra)</th><th></th><th colspan="5" class="cab-put">PUTS (venta)</th></tr>
          <tr><th>Último</th><th>Compra / venta</th><th>Vol.</th><th>VI</th><th>Δ</th><th class="strike">Base</th><th>Último</th><th>Compra / venta</th><th>Vol.</th><th>VI</th><th>Δ</th></tr></thead>
          <tbody>${strikes.map((k) => {
            const c = cadena.find((o) => o.K === k && o.tipo === 'C'), p = cadena.find((o) => o.K === k && o.tipo === 'V');
            return `<tr class="${k === atm ? 'atm' : ''}">${celda(c, S && k < S)}<td class="strike">${fmt(k, k % 1 ? 1 : 0)}</td>${celda(p, S && k > S)}</tr>`;
          }).join('') || '<tr><td colspan="11" class="vacio">No hay opciones para este vencimiento.</td></tr>'}</tbody>
        </table></div>
        <div class="armador" id="armador"></div>
      </div>
      <p class="esp-nota">VI: volatilidad implícita (Black-Scholes sobre el precio medio entre compra y venta, o el último). Δ: delta. Las opciones de BYMA son americanas y el lote es de 100 acciones: los valores son aproximados. Datos de data912 con demora.</p>`;
    $('op-base').addEventListener('change', (e) => { op.base = e.target.value; op.patas = null; pintarOpciones(); });
    $('op-venc').addEventListener('change', (e) => { op.venc = +e.target.value; op.patas = null; pintarOpciones(); });
    $('op-tna').addEventListener('change', (e) => { op.tna = Math.max(0, +e.target.value / 100 || 0); pintarOpciones(); });
    pintarArmador({ cadena, strikes, S, T, r, atm });
  }
  const ESTRATEGIAS = {
    call: ['Compra de call', 'Gana si sube; perdés como mucho la prima.', [['C', 1, 0]]],
    put: ['Compra de put', 'Gana si baja; perdés como mucho la prima.', [['V', 1, 0]]],
    cubierto: ['Lanzamiento cubierto', 'Tenés las acciones y vendés un call: cobrás prima a cambio de limitar la suba.', [['S', 1], ['C', -1, 1]]],
    bullcall: ['Bull call spread', 'Comprás un call y vendés otro más alto: apuesta alcista barata, con techo.', [['C', 1, 0], ['C', -1, 2]]],
    bearput: ['Bear put spread', 'Comprás un put y vendés otro más bajo: apuesta bajista barata, con piso.', [['V', 1, 0], ['V', -1, -2]]],
    straddle: ['Cono comprado', 'Call y put de la misma base: gana si se mueve fuerte para cualquier lado.', [['C', 1, 0], ['V', 1, 0]]],
    strangle: ['Cuna comprada', 'Put abajo y call arriba: más barato que el cono, necesita un movimiento mayor.', [['V', 1, -1], ['C', 1, 1]]],
    mariposa: ['Mariposa', 'Gana si el precio termina cerca de la base del medio.', [['C', 1, -1], ['C', -2, 0], ['C', 1, 1]]],
  };
  function pintarArmador(ctx) {
    const { cadena, strikes, S, T, r, atm } = ctx;
    const caja = $('armador');
    if (!caja) return;
    if (!S || !strikes.length) { caja.innerHTML = '<p class="vacio">Falta el precio del subyacente o la cadena.</p>'; return; }
    const est = ESTRATEGIAS[op.estrategia];
    const iAtm = strikes.indexOf(atm);
    if (!op.patas || op.patas.length !== est[2].length) {
      op.patas = est[2].map(([tipo, cant, off]) => ({ tipo, cant, K: tipo === 'S' ? null : strikes[Math.max(0, Math.min(strikes.length - 1, iAtm + (off || 0)))] }));
    }
    const patas = op.patas.map((p) => {
      if (p.tipo === 'S') return { ...p, prima: S };
      const o = cadena.find((x) => x.tipo === p.tipo && x.K === p.K);
      // comprando pagas la punta vendedora; vendiendo cobras la compradora
      const prima = o ? (p.cant > 0 ? (o.venta > 0 ? o.venta : o.ult) : (o.compra > 0 ? o.compra : o.ult)) : null;
      const vi = o ? volImplicita(p.tipo, precioRef(o), S, p.K, T, r) || 0.5 : 0.5;
      return { ...p, prima, vi };
    });
    const falta = patas.some((p) => p.prima == null);
    const valorVto = (x) => patas.reduce((s, p) => s + p.cant * ((p.tipo === 'S' ? x : Math.max(0, p.tipo === 'C' ? x - p.K : p.K - x)) - p.prima), 0);
    const valorHoy = (x) => patas.reduce((s, p) => s + p.cant * ((p.tipo === 'S' ? x : bs(p.tipo, x, p.K, T, r, p.vi)) - p.prima), 0);
    const costo = patas.reduce((s, p) => s + p.cant * p.prima, 0);
    const xs = Array.from({ length: 241 }, (_, i) => S * (0.6 + 0.8 * i / 240));
    const vv = xs.map(valorVto);
    const pend = (a, b) => (vv[b] - vv[a]) / (xs[b] - xs[a]);
    const maxG = pend(239, 240) > 1e-9 ? null : Math.max(...vv), maxP = pend(0, 1) > 1e-9 || pend(239, 240) < -1e-9 ? null : Math.min(...vv);
    const equilibrio = [];
    for (let i = 1; i < xs.length; i++) if (Math.sign(vv[i]) !== Math.sign(vv[i - 1]) && vv[i] !== 0) equilibrio.push(xs[i - 1] + (xs[i] - xs[i - 1]) * (-vv[i - 1]) / (vv[i] - vv[i - 1]));
    const lote = 100;
    const opcStrike = (k) => strikes.map((s) => `<option value="${s}"${s === k ? ' selected' : ''}>${fmt(s, s % 1 ? 1 : 0)}</option>`).join('');
    caja.innerHTML = `
      <label class="campo-linea">Estrategia <select id="op-est">${Object.entries(ESTRATEGIAS).map(([id, e]) => `<option value="${id}"${id === op.estrategia ? ' selected' : ''}>${e[0]}</option>`).join('')}</select></label>
      <p class="esp-nota">${est[1]}</p>
      <div class="patas">${patas.map((p, i) => p.tipo === 'S'
        ? `<div class="pata"><span class="sube">Compra</span> 100 acciones a $ ${fmt(S, 2)}</div>`
        : `<div class="pata"><span class="${p.cant > 0 ? 'sube' : 'baja'}">${p.cant > 0 ? 'Compra' : 'Venta'}${Math.abs(p.cant) > 1 ? ' ×' + Math.abs(p.cant) : ''}</span> ${p.tipo === 'C' ? 'call' : 'put'} base <select data-pata="${i}">${opcStrike(p.K)}</select> a ${p.prima == null ? 'sin precio' : '$ ' + fmt(p.prima, 2)}</div>`).join('')}</div>
      ${falta ? '<p class="vacio">Alguna pata no tiene precio para esa base. Probá con otra.</p>' : `
      <div class="datos-fila chico">
        <div class="dato"><span>${costo >= 0 ? 'Costo' : 'Cobrás'}</span><b>$ ${fmt(Math.abs(costo) * lote, 0)}</b><small>por lote de 100</small></div>
        <div class="dato"><span>Ganancia máx.</span><b class="sube">${maxG == null ? 'ilimitada' : '$ ' + fmt(maxG * lote, 0)}</b></div>
        <div class="dato"><span>Pérdida máx.</span><b class="baja">${maxP == null ? 'ilimitada' : '$ ' + fmt(Math.abs(Math.min(0, maxP)) * lote, 0)}</b></div>
        <div class="dato"><span>Equilibrio</span><b>${equilibrio.length ? equilibrio.map((x) => '$ ' + fmt(x, 0)).join(' y ') : '—'}</b><small>${equilibrio.length ? equilibrio.map((x) => pct((x / S - 1) * 100)).join(' / ') : ''}</small></div>
      </div>
      <canvas id="payoff"></canvas>
      <p class="esp-nota"><i class="pt pt-ny"></i> resultado al vencimiento &nbsp; <i class="pt pt-hoy"></i> hoy, si el precio se moviera ya (Black-Scholes)</p>`}`;
    $('op-est').addEventListener('change', (e) => { op.estrategia = e.target.value; op.patas = null; pintarArmador(ctx); });
    caja.querySelectorAll('[data-pata]').forEach((s) => s.addEventListener('change', (e) => { op.patas[+e.target.dataset.pata].K = +e.target.value; pintarArmador(ctx); }));
    if (!falta) requestAnimationFrame(() => pintarPayoff(xs, vv, xs.map(valorHoy), S, equilibrio, lote));
  }
  function pintarPayoff(xs, vv, vh, S, eq, lote) {
    const cv = $('payoff');
    if (!cv) return;
    const dpr = window.devicePixelRatio || 1, W = cv.clientWidth, H = cv.clientHeight;
    cv.width = W * dpr; cv.height = H * dpr;
    const g = cv.getContext('2d'); g.setTransform(dpr, 0, 0, dpr, 0, 0);
    const m = { l: 58, r: 10, t: 10, b: 24 };
    const ys = [...vv, ...vh].map((y) => y * lote);
    let y0 = Math.min(...ys, 0), y1 = Math.max(...ys, 0);
    const pad = (y1 - y0) * 0.08 || 1; y0 -= pad; y1 += pad;
    const X = (x) => m.l + (x - xs[0]) / (xs[xs.length - 1] - xs[0]) * (W - m.l - m.r), Y = (y) => H - m.b - (y - y0) / (y1 - y0) * (H - m.t - m.b);
    g.font = '11px Nunito, sans-serif';
    g.fillStyle = 'rgba(43,196,138,.08)'; g.fillRect(m.l, m.t, W - m.l - m.r, Y(0) - m.t);
    g.fillStyle = 'rgba(240,86,108,.08)'; g.fillRect(m.l, Y(0), W - m.l - m.r, H - m.b - Y(0));
    g.strokeStyle = '#3a3f70'; g.beginPath(); g.moveTo(m.l, Y(0)); g.lineTo(W - m.r, Y(0)); g.stroke();
    g.setLineDash([3, 3]); g.beginPath(); g.moveTo(X(S), m.t); g.lineTo(X(S), H - m.b); g.stroke(); g.setLineDash([]);
    g.fillStyle = '#8f93bd'; g.fillText('hoy $ ' + fmt(S, 0), X(S) + 4, m.t + 10);
    for (const f of [0.7, 0.85, 1, 1.15, 1.3]) g.fillText('$ ' + fmt(S * f, 0), X(S * f) - 18, H - 6);
    for (const f of [y0, 0, y1]) g.fillText(fmt(f, 0), 4, Y(f) + 4);
    const linea = (arr, color, dash) => {
      g.strokeStyle = color; g.lineWidth = 2; g.setLineDash(dash); g.beginPath();
      arr.forEach((y, i) => (i ? g.lineTo(X(xs[i]), Y(y * lote)) : g.moveTo(X(xs[i]), Y(y * lote)))); g.stroke(); g.setLineDash([]);
    };
    linea(vh, '#8f93bd', [5, 4]);
    linea(vv, '#8b8ef8', []);
    g.fillStyle = '#f2b544';
    for (const x of eq) { g.beginPath(); g.arc(X(x), Y(0), 3.5, 0, Math.PI * 2); g.fill(); }
  }

  // ======================= MULTIGRAFICO =======================
  const multi = { celdas: null, charts: [] };
  function cerrarMulti() { multi.charts.forEach((c) => c.chart.remove()); multi.charts = []; }
  function semanal(v) {
    const out = [];
    for (const x of v) {
      const d = new Date(x.time * 1000), lunes = x.time - ((d.getUTCDay() + 6) % 7) * 86400, u = out[out.length - 1];
      if (u && u.time === lunes) { u.high = Math.max(u.high, x.high); u.low = Math.min(u.low, x.low); u.close = x.close; u.volume += x.volume; } else out.push({ ...x, time: lunes });
    }
    return out;
  }
  function vistaMulti() {
    const e = App.estado;
    if (!multi.celdas) {
      multi.celdas = e.tipo === 'cripto'
        ? ['15m', '1h', '4h', '1d'].map((i) => ({ tipo: 'cripto', sym: e.sym, intervalo: i }))
        : [{ tipo: e.tipo, sym: e.sym, intervalo: 'd' }, { tipo: e.tipo, sym: e.sym, intervalo: 'w' }, { tipo: 'indices', sym: 'M', intervalo: 'd' }, { tipo: 'ratio', sym: 'bonds:AL30/bonds:AL30D', intervalo: 'd' }];
    }
    cuerpo().innerHTML = `<div class="esp-barra"><span class="esp-nota">Cuatro gráficos a la vez. Cambiá el instrumento o el intervalo de cada uno; tocá el nombre para abrirlo grande.</span>
      <button class="enviar sec" id="multi-actual">Usar el instrumento actual en los 4</button></div>
      <div class="multi" id="multi">${multi.celdas.map((c, i) => `
        <div class="multi-celda" data-i="${i}">
          <div class="multi-cab"><input class="multi-sym" data-i="${i}" value="${esc(c.tipo === 'ratio' ? nombreSym(c.tipo, c.sym) : c.sym)}" aria-label="Instrumento del gráfico ${i + 1}" ${c.tipo === 'ratio' ? 'readonly' : ''}>
            <select class="multi-int" data-i="${i}" aria-label="Intervalo del gráfico ${i + 1}">${(c.tipo === 'cripto' ? [['15m', '15m'], ['1h', '1h'], ['4h', '4h'], ['1d', '1D'], ['1w', '1S']] : [['d', '1D'], ['w', '1S']]).map(([v, n]) => `<option value="${v}"${v === c.intervalo ? ' selected' : ''}>${n}</option>`).join('')}</select>
            <button class="link multi-ir" data-ir="${c.tipo}:${esc(c.sym)}">abrir</button><span class="multi-var" id="multi-var-${i}"></span></div>
          <div class="multi-graf" id="multi-graf-${i}"></div>
        </div>`).join('')}</div>`;
    $('multi-actual').addEventListener('click', () => { multi.celdas = null; vistaMulti(); });
    cuerpo().querySelectorAll('.multi-sym').forEach((inp) => inp.addEventListener('change', (ev) => {
      const i = +ev.target.dataset.i, enc = App.buscarSimbolo(ev.target.value.trim());
      if (!enc) { ev.target.classList.add('error'); return; }
      multi.celdas[i] = { ...enc, intervalo: enc.tipo === 'cripto' ? '1d' : 'd' };
      vistaMulti();
    }));
    cuerpo().querySelectorAll('.multi-int').forEach((s) => s.addEventListener('change', (ev) => {
      multi.celdas[+ev.target.dataset.i].intervalo = ev.target.value; vistaMulti();
    }));
    cerrarMulti();
    multi.celdas.forEach((c, i) => cargarMulti(c, i));
  }
  async function cargarMulti(c, i) {
    const el = $('multi-graf-' + i);
    const chart = LC.createChart(el, {
      autoSize: true, layout: { background: { type: 'solid', color: App.COLORES.fondo }, textColor: App.COLORES.texto, fontFamily: 'Nunito, sans-serif' },
      grid: { vertLines: { color: App.COLORES.grilla }, horzLines: { color: App.COLORES.grilla } },
      rightPriceScale: { borderColor: App.COLORES.linea }, timeScale: { borderColor: App.COLORES.linea, timeVisible: c.tipo === 'cripto' && !['1d', '1w'].includes(c.intervalo) },
      localization: { locale: 'es-AR' },
    });
    multi.charts.push({ chart, i });
    try {
      let v = c.tipo === 'ratio' ? await App.historicoRatio(c.sym)
        : await Datos.historico(c.tipo, c.sym, c.tipo === 'cripto' ? c.intervalo : null);
      if (c.tipo !== 'cripto' && c.intervalo === 'w') v = semanal(v);
      if (!$('multi-graf-' + i)) return;
      const velas = chart.addCandlestickSeries({ upColor: App.COLORES.sube, downColor: App.COLORES.baja, borderVisible: false, wickUpColor: App.COLORES.sube, wickDownColor: App.COLORES.baja });
      const prec = decimales(v[v.length - 1].close);
      velas.applyOptions({ priceFormat: { type: 'price', precision: prec, minMove: 1 / 10 ** prec } });
      velas.setData(v);
      const c20 = C.sma(v.map((x) => x.close), 20);
      chart.addLineSeries({ color: App.COLORES.aviso, lineWidth: 1, priceLineVisible: false, lastValueVisible: false, crosshairMarkerVisible: false })
        .setData(v.map((x, k) => (c20[k] == null ? { time: x.time } : { time: x.time, value: c20[k] })));
      const n = Math.min(v.length, c.intervalo === 'w' || c.intervalo === '1w' ? 104 : 160);
      chart.timeScale().setVisibleLogicalRange({ from: v.length - n, to: v.length + 3 });
      const u = v[v.length - 1], a = v[v.length - 2];
      const vr = $('multi-var-' + i);
      if (vr && a) { vr.textContent = pct((u.close / a.close - 1) * 100); vr.className = 'multi-var ' + claseVar(u.close - a.close); }
    } catch (_) {
      if (el) el.insertAdjacentHTML('beforeend', '<p class="vacio multi-error">No hay datos para este instrumento.</p>');
    }
  }

  // ======================= CORRELACION =======================
  const cor = {
    lista: [{ tipo: 'indices', sym: 'M' }, { tipo: 'stocks', sym: 'GGAL' }, { tipo: 'stocks', sym: 'YPFD' }, { tipo: 'stocks', sym: 'PAMP' },
      { tipo: 'stocks', sym: 'TXAR' }, { tipo: 'bonds', sym: 'AL30D' }, { tipo: 'cedears', sym: 'SPY' }, { tipo: 'cripto', sym: 'BTCUSDT' }, { tipo: 'dolar', sym: 'CCL' }],
    dias: 365, usd: false,
  };
  const nombreCor = (x) => (x.tipo === 'dolar' ? 'Dólar CCL' : nombreSym(x.tipo, x.sym));
  async function serieCor(x) {
    if (x.tipo === 'dolar') return (await Datos.cclHistorico()).map((c) => ({ time: c.time, close: c.valor }));
    let v = x.tipo === 'ratio' ? await App.historicoRatio(x.sym) : await Datos.historico(x.tipo, x.sym, x.tipo === 'cripto' ? '1d' : null);
    if (cor.usd && !['cripto', 'eeuu', 'ratio'].includes(x.tipo) && !App.enDolares(x.tipo, x.sym)) v = await App.aDolares(v);
    return v;
  }
  function vistaCorrelacion() {
    cuerpo().innerHTML = `
      <div class="esp-barra">
        <div class="grupo" id="cor-dias">${[[90, '3M'], [180, '6M'], [365, '1A'], [730, '2A']].map(([d, n]) => `<button data-dias="${d}" class="${cor.dias === d ? 'activo' : ''}">${n}</button>`).join('')}</div>
        <label class="campo-linea"><input type="checkbox" id="cor-usd" ${cor.usd ? 'checked' : ''}> Activos en pesos pasados a dólares CCL</label>
        <form id="cor-form" class="campo-linea"><input id="cor-nuevo" placeholder="Agregar (ej. BMA, AAPL, ETH)" aria-label="Agregar instrumento"><button class="enviar sec">Agregar</button></form>
      </div>
      <div class="activos-chips" id="cor-chips">${cor.lista.map((x, i) => `<button class="chip-ind" data-quitar-cor="${i}">${esc(nombreCor(x))}<span aria-label="Quitar">×</span></button>`).join('')}</div>
      <div class="tabla-caja" id="cor-tabla"><p class="vacio">Calculando…</p></div>
      <p class="esp-nota">Correlación de los rendimientos diarios en las fechas que cotizan todos. 1: se mueven igual; 0: no tienen relación; −1: se mueven al revés. En pesos, casi todo sale correlacionado por la devaluación: probá pasarlo a dólares.</p>`;
    $('cor-dias').addEventListener('click', (e) => { const b = e.target.closest('[data-dias]'); if (b) { cor.dias = +b.dataset.dias; vistaCorrelacion(); } });
    $('cor-usd').addEventListener('change', (e) => { cor.usd = e.target.checked; vistaCorrelacion(); });
    $('cor-chips').addEventListener('click', (e) => { const b = e.target.closest('[data-quitar-cor]'); if (b) { cor.lista.splice(+b.dataset.quitarCor, 1); vistaCorrelacion(); } });
    $('cor-form').addEventListener('submit', (e) => {
      e.preventDefault();
      const q = $('cor-nuevo').value.trim();
      const enc = /^(ccl|dolar|dólar)$/i.test(q) ? { tipo: 'dolar', sym: 'CCL' } : App.buscarSimbolo(q);
      if (!enc) { $('cor-nuevo').classList.add('error'); return; }
      if (!cor.lista.some((x) => x.tipo === enc.tipo && x.sym === enc.sym)) cor.lista.push(enc);
      vistaCorrelacion();
    });
    calcularCorrelacion();
  }
  async function calcularCorrelacion() {
    const series = await Promise.all(cor.lista.map((x) => serieCor(x).catch(() => [])));
    if (actual !== 'correlacion' || !$('cor-tabla')) return;
    const desde = Date.now() / 1000 - cor.dias * 86400;
    const mapas = series.map((v) => new Map(v.filter((x) => x.time >= desde - 10 * 86400).map((x) => [Math.floor(x.time / 86400), x.close])));
    // fechas en las que cotizan todos (las cripto cotizan todos los dias; el resto no)
    const comunes = [...mapas[0]?.keys() || []].filter((t) => mapas.every((m) => m.has(t))).sort((a, b) => a - b);
    const rend = mapas.map((m) => comunes.slice(1).map((t, i) => Math.log(m.get(t) / m.get(comunes[i]))));
    const corr = (a, b) => {
      const n = a.length; if (n < 10) return null;
      const ma = a.reduce((s, x) => s + x, 0) / n, mb = b.reduce((s, x) => s + x, 0) / n;
      let sab = 0, saa = 0, sbb = 0;
      for (let i = 0; i < n; i++) { sab += (a[i] - ma) * (b[i] - mb); saa += (a[i] - ma) ** 2; sbb += (b[i] - mb) ** 2; }
      return saa && sbb ? sab / Math.sqrt(saa * sbb) : null;
    };
    const color = (c) => c == null ? 'transparent' : c >= 0 ? `rgba(139,142,248,${(0.12 + 0.6 * c).toFixed(2)})` : `rgba(240,86,108,${(0.12 + 0.6 * -c).toFixed(2)})`;
    const nombres = cor.lista.map(nombreCor);
    $('cor-tabla').innerHTML = comunes.length < 12
      ? '<p class="vacio">Hay muy pocas fechas en común. Sacá algún instrumento con poca historia o alargá el período.</p>'
      : `<table class="tabla matriz"><thead><tr><th></th>${nombres.map((n) => `<th>${esc(n)}</th>`).join('')}</tr></thead><tbody>
        ${rend.map((a, i) => `<tr><th>${esc(nombres[i])}</th>${rend.map((b, j) => { const c = i === j ? 1 : corr(a, b); return `<td style="background:${color(c)}">${c == null ? '—' : fmt(c, 2)}</td>`; }).join('')}</tr>`).join('')}
        </tbody></table><p class="esp-nota">${comunes.length - 1} rendimientos diarios en común.</p>`;
  }

  // ======================= ESTACIONALIDAD =======================
  async function vistaEstacionalidad() {
    const e = App.estado;
    const nombre = nombreSym(e.tipo, e.sym);
    cuerpo().innerHTML = `<p class="vacio">Calculando la estacionalidad de ${esc(nombre)}…</p>`;
    let v;
    try {
      v = e.tipo === 'ratio' ? await App.historicoRatio(e.sym) : await Datos.historico(e.tipo, e.sym, e.tipo === 'cripto' ? '1d' : null);
      if (e.moneda === 'USD' && !['cripto', 'eeuu', 'ratio'].includes(e.tipo) && !App.enDolares(e.tipo, e.sym)) v = await App.aDolares(v);
    } catch (_) { v = []; }
    if (actual !== 'estacionalidad' || $('esp').hidden) return;
    // ultimo cierre de cada mes
    const cierres = new Map();
    for (const x of v) { const d = new Date(x.time * 1000); cierres.set(d.getUTCFullYear() * 12 + d.getUTCMonth(), x.close); }
    const claves = [...cierres.keys()].sort((a, b) => a - b);
    const ret = new Map();
    for (let i = 1; i < claves.length; i++) if (claves[i] - claves[i - 1] === 1) ret.set(claves[i], (cierres.get(claves[i]) / cierres.get(claves[i - 1]) - 1) * 100);
    const anios = [...new Set(claves.map((k) => Math.floor(k / 12)))].sort((a, b) => b - a);
    const MES = ['Ene', 'Feb', 'Mar', 'Abr', 'May', 'Jun', 'Jul', 'Ago', 'Sep', 'Oct', 'Nov', 'Dic'];
    const col = (x) => x == null ? 'transparent' : x >= 0 ? `rgba(43,196,138,${Math.min(0.75, 0.1 + x / 25).toFixed(2)})` : `rgba(240,86,108,${Math.min(0.75, 0.1 - x / 25).toFixed(2)})`;
    const porMes = MES.map((_, m) => anios.map((a) => ret.get(a * 12 + m)).filter((x) => x != null));
    const prom = porMes.map((a) => (a.length ? a.reduce((s, x) => s + x, 0) / a.length : null));
    const med = porMes.map((a) => { const s = [...a].sort((x, y) => x - y); return s.length ? (s.length % 2 ? s[(s.length - 1) / 2] : (s[s.length / 2 - 1] + s[s.length / 2]) / 2) : null; });
    const pos = porMes.map((a) => (a.length ? a.filter((x) => x > 0).length / a.length * 100 : null));
    const anual = (a) => { const r = MES.map((_, m) => ret.get(a * 12 + m)).filter((x) => x != null); return r.length ? (r.reduce((p, x) => p * (1 + x / 100), 1) - 1) * 100 : null; };
    const fila = (n, vals, f = (x) => pct(x), colorear = true) => `<tr><th>${n}</th>${vals.map((x) => `<td style="background:${colorear ? col(x) : 'transparent'}">${x == null ? '' : f(x)}</td>`).join('')}</tr>`;
    cuerpo().innerHTML = !ret.size ? `<p class="vacio">No hay historia suficiente de ${esc(nombre)}.</p>` : `
      <div class="esp-barra"><span class="esp-nota"><b>${esc(nombre)}</b>${e.moneda === 'USD' ? ' en dólares CCL' : ''} · rendimiento de cada mes, de cierre a cierre. Para ver otro instrumento, abrilo en el gráfico y volvé.</span></div>
      <div class="tabla-caja"><table class="tabla estac">
        <thead><tr><th></th>${MES.map((m) => `<th>${m}</th>`).join('')}<th>Año</th></tr></thead>
        <tbody>${anios.map((a) => fila(a, [...MES.map((_, m) => ret.get(a * 12 + m)), anual(a)])).join('')}</tbody>
        <tfoot>${fila('Promedio', [...prom, null])}${fila('Mediana', [...med, null])}${fila('Meses positivos', [...pos, null], (x) => fmt(x, 0) + '%', false)}</tfoot>
      </table></div>
      <p class="esp-nota">Que un mes haya sido bueno en el pasado no asegura que lo vuelva a ser.</p>`;
  }

  // ======================= ALERTAS =======================
  const CONDICIONES = { mayor: 'precio sube a', menor: 'precio baja a', subeDia: 'sube en el día más de', bajaDia: 'baja en el día más de' };
  let alertas = App.leer('obol-alertas', []);
  const guardarAlertas = () => App.escribir('obol-alertas', alertas);
  function vistaAlertas() {
    const e = App.estado;
    cuerpo().innerHTML = `
      <form class="alerta-form" id="al-form">
        <label class="campo"><span>Instrumento</span><input id="al-sym" value="${esc(e.tipo === 'ratio' ? '' : e.sym)}" placeholder="GGAL, AL30D, BTC…" required></label>
        <label class="campo"><span>Condición</span><select id="al-cond">${Object.entries(CONDICIONES).map(([k, n]) => `<option value="${k}">${n}</option>`).join('')}</select></label>
        <label class="campo"><span id="al-unidad">Valor</span><input id="al-valor" type="number" step="any" required></label>
        <button class="enviar">Crear alerta</button>
      </form>
      <p class="esp-nota" id="al-ayuda">Te avisa con un cartel, un sonido y una notificación del navegador. <b>Funciona mientras la terminal esté abierta</b>; para recibirlas con la compu apagada (mail o Telegram) hace falta el servidor en la nube.</p>
      <div class="tabla-caja"><table class="tabla"><thead><tr><th>Instrumento</th><th>Condición</th><th>Ahora</th><th>Estado</th><th></th></tr></thead><tbody id="al-lista"></tbody></table></div>`;
    const sugerir = () => {
      const enc = App.buscarSimbolo($('al-sym').value.trim());
      const c = enc && App.cotizacion(enc.tipo, enc.sym);
      const dia = /Dia$/.test($('al-cond').value);
      $('al-unidad').textContent = dia ? 'Porcentaje' : 'Precio';
      if (c && !$('al-valor').dataset.tocado) $('al-valor').value = dia ? 3 : +(c.precio * ($('al-cond').value === 'menor' ? 0.95 : 1.05)).toPrecision(5);
    };
    $('al-sym').addEventListener('input', sugerir); $('al-cond').addEventListener('change', sugerir);
    $('al-valor').addEventListener('input', () => { $('al-valor').dataset.tocado = '1'; });
    sugerir();
    $('al-form').addEventListener('submit', (ev) => {
      ev.preventDefault();
      const enc = App.buscarSimbolo($('al-sym').value.trim());
      if (!enc) { $('al-sym').setCustomValidity('No encuentro ese instrumento'); $('al-sym').reportValidity(); $('al-sym').setCustomValidity(''); return; }
      alertas.push({ id: Date.now(), tipo: enc.tipo, sym: enc.sym, cond: $('al-cond').value, valor: +$('al-valor').value, activa: true, creada: Date.now() });
      guardarAlertas(); pintarAlertas();
      if ('Notification' in window && Notification.permission === 'default') Notification.requestPermission();
      revisarAlertas();
    });
    $('al-lista').addEventListener('click', (ev) => {
      const b = ev.target.closest('[data-borrar-al]');
      if (b) { alertas = alertas.filter((a) => a.id !== +b.dataset.borrarAl); guardarAlertas(); pintarAlertas(); }
      const r = ev.target.closest('[data-rearmar-al]');
      if (r) { const a = alertas.find((x) => x.id === +r.dataset.rearmarAl); if (a) { a.activa = true; a.disparada = null; guardarAlertas(); pintarAlertas(); } }
    });
    pintarAlertas();
  }
  function crearAlerta(tipo, sym, cond, valor) {
    if (!CONDICIONES[cond] || !(valor > 0)) return null;
    const a = { id: Date.now() + alertas.length, tipo, sym, cond, valor, activa: true, creada: Date.now() };
    alertas.push(a); guardarAlertas(); pintarAlertas();
    if ('Notification' in window && Notification.permission === 'default') Notification.requestPermission();
    return textoAlerta(a);
  }
  const textoAlerta = (a) => `${CONDICIONES[a.cond]} ${/Dia$/.test(a.cond) ? fmt(a.valor, 2) + '%' : fmt(a.valor, decimales(a.valor))}`;
  function pintarAlertas() {
    const t = $('al-lista');
    if (!t) return;
    t.innerHTML = alertas.map((a) => {
      const c = App.cotizacion(a.tipo, a.sym);
      return `<tr><td><b>${esc(nombreSym(a.tipo, a.sym))}</b></td><td>${textoAlerta(a)}</td>
        <td>${c ? `${fmt(c.precio, decimales(c.precio))} <small class="${claseVar(c.var)}">${pct(c.var)}</small>` : '—'}</td>
        <td>${a.activa ? '<span class="senal s-maximo">vigilando</span>' : `<span class="senal s-muerte">se cumplió ${new Date(a.disparada).toLocaleString('es-AR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })}</span> <button class="link" data-rearmar-al="${a.id}">rearmar</button>`}</td>
        <td><button class="link" data-borrar-al="${a.id}" aria-label="Borrar alerta">borrar</button></td></tr>`;
    }).join('') || '<tr><td colspan="5" class="vacio">No hay alertas.</td></tr>';
  }
  function revisarAlertas(cambio) {
    let hubo = false;
    for (const a of alertas) {
      if (!a.activa) continue;
      if (cambio && (cambio.tipo !== a.tipo || cambio.sym !== a.sym)) continue;
      const c = cambio || App.cotizacion(a.tipo, a.sym);
      if (!c || c.precio == null) continue;
      const ok = a.cond === 'mayor' ? c.precio >= a.valor : a.cond === 'menor' ? c.precio <= a.valor
        : a.cond === 'subeDia' ? c.var >= a.valor : c.var <= -Math.abs(a.valor);
      if (!ok) continue;
      a.activa = false; a.disparada = Date.now(); hubo = true;
      avisar(`${nombreSym(a.tipo, a.sym)} ${textoAlerta(a)}`, `Ahora: ${fmt(c.precio, decimales(c.precio))} (${pct(c.var)} en el día)`, a);
    }
    if (hubo) { guardarAlertas(); pintarAlertas(); }
  }
  function avisar(titulo, texto, a) {
    let caja = $('avisos');
    if (!caja) { caja = document.createElement('div'); caja.id = 'avisos'; caja.className = 'avisos'; caja.setAttribute('aria-live', 'assertive'); document.body.appendChild(caja); }
    const el = document.createElement('div');
    el.className = 'aviso-alerta';
    el.innerHTML = `<b>🔔 ${esc(titulo)}</b><span>${esc(texto)}</span><div><button class="link" data-ver>Ver gráfico</button><button class="link" data-cerrar-aviso>Cerrar</button></div>`;
    el.addEventListener('click', (ev) => {
      if (ev.target.closest('[data-ver]')) { App.cargar(a.tipo, a.sym); el.remove(); }
      if (ev.target.closest('[data-cerrar-aviso]')) el.remove();
    });
    caja.appendChild(el);
    setTimeout(() => el.remove(), 60000);
    try {
      const ctx = new (window.AudioContext || window.webkitAudioContext)();
      const o = ctx.createOscillator(), g = ctx.createGain();
      o.frequency.value = 880; g.gain.setValueAtTime(0.08, ctx.currentTime); g.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + 0.5);
      o.connect(g); g.connect(ctx.destination); o.start(); o.stop(ctx.currentTime + 0.5);
    } catch (_) { /* sin audio */ }
    if ('Notification' in window && Notification.permission === 'granted') {
      try { new Notification(titulo, { body: texto, icon: '../assets/icon.png' }); } catch (_) { /* sin notificaciones */ }
    }
  }
  document.addEventListener('paneles', () => { revisarAlertas(); if (actual === 'alertas' && !$('esp').hidden) pintarAlertas(); if (actual === 'mapa' && !$('esp').hidden) pintarMapa(); });
  document.addEventListener('precio', (e) => revisarAlertas(e.detail));

  // ======================= LIQUIDEZ =======================
  const liq = { vista: 'mundo', activo: 'BTC', ar: 'real', cacheMundo: null, cachePesos: null };
  const ACTIVOS_LIQ = { BTC: ['Bitcoin', () => Datos.historico('cripto', 'BTCUSDT', '1w')], SP500: ['S&P 500', () => Datos.historicoMundo('SP500')], GOLD: ['Oro', () => Datos.historicoMundo('GOLD')] };
  const bill = (x, d = 2) => (x == null ? '—' : fmt(x, d) + ' bill.');
  const pctV = (x) => (x == null ? '—' : pct(x * 100));
  function graficoLiq(el, { izquierda = false, log = false } = {}) {
    const chart = LC.createChart(el, {
      autoSize: true, layout: { background: { type: 'solid', color: App.COLORES.fondo }, textColor: App.COLORES.texto, fontFamily: 'Nunito, sans-serif' },
      grid: { vertLines: { color: App.COLORES.grilla }, horzLines: { color: App.COLORES.grilla } },
      rightPriceScale: { borderColor: App.COLORES.linea, mode: log ? LC.PriceScaleMode.Logarithmic : LC.PriceScaleMode.Normal },
      leftPriceScale: { visible: izquierda, borderColor: App.COLORES.linea },
      timeScale: { borderColor: App.COLORES.linea }, localization: { locale: 'es-AR' },
    });
    multi.charts.push({ chart });
    return chart;
  }
  const lineaLiq = (chart, datos, color, titulo, extra = {}) => {
    const s = chart.addLineSeries({ color, lineWidth: 2, priceLineVisible: false, title: titulo, ...extra });
    s.setData(datos);
    return s;
  };
  const leyendaLiq = (items) => `<div class="liq-ley">${items.map(([c, t]) => `<span><i style="background:${c}"></i>${t}</span>`).join('')}</div>`;

  async function vistaLiquidez() {
    const barra = `<div class="esp-barra"><div class="grupo" id="liq-vista">
        <button data-v="mundo" class="${liq.vista === 'mundo' ? 'activo' : ''}">Mundo (dólares)</button>
        <button data-v="ar" class="${liq.vista === 'ar' ? 'activo' : ''}">Argentina (pesos)</button></div>
        <span class="esp-nota">${liq.vista === 'mundo' ? 'Fuentes: Reserva Federal (vía FRED) y Banco Central Europeo. Datos semanales y mensuales.' : 'Fuente: BCRA. Datos diarios; "pesos de hoy" ajusta por CER.'}</span></div>`;
    cuerpo().innerHTML = barra + '<p class="vacio">Leyendo series de los bancos centrales…</p>';
    $('liq-vista').addEventListener('click', (e) => { const b = e.target.closest('[data-v]'); if (b) { liq.vista = b.dataset.v; cerrarMulti(); vistaLiquidez(); } });
    try {
      if (liq.vista === 'mundo') await pintarLiqMundo(barra);
      else await pintarLiqPesos(barra);
    } catch (err) {
      if (actual !== 'liquidez') return;
      cuerpo().innerHTML = barra + '<p class="vacio">No pude traer los datos de liquidez' + (liq.vista === 'mundo' ? ' de la Reserva Federal y el Banco Central Europeo' : ' del BCRA') + '. Probá de nuevo en un rato o mirá la otra vista.</p>';
      $('liq-vista').addEventListener('click', (e) => { const b = e.target.closest('[data-v]'); if (b) { liq.vista = b.dataset.v; vistaLiquidez(); } });
    }
  }

  async function pintarLiqMundo(barra) {
    const m = liq.cacheMundo ||= await Liquidez.mundo();
    if (actual !== 'liquidez' || liq.vista !== 'mundo' || $('esp').hidden) return;
    const u = (s) => s[s.length - 1];
    const fechaDe = (t) => App.fechaCorta(t);
    const dato = (n, v, sub) => `<div class="dato"><span>${n}</span><b>${v}</b><small>${sub}</small></div>`;
    const varSpan = (x) => `<span class="${claseVar(x)}">${pctV(x)}</span>`;
    const C2 = { neta: App.COLORES.aviso, usa: '#4fc3f7', euro: '#e879f9', suma: '#2bc48a' };
    cuerpo().innerHTML = barra + `
      <div class="datos-fila">
        ${dato('Liquidez neta de la Fed', 'US$ ' + bill(u(m.neta).value), `${varSpan(m.var.neta3m)} en 3 meses · ${varSpan(m.var.neta12m)} en 12 · al ${fechaDe(u(m.neta).time)}`)}
        ${dato('Balance de la Fed', 'US$ ' + bill(u(m.balance).value), `menos Tesoro (US$ ${bill(m.tga?.value)}) y pases (US$ ${bill(m.rrp?.value, 3)})`)}
        ${dato('M2 de EE.UU.', 'US$ ' + bill(u(m.usa).value, 1), `${varSpan(m.var.usa12m)} en 12 meses · ${fechaDe(u(m.usa).time).slice(3)}`)}
        ${dato('M2 EE.UU. + zona euro', 'US$ ' + bill(u(m.suma).value, 1), `${varSpan(m.var.suma12m)} en 12 meses, en dólares`)}
      </div>
      <p class="esp-texto">La <b>liquidez neta</b> es lo que la Fed tiene en su balance menos la plata que queda inmovilizada en la cuenta del Tesoro y en los pases pasivos: una aproximación de cuántos dólares del banco central circulan por los mercados. Cuando sube, suele haber viento a favor para los activos de riesgo; cuando baja, en contra. <b>No es una regla</b>: hay tramos largos en que se despegan.</p>
      <div class="liq-graf-cab"><h3 class="esp-h3">Liquidez neta de la Fed contra <small>(escala izquierda, billones de US$)</small></h3>
        <div class="grupo" id="liq-activo">${Object.entries(ACTIVOS_LIQ).map(([k, [n]]) => `<button data-a="${k}" class="${k === liq.activo ? 'activo' : ''}">${n}</button>`).join('')}</div></div>
      <div class="liq-graf" id="liq-g1"></div>
      ${leyendaLiq([[C2.neta, 'Liquidez neta (izq.)'], [App.COLORES.texto, ACTIVOS_LIQ[liq.activo][0] + ' (der., escala log.)']])}
      <h3 class="esp-h3">Crecimiento anual del M2 <small>(% contra el mismo mes del año anterior; zona euro en euros)</small></h3>
      <div class="liq-graf chico" id="liq-g2"></div>
      ${leyendaLiq([[C2.usa, 'EE.UU.'], [C2.euro, 'Zona euro'], [C2.suma, 'Los dos juntos, en dólares']])}
      <p class="esp-nota">El M2 es el dinero en efectivo más los depósitos que se pueden usar rápido. Esta suma no incluye China, Japón ni el Reino Unido: sus bancos centrales no publican series abiertas que la terminal pueda leer sola, así que no es un "M2 global" completo. Billón = un millón de millones.</p>`;
    $('liq-activo').addEventListener('click', (e) => { const b = e.target.closest('[data-a]'); if (b) { liq.activo = b.dataset.a; cerrarMulti(); pintarLiqMundo(barra); } });
    $('liq-vista').addEventListener('click', (e) => { const b = e.target.closest('[data-v]'); if (b) { liq.vista = b.dataset.v; cerrarMulti(); vistaLiquidez(); } });
    const g1 = graficoLiq($('liq-g1'), { izquierda: true, log: true });
    lineaLiq(g1, m.neta, C2.neta, '', { priceScaleId: 'left', priceFormat: { type: 'price', precision: 2, minMove: 0.01 } });
    const desde = m.neta[0].time;
    try {
      let v = await ACTIVOS_LIQ[liq.activo][1]();
      if (!$('liq-g1')) return;
      v = v.filter((x) => x.time >= desde);
      lineaLiq(g1, v.map((x) => ({ time: x.time, value: x.close })), App.COLORES.texto, '', { lineWidth: 1.5, priceFormat: { type: 'price', precision: 0, minMove: 1 } });
    } catch (_) { /* sin el activo, queda la liquidez sola */ }
    g1.timeScale().fitContent();
    const g2 = graficoLiq($('liq-g2'));
    lineaLiq(g2, m.anualUsa, C2.usa, '').createPriceLine({ price: 0, color: App.COLORES.linea, lineWidth: 1, lineStyle: LC.LineStyle.Dashed, axisLabelVisible: false });
    lineaLiq(g2, m.anualEuro, C2.euro, '');
    lineaLiq(g2, m.anualSuma, C2.suma, '', { lineWidth: 2.5 });
    g2.timeScale().fitContent();
  }

  async function pintarLiqPesos(barra) {
    const p = liq.cachePesos ||= await Liquidez.pesos();
    if (actual !== 'liquidez' || liq.vista !== 'ar' || $('esp').hidden) return;
    const billAR = (x) => (x == null ? '—' : '$ ' + fmt(x / 1e6, 1) + ' bill.');
    const usdM = (x) => (x == null ? '—' : 'US$ ' + fmt(x / 1000, 1) + ' mil M');
    const tarjeta = (n, a, que) => `<div class="dato"><span>${n}</span><b>${billAR(a.ultimo.value)}</b>
      <small><span class="${claseVar(a.real30)}">${pctV(a.real30)}</span> real en 30 días · <span class="${claseVar(a.real12m)}">${pctV(a.real12m)}</span> en 12 meses</small>
      <small>${usdM(a.usdHoy?.value)} · ${que}</small></div>`;
    const res = p.reservas[p.reservas.length - 1];
    const COL = { base: App.COLORES.aviso, m2: '#4fc3f7', depositos: '#e879f9', prestamos: '#2bc48a' };
    const NOMBRES = { base: 'Base monetaria', m2: 'M2 privado', depositos: 'Depósitos totales', prestamos: 'Préstamos al sector privado' };
    cuerpo().innerHTML = barra + `
      <div class="datos-fila">
        ${tarjeta('Base monetaria', p.base, 'billetes + encajes')}
        ${tarjeta('M2 privado', p.m2, 'efectivo + cuentas a la vista')}
        ${tarjeta('Depósitos totales', p.depositos, 'en pesos y en dólares (pasados a pesos)')}
        ${tarjeta('Préstamos privados', p.prestamos, 'crédito a familias y empresas')}
      </div>
      <div class="datos-fila">
        <div class="dato"><span>Reservas del BCRA</span><b>US$ ${fmt(res.value, 0)} M</b><small><span class="${claseVar(p.reservas12m)}">${pctV(p.reservas12m)}</span> en 12 meses · al ${App.fechaCorta(res.time)}</small></div>
        <div class="dato"><span>Reservas / M2 privado</span><b>${p.cobertura == null ? '—' : fmt(p.cobertura * 100, 0) + '%'}</b><small>cuántos de los pesos "líquidos" se podrían cambiar por las reservas brutas al oficial</small></div>
      </div>
      <p class="esp-texto">Cuando la plata en pesos <b>crece más que la inflación</b> (variación real positiva) hay más poder de compra dando vueltas: suele acompañar a la actividad, al crédito y también a la demanda de dólares y de activos. Si se achica en términos reales, el mercado en pesos se seca. Los <b>préstamos</b> muestran si los bancos están prestando lo que captan.</p>
      <div class="liq-graf-cab"><h3 class="esp-h3">Evolución <small>(billones${liq.ar === 'usd' ? ' de dólares: miles de millones de US$' : liq.ar === 'real' ? ' de pesos de hoy' : ' de pesos corrientes'})</small></h3>
        <div class="grupo" id="liq-ar">${[['real', 'Pesos de hoy'], ['usd', 'En dólares'], ['nominal', 'Pesos corrientes']].map(([k, n]) => `<button data-k="${k}" class="${k === liq.ar ? 'activo' : ''}">${n}</button>`).join('')}</div></div>
      <div class="liq-graf" id="liq-g3"></div>
      ${leyendaLiq(Object.keys(COL).map((k) => [COL[k], NOMBRES[k]]))}
      <h3 class="esp-h3">Reservas brutas como % del M2 privado en dólares</h3>
      <div class="liq-graf chico" id="liq-g4"></div>
      <p class="esp-nota">Valores en pesos de hoy: cada dato se multiplica por el CER de hoy y se divide por el de su fecha (CER vigente ${fmt(p.cerHoy, 2)}). En dólares: al tipo de cambio mayorista A3500 de cada día. Billón = un millón de millones.</p>`;
    $('liq-vista').addEventListener('click', (e) => { const b = e.target.closest('[data-v]'); if (b) { liq.vista = b.dataset.v; cerrarMulti(); vistaLiquidez(); } });
    $('liq-ar').addEventListener('click', (e) => { const b = e.target.closest('[data-k]'); if (b) { liq.ar = b.dataset.k; cerrarMulti(); pintarLiqPesos(barra); } });
    const g3 = graficoLiq($('liq-g3'));
    const escala = liq.ar === 'usd' ? 1e3 : 1e6;
    for (const k of Object.keys(COL)) lineaLiq(g3, p[k][liq.ar].map((x) => ({ time: x.time, value: x.value / escala })), COL[k], '', { priceFormat: { type: 'price', precision: 1, minMove: 0.1 } });
    g3.timeScale().fitContent();
    const g4 = graficoLiq($('liq-g4'));
    lineaLiq(g4, p.coberturaSerie, App.COLORES.aviso, '', { priceFormat: { type: 'price', precision: 0, minMove: 1 } })
      .createPriceLine({ price: 100, color: App.COLORES.linea, lineWidth: 1, lineStyle: LC.LineStyle.Dashed, axisLabelVisible: true, title: '100%' });
    g4.timeScale().fitContent();
  }

  const VISTAS = {
    liquidez: vistaLiquidez,
    mapa: vistaMapa, screener: vistaScreener, dolar: vistaDolar, bonos: vistaBonos, pesos: vistaPesos, ahorro: vistaAhorro, agenda: vistaAgenda, opciones: vistaOpciones,
    multi: vistaMulti, correlacion: vistaCorrelacion, estacionalidad: vistaEstacionalidad, alertas: vistaAlertas,
  };
  return { abrir, cerrar, PESTANAS, alertas: () => alertas, crearAlerta, treemap, colorVar };
})();
