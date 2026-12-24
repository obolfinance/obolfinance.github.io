// IA de Obol. El texto del usuario va a Claude (endpoint de Modal, a traves
// de servidor.py, que agrega el token). Claude pide herramientas; aca se
// ejecutan sobre la terminal (los mismos motores que usa el asistente basico)
// y se le devuelven los resultados hasta que responde. Si la IA no esta
// disponible, contesta el interprete por palabras clave de asistente.js.
'use strict';

const ObolIA = (() => {
  const $ = (id) => document.getElementById(id);
  const A = window.Asistente;
  const H = A.H;
  const I = Indicadores.calc;
  // En la web (docs/terminal/) se habla directo con Modal con la sesión de la
  // cuenta de Obol; en el prototipo local, con el proxy de servidor.py.
  const WEB = window.OBOL_WEB || null;
  const RUTA = WEB ? WEB.ia + '/chat' : '/api/obol/chat';
  let quedan = null;
  const CLAVE_NIVEL = 'obol-ia-nivel';
  const MAX_VUELTAS = 10;
  const MAX_RESULTADO = 15000; // caracteres por resultado de herramienta

  let nivel = (() => { try { return localStorage.getItem(CLAVE_NIVEL) === 'profesional' ? 'profesional' : 'principiante'; } catch (_) { return 'principiante'; } })();
  let hist = [];            // conversacion en el formato de la API
  let ocupado = false;
  const scriptsCharla = new Map(); // titulo -> id del script que escribio la IA en esta charla
  let acciones = [];        // botones para abrir vistas al final de la respuesta

  // ---------------- utilidades ----------------
  const red = (x, d = 2) => (x == null || !isFinite(x) ? null : Math.round(x * 10 ** d) / 10 ** d);
  const sig = (x) => (x == null || !isFinite(x) ? null : Math.abs(x) >= 1000 ? Math.round(x) : Math.abs(x) >= 1 ? red(x, 2) : Number(x.toPrecision(4)));
  const pc = (x, d = 2) => (x == null || !isFinite(x) ? null : red(x * 100, d));
  const iso = (t) => new Date(t * 1000).toISOString().slice(0, 10);
  const hoyISO = () => new Date().toLocaleDateString('sv-SE');
  const ultimoValor = (a) => { for (let i = a.length - 1; i >= 0; i--) if (a[i] != null) return a[i]; return null; };
  const dosCuadros = () => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
  const cerrarMercado = () => { if (!$('esp').hidden) Mercado.cerrar(); };
  const sinVelas = () => ({ error: 'No hay un instrumento con histórico cargado. Cargá uno con cargar_instrumento.' });
  const normal = (s) => String(s).toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim();
  const nombreMoneda = () => {
    const e = App.estado;
    if (e.tipo === 'cripto') return 'USDT';
    if (e.tipo === 'ratio') return 'ratio entre dos precios (sin moneda)';
    if (e.tipo === 'indices') return 'puntos del índice (en pesos)';
    const m = App.moneda().trim();
    if (m === 'US$') return e.moneda === 'USD' && !['eeuu', 'mundo'].includes(e.tipo) ? 'dólares CCL (pesos ÷ CCL de cada día)' : 'dólares';
    return 'pesos';
  };
  function precioDe(tipo, sym) {
    for (const t of tipo ? [tipo] : ['letras', 'bonds']) {
      const f = (App.estado.paneles[t] || []).find((x) => x.sym === sym);
      if (f) return { ...f, tipo: t };
    }
    return null;
  }

  // HTML de los motores -> texto para el modelo (sin ejecutar nada: DOMParser
  // arma un documento inerte)
  function aTexto(html) {
    const d = new DOMParser().parseFromString(html, 'text/html').body;
    d.querySelectorAll('.medidor').forEach((x) => x.remove());
    d.querySelectorAll('.datos').forEach((x) => {
      const cols = x.classList.contains('tres') ? 3 : 2;
      const sp = [...x.children].map((s) => s.textContent.trim());
      const filas = [];
      for (let i = 0; i < sp.length; i += cols) filas.push(sp.slice(i, i + cols).join(' | '));
      x.textContent = '\n' + filas.join('\n') + '\n';
    });
    d.querySelectorAll('p').forEach((p) => p.append('\n'));
    return d.textContent.replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
  }

  // ---------------- herramientas ----------------
  // Lo que hay que saber de ESTE grafico antes de leerlo. Va calculado para que
  // no dependa de que el modelo se acuerde.
  const sinVolumen = () => !App.visibles().some((x) => x.volume > 0);
  function saltosRaros(v, desde = 0) {
    const out = [];
    for (let i = 1; i < v.length; i++) if (v[i].time >= desde) { const r = v[i].close / v[i - 1].close - 1; if (r < -0.35 || r > 0.55) out.push(`${iso(v[i].time)} (${red(r * 100, 0)}%)`); }
    return out;
  }
  function avisosDelGrafico() {
    const e = App.estado, v = e.velas, l = [];
    if (e.soloCierre) l.push('Sólo hay precios de cierre: no sirven velas japonesas, gaps, estocástico ni volumen, y el ATR mide sólo cambios entre cierres.');
    else if (e.tipo !== 'ratio' && sinVolumen()) l.push('No hay datos de volumen: no uses indicadores ni condiciones de volumen.');
    if (App.esSoberano(e.tipo, e.sym)) l.push(App.conAjuste() ? 'Serie CON PAGOS: los precios viejos están corregidos por los cupones y amortizaciones cobrados, la variación es rendimiento total. El último precio es el de mercado.'
      : 'Precio SIN corregir por pagos: cada 9/1 y 9/7 el precio cae por lo que pagó el bono y no es una pérdida. Para tendencia, medias, niveles y rendimientos conviene pasar a con pagos (configurar_grafico con_pagos).');
    else if (['bonds', 'ons'].includes(e.tipo)) l.push('Si este papel pagó cupones o amortizó, el precio bajó por eso: la serie no está corregida y el rendimiento real puede ser mayor.');
    if (e.tipo === 'letras') l.push('Es una letra: el precio sube casi solo hasta el vencimiento porque acumula interés. La tendencia no es una señal; lo que importa es la tasa (curva_pesos).');
    if (e.tipo === 'ratio') l.push('Es un cociente entre dos precios: sin volumen, máximos y mínimos aproximados. No se compra directo: subir significa que el primero le gana al segundo.');
    if (e.tipo === 'mundo') l.push('Es un contrato perpetuo que sigue al activo (Hyperliquid), con historia corta y precio parecido pero no igual al oficial.');
    if (App.esIntradiario()) l.push('Velas intradiarias: los niveles valen para horas o días, no para meses. Para la tendencia de fondo hay que mirar el diario.');
    if (v.length < 220) l.push(`Hay sólo ${v.length} velas de historia: la media de 200 y los backtests largos no se pueden calcular bien.`);
    if (e.moneda === 'ARS' && ['stocks', 'cedears', 'indices'].includes(e.tipo) && !App.enDolares(e.tipo, e.sym) && v.length && v[v.length - 1].time - App.visibles()[0].time > 300 * 86400) l.push('Más de 10 meses en pesos: la inflación infla la suba. Para saber si ganó de verdad hay que verlo en dólares CCL.');
    const s = e.tipo === 'cripto' ? [] : saltosRaros(v, v.length ? App.visibles()[0].time : 0);
    if (s.length) l.push(`Saltos muy grandes en un día: ${s.slice(0, 4).join(', ')}. Puede ser un error del dato o un split sin corregir: revisar antes de confiar en un backtest.`);
    return l;
  }

  async function verGrafico({ velas = 0 } = {}) {
    const e = App.estado, v = e.velas;
    if (!v.length) return sinVelas();
    const n = v.length - 1, u = v[n], c = I.cierres(v), vis = App.visibles();
    const retDias = (dias) => {
      const t = u.time - dias * 86400;
      let i = n;
      while (i > 0 && v[i].time > t) i--;
      return v[i].time <= t ? pc(u.close / v[i].close - 1) : null;
    };
    const anio = v.filter((x) => x.time >= u.time - 365 * 86400);
    const rets = [];
    for (let i = Math.max(1, n - 60); i <= n; i++) if (v[i - 1].close > 0) rets.push(Math.log(v[i].close / v[i - 1].close));
    const prom = rets.reduce((s, r) => s + r, 0) / (rets.length || 1);
    const vol = Math.sqrt(rets.reduce((s, r) => s + (r - prom) ** 2, 0) / Math.max(1, rets.length - 1)) * Math.sqrt(App.porAnio());
    const m = I.macd(v), ax = I.adx(v), bb = I.bollinger(v);
    const media = (p) => { const x = ultimoValor(I.sma(c, p)); return x == null ? null : { valor: sig(x), precio_vs_media_pct: pc(u.close / x - 1) }; };
    let sr = null;
    try {
      const r = Analisis.soportesResistencias(vis);
      const fNivel = (x) => ({ precio: sig(x.precio), distancia_pct: pc(x.precio / r.ultimo - 1), toques: x.extremo ? null : x.toques, extremo_del_tramo: !!x.extremo });
      sr = { resistencias: r.resistencias.slice(0, 3).map(fNivel), soportes: r.soportes.slice(0, 3).map(fNivel) };
    } catch (_) { /* tramo corto */ }
    const cot = e.tipo !== 'ratio' ? App.cotizacion(e.tipo, e.sym) : null;
    const out = {
      instrumento: App.nombreSym(e.tipo, e.sym), empresa: empresaDe(e.tipo, e.sym), ticker: e.sym, tipo: App.NOMBRE_TIPO[e.tipo],
      intervalo: e.intervalo, moneda: nombreMoneda(), escala_log: !!e.log, tipo_grafico: e.tipoGrafico,
      velas_totales: v.length, velas_visibles: vis.length, visible_desde: iso(vis[0].time), ultima_vela: iso(u.time),
      ultimo: { apertura: sig(u.open), maximo: sig(u.high), minimo: sig(u.low), cierre: sig(u.close), volumen: Math.round(u.volume || 0) },
      variacion_ultima_vela_pct: n > 0 ? pc(u.close / v[n - 1].close - 1) : null,
      hoy: cot && cot.precio > 0 ? { precio: sig(cot.precio), variacion_dia_pct: red(cot.var), nota: 'última cotización del panel, en la moneda en que opera el papel; la última vela del gráfico puede ser del día hábil anterior' } : null,
      rendimiento_pct: { '1_mes': retDias(30), '3_meses': retDias(91), '1_anio': retDias(365), tramo_visible: pc(u.close / vis[0].close - 1) },
      maximo_12m: sig(Math.max(...anio.map((x) => x.high))), minimo_12m: sig(Math.min(...anio.map((x) => x.low))),
      volatilidad_anualizada_pct: pc(vol, 1),
      medias: { sma20: media(20), sma50: media(50), sma200: media(200) },
      rsi14: red(ultimoValor(I.rsi(v)), 1),
      macd: { linea: sig(ultimoValor(m.linea)), senal: sig(ultimoValor(m.senal)) },
      adx14: { adx: red(ultimoValor(ax.adx), 1), di_mas: red(ultimoValor(ax.pdi), 1), di_menos: red(ultimoValor(ax.mdi), 1) },
      atr14: sig(ultimoValor(I.atr(v, 14))),
      bollinger: { techo: sig(ultimoValor(bb.arriba)), medio: sig(ultimoValor(bb.medio)), piso: sig(ultimoValor(bb.abajo)) },
      niveles: sr,
      indicadores_activos: e.ind.map((i) => ({ id: i.id, nombre: Indicadores.porId[i.id]?.nombre || i.id, parametros: i.p })),
      comparando_con: e.comparar.map((x) => x.sym),
    };
    if (App.esSoberano(e.tipo, e.sym) && !App.conAjuste()) {
      const w = await App.velasDe(e.tipo, e.sym, { usd: e.moneda === 'USD' }).catch(() => []), z = w[w.length - 1];
      const r = (dias) => { let i = w.length - 1; while (i > 0 && w[i].time > z.time - dias * 86400) i--; return w[i].time <= z.time - dias * 86400 ? pc(z.close / w[i].close - 1) : null; };
      if (z) out.rendimiento_con_pagos_pct = { '1_mes': r(30), '3_meses': r(91), '1_anio': r(365) };
    }
    const mios = App.dibujo.objetos.filter((o) => o.mio).slice(-10);
    if (mios.length) out.dibujos_del_usuario = mios.map((o) => ({ tipo: { nivel: 'horizontal', linea: 'línea', rect: 'rectángulo' }[o.tipo] || o.tipo, ...(o.precio ? { precio: sig(o.precio) } : {}), ...(o.titulo ? { nombre: o.titulo } : {}), ...(o.texto ? { texto: o.texto } : {}), ...(o.puntos ? { puntos: o.puntos.map((q) => ({ fecha: iso(q.time), precio: sig(q.value) })) } : {}) }));
    if (App.dibujo.leyenda.length) out.dibujado_ahora = App.dibujo.leyenda.map((x) => x.texto).slice(0, 12);
    const avisos = avisosDelGrafico();
    if (avisos.length) out.avisos = avisos;
    const k = Math.max(0, Math.min(120, velas | 0));
    if (k) out.velas = v.slice(-k).map((x) => ({ f: iso(x.time), o: sig(x.open), h: sig(x.high), l: sig(x.low), c: sig(x.close), v: Math.round(x.volume || 0) }));
    return out;
  }

  // Nombres que son del panel Mundo: el ticker solo no alcanza, porque CL
  // tambien es el CEDEAR de Colgate-Palmolive.
  const ALIAS_MUNDO = {
    oro: 'GOLD', plata: 'SILVER', platino: 'PLATINUM', paladio: 'PALLADIUM', cobre: 'COPPER', petroleo: 'CL', crudo: 'CL', wti: 'CL', 'petroleo wti': 'CL',
    brent: 'BRENTOIL', 'petroleo brent': 'BRENTOIL', 'gas natural': 'NATGAS', gas: 'NATGAS', gasoil: 'HO', sp500: 'SP500', 's&p 500': 'SP500', 's&p500': 'SP500', 's&p': 'SP500',
    nasdaq: 'XYZ100', 'nasdaq 100': 'XYZ100', nikkei: 'JP225', kospi: 'KR200', nifty: 'NIFTY', euro: 'EUR', libra: 'GBP', yen: 'JPY',
  };
  const ALIAS = {
    'mercado libre': 'MELI', mercadolibre: 'MELI', 'banco macro': 'BMA', macro: 'BMA', 'banco frances': 'BBAR', bbva: 'BBAR',
    'grupo galicia': 'GGAL', 'pampa energia': 'PAMP', 'transportadora gas del sur': 'TGSU2', tgs: 'TGSU2', 'central puerto': 'CEPU',
    telecom: 'TECO2', 'loma negra': 'LOMA', 'cablevision': 'CVH', 'edenor': 'EDN', vista: 'VIST', 'ethereum': 'ETH', 'bitcoin': 'BTC',
    'coca cola': 'KO', coca: 'KO', disney: 'DISN', soja: 'SOYB', maiz: 'CORN', trigo: 'WEAT', santander: 'SAN', microstrategy: 'MSTR', strategy: 'MSTR', google: 'GOOGL', alphabet: 'GOOGL', facebook: 'META', jpmorgan: 'JPM', 'jp morgan': 'JPM',
    'berkshire hathaway': 'BRKB', berkshire: 'BRKB', mcdonalds: 'MCD', "mcdonald's": 'MCD', exxon: 'XOM', walmart: 'WMT', galicia: 'GGAL',
  };
  // CEDEARs y ETFs que no estan en clasificacion.js ni en el S&P 500. Los que no
  // estan aca aparecen sin nombre: mejor eso que uno inventado.
  const NOMBRES_CEDEAR = {
    AAL: 'American Airlines', AAP: 'Advance Auto Parts', ABEV: 'Ambev', ACWI: 'ETF acciones de todo el mundo (iShares MSCI ACWI)', AEM: 'Agnico Eagle Mines', ALAB: 'Astera Labs',
    AMX: 'América Móvil', ANF: 'Abercrombie & Fitch', ARKK: 'ETF ARK Innovation', ARM: 'Arm Holdings', ASTS: 'AST SpaceMobile', B: 'Barrick Mining', BAK: 'Braskem', BAYN: 'Bayer',
    BB: 'BlackBerry', BBV: 'BBVA (España)', BCS: 'Barclays', BHP: 'BHP Group', BIOX: 'Bioceres', BP: 'BP', CAAP: 'Corporación América Airports', CAR: 'Avis Budget', CCJ: 'Cameco',
    CDE: 'Coeur Mining', CIBR: 'ETF ciberseguridad (First Trust)', CLS: 'Celestica', COPX: 'ETF mineras de cobre (Global X)', CORN: 'ETF maíz (Teucrium Corn)', CRWV: 'CoreWeave',
    CX: 'Cemex', DEO: 'Diageo', DIA: 'ETF Dow Jones (SPDR)', DISN: 'Walt Disney', DOCU: 'DocuSign', E: 'Eni', EEM: 'ETF mercados emergentes (iShares)',
    EFA: 'ETF países desarrollados sin EE.UU. (iShares)', EQNR: 'Equinor', ERIC: 'Ericsson', ETHA: 'ETF Ethereum (iShares)', ETSY: 'Etsy', EWJ: 'ETF Japón (iShares)',
    EWY: 'ETF Corea del Sur (iShares)', EWZ: 'ETF Brasil (iShares)', FMX: 'FEMSA', FXI: 'ETF China grandes empresas (iShares)', GDX: 'ETF mineras de oro (VanEck)', GFI: 'Gold Fields',
    GLD: 'ETF oro (SPDR)', GPRK: 'GeoPark', GSK: 'GSK', GT: 'Goodyear', HDB: 'HDFC Bank', HIMS: 'Hims & Hers', HL: 'Hecla Mining', HMC: 'Honda', HMY: 'Harmony Gold', HOG: 'Harley-Davidson',
    HSBC: 'HSBC', HUT: 'Hut 8', IBB: 'ETF biotecnología (iShares)', IBIT: 'ETF Bitcoin (iShares)', IBN: 'ICICI Bank', ICLN: 'ETF energía limpia (iShares)',
    IEMG: 'ETF emergentes amplio (iShares)', IEUR: 'ETF Europa (iShares)', IJH: 'ETF empresas medianas de EE.UU. (iShares)', ILF: 'ETF Latinoamérica 40 (iShares)',
    INDA: 'ETF India (iShares)', INFY: 'Infosys', ING: 'ING Groep', IREN: 'IREN', ITA: 'ETF defensa y aeroespacial (iShares)', IVE: 'ETF S&P 500 Value (iShares)',
    IVV: 'ETF S&P 500 (iShares)', IVW: 'ETF S&P 500 Growth (iShares)', IWM: 'ETF Russell 2000 (iShares)', JMIA: 'Jumia', JOYY: 'JOYY', KB: 'KB Financial', KEP: 'Korea Electric Power',
    KGC: 'Kinross Gold', KOFM: 'Coca-Cola FEMSA', LAC: 'Lithium Americas', LAR: 'Lithium Argentina', LND: 'BrasilAgro', LYG: 'Lloyds', MFG: 'Mizuho', MP: 'MP Materials',
    MSTR: 'Strategy (ex MicroStrategy)', MUFG: 'Mitsubishi UFJ', MUX: 'McEwen', NBIS: 'Nebius', NG: 'NovaGold', NGG: 'National Grid', NIO: 'NIO', NMR: 'Nomura', NOKA: 'Nokia',
    NTES: 'NetEase', NVS: 'Novartis', NXE: 'NexGen Energy', OKLO: 'Oklo', ONDS: 'Ondas', PAAS: 'Pan American Silver', PAC: 'Grupo Aeroportuario del Pacífico', PAGS: 'PagSeguro',
    PATH: 'UiPath', PBI: 'Pitney Bowes', PETR3: 'Petrobras ordinaria (Brasil)', PHG: 'Philips', PINS: 'Pinterest', PKS: 'POSCO', PSQ: 'ETF inverso del Nasdaq 100 (ProShares)',
    QLD: 'ETF Nasdaq 100 x2 (ProShares)', QQQ: 'ETF Nasdaq 100 (Invesco)', RACE: 'Ferrari', RBLX: 'Roblox', REMX: 'ETF tierras raras (VanEck)', RGTI: 'Rigetti Computing', RIO: 'Rio Tinto',
    RIOT: 'Riot Platforms', RKLB: 'Rocket Lab', RSP: 'ETF S&P 500 ponderado igual (Invesco)', SAN: 'Banco Santander', SATL: 'Satellogic', SBS: 'Sabesp', SCCO: 'Southern Copper',
    SH: 'ETF inverso del S&P 500 (ProShares)', SHEL: 'Shell', SID: 'Siderúrgica Nacional (Brasil)', SLV: 'ETF plata (iShares)', SMH: 'ETF semiconductores (VanEck)', SNAP: 'Snap',
    SNOW: 'Snowflake', SONY: 'Sony', SOYB: 'ETF soja (Teucrium Soybean)', SPCE: 'Virgin Galactic', SPXL: 'ETF S&P 500 x3 (Direxion)', SPY: 'ETF S&P 500 (SPDR)',
    SSO: 'ETF S&P 500 x2 (ProShares)', STLA: 'Stellantis', STNE: 'StoneCo', SUZ: 'Suzano', TCOM: 'Trip.com', TEAM: 'Atlassian', TEM: 'Tempus AI', TEN: 'Tenaris', TIMB: 'TIM Brasil',
    TLN: 'Talen Energy', TM: 'Toyota', TQQQ: 'ETF Nasdaq 100 x3 (ProShares)', TRIP: 'TripAdvisor', TTE: 'TotalEnergies', TV: 'Grupo Televisa', TXR: 'Ternium', UGP: 'Ultrapar',
    UL: 'Unilever', UPST: 'Upstart', URA: 'ETF uranio (Global X)', USO: 'ETF petróleo (United States Oil Fund)', VALE3: 'Vale (Brasil)',
    VEA: 'ETF países desarrollados sin EE.UU. (Vanguard)', VIG: 'ETF dividendos crecientes (Vanguard)', VIV: 'Telefônica Brasil', VOD: 'Vodafone', WEAT: 'ETF trigo (Teucrium Wheat)',
    XLB: 'ETF materiales (SPDR)', XLC: 'ETF comunicaciones (SPDR)', XLE: 'ETF energía (SPDR)', XLF: 'ETF financieras (SPDR)', XLI: 'ETF industriales (SPDR)', XLK: 'ETF tecnología (SPDR)',
    XLP: 'ETF consumo básico (SPDR)', XLRE: 'ETF inmobiliario (SPDR)', XLU: 'ETF servicios públicos (SPDR)', XLV: 'ETF salud (SPDR)', XLY: 'ETF consumo discrecional (SPDR)',
    XME: 'ETF metales y minería (SPDR)', XP: 'XP Inc.', XPEV: 'XPeng', YELP: 'Yelp', ZM: 'Zoom',
  };
  // ---- nombre de la empresa y busqueda por nombre ----
  const nombresUS = new Map((typeof SP500 !== 'undefined' ? SP500.empresas : []).map((x) => [x[0], x[1]]));
  function empresaDe(tipo, sym) {
    if (tipo === 'stocks') { const k = CLASIF_AR[sym] || CLASIF_AR[sym.replace(/[DC]$/, '')]; return k ? k[2] : null; }
    if (tipo === 'cedears' || tipo === 'eeuu') {
      for (const s of tipo === 'cedears' ? [sym, sym.replace(/[DC]$/, '')] : [sym]) {
        if (nombresUS.has(s)) return nombresUS.get(s);
        if (typeof CLASIF_CEDEAR !== 'undefined' && CLASIF_CEDEAR[s]) return CLASIF_CEDEAR[s][2];
        if (NOMBRES_CEDEAR[s]) return NOMBRES_CEDEAR[s];
      }
    }
    return null;
  }
  const hay = (tipo, sym) => (App.estado.paneles[tipo] || []).some((f) => f.sym === sym);
  function porNombre(nq) {
    if (nq.length < 4) return null;
    const empieza = (n) => { const x = normal(n).replace(/[.,'()-]/g, ' ').replace(/\s+/g, ' ').trim(); return x === nq || x.startsWith(nq + ' '); };
    const q2 = nq.replace(/[.,'()-]/g, ' ').replace(/\s+/g, ' ').trim();
    nq = q2;
    for (const [s, k] of Object.entries(CLASIF_AR)) if (empieza(k[2]) && hay('stocks', s)) return { tipo: 'stocks', sym: s };
    if (typeof CLASIF_CEDEAR !== 'undefined') for (const [s, k] of Object.entries(CLASIF_CEDEAR)) if (empieza(k[2]) && hay('cedears', s)) return { tipo: 'cedears', sym: s };
    for (const [s, n] of Object.entries(NOMBRES_CEDEAR)) if (empieza(n) && hay('cedears', s)) return { tipo: 'cedears', sym: s };
    for (const [s, n] of nombresUS) if (empieza(n)) for (const t of ['cedears', 'eeuu']) if (hay(t, s)) return { tipo: t, sym: s };
    return null;
  }
  // Un solo camino para cargar y cotizar: nombre conocido, ticker exacto y, si
  // no, nombre de empresa. No prueba palabra por palabra: "inexistente XYZ"
  // no tiene que abrir XYZ.
  function resolver(texto) {
    const q = String(texto || '').trim().slice(0, 40), nq = normal(q);
    if (!nq) return null;
    if (ALIAS_MUNDO[nq] && hay('mundo', ALIAS_MUNDO[nq])) return { tipo: 'mundo', sym: ALIAS_MUNDO[nq] };
    for (const c of [ALIAS[nq], q, q.replace(/\s+/g, '')]) { const e = c && App.buscarSimbolo(c, { amplia: true }); if (e) return e; }
    return porNombre(nq);
  }
  function noEncontrado(q) {
    if (/dolar|mep|ccl|blue/.test(normal(q))) return `"${q}" no es un instrumento con gráfico. La cotización del dólar sale de mercado_argentino (dolares) y su historia está en la vista Dólar implícito.`;
    const faltan = ['stocks', 'cedears', 'bonds', 'mundo'].filter((t) => !(App.estado.paneles[t] || []).length);
    if (faltan.length) return `No puedo confirmar si "${q}" está: no llegaron los precios de ${faltan.map((t) => ({ stocks: 'acciones', cedears: 'CEDEARs', bonds: 'bonos', mundo: 'mercados del mundo' }[t])).join(', ')}. Puede ser la conexión; hay que probar de nuevo en un rato.`;
    const n = normal(q);
    const parecidos = n.length < 3 ? [] : [...Object.entries(CLASIF_AR).map(([s, k]) => [s, k[2]]), ...Object.entries(NOMBRES_CEDEAR), ...nombresUS]
      .filter(([, nom]) => normal(nom).includes(n.split(' ')[0])).slice(0, 5).map(([s, nom]) => `${s} (${nom})`);
    return `No encontré "${q}" en los paneles de la terminal.${parecidos.length ? ` ¿Será alguno de estos? ${parecidos.join(', ')}.` : ''} Hace falta el ticker exacto (GGAL, AL30D, AAPL, BTC...).`;
  }
  async function cargarInstrumento({ busqueda, intervalo }) {
    const q = String(busqueda || '').trim().slice(0, 40);
    if (!q) return { error: 'Falta qué instrumento cargar.' };
    const enc = resolver(q);
    if (!enc) return { error: noEncontrado(q) };
    const iv = enc.tipo === 'cripto'
      ? ({ d: '1d', w: '1w', '1d': '1d', '1w': '1w', '15m': '15m', '1h': '1h', '4h': '4h' }[intervalo] || '1d')
      : ({ w: 'w', '1w': 'w' }[intervalo] || 'd');
    cerrarMercado();
    await App.cargar(enc.tipo, enc.sym, iv);
    await dosCuadros();
    const v = App.estado.velas, cot = App.cotizacion(enc.tipo, enc.sym);
    if (!v.length) return { error: `${enc.sym} está en los paneles pero no me llegó su histórico para el gráfico.`, cotizacion_de_hoy: cot ? sig(cot.precio) : null };
    return {
      ok: true, instrumento: App.nombreSym(enc.tipo, enc.sym), empresa: empresaDe(enc.tipo, enc.sym), ticker: enc.sym, tipo: App.NOMBRE_TIPO[enc.tipo], intervalo: iv,
      moneda: nombreMoneda(), velas: v.length, ultima_vela: { fecha: iso(v[v.length - 1].time), cierre: sig(v[v.length - 1].close) },
      hoy: cot && cot.precio > 0 ? { precio: sig(cot.precio), variacion_dia_pct: red(cot.var) } : null,
      ...(intervalo && !['d', '1d'].includes(intervalo) && iv !== intervalo ? { nota: `El intervalo ${intervalo} no está disponible para este instrumento; quedó ${iv}.` } : {}),
    };
  }

  async function configurarGrafico({ moneda, escala_log, tipo, rango_dias, intervalo, con_pagos }) {
    const hecho = [], e = App.estado;
    if (con_pagos != null) precioCrudo = con_pagos ? null : e.sym;
    if (con_pagos != null) hecho.push(await App.setAjuste(con_pagos) === false ? 'la serie con pagos es sólo para los bonos soberanos en dólares (AL, AE y GD)' : con_pagos ? 'serie con los pagos incluidos' : 'precio de mercado sin corregir');
    if (intervalo) {
      const cri = e.tipo === 'cripto', iv = cri ? ({ d: '1d', w: '1w' }[intervalo] || intervalo) : ({ '1d': 'd', '1w': 'w' }[intervalo] || intervalo);
      if (!cri && !['d', 'w'].includes(iv)) hecho.push('este instrumento sólo tiene velas diarias y semanales');
      else { await App.cargar(e.tipo, e.sym, iv); hecho.push(`velas ${{ d: 'diarias', '1d': 'diarias', w: 'semanales', '1w': 'semanales' }[iv] || 'de ' + iv}`); }
    }
    if (moneda) {
      const ok = await App.setMoneda(moneda);
      hecho.push(ok === false ? 'este instrumento ya cotiza en dólares, no se puede pasar a CCL' : `moneda: ${moneda === 'USD' ? 'dólares CCL' : 'pesos'}`);
    }
    if (escala_log != null) { App.setLog(!!escala_log); hecho.push(`escala ${escala_log ? 'logarítmica' : 'normal'}`); }
    if (tipo) { App.setTipoGrafico(tipo); hecho.push(`gráfico de ${tipo}`); }
    if (rango_dias) { App.setRango(Math.round(rango_dias)); await dosCuadros(); hecho.push(`rango de ${Math.round(rango_dias)} días`); }
    if (!hecho.length) return { error: 'No pediste ningún cambio.' };
    const vis = App.visibles();
    return { ok: true, hecho, velas_visibles: vis.length, visible_desde: vis.length ? iso(vis[0].time) : null };
  }

  // Activos de un indicador, con sus parametros: el modelo tiene que saber cual es cual.
  const activosDe = (id) => App.estado.ind.filter((i) => !id || i.id === id).map((i) => ({ id: i.id, parametros: i.p }));
  function indicador({ accion, id, parametros }) {
    const def = Indicadores.porId[id];
    if (!def) return { error: `No existe el indicador "${id}". Ids válidos: ${Indicadores.CAT.map((d) => d.id).join(', ')}` };
    const p = {}, ignorados = [];
    for (const [k, val] of Object.entries(parametros || {})) {
      const x = (def.params || []).find((z) => z.k === k);
      if (!x) { ignorados.push(k); continue; }
      if (x.opciones) { if (!x.opciones.includes(val)) return { error: `${k} tiene que ser una de: ${x.opciones.join(', ')}` }; p[k] = val; continue; }
      const num = Number(val);
      if (!(num > 0) || num > 1000) return { error: `${k} tiene que ser un número entre 0 y 1000.` };
      p[k] = Number.isInteger(x.def) && k !== 'mult' && k !== 'pct' ? Math.max(1, Math.round(num)) : num;
    }
    const posibles = (def.params || []).map((x) => ({ k: x.k, nombre: x.nombre, por_defecto: x.def, ...(x.opciones ? { opciones: x.opciones } : {}) }));
    if (ignorados.length) return { error: `${def.nombre} no tiene el parámetro ${ignorados.join(', ')}.`, parametros_posibles: posibles };
    const coincide = (i, q) => i.id === id && Object.keys(q).every((k) => i.p[k] === q[k]);
    if (accion === 'quitar') {
      const l = App.estado.ind.filter((i) => coincide(i, p));
      if (!l.length) return { ok: true, nota: `No había ningún ${def.nombre}${Object.keys(p).length ? ' con esos parámetros' : ''} activo.`, activos: activosDe() };
      // varias medias y no dijo cual: adivinar borraria una que puso el usuario
      if (l.length > 1 && !Object.keys(p).length) return { error: `Hay ${l.length} ${def.nombre} activos: decí cuál con parametros.`, activos: activosDe(id) };
      l.forEach((i) => App.quitarIndicador(i.uid));
      return { ok: true, quitado: def.nombre, activos: activosDe() };
    }
    const todos = { ...Indicadores.paramsPorDefecto(id), ...p };
    if (App.estado.ind.some((i) => coincide(i, todos))) return { ok: true, nota: `${def.nombre} ya estaba activo con esos parámetros.`, activos: activosDe() };
    if (def.cat === 'Volumen' && sinVolumen()) return { error: `Este gráfico no tiene datos de volumen: ${def.nombre} no serviría.` };
    App.agregarIndicador(id, p);
    return { ok: true, agregado: def.nombre, donde: def.lugar === 'panel' ? 'panel abajo del gráfico' : 'sobre el gráfico', parametros: todos, parametros_posibles: posibles, activos: activosDe() };
  }

  const ANALISIS = {
    resumen: () => H.resumen(), soportes: () => H.soportes(), tendencia: () => H.tendencia(), fibonacci: () => H.fibonacci(),
    hch: () => H.hch(false), hch_invertido: () => H.hch(true), doble: () => H.doble(), triple: () => H.triple(),
    figuras: () => H.geometricos(), bandera: () => H.bandera(), taza: () => H.taza(), armonicos: () => H.armonicos(),
    velas: () => H.velas(), divergencias: () => H.divergencias(), gaps: () => H.gaps(), perfil: () => H.perfil(), ichimoku: () => H.ichimoku(),
  };
  async function analisisTecnico({ tipo, rapida, lenta }) {
    cerrarMercado();
    if (tipo === 'limpiar' || tipo === 'limpiar_todo') {
      Lab.soltar(); App.dibujo.limpiar(tipo === 'limpiar_todo');
      const q = App.dibujo.objetos.length;
      return { ok: true, hecho: 'Limpié los dibujos del gráfico.', ...(q ? { quedaron: `${q} dibujo(s) que hizo el usuario a mano` } : {}) };
    }
    if (!App.estado.velas.length) return sinVelas();
    if (App.estado.soloCierre && ['velas', 'gaps', 'perfil'].includes(tipo)) return { encontrado: false, dibujado_en_el_grafico: false, resultado: 'No se puede en este gráfico: de este papel sólo hay precios de cierre, sin apertura, máximo, mínimo ni volumen.' };
    if (tipo === 'perfil' && sinVolumen()) return { encontrado: false, dibujado_en_el_grafico: false, resultado: 'No se puede: este gráfico no tiene datos de volumen.' };
    const nota = tipo === 'velas' || tipo === 'gaps' ? null : await pasarAPagos(true);
    let html;
    if (tipo === 'cruces') {
      const r = Math.min(rapida || 50, lenta || 200), l = Math.max(rapida || 50, lenta || 200);
      html = H.cruces(r, l);
    } else if (ANALISIS[tipo]) html = ANALISIS[tipo]();
    else return { error: `Análisis desconocido: ${tipo}` };
    if (tipo === 'resumen') A.decir(html); // el medidor se ve mejor que contado
    const texto = aTexto(html);
    const nada = /^No (encontré|veo|hay)\s/.test(texto) && !/tracé|dibujé|marqué/i.test(texto.slice(0, 160));
    const vis = App.visibles();
    return { encontrado: !nada, dibujado_en_el_grafico: tipo !== 'resumen' && !nada, tramo: `${iso(vis[0].time)} a ${iso(vis[vis.length - 1].time)}`, ...(nota ? { cambio_en_el_grafico: nota } : {}), resultado: texto };
  }

  function metricas(res, comision) {
    const m = res.m, ojo = [];
    if (m.operaciones === 0) ojo.push('la regla no generó ninguna operación en el período');
    else if (m.cerradas < 10) ojo.push(`sólo ${m.cerradas} operaciones cerradas: muy pocas para sacar conclusiones; un período más largo ayuda`);
    if (m.cerradas > 1 && m.retorno > 0 && m.sinMejor < m.retorno * 0.5) ojo.push(`depende de una sola operación: sin la mejor, el resultado baja de ${pc(m.retorno)}% a ${pc(m.sinMejor)}%`);
    const s = App.estado.tipo === 'cripto' ? [] : saltosRaros(App.estado.velas, res.desde);
    if (s.length) ojo.push(`hay saltos raros de precio en el período (${s.slice(0, 3).join(', ')}): el resultado puede estar mal`);
    return {
      periodo_desde: iso(res.desde), periodo_hasta: iso(App.estado.velas[App.estado.velas.length - 1].time),
      velas_probadas: App.estado.velas.filter((x) => x.time >= res.desde).length,
      ...(ojo.length ? { ojo } : {}),
      comision_por_operacion_pct: pc(comision),
      resultado_pct: pc(m.retorno), resultado_anual_pct: pc(m.anual), resultado_sin_la_mejor_operacion_pct: pc(m.sinMejor),
      maxima_caida_pct: pc(m.caida), sharpe: red(m.sharpe),
      comprar_y_mantener: { resultado_pct: pc(m.bh), anual_pct: pc(m.bhAnual), maxima_caida_pct: pc(m.bhCaida), sharpe: red(m.bhSharpe) },
      operaciones: m.operaciones, cerradas: m.cerradas, aciertos_pct: pc(m.aciertos, 1),
      ganancia_promedio_pct: pc(m.ganPromedio), perdida_promedio_pct: pc(m.perdPromedio),
      factor_beneficio: m.factor === Infinity ? 'infinito (sin operaciones perdedoras)' : red(m.factor),
      esperanza_por_operacion_pct: pc(m.esperanza), exposicion_pct: pc(m.exposicion, 1),
      mejor_operacion_pct: pc(m.mejor), peor_operacion_pct: pc(m.peorOp), duracion_promedio_velas: red(m.duracion, 1),
      por_anio_pct: (res.anios || []).slice(-10).map((a) => ({ anio: a.anio, estrategia: pc(a.estrategia, 1), mantener: pc(a.mantener, 1) })),
      posicion_abierta: res.posicion ? { desde: iso(res.posicion.desde), entrada: sig(res.posicion.entrada), va_pct: pc(res.posicion.ret), stop_hoy: sig(res.posicion.stop), objetivo: sig(res.posicion.objetivo) } : null,
      ultimas_operaciones: res.ops.slice(-6).map((o) => ({ entrada: iso(o.desde), salida: iso(o.hasta), resultado_pct: pc(o.ret), motivo: Lab.MOTIVO[o.motivo] || o.motivo })),
    };
  }

  // De lo que pide el modelo a una estrategia del motor. La usan la prueba en el
  // grafico y la comparacion entre papeles, asi las reglas son las mismas.
  const RANGO_P = { n: [2, 400], a: [2, 400], b: [2, 400], m: [0.5, 10], x: [-100, 1000] };
  function reglas(l, lado) {
    return l.slice(0, 5).map((r) => {
      const def = Estrategias.condPorId[r && r.condicion];
      if (!def) throw new Error(`Condición desconocida en ${lado}: "${r && r.condicion}". Opciones: ${Estrategias.CONDICIONES.map((d) => d.id).join(', ')}`);
      const p2 = {};
      for (const k of Object.keys(def.params)) {
        if (r[k] == null) continue;
        if (k === 'tipo') { p2.tipo = r.tipo === 'EMA' ? 'EMA' : 'SMA'; continue; }
        const x = Number(r[k]), [lo, hi] = RANGO_P[k];
        if (!(x >= lo && x <= hi)) throw new Error(`${k} de ${def.id} tiene que estar entre ${lo} y ${hi}.`);
        p2[k] = k === 'x' || k === 'm' ? x : Math.round(x);
      }
      return Estrategias.cond(def.id, p2);
    });
  }
  function armarEstrategia({ preset, compra, venta, stop, stop_movil, objetivo, medias, rsi }) {
    let e, nombre, tocada = false;
    if (Array.isArray(compra) && compra.length) {
      e = { entrada: reglas(compra, 'compra'), salida: reglas(Array.isArray(venta) ? venta : [], 'venta') };
      nombre = 'Estrategia propia'; tocada = true;
    } else {
      const pr = Estrategias.PRESETS.find((x) => x.id === preset);
      if (!pr) throw new Error(`Falta un preset (${Estrategias.PRESETS.map((x) => x.id).join(', ')}) o la lista "compra" con condiciones.`);
      const copia = (l) => l.map((x) => ({ id: x.id, p: { ...x.p } }));
      e = { entrada: copia(pr.entrada), salida: copia(pr.salida), stop: pr.stop };
      nombre = pr.nombre;
      if (Array.isArray(medias) && medias.length === 2) {
        const [a, b] = [Math.min(...medias), Math.max(...medias)].map((x) => Math.max(2, Math.min(400, Math.round(x))));
        for (const x of [...e.entrada, ...e.salida]) if (x.p.a != null) { x.p.a = a; x.p.b = b; tocada = true; }
        if (!tocada) throw new Error(`El preset ${preset} no usa dos medias.`);
        nombre = /\d+\/\d+/.test(nombre) ? nombre.replace(/\d+\/\d+/, `${a}/${b}`) : `${nombre} (${a}/${b})`;
      }
      if (Array.isArray(rsi) && rsi.length === 2) {
        let hay2 = false;
        for (const x of e.entrada) if (x.id.startsWith('rsi')) { x.p.x = rsi[0]; hay2 = true; }
        for (const x of e.salida) if (x.id.startsWith('rsi')) { x.p.x = rsi[1]; hay2 = true; }
        if (!hay2) throw new Error(`El preset ${preset} no usa RSI.`);
        tocada = true; nombre += ` (RSI ${rsi.join('/')})`;
      }
    }
    const pct0 = (x, lo, hi, que) => { if (x == null) return undefined; if (!(x >= lo && x <= hi)) throw new Error(`${que} tiene que estar entre ${lo} y ${hi} (es un porcentaje).`); return x; };
    e.stop = pct0(stop, 0.5, 50, 'stop') ?? e.stop ?? null;
    e.movil = pct0(stop_movil, 0.5, 50, 'stop_movil') ?? null;
    e.tp = pct0(objetivo, 0.5, 500, 'objetivo') ?? null;
    if (!e.salida.length && !e.stop && !e.movil && !e.tp) throw new Error('Falta cómo salir: agregá condiciones de venta, un stop o un objetivo.');
    return { e, nombre, tocada };
  }
  const enPalabras = (e) => ({
    compra: e.entrada.map(Estrategias.textoCond).join(' y '), venta: e.salida.map(Estrategias.textoCond).join(' o ') || '(sólo por stop u objetivo)',
    stop_pct: e.stop ?? null, stop_movil_pct: e.movil ?? null, objetivo_pct: e.tp ?? null,
  });
  // En un soberano sin corregir, cada pago parece una caida: dispara stops y
  // cruces que no existieron.
  let precioCrudo = null; // bono que se pidio ver sin corregir: los analisis lo respetan
  async function pasarAPagos(respetar = false) {
    if (respetar && precioCrudo === App.estado.sym) return null;
    if (!App.esSoberano(App.estado.tipo, App.estado.sym) || App.conAjuste()) return null;
    await App.setAjuste(true); await dosCuadros();
    return 'Pasé el gráfico a la serie con pagos: sin eso, cada cupón y amortización del bono parece una caída. Las medias, el RSI y los niveles leídos antes de este cambio ya no valen: hay que volver a mirar el gráfico.';
  }

  async function probarEstrategia(pedido) {
    if (!App.estado.velas.length) return sinVelas();
    let a;
    try { a = armarEstrategia(pedido); } catch (err) { return { error: err.message }; }
    cerrarMercado();
    const nota = await pasarAPagos();
    if (a.tocada || pedido.preset == null) Lab.usar(a.e);
    else {
      Lab.cargarPreset(pedido.preset);
      $('lab-stop').value = a.e.stop ?? ''; $('lab-tp').value = a.e.tp ?? ''; $('lab-movil').value = a.e.movil ?? '';
    }
    const r = Lab.probar();
    if (!r) return sinVelas();
    const e = Lab.estrategia, hoy = r.res.hoy;
    const usaVol = [...e.entrada, ...e.salida].some((x) => x.id === 'vol_alto') && sinVolumen();
    return {
      instrumento: App.nombreSym(App.estado.tipo, App.estado.sym), moneda: nombreMoneda(), estrategia: a.nombre, reglas: enPalabras(e),
      ...(usaVol ? { ojo_volumen: 'Este gráfico no tiene volumen: la condición de volumen nunca se cumple.' } : {}),
      ...metricas(r.res, r.comision),
      en_la_ultima_vela: {
        fecha: iso(App.estado.velas[App.estado.velas.length - 1].time),
        condiciones_de_compra: e.entrada.map((x, i) => ({ que: Estrategias.textoCond(x), se_cumple: hoy.entrada[i] })),
        condiciones_de_venta: e.salida.map((x, i) => ({ que: Estrategias.textoCond(x), se_cumple: hoy.salida[i] })),
      },
      ...(nota ? { cambio_en_el_grafico: nota } : {}),
      dibujado: 'Compras, ventas, una línea por operación (verde ganó, roja perdió), los indicadores que usa la regla y la curva de capital abajo contra comprar y mantener. El detalle quedó en la pestaña Estrategias.',
    };
  }

  // Varias estrategias en varios papeles, sin tocar el grafico.
  async function compararEstrategias({ instrumentos, estrategias, anios, moneda, validar }) {
    if (!Array.isArray(estrategias) || !estrategias.length) return { error: 'Falta la lista de estrategias.' };
    const E = App.estado, err = [];
    let papeles;
    if (Array.isArray(instrumentos) && instrumentos.length) {
      papeles = instrumentos.slice(0, 8).map((q) => { const x = resolver(q); if (!x) err.push(noEncontrado(q)); return x; }).filter(Boolean);
    } else if (E.velas.length) papeles = [{ tipo: E.tipo, sym: E.sym }];
    if (!papeles || !papeles.length) return { error: err[0] || 'Falta al menos un instrumento.' };
    let armadas;
    try { armadas = estrategias.slice(0, 6).map((x, i) => { const a = armarEstrategia(x); return { ...a, nombre: `${String.fromCharCode(65 + i)}. ${a.nombre}${x.stop ? ` · stop ${x.stop}%` : ''}${x.stop_movil ? ` · móvil ${x.stop_movil}%` : ''}${x.objetivo ? ` · objetivo ${x.objetivo}%` : ''}` }; }); } catch (e2) { return { error: e2.message }; }
    const usd = moneda === 'USD' || (moneda == null && E.moneda === 'USD');
    const plazo = Math.max(0.5, Math.min(20, anios || 5));
    const columnas = ['instrumento', 'estrategia', 'tramo', 'desde', 'resultado_pct', 'anual_pct', 'max_caida_pct', 'sharpe', 'mantener_pct', 'mantener_anual_pct', 'mantener_caida_pct', 'mantener_sharpe', 'operaciones_cerradas', 'aciertos_pct', 'factor', 'sin_mejor_op_pct'];
    const filas = [], res = armadas.map(() => []);
    const series = await Promise.all(papeles.map((x) => App.velasDe(x.tipo, x.sym, { usd }).catch(() => [])));
    papeles.forEach((x, i) => {
      const v = series[i], nombre = App.nombreSym(x.tipo, x.sym);
      if (v.length < 60) { err.push(`${nombre}: no hay historia suficiente (${v.length} velas).`); return; }
      const s = x.tipo === 'cripto' ? [] : saltosRaros(v, v[v.length - 1].time - plazo * 365.25 * 86400);
      if (s.length) err.push(`${nombre}: saltos raros de precio (${s.slice(0, 3).join(', ')}), tomar con cuidado.`);
      const op = { comision: x.tipo === 'cripto' ? 0.001 : 0.005, porAnio: x.tipo === 'cripto' ? 365 : 252 };
      const desde = Math.max(v[0].time, v[v.length - 1].time - plazo * 365.25 * 86400);
      const i0 = v.findIndex((z) => z.time >= desde), corte = i0 + Math.round((v.length - i0) * 0.7);
      const tramos = validar && v.length - i0 >= 250 ? [['primer 70%', v.slice(0, corte), desde], ['último 30%', v, v[corte].time]] : [['todo', v, desde]];
      if (validar && tramos.length === 1) err.push(`${nombre}: muy poca historia para partirla en dos.`);
      armadas.forEach((a, k) => tramos.forEach(([tramo, w, d]) => {
        const r = Estrategias.correr(w, a.e, { ...op, desde: d }), m = r.m;
        filas.push([nombre, a.nombre[0], tramo, iso(r.desde), pc(m.retorno, 1), pc(m.anual, 1), pc(m.caida, 1), red(m.sharpe), pc(m.bh, 1), pc(m.bhAnual, 1), pc(m.bhCaida, 1), red(m.bhSharpe), m.cerradas, pc(m.aciertos, 0), m.factor === Infinity ? 'inf' : red(m.factor), pc(m.sinMejor, 1)]);
        if (tramo !== 'primer 70%') res[k].push(m);
      }));
    });
    if (!filas.length) return { error: err.join(' ') };
    const mediana = (l) => { const o = l.filter((z) => z != null).sort((a, b) => a - b); return o.length ? o[o.length >> 1] : null; };
    return {
      moneda: usd ? 'dólares CCL (los papeles que ya operan en dólares o cripto quedan en la suya)' : 'la moneda en que opera cada papel (pesos en los locales)',
      comision: '0,5% por operación (0,1% en cripto)', estrategias: armadas.map((a) => ({ nombre: a.nombre, ...enPalabras(a.e) })), columnas, filas,
      resumen: armadas.map((a, k) => ({
        estrategia: a.nombre, papeles: res[k].length, le_gano_a_mantener_en: res[k].filter((m) => m.retorno > m.bh).length, cayo_menos_que_mantener_en: res[k].filter((m) => m.caida > m.bhCaida).length,
        anual_mediana_pct: pc(mediana(res[k].map((m) => m.anual)), 1), mantener_anual_mediana_pct: pc(mediana(res[k].map((m) => m.bhAnual)), 1), sharpe_mediana: red(mediana(res[k].map((m) => m.sharpe))), operaciones_en_total: res[k].reduce((s, m) => s + m.cerradas, 0),
        ...(res[k].reduce((s, m) => s + m.cerradas, 0) < 30 ? { ojo: 'menos de 30 operaciones sumando todos los papeles: no alcanza para concluir' } : {}),
      })),
      ...(validar ? { como_leer: 'El último 30% es historia que no se usó para elegir: si una estrategia anda bien en el primer tramo y mal en el último, no es confiable. El resumen usa el último tramo.' } : {}),
      ...(err.length ? { avisos: err } : {}),
      nota: 'No se dibujó nada. Para ver una en el gráfico hay que probarla sobre ese papel. Probar muchas y quedarse con la mejor es la forma más común de engañarse.',
    };
  }

  // ---------------- planes y dibujos ----------------
  const decimal = (x) => sig(x);
  function resumenPlan(p) {
    return {
      plan: p.tipo, nombre: p.nombre, se_puede_armar: p.sirve,
      ...(p.sirve ? {
        estado: p.estado, entrada: decimal(p.entrada), stop: decimal(p.stop), objetivo: decimal(p.objetivo),
        ...(p.zona ? { zona_de_compra: p.zona.map(decimal) } : {}),
        entrada_vs_ultimo_pct: pc(p.distancia, 1), riesgo_pct: pc(p.riesgo, 1), ganancia_al_objetivo_pct: pc(p.beneficio, 1), riesgo_beneficio: p.rr != null ? `1:${red(p.rr, 1)}` : 'sin objetivo fijo',
        ...(p.rr != null ? { aciertos_para_empatar_pct: Math.ceil(100 / (1 + p.rr)) } : {}),
      } : { porque: p.porque }),
      condiciones: p.condiciones.map((x) => ({ que: x.que, se_cumple: x.cumple, ...(x.valor != null ? { valor_hoy: red(x.valor, 2) } : {}) })),
    };
  }
  async function planEnGrafico({ tipo, media, capital, riesgo_pct }) {
    if (!App.estado.velas.length) return sinVelas();
    if (App.estado.velas.length < 40) return { error: 'Hacen falta al menos 40 velas de historia.' };
    if (App.estado.tipo === 'letras') return { error: 'En una letra no tiene sentido un plan de entrada y stop: el precio sube por el interés que acumula. Lo que se compara es la tasa.' };
    cerrarMercado();
    const nota = await pasarAPagos();
    const v = App.estado.velas, vis = App.visibles();
    const opc = { media: Math.max(5, Math.min(250, Math.round(media || 50))) };
    const base = { instrumento: App.nombreSym(App.estado.tipo, App.estado.sym), moneda: nombreMoneda(), ultimo: sig(v[v.length - 1].close), fecha_ultima_vela: iso(v[v.length - 1].time), tramo_analizado: `${iso(vis[0].time)} a ${iso(v[v.length - 1].time)}`, atr14: sig(ultimoValor(I.atr(v, 14))), ...(nota ? { cambio_en_el_grafico: nota } : {}) };
    if (tipo === 'todos') return { ...base, planes: Object.keys(Estrategias.PLANES).map((k) => resumenPlan(Estrategias.plan(k, v, vis, opc))), dibujado: 'Nada todavía: elegí uno y pedilo por su tipo para dibujarlo.' };
    const p = Estrategias.plan(tipo, v, vis, opc);
    if (!p) return { error: `Plan desconocido. Opciones: ${Object.keys(Estrategias.PLANES).join(', ')} o todos.` };
    if (!p.sirve) return { ...base, ...resumenPlan(p), dibujado: 'Nada: el plan no se puede armar en este gráfico.' };
    const C = App.COLORES, d = App.dibujo, ult = v[v.length - 1], caja = p.objetivo != null;
    Lab.soltar(); d.limpiar();
    const margen = App.verFuturo(), paso = v[v.length - 1].time - v[v.length - 2].time, fin = ult.time + Math.round(margen * 0.92) * paso;
    p.trazos.forEach((x, i) => {
      const def = Indicadores.porId[x.id], q = { ...Indicadores.paramsPorDefecto(x.id), ...x.p };
      if (App.estado.ind.some((z) => z.id === x.id && Object.keys(q).every((k) => z.p[k] === q[k]))) return;
      const color = [C.aviso, C.ma50][i] || C.acento;
      d.agregar({ tipo: 'ind', id: x.id, p: q, color: x.id === 'sma' ? color : null }); d.nota(color, def.corto(q));
    });
    if (p.niveles) p.niveles.forEach((x) => { if (x.ratio > 0 && x.ratio < 1) d.nivel(x.precio, C.acento, `${red(x.ratio * 100, 1)}%`.replace('.', ',')); });
    if (p.zona) d.agregar({ tipo: 'rect', puntos: [{ time: vis[Math.max(0, vis.length - Math.round(vis.length * 0.35))].time, value: p.zona[0] }, { time: fin, value: p.zona[1] }], color: C.sube, texto: 'Zona de compra' });
    d.nivel(p.entrada, C.aviso, 'Entrada', false);
    d.nivel(p.stop, C.baja, caja ? '' : 'Stop'); // con caja, el cartel ya lo dice
    if (caja) { d.nivel(p.objetivo, C.sube, ''); d.agregar({ tipo: 'posicion', plan: true, puntos: [{ time: ult.time, value: p.entrada }, { time: fin, value: p.stop }], objetivo: p.objetivo, rr: p.rr }); }
    d.nota(C.aviso, `Plan: ${p.nombre}`);
    const ojo = [];
    if (p.rr != null && p.rr < 1.5) ojo.push(`la relación riesgo/beneficio es baja (1:${red(p.rr, 1)}): para no perder plata tendría que acertar más de ${Math.ceil(100 / (1 + p.rr))} de cada 100 veces, sin contar comisiones`);
    const costo = App.comision() * 2;
    if (p.riesgo < costo * 2) ojo.push(`el stop queda a ${pc(p.riesgo, 1)}% y comprar y vender ya cuesta cerca de ${pc(costo, 1)}% en comisiones`);
    if (Math.abs(p.distancia) > 0.15) ojo.push(`la entrada está a ${pc(p.distancia, 1)}% del precio actual: es un plan para esperar, no para hoy`);
    if (p.condiciones.some((x) => x.cumple === false)) ojo.push('hay condiciones que hoy no se cumplen');
    // cuanto comprar para que tocar el stop cueste lo que el usuario acepta perder
    let tamano;
    if (capital > 0) {
      const f = Math.max(0.1, Math.min(10, riesgo_pct || 1)) / 100, cada = ['bonds', 'letras', 'ons'].includes(App.estado.tipo) ? 100 : 1;
      const unidad = App.estado.tipo === 'cripto' ? 1e6 : 1;
      let u = (capital * f) / ((p.entrada - p.stop) / cada);
      const topado = u * p.entrada / cada > capital;
      if (topado) u = capital / (p.entrada / cada);
      u = Math.floor(u * unidad) / unidad;
      tamano = { capital, riesgo_aceptado_pct: red(f * 100, 2), cantidad: u, unidad: cada === 100 ? 'nominales' : 'unidades', monto_a_comprar: red(u * p.entrada / cada, 0), perdida_si_toca_el_stop: red(u * (p.entrada - p.stop) / cada, 0), ...(topado ? { nota: 'Limitado por el capital: no alcanza para arriesgar ese porcentaje.' } : {}), aclaracion: 'Capital en la misma moneda que el gráfico. No incluye comisiones ni saltos de precio que pasen de largo el stop.' };
    }
    return { ...base, ...resumenPlan(p), regla: p.regla, ...(ojo.length ? { ojo } : {}), ...(tamano ? { tamano_de_la_posicion: tamano } : {}), dibujado: `Línea amarilla de entrada, roja de stop${p.objetivo != null ? ', verde de objetivo y la caja de riesgo/beneficio a la derecha de la última vela' : ''}${p.zona ? ', y la zona de compra en verde' : ''}.` };
  }

  // Dibujos con precios y fechas concretos. Se controla que existan en el
  // grafico, y cuando se marca una vela el precio lo pone la terminal.
  const COLOR_D = { verde: '#2bc48a', rojo: '#f0566c', amarillo: '#f2b544', violeta: '#8b8ef8', celeste: '#4fc3f7' };
  function dibujar({ limpiar, objetos }) {
    const v = App.estado.velas;
    if (!v.length) return sinVelas();
    if (!Array.isArray(objetos) || !objetos.length) return { error: 'Falta la lista de objetos.' };
    if (objetos.length > 15) return { error: 'Son demasiados objetos: como mucho 15, para que el gráfico se entienda.' };
    const vis = App.visibles(), lo = Math.min(...vis.map((x) => x.low)), hi = Math.max(...vis.map((x) => x.high)), ult = v[v.length - 1];
    const vela = (f) => {
      const s = Date.parse(String(f).slice(0, 10) + 'T00:00:00Z') / 1000;
      if (!isFinite(s)) throw new Error(`Fecha inválida: "${f}" (va como 2026-05-31).`);
      if (s < v[0].time - 4 * 86400 || s > ult.time + 4 * 86400) throw new Error(`${f} está fuera del gráfico (${iso(v[0].time)} a ${iso(ult.time)}).`);
      return v.reduce((m, x) => (Math.abs(x.time - s) < Math.abs(m.time - s) ? x : m), v[0]);
    };
    const px = (x, que) => {
      const n = Number(x);
      if (!(n > 0)) throw new Error(`Falta ${que}.`);
      if (n < lo * 0.5 || n > hi * 2) throw new Error(`${que} ${n} está muy lejos de lo que se ve (${sig(lo)} a ${sig(hi)}, en ${nombreMoneda()}). ¿Será otra moneda?`);
      return n;
    };
    const punto = (q, que) => {
      const x = vela(q.fecha);
      return { time: x.time, value: q.precio != null ? px(q.precio, 'precio de ' + que) : { maximo: x.high, minimo: x.low, cierre: x.close, apertura: x.open }[q.ancla || 'cierre'] };
    };
    const vs = (x) => pc(x / ult.close - 1, 1);
    const plan = [], hecho = []; // primero se valida todo: o se dibuja entero o nada
    try {
      objetos.forEach((o, i) => {
        const color = COLOR_D[o.color], texto = o.texto ? String(o.texto).replace(/[<>&"]/g, '').slice(0, 60) : '', D = App.dibujo;
        if (o.tipo === 'nivel') {
          const y = px(o.precio, 'precio');
          plan.push(() => D.nivel(y, color || COLOR_D.amarillo, texto, !!o.punteada)); hecho.push({ tipo: 'nivel', precio: sig(y), vs_ultimo_pct: vs(y) });
        } else if (o.tipo === 'linea') {
          let [a, b] = [punto(o.desde || {}, 'desde'), punto(o.hasta || {}, 'hasta')];
          if (a.time === b.time) throw new Error('La línea necesita dos fechas distintas.');
          if (a.time > b.time) [a, b] = [b, a];
          const ia2 = v.findIndex((x) => x.time === a.time), ib = v.findIndex((x) => x.time === b.time), pend = (b.value - a.value) / (ib - ia2), hoy = b.value + pend * (v.length - 1 - ib);
          const pts = [a, b];
          if (o.extender && ib < v.length - 1 && hoy > 0) pts.push({ time: ult.time, value: hoy });
          const corte = [];
          for (let k = ia2 + 1; k < v.length; k++) { const y = a.value + pend * (k - ia2); if ((v[k - 1].close - (y - pend)) * (v[k].close - y) < 0) corte.push(iso(v[k].time)); }
          plan.push(() => { D.linea(pts, color || COLOR_D.amarillo, { ancho: 2, punteada: !!o.punteada }); if (texto) D.nota(color || COLOR_D.amarillo, texto); });
          hecho.push({ tipo: 'linea', desde: { fecha: iso(a.time), precio: sig(a.value) }, hasta: { fecha: iso(b.time), precio: sig(b.value) }, valor_hoy: hoy > 0 ? sig(hoy) : null, el_cierre_la_cruzo: corte.slice(-5) });
        } else if (o.tipo === 'zona') {
          const p1 = px(o.precio, 'precio'), p2 = px(o.precio2, 'precio2');
          const a = o.desde && o.desde.fecha ? vela(o.desde.fecha).time : vis[0].time;
          let b = o.hasta && o.hasta.fecha ? vela(o.hasta.fecha).time : null;
          if (b === a) throw new Error('La zona necesita dos fechas distintas.');
          plan.push(() => { if (b == null) b = ult.time + Math.round(App.verFuturo() * 0.9) * (ult.time - v[v.length - 2].time); D.agregar({ tipo: 'rect', puntos: [{ time: a, value: Math.min(p1, p2) }, { time: b, value: Math.max(p1, p2) }], color: color || COLOR_D.violeta, texto }); });
          hecho.push({ tipo: 'zona', entre: [sig(Math.min(p1, p2)), sig(Math.max(p1, p2))], precio_adentro: ult.close >= Math.min(p1, p2) && ult.close <= Math.max(p1, p2) });
        } else if (o.tipo === 'marca') {
          const x = vela(o.fecha), abajo = o.ancla === 'minimo';
          plan.push(() => D.agregarMarcas([{ time: x.time, position: abajo ? 'belowBar' : 'aboveBar', color: color || COLOR_D.amarillo, shape: abajo ? 'arrowUp' : 'arrowDown', text: texto }]));
          hecho.push({ tipo: 'marca', fecha: iso(x.time), maximo: sig(x.high), minimo: sig(x.low), cierre: sig(x.close) });
        } else if (o.tipo === 'texto') {
          const q = punto(o, 'texto');
          if (!texto) throw new Error('Falta el texto.');
          plan.push(() => D.agregar({ tipo: 'texto', puntos: [q], texto })); hecho.push({ tipo: 'texto', fecha: iso(q.time), precio: sig(q.value) });
        } else if (o.tipo === 'posicion') {
          const x = o.fecha ? vela(o.fecha) : ult, ent = o.precio != null ? px(o.precio, 'entrada') : x.close, st = px(o.stop, 'stop'), ob = px(o.objetivo, 'objetivo');
          if ((st < ent) !== (ob > ent)) throw new Error('El stop y el objetivo tienen que quedar uno a cada lado de la entrada.');
          const esPlan = x.time === ult.time, larga = st < ent;
          let toco = null;
          for (const z of v) if (z.time > x.time) { const s1 = larga ? z.low <= st : z.high >= st, o1 = larga ? z.high >= ob : z.low <= ob; if (s1 || o1) { toco = { que: s1 ? 'stop' : 'objetivo', fecha: iso(z.time) }; break; } }
          plan.push(() => {
            const paso = ult.time - v[v.length - 2].time;
            const fin = esPlan ? ult.time + Math.round(App.verFuturo() * 0.92) * paso : toco ? vela(toco.fecha).time : ult.time;
            D.agregar({ tipo: 'posicion', plan: esPlan, puntos: [{ time: x.time, value: ent }, { time: fin, value: st }], objetivo: ob, rr: 2 });
          });
          hecho.push({ tipo: 'posicion', lado: larga ? 'compra' : 'venta en corto', entrada: sig(ent), stop: sig(st), objetivo: sig(ob), riesgo_pct: pc(Math.abs(st / ent - 1), 1), ganancia_pct: pc(Math.abs(ob / ent - 1), 1), riesgo_beneficio: `1:${red(Math.abs(ob - ent) / Math.abs(ent - st), 1)}`, que_paso_despues: esPlan ? 'es la última vela, todavía no pasó nada' : toco ? `tocó primero el ${toco.que} el ${toco.fecha}` : 'no tocó ninguno todavía' });
        } else throw new Error(`Tipo desconocido en el objeto ${i + 1}: ${o.tipo}.`);
      });
    } catch (err) { return { error: err.message + ' No dibujé nada.' }; }
    cerrarMercado();
    if (limpiar) { Lab.soltar(); App.dibujo.limpiar(); }
    plan.forEach((f) => f());
    return { ok: true, ultimo_cierre: sig(ult.close), dibujado: hecho };
  }

  // ---------------- comparar instrumentos ----------------
  async function compararInstrumentos({ accion, instrumentos }) {
    const E = App.estado;
    if (accion === 'quitar') { const n = E.comparar.length; while (E.comparar.length) App.quitarComparacion(0); return { ok: true, quitadas: n }; }
    const l = [], mal = [];
    for (const q of (instrumentos || []).slice(0, 5)) { const x = resolver(q); if (x) l.push(x); else mal.push(noEncontrado(q)); }
    if (accion === 'ratio') {
      if (l.length === 1 && E.tipo !== 'ratio') l.unshift({ tipo: E.tipo, sym: E.sym });
      if (l.length !== 2) return { error: mal[0] || 'El ratio va entre dos instrumentos.' };
      cerrarMercado();
      await App.cargar('ratio', App.symRatio(l[0], l[1])); await dosCuadros();
      const v = E.velas;
      if (!v.length) return { error: 'No hay fechas en común entre los dos.' };
      const vis = App.visibles(), cs = vis.map((x) => x.close), u = v[v.length - 1], m = cs.reduce((s, x) => s + x, 0) / cs.length;
      const de = Math.sqrt(cs.reduce((s, x) => s + (x - m) ** 2, 0) / cs.length);
      return { ok: true, ratio: App.nombreSym('ratio', E.sym), hoy: sig(u.close), fecha: iso(u.time), en_lo_visible: { desde: iso(vis[0].time), promedio: sig(m), minimo: sig(Math.min(...cs)), maximo: sig(Math.max(...cs)), desvios_contra_el_promedio: red((u.close - m) / de), variacion_pct: pc(u.close / vis[0].close - 1) }, nota: 'Sube cuando el primero le gana al segundo.' };
    }
    if (!E.velas.length) return sinVelas();
    if (!l.length) return { error: mal[0] || 'Falta con qué comparar.' };
    cerrarMercado();
    Lab.soltar(); App.dibujo.limpiar(); // las lineas de una prueba no dejan leer la comparacion
    for (const x of l.slice(0, 4)) await App.agregarComparacion(x.tipo, x.sym);
    await dosCuadros();
    // correlacion de las variaciones diarias en lo visible, en las fechas en comun
    const vis = App.visibles(), t0 = vis[0].time, t1 = vis[vis.length - 1].time;
    const corr = (d) => {
      // cada fuente pone su hora: en velas diarias se compara el dia
      const dia = (t) => (App.esIntradiario() ? t : Math.floor(t / 86400));
      const m = new Map(d.map((x) => [dia(x.time), x.close])), pares = vis.filter((x) => m.has(dia(x.time))).map((x) => [x.close, m.get(dia(x.time))]);
      const r = pares.slice(1).map((x, i) => [Math.log(x[0] / pares[i][0]), Math.log(x[1] / pares[i][1])]);
      if (r.length < 20) return null;
      const [ma, mb] = [0, 1].map((k) => r.reduce((s, x) => s + x[k], 0) / r.length);
      const sab = r.reduce((s, x) => s + (x[0] - ma) * (x[1] - mb), 0), sa = r.reduce((s, x) => s + (x[0] - ma) ** 2, 0), sb = r.reduce((s, x) => s + (x[1] - mb) ** 2, 0);
      return sa && sb ? sab / Math.sqrt(sa * sb) : null;
    };
    return {
      ok: true, desde: iso(t0), hasta: iso(t1), moneda: nombreMoneda(),
      rendimiento_pct: [{ instrumento: App.nombreSym(E.tipo, E.sym), pct: red(E.rendVisible) }, ...E.comparar.map((x) => ({ instrumento: App.nombreSym(x.tipo, x.sym), pct: x.error ? null : red(x.rend), correlacion_diaria: x.error ? null : red(corr(x.datos || [])), ...(x.error ? { error: 'sin histórico' } : {}) }))],
      ...(mal.length ? { avisos: mal } : {}), nota: 'Todos arrancan del mismo punto en la primera vela visible. Si cambia el rango, cambian los números.',
    };
  }

  function crearAlerta({ instrumento, condicion, valor }) {
    const x = instrumento ? resolver(instrumento) : App.estado.tipo === 'ratio' ? null : { tipo: App.estado.tipo, sym: App.estado.sym };
    if (!x) return { error: instrumento ? noEncontrado(instrumento) : 'Decí para qué instrumento.' };
    const cond = { precio_sube_a: 'mayor', precio_baja_a: 'menor', sube_en_el_dia_pct: 'subeDia', baja_en_el_dia_pct: 'bajaDia' }[condicion];
    const q = App.cotizacion(x.tipo, x.sym);
    if (!cond || !(valor > 0)) return { error: 'Falta la condición o un valor mayor que cero.' };
    if (!q || !(q.precio > 0)) return { error: `No tengo la cotización de ${x.sym} ahora: no puedo vigilarla.` };
    const mon = App.enDolares(x.tipo, x.sym) ? 'dólares' : x.tipo === 'cripto' ? 'USDT' : x.tipo === 'indices' ? 'puntos' : 'pesos';
    if ((cond === 'mayor' && q.precio >= valor) || (cond === 'menor' && q.precio <= valor)) return { error: `Esa alerta ya se cumple: hoy está en ${sig(q.precio)} ${mon}.` };
    if (/mayor|menor/.test(cond) && (valor > q.precio * 5 || valor < q.precio / 5)) return { error: `${valor} está muy lejos del precio de hoy (${sig(q.precio)} ${mon}). Las alertas usan la moneda en que opera el papel, no dólares CCL.` };
    return { ok: true, alerta: `${App.nombreSym(x.tipo, x.sym)}: ${Mercado.crearAlerta(x.tipo, x.sym, cond, valor)}`, precio_de_hoy: sig(q.precio), moneda: mon, aclaracion: 'Avisa con cartel y sonido sólo mientras la terminal esté abierta. Se ven y se borran en Mercado, pestaña Alertas.' };
  }

  function aplicarScript({ codigo }) {
    if (typeof codigo !== 'string' || !codigo.trim()) return { error: 'El código está vacío.' };
    if (codigo.length > 20000) return { error: 'El script es demasiado largo (máximo 20.000 caracteres).' };
    let comp;
    try { comp = Guion.compilar(codigo); } catch (e) {
      if (e instanceof Guion.ErrorGuion) return { error: e.message, linea: e.linea ?? null };
      throw e;
    }
    if (App.estado.velas.length) {
      try { Guion.ejecutar(comp, App.estado.velas); } catch (e) {
        if (e instanceof Guion.ErrorGuion) return { error: 'Error al calcular: ' + e.message, linea: e.linea ?? null };
        throw e;
      }
    }
    cerrarMercado();
    // si reescribe un script de esta misma charla (mismo titulo), lo pisa en vez de duplicarlo
    const previo = scriptsCharla.get(comp.meta.titulo);
    GuionUI.abrir(codigo, previo && Guion.leerTodos().some((s) => s.id === previo) ? previo : null);
    if (comp.meta.estrategia.entrada != null) { Lab.soltar(); App.dibujo.limpiar(); }
    if (!GuionUI.aplicar()) return { error: 'No se pudo aplicar el script.' };
    scriptsCharla.set(comp.meta.titulo, GuionUI.actual);
    const m = comp.meta;
    const out = {
      ok: true, titulo: m.titulo, donde: m.superpuesto ? 'sobre el precio' : 'panel abajo del gráfico',
      lineas: m.plots.length, tipos_de_marca: m.formas.length, parametros_editables: m.params.map((p) => p.nombre),
      guardado_en: 'pestaña Scripts, lista "Mis scripts"',
    };
    if (m.estrategia.entrada != null) {
      const res = GuionUI.ultimoRes;
      out.estrategia = res ? metricas(res, App.comision()) : 'No se pudo probar: no hay velas cargadas.';
    }
    acciones.push({ lat: 'scripts', nombre: 'Ver el script' });
    return out;
  }

  // ---- mercado argentino ----
  async function curvaPesos() {
    const ctx = await Pesos.contexto();
    const a = Pesos.analizar((t) => precioDe(null, t), ctx);
    const fila = (x, extra = {}) => ({ ticker: x.t, clase: x.clase, vence: x.vence, dias: x.dias, precio: sig(x.p.precio), var_dia_pct: red(x.p.var), ...extra });
    return {
      a, ctx,
      datos: {
        liquidacion: a.liq,
        cer_usado: { valor: sig(ctx.cer.valor), en_vivo: ctx.cerVivo }, a3500: { valor: sig(ctx.a3500.valor), en_vivo: ctx.a3500Vivo },
        tasa_fija: a.fija.filter((x) => x.r).map((x) => fila(x, { tem_pct: pc(x.r.tem), tna_pct: pc(x.r.tna), tea_pct: pc(x.r.tirea), duration: red(x.r.duration, 3) })),
        cer: a.cer.filter((x) => x.r).map((x) => fila(x, { tasa_real_tea_pct: pc(x.r.tirea), tem_real_pct: pc(x.r.tem) })),
        dollar_linked: a.dl.filter((x) => x.r).map((x) => fila(x, { precio_en_usd_a3500: sig(x.usd), tasa_en_usd_tea_pct: pc(x.r.tirea) })),
        inflacion_de_equilibrio: a.breakeven.map((b) => ({ contra: b.t, vence: b.vence, dias: b.dias, tasa_fija_tea_pct: pc(b.fija), tasa_real_pct: pc(b.real), inflacion_anual_pct: pc(b.anual), inflacion_mensual_pct: pc(b.mensual) })),
        devaluacion_implicita: a.devaluacion.map((d) => ({ contra: d.t, vence: d.vence, dias: d.dias, a3500_de_equilibrio: sig(d.dolar), suba_total_pct: pc(d.total), suba_mensual_pct: pc(d.mensual) })),
        nota: 'TEM = tasa efectiva mensual, TEA = efectiva anual. El CER usado es el vigente para la liquidación (llega con ~10 días hábiles de atraso). Precios de data912 con demora.',
      },
    };
  }

  function bonosSoberanos() {
    const liq = RentaFija.liquidacion();
    return RentaFija.BONOS.map((b) => {
      const pd = precioDe('bonds', b.ticker + 'D'), pp = precioDe('bonds', b.ticker), pcab = precioDe('bonds', b.ticker + 'C');
      const a = pd ? RentaFija.analizar(b.serie, pd.precio, liq) : null;
      const ac = pcab ? RentaFija.analizar(b.serie, pcab.precio, liq) : null;
      return {
        ticker: b.ticker, ley: b.ley === 'NY' ? 'Nueva York' : 'argentina', vence: a?.vence || RentaFija.SERIES[b.serie].vence,
        precio_mep_D: pd ? sig(pd.precio) : null, var_dia_pct: pd ? red(pd.var) : null,
        tir_mep_pct: a ? pc(a.tir) : null, tir_cable_pct: ac ? pc(ac.tir) : null,
        duration_modificada: a ? red(a.modificada) : null, paridad_pct: a ? pc(a.paridad, 1) : null,
        cupon_actual_pct: a ? pc(a.cuponActual) : null, rendimiento_corriente_pct: a ? pc(a.rendCorriente) : null,
        proximo_pago: a ? { fecha: a.proximo.fecha, monto_cada_100: red(a.proximo.total, 4) } : null,
        mep_implicito: pd && pp ? sig(pp.precio / pd.precio) : null,
      };
    });
  }

  function bono({ ticker, precio }) {
    const t = String(ticker || '').toUpperCase().replace(/[^A-Z0-9]/g, '').replace(/[DC]$/, '');
    const b = RentaFija.BONOS.find((x) => x.ticker === t);
    if (!b) return { error: `No tengo ese soberano. Opciones: ${RentaFija.BONOS.map((x) => x.ticker).join(', ')}` };
    const pd = precioDe('bonds', b.ticker + 'D');
    const px = precio > 0 ? precio : pd?.precio;
    if (!px) return { error: `No hay precio de ${b.ticker}D; pasá un precio.` };
    const a = RentaFija.analizar(b.serie, px, RentaFija.liquidacion());
    if (!a) return { error: 'El bono ya no tiene flujos futuros.' };
    return {
      ticker: b.ticker, ley: b.ley === 'NY' ? 'Nueva York' : 'argentina', precio_usado: sig(px), precio_de: precio > 0 ? 'el que pasaste' : 'mercado (especie D, MEP)',
      liquidacion: a.liquidacion, vence: a.vence, tir_pct: pc(a.tir), duration_macaulay: red(a.macaulay), duration_modificada: red(a.modificada),
      valor_tecnico: red(a.valorTecnico, 4), paridad_pct: pc(a.paridad, 1), interes_corrido: red(a.corrido, 4), valor_residual: red(a.residual, 4),
      cupon_actual_pct: pc(a.cuponActual), rendimiento_corriente_pct: pc(a.rendCorriente),
      flujos_futuros_cada_100: a.flujos.map((f) => ({ fecha: f.fecha, interes: red(f.interes, 4), amortizacion: red(f.amort, 4), total: red(f.total, 4) })),
    };
  }

  async function dondeRinde({ monto, dias, moneda }) {
    moneda = moneda === 'USD' ? 'USD' : 'ARS';
    dias = Math.max(1, Math.min(730, Math.round(dias || 30)));
    monto = monto > 0 ? monto : moneda === 'ARS' ? 1e6 : 1000;
    const [datos, curva] = await Promise.all([Ahorro.traer(), curvaPesos()]);
    const liq = RentaFija.liquidacion();
    const bonos = RentaFija.BONOS.map((b) => {
      const p = precioDe('bonds', b.ticker + 'D');
      const a = p ? RentaFija.analizar(b.serie, p.precio, liq) : null;
      return a ? { ticker: b.ticker + 'D', ley: b.ley, tir: a.tir, vence: a.vence } : null;
    }).filter(Boolean).sort((x, y) => x.vence.localeCompare(y.vence));
    const extra = { pesos: curva.a, bonosUSD: ['NY', 'local'].map((l) => bonos.find((b) => b.ley === l)).filter(Boolean) };
    // el plazo fijo tradicional no se hace a menos de 30 dias
    const todas = Ahorro.opciones(datos, { monto, dias, moneda }, extra).filter((o) => o.tipo !== 'pf' || dias >= 30);
    // lo mejor de cada tipo: si no, los plazos fijos llenan la lista y no se puede comparar
    const TOPE = { pf: 5, fci: 4, app: 4 };
    const cuenta = {}, elegidas = [];
    for (const o of todas) { cuenta[o.tipo] = (cuenta[o.tipo] || 0) + 1; if (cuenta[o.tipo] <= (TOPE[o.tipo] || 6)) elegidas.push(o); }
    const NOMBRE_T = { pf: 'plazo fijo', fci: 'FCI', app: 'billetera/app', lecap: 'LECAP', bono: 'bono soberano' };
    const be = curva.a.breakeven.length ? curva.a.breakeven.reduce((x, y) => (Math.abs(y.dias - dias) < Math.abs(x.dias - dias) ? y : x)) : null;
    const inflPeriodo = moneda === 'ARS' && be ? (1 + be.mensual) ** (dias / 30) - 1 : null;
    return {
      monto, moneda, dias,
      inflacion_que_descuenta_el_mercado_en_el_periodo_pct: pc(inflPeriodo),
      cuantas_hay_de_cada_tipo: Object.fromEntries(Object.entries(cuenta).map(([k, n]) => [NOMBRE_T[k] || k, n])),
      opciones: elegidas.map((o) => ({
        tipo: NOMBRE_T[o.tipo] || o.tipo,
        nombre: o.nombre, detalle: o.detalle || null, tasa_pct: pc(o.tasa), tasa_tipo: o.tasaTipo,
        rendimiento_en_el_periodo_pct: pc(o.r), ganancia: red(o.ganancia, 0),
        ...(inflPeriodo != null ? { rendimiento_real_pct: pc((1 + o.r) / (1 + inflPeriodo) - 1) } : {}),
        liquidez: o.liquidez, riesgo: o.riesgo, ...(o.sospechosa ? { ojo: 'tasa muy por encima del resto: mirar bien el riesgo' } : {}),
      })),
      nota: 'Va lo mejor de cada tipo, ordenado por rendimiento en el período. TNA y TEA no se comparan entre sí: compará rendimiento_en_el_periodo. Tasas de FCI y billeteras son el último dato anualizado y cambian todos los días. No incluye impuestos ni comisiones.'
        + (dias < 30 && moneda === 'ARS' ? ' No hay plazos fijos en la lista porque el mínimo del tradicional es de 30 días.' : ''),
    };
  }

  async function liquidezPesos() {
    const p = await Liquidez.pesos();
    const ag = (x) => ({
      ultimo: x.ultimo ? { fecha: iso(x.ultimo.time), millones_de_pesos: Math.round(x.ultimo.value) } : null,
      en_dolares_millones: x.usdHoy ? Math.round(x.usdHoy.value) : null,
      var_real_30d_pct: pc(x.real30), var_real_12m_pct: pc(x.real12m), var_en_dolares_12m_pct: pc(x.usd12m),
    });
    const r = p.reservas[p.reservas.length - 1];
    return {
      base_monetaria: ag(p.base), m2_privado: ag(p.m2), depositos_totales_incluye_usd_pasados_a_pesos: ag(p.depositos), prestamos_al_sector_privado: ag(p.prestamos),
      reservas_brutas: r ? { fecha: iso(r.time), millones_usd: Math.round(r.value), var_12m_pct: pc(p.reservas12m) } : null,
      cobertura_reservas_sobre_m2_pct: pc(p.cobertura, 1),
      nota: 'Real = deflactado por CER a pesos de hoy. En dólares = al A3500 de cada día. Fuente: BCRA.',
    };
  }
  async function liquidezMundo() {
    const m = await Liquidez.mundo();
    const u = (s, d = 3) => { const x = s[s.length - 1]; return x ? { fecha: iso(x.time), billones_usd: red(x.value, d) } : null; };
    return {
      liquidez_neta_fed: u(m.neta), balance_fed: u(m.balance), cuenta_del_tesoro_tga: m.tga ? { fecha: iso(m.tga.time), billones_usd: red(m.tga.value, 3) } : null,
      pases_pasivos_rrp: m.rrp ? { fecha: iso(m.rrp.time), billones_usd: red(m.rrp.value, 3) } : null,
      m2_eeuu: u(m.usa), m2_zona_euro_en_usd: u(m.euro), m2_eeuu_mas_euro: u(m.suma),
      variaciones_pct: { neta_3m: pc(m.var.neta3m), neta_12m: pc(m.var.neta12m), m2_eeuu_12m: pc(m.var.usa12m), m2_euro_12m_en_euros: pc(m.var.euro12m), suma_12m: pc(m.var.suma12m) },
      nota: 'Liquidez neta = balance de la Fed − cuenta del Tesoro (TGA) − pases pasivos (RRP). Billones = millones de millones. Fuentes: FRED y BCE.',
    };
  }

  async function mercadoArgentino(p) {
    switch (p.dato) {
      case 'dolares': {
        const l = await Datos.dolares();
        return l.map((d) => ({ dolar: d.nombre || d.casa, compra: sig(d.compra), venta: sig(d.venta), actualizado: d.fechaActualizacion }));
      }
      case 'inflacion': {
        const i = await Datos.inflacion();
        return { ultimo_mes: { fecha: i.mensual.fecha, mensual_pct: red(i.mensual.valor) }, interanual_pct: red(i.interanual, 1), ventana_interanual_desde: i.desde, fuente: 'INDEC (vía ArgentinaDatos)' };
      }
      case 'riesgo_pais': {
        const r = await Datos.riesgoPais();
        return { puntos_basicos: r.valor, fecha: r.fecha, fuente: 'ArgentinaDatos' };
      }
      case 'tasa_plazo_fijo': {
        const t = await Datos.tasaPesos();
        return { tna_promedio_30_dias_pct: pc(t.valor), equivale_a_tem_pct: pc(t.valor * 30 / 365), fecha: t.fecha, fuente: 'BCRA (vía ArgentinaDatos)' };
      }
      case 'bonos_soberanos': return { liquidacion: RentaFija.liquidacion(), bonos: bonosSoberanos(), nota: 'TIR efectiva anual a precio MEP (especie D) y cable (C). MEP implícito = precio en pesos ÷ precio D.' };
      case 'bono': return bono(p);
      case 'curva_pesos': return (await curvaPesos()).datos;
      case 'donde_rinde': return dondeRinde(p);
      case 'calendario': {
        const r = await Agenda.eventos(Math.max(1, Math.min(365, p.dias || 30)));
        return { desde: r.desde, hasta: r.hasta, eventos: r.lista.slice(0, 40).map((e) => ({ fecha: e.fecha, hora: e.hora || null, tipo: Agenda.TIPOS[e.tipo], titulo: e.titulo, detalle: e.detalle || null })) };
      }
      case 'liquidez_pesos': return liquidezPesos();
      case 'liquidez_mundo': return liquidezMundo();
      default: return { error: `Dato desconocido: ${p.dato}` };
    }
  }

  function cotizaciones({ simbolos, panel, orden = 'suben', cantidad = 10 }) {
    const out = {};
    const fila = (tipo, f) => ({ simbolo: f.sym, nombre: empresaDe(tipo, f.sym) || App.nombreSym(tipo, f.sym), precio: sig(f.precio), var_dia_pct: red(f.var), monto_operado: f.monto ? Math.round(f.monto) : null });
    if (Array.isArray(simbolos) && simbolos.length) {
      out.precios = simbolos.slice(0, 20).map((s) => {
        const q = String(s).trim();
        const enc = resolver(q);
        if (!enc) return { simbolo: q, error: noEncontrado(q) };
        const c = App.cotizacion(enc.tipo, enc.sym);
        return c ? { ...fila(enc.tipo, { ...c, sym: enc.sym }), tipo: App.NOMBRE_TIPO[enc.tipo] } : { simbolo: enc.sym, error: 'sin cotización ahora' };
      });
    }
    if (panel) {
      const todos = (App.estado.paneles[panel] || []).filter((f) => f.precio > 0);
      // En BYMA muchos papeles casi no operan y muestran saltos falsos (+386% sin
      // una sola operacion), y cada uno esta repetido en dolares (D y C). Para el
      // ranking quedan los que operaron de verdad, una sola vez.
      const byma = ['stocks', 'cedears', 'bonds', 'letras', 'ons'].includes(panel);
      const syms = new Set(todos.map((f) => f.sym));
      // en ONs la especie en pesos termina en O y las de dolares cambian esa letra por D o C
      const duplicado = (s) => /[DC]$/.test(s) && (syms.has(s.slice(0, -1)) || (panel === 'ons' && syms.has(s.slice(0, -1) + 'O')));
      const conMonto = byma ? todos.filter((f) => f.monto > 0 && !duplicado(f.sym)) : todos;
      const montos = conMonto.map((f) => f.monto || 0).sort((a, b) => a - b);
      const piso = byma && orden !== 'monto' && montos.length > 40 ? montos[Math.floor(montos.length / 2)] : 0;
      const l = conMonto.filter((f) => (f.monto || 0) >= piso);
      if (byma && !l.length) return { error: 'Todavía no hay operaciones hoy en ese panel (antes de la apertura, feriado o fin de semana).' };
      const ord = { suben: (a, b) => (b.var ?? -1e9) - (a.var ?? -1e9), bajan: (a, b) => (a.var ?? 1e9) - (b.var ?? 1e9), monto: (a, b) => (b.monto || 0) - (a.monto || 0) }[orden] || ((a, b) => b.var - a.var);
      const n = Math.max(1, Math.min(25, cantidad | 0 || 10));
      out.panel = panel; out.orden = orden; out.papeles_considerados = l.length;
      if (piso) out.criterio = 'sólo papeles que operaron hoy por encima de la mediana del panel, sin repetir las especies en dólares';
      out.ranking = [...l].sort(ord).slice(0, n).map((f) => fila(panel, f));
    }
    if (!out.precios && !out.ranking) return { error: 'Pasá simbolos o panel.' };
    out.nota = 'Precios con demora (data912/BYMA; cripto de Binance; mundo de Hyperliquid).';
    return out;
  }

  const NOMBRE_VISTA = { laboratorio: 'Estrategias', scripts: 'Scripts', grafico: 'el gráfico' };
  function abrirVista({ vista }) {
    if (vista === 'grafico') { cerrarMercado(); return { ok: true }; }
    const pest = Mercado.PESTANAS.find(([id]) => id === vista);
    if (pest) { acciones.push({ esp: vista, nombre: `Abrir ${pest[1]}` }); return { ok: true, nota: `Le dejé al usuario un botón para abrir "${pest[1]}" debajo de tu respuesta.` }; }
    if (vista === 'laboratorio' || vista === 'scripts') { acciones.push({ lat: vista === 'laboratorio' ? 'lab' : 'scripts', nombre: `Ir a ${NOMBRE_VISTA[vista]}` }); return { ok: true, nota: `Le dejé un botón para ir a la pestaña ${NOMBRE_VISTA[vista]}.` }; }
    return { error: `Vista desconocida: ${vista}` };
  }

  const HERRAMIENTAS = {
    ver_grafico: verGrafico, cargar_instrumento: cargarInstrumento, configurar_grafico: configurarGrafico, indicador,
    analisis_tecnico: analisisTecnico, plan_en_grafico: planEnGrafico, dibujar, comparar_instrumentos: compararInstrumentos, crear_alerta: crearAlerta,
    probar_estrategia: probarEstrategia, comparar_estrategias: compararEstrategias, aplicar_script: aplicarScript,
    mercado_argentino: mercadoArgentino, cotizaciones, abrir_vista: abrirVista,
  };

  const ETQ_ANALISIS = {
    resumen: 'Armo el resumen técnico', soportes: 'Marco soportes y resistencias', tendencia: 'Trazo la tendencia', fibonacci: 'Marco Fibonacci',
    hch: 'Busco hombro-cabeza-hombro', hch_invertido: 'Busco HCH invertido', doble: 'Busco dobles techos y pisos', triple: 'Busco triples techos y pisos',
    figuras: 'Busco triángulos, cuñas y canales', bandera: 'Busco banderas', taza: 'Busco taza con asa', armonicos: 'Busco patrones armónicos',
    velas: 'Busco patrones de velas', divergencias: 'Busco divergencias con el RSI', gaps: 'Busco gaps', cruces: 'Marco cruces de medias',
    perfil: 'Agrego el perfil de volumen', ichimoku: 'Leo Ichimoku', limpiar: 'Limpio el gráfico',
  };
  const ETQ_DATO = {
    dolares: 'las cotizaciones del dólar', inflacion: 'la inflación', riesgo_pais: 'el riesgo país', tasa_plazo_fijo: 'la tasa de plazo fijo',
    bonos_soberanos: 'los bonos soberanos', bono: 'el bono', curva_pesos: 'la curva en pesos', donde_rinde: 'dónde rinde más',
    calendario: 'el calendario', liquidez_pesos: 'la liquidez en pesos', liquidez_mundo: 'la liquidez global',
  };
  function etiqueta(nombre, i) {
    switch (nombre) {
      case 'ver_grafico': return 'Miro el gráfico';
      case 'cargar_instrumento': return `Abro ${i.busqueda || 'el instrumento'}`;
      case 'configurar_grafico': return 'Ajusto el gráfico';
      case 'indicador': return `${i.accion === 'quitar' ? 'Saco' : 'Agrego'} ${Indicadores.porId[i.id]?.nombre || i.id}`;
      case 'analisis_tecnico': return ETQ_ANALISIS[i.tipo] || 'Analizo el gráfico';
      case 'probar_estrategia': return `Pruebo la estrategia ${(Estrategias.PRESETS.find((p) => p.id === i.preset) || {}).nombre || 'a medida'}`;
      case 'comparar_estrategias': return 'Comparo estrategias';
      case 'plan_en_grafico': return i.tipo === 'todos' ? 'Busco qué planes se pueden armar' : `Marco el plan: ${(Estrategias.PLANES[i.tipo] || '').toLowerCase()}`;
      case 'dibujar': return 'Dibujo en el gráfico';
      case 'comparar_instrumentos': return i.accion === 'ratio' ? 'Armo el ratio' : i.accion === 'quitar' ? 'Saco la comparación' : 'Comparo en el gráfico';
      case 'crear_alerta': return 'Creo la alerta';
      case 'aplicar_script': return 'Escribo y aplico un Obol Script';
      case 'mercado_argentino': return `Leo ${ETQ_DATO[i.dato] || 'datos de mercado'}`;
      case 'cotizaciones': return 'Busco cotizaciones';
      case 'abrir_vista': return 'Preparo un acceso directo';
      default: return nombre;
    }
  }

  // Los precios de todos los paneles llegan juntos, unos segundos despues de
  // abrir la pagina. Sin esperarlos, un papel que existe parece no existir.
  async function preciosListos(maximo = 20000) {
    const hasta = Date.now() + maximo;
    while (App.estado.sinPaneles === undefined && Date.now() < hasta) await new Promise((r) => setTimeout(r, 200));
  }
  const USA_PRECIOS = new Set(['ver_grafico', 'cargar_instrumento', 'cotizaciones', 'mercado_argentino', 'comparar_instrumentos', 'comparar_estrategias', 'crear_alerta', 'plan_en_grafico', 'probar_estrategia']);
  for (const n of USA_PRECIOS) {
    const f = HERRAMIENTAS[n];
    HERRAMIENTAS[n] = async (i) => { await preciosListos(); return f(i); };
  }

  async function ejecutar(uso) {
    const f = HERRAMIENTAS[uso.name];
    if (!f) return { error: true, datos: { error: `Herramienta desconocida: ${uso.name}` } };
    try {
      const datos = await f(uso.input || {});
      return { error: !!(datos && datos.error), datos };
    } catch (e) {
      console.error(e);
      return { error: true, datos: { error: `Falló al ejecutar: ${e.message || e}` } };
    }
  }

  // ---------------- markdown seguro ----------------
  // Todo se escapa primero; despues se agregan solo etiquetas propias.
  const escH = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const enLinea = (s) => escH(s)
    .replace(/`([^`]+)`/g, '<code>$1</code>')
    .replace(/\*\*([^*]+)\*\*/g, '<b>$1</b>')
    .replace(/(^|[\s(])\*([^*\s][^*]*?)\*(?=[\s).,;:!?]|$)/g, '$1<i>$2</i>');
  function md(src) {
    const L = String(src).replace(/\r/g, '').split('\n');
    const out = [];
    let par = [];
    const cerrarPar = () => { if (par.length) { out.push(`<p>${par.map(enLinea).join('<br>')}</p>`); par = []; } };
    const celdas = (l) => l.trim().replace(/^\|/, '').replace(/\|$/, '').split('|').map((c) => c.trim());
    for (let i = 0; i < L.length; i++) {
      const l = L[i];
      if (/^\s*```/.test(l)) {
        cerrarPar();
        const cod = [];
        for (i++; i < L.length && !/^\s*```/.test(L[i]); i++) cod.push(L[i]);
        out.push(`<pre><code>${escH(cod.join('\n'))}</code></pre>`);
        continue;
      }
      if (/^\s*\|.*\|\s*$/.test(l) && i + 1 < L.length && /^\s*\|?\s*:?-{2,}/.test(L[i + 1])) {
        cerrarPar();
        const cab = celdas(l);
        const filas = [];
        for (i += 2; i < L.length && /^\s*\|.*\|\s*$/.test(L[i]); i++) filas.push(celdas(L[i]));
        i--;
        out.push(`<div class="ia-tabla"><table><thead><tr>${cab.map((c) => `<th>${enLinea(c)}</th>`).join('')}</tr></thead><tbody>${filas.map((f) => `<tr>${f.map((c) => `<td>${enLinea(c)}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`);
        continue;
      }
      if (/^\s*#{1,4}\s+/.test(l)) { cerrarPar(); out.push(`<h4>${enLinea(l.replace(/^\s*#{1,4}\s+/, ''))}</h4>`); continue; }
      if (/^\s*(-{3,}|\*{3,}|_{3,})\s*$/.test(l)) { cerrarPar(); out.push('<hr>'); continue; }
      if (/^\s*>\s?/.test(l)) {
        cerrarPar();
        const cita = [];
        for (; i < L.length && /^\s*>\s?/.test(L[i]); i++) cita.push(L[i].replace(/^\s*>\s?/, ''));
        i--;
        out.push(`<blockquote>${cita.filter((c) => c.trim()).map(enLinea).join('<br>')}</blockquote>`);
        continue;
      }
      const ul = /^\s*[-*•]\s+/, ol = /^\s*\d+[.)]\s+/;
      if (ul.test(l) || ol.test(l)) {
        cerrarPar();
        const tipo = ul.test(l) ? 'ul' : 'ol', re = tipo === 'ul' ? ul : ol;
        const items = [];
        for (; i < L.length && re.test(L[i]); i++) items.push(`<li>${enLinea(L[i].replace(re, ''))}</li>`);
        i--;
        out.push(`<${tipo}>${items.join('')}</${tipo}>`);
        continue;
      }
      if (!l.trim()) { cerrarPar(); continue; }
      par.push(l);
    }
    cerrarPar();
    return out.join('');
  }

  // ---------------- conversacion ----------------
  // Lo que se guarda en el historial tiene que ser valido para el proximo
  // pedido: si la respuesta se corto (o fue un rechazo), un pedido de
  // herramienta sin resultado o un mensaje vacio dejaban la charla trabada.
  function guardable(r) {
    if (r.stop_reason === 'tool_use') return r.content;
    const c = r.content.filter((b) => b.type !== 'tool_use');
    if (!c.some((b) => b.type === 'text' && b.text.trim())) return [{ type: 'text', text: r.stop_reason === 'refusal' ? '(No respondí ese pedido.)' : '(La respuesta se cortó antes de terminar.)' }];
    return c;
  }

  // Se recorta solo al empezar una pregunta y de a mucho (a la mitad del
  // tope): cada recorte obliga a releer la charla entera a precio completo.
  // Se corta siempre en una pregunta del usuario, para no separar un pedido de
  // herramienta de su resultado, y se sacan los razonamientos guardados, que
  // solo valen dentro de la charla completa.
  const esPregunta = (m) => m.role === 'user' && m.content.some((b) => b.type === 'text');
  function recortar() {
    const largo = () => JSON.stringify(hist).length;
    if (hist.length <= 50 && largo() <= 200000) return;
    while (hist.length > 25 || largo() > 100000) {
      const i = hist.findIndex((m, k) => k > 0 && esPregunta(m));
      if (i <= 0) break;
      hist = hist.slice(i);
    }
    hist = hist.map((m) => (m.role === 'assistant' ? { ...m, content: m.content.filter((b) => !/thinking/.test(b.type)) } : m)).filter((m) => m.content.length);
  }
  // La fecha, el nivel y lo que hay en pantalla van pegados a cada pregunta y
  // quedan fijos en el historial.
  function preguntaConContexto(texto) {
    const e = App.estado;
    const grafico = e.velas.length ? `${App.nombreSym(e.tipo, e.sym)} (${App.NOMBRE_TIPO[e.tipo]}), intervalo ${e.intervalo}, en ${nombreMoneda()}` : 'ningún instrumento cargado';
    return { role: 'user', content: [
      { type: 'text', text: `<contexto>Hoy es ${hoyISO()}. Nivel del usuario: ${nivel}. Gráfico abierto: ${grafico}.</contexto>` },
      { type: 'text', text: texto },
    ] };
  }

  async function llamar() {
    const headers = { 'Content-Type': 'application/json' };
    if (WEB) {
      const tok = window.ObolCuenta ? await window.ObolCuenta.token() : null;
      if (!tok) throw conCodigo('sin_sesion', 'no iniciaste sesión');
      headers.Authorization = 'Bearer ' + tok;
    } else {
      headers['X-Obol'] = '1';
    }
    const ctl = new AbortController();
    const t = setTimeout(() => ctl.abort(), 185000);
    try {
      const r = await fetch(RUTA, {
        method: 'POST', signal: ctl.signal, headers,
        body: JSON.stringify({ version: 2, messages: hist }),
      });
      const d = await r.json().catch(() => ({}));
      if (r.status === 401) throw conCodigo('sin_sesion', 'la sesión venció');
      if (r.status === 429) throw conCodigo('limite', String(d.detail || 'límite diario'));
      if (!r.ok) throw new Error(d.detalle || d.detail || d.error || `error ${r.status}`);
      if (!Array.isArray(d.content)) throw new Error('respuesta inválida');
      if (typeof d.quedan === 'number') quedan = d.quedan;
      estado(true);
      return d;
    } catch (err) {
      if (err.codigo) throw err;
      throw new Error(err.name === 'AbortError' ? 'tardó demasiado' : err.message);
    } finally { clearTimeout(t); }
  }

  function conCodigo(codigo, mensaje) {
    const e = new Error(mensaje);
    e.codigo = codigo;
    return e;
  }

  function elemento(clase, html) {
    const d = document.createElement('div');
    d.className = clase;
    d.innerHTML = html;
    $('chat').appendChild(d);
    $('chat').scrollTop = $('chat').scrollHeight;
    return d;
  }

  function bloquear(si) {
    $('pedido').disabled = si; $('form-asis').querySelector('.enviar').disabled = si;
    $('ia-nueva').disabled = si;
    if (!si) $('pedido').focus();
  }

  async function pedir(textoCrudo) {
    const texto = String(textoCrudo).trim().slice(0, 2000);
    if (!texto || ocupado) return;
    ocupado = true; bloquear(true); acciones = [];
    A.decir(`<p>${escH(texto)}</p>`, 'yo');
    recortar();
    const inicio = hist.length;
    hist.push(preguntaConContexto(texto));
    let pasos = null;
    const pensando = elemento('msj-pensando', 'Obol está pensando<i></i><i></i><i></i>');
    const mover = () => $('chat').appendChild(pensando);
    try {
      let terminado = false;
      for (let vuelta = 0; vuelta < MAX_VUELTAS && !terminado; vuelta++) {
        const r = await llamar();
        hist.push({ role: 'assistant', content: guardable(r) });
        const usos = r.content.filter((b) => b.type === 'tool_use');
        const dicho = r.content.filter((b) => b.type === 'text').map((b) => b.text).join('\n\n').trim();
        if (r.stop_reason === 'tool_use' && usos.length) {
          if (dicho) { A.decir(md(dicho)); pasos = null; }
          const resultados = [];
          for (const u of usos) {
            if (!pasos) pasos = elemento('msj-pasos', '');
            const s = document.createElement('span');
            s.textContent = etiqueta(u.name, u.input || {}) + '…';
            pasos.appendChild(s); mover();
            const res = await ejecutar(u);
            s.textContent = etiqueta(u.name, u.input || {});
            if (res.error) s.classList.add('mal');
            let contenido = JSON.stringify(res.datos ?? null);
            if (contenido.length > MAX_RESULTADO) contenido = contenido.slice(0, MAX_RESULTADO) + '… (recortado)';
            resultados.push({ type: 'tool_result', tool_use_id: u.id, content: contenido, ...(res.error ? { is_error: true } : {}) });
          }
          hist.push({ role: 'user', content: resultados });
          mover();
          continue;
        }
        terminado = true;
        pensando.remove();
        if (dicho) A.decir(md(dicho));
        if (r.stop_reason === 'max_tokens') A.decir('<p class="nota">La respuesta se cortó por largo. Pedime que siga.</p>');
        else if (r.stop_reason === 'refusal') A.decir('<p>Eso no lo puedo responder. Probá preguntarlo de otra forma.</p>');
        else if (!dicho) A.decir('<p>Listo.</p>');
      }
      if (!terminado) {
        hist.push({ role: 'assistant', content: [{ type: 'text', text: '(Corté acá: el pedido necesitaba demasiados pasos.)' }] });
        A.decir('<p>Hice muchos pasos sin terminar. Pedímelo de nuevo en partes más chicas.</p>');
      }
      if (acciones.length) {
        const vistos = new Set();
        const bots = acciones.filter((a) => { const k = a.esp || a.lat; if (vistos.has(k)) return false; vistos.add(k); return true; })
          .map((a) => `<button type="button" class="chip" ${a.esp ? `data-ia-esp="${escH(a.esp)}"` : `data-ia-lat="${escH(a.lat)}"`}>${escH(a.nombre)}</button>`).join('');
        elemento('msj-acciones asis-sugerencias', bots);
      }
    } catch (e) {
      // sin IA: se deshace este pedido del historial y responde el interprete basico
      hist = hist.slice(0, inicio);
      pensando.remove();
      if (e.codigo === 'sin_sesion') {
        estado(null);
        const habiaSesion = !!(window.ObolCuenta && window.ObolCuenta.sesion);
        A.decir((habiaSesion
          ? '<p>Tu sesión venció. Volvé a ingresar para seguir usando la IA de Obol.</p>'
          : '<p>Para usar la IA de Obol entrá con tu cuenta, la misma de la app. Son 20 preguntas por día, sin costo.</p>')
          + '<p><button type="button" class="chip" data-ia-ingresar>' + (habiaSesion ? 'Volver a ingresar' : 'Ingresar o crear cuenta') + '</button></p>'
          + '<p class="nota">Mientras tanto te responde el asistente básico:</p>');
      } else if (e.codigo === 'limite') {
        quedan = 0; estado(true);
        A.decir(`<p>${/preguntas/.test(e.message) ? 'Llegaste a las 20 preguntas de hoy.' : 'Llegaste al límite de uso de la IA por hoy.'} Mañana se renueva.</p><p class="nota">Mientras tanto te responde el asistente básico:</p>`);
      } else {
        estado(false, e.message);
        A.decir(`<p class="nota">No pude hablar con la IA de Obol (${escH(e.message)}). Te respondo con el asistente básico:</p>`);
      }
      try { A.decir(await A.interpretar(texto)); } catch (err) { console.error(err); A.decir('<p>Algo falló al analizar. Probá de nuevo.</p>'); }
    } finally {
      pensando.remove();
      ocupado = false; bloquear(false);
    }
  }

  // ---------------- interfaz ----------------
  function estado(ok, motivo) {
    const s = $('ia-estado');
    s.className = 'ia-estado' + (ok === true ? ' ok' : ok === false ? ' mal' : '');
    s.textContent = ok === false ? 'modo básico' : quedan == null ? 'IA' : `IA · ${quedan}/20`;
    s.title = ok === false ? `La IA no respondió${motivo ? ` (${motivo})` : ''}: contesta el asistente básico. Se reintenta en el próximo mensaje.`
      : quedan == null ? 'IA de Obol' : `Te quedan ${quedan} preguntas a la IA hoy`;
  }

  const SUGERENCIAS = {
    principiante: [
      'Explicame este gráfico', '¿Qué es una LECAP?', '¿Plazo fijo, FCI o LECAP para 30 días?', 'Marcame soportes y resistencias y explicame qué son',
      '¿Qué es el dólar MEP?', '¿Qué es el riesgo país?', 'Mostrame YPF en dólares', 'Probá una estrategia simple y explicámela',
    ],
    profesional: [
      'Resumen técnico y niveles clave', 'Curva en pesos: breakeven de inflación por plazo', 'Soberanos: TIR y MD, Bonares vs Globales',
      'Backtest tortugas vs supertrend con stop 8%', 'Script: ruptura de Donchian 55 con filtro ADX > 25', 'Dónde rinde $5M a 30 días',
      'Liquidez neta de la Fed vs BTC', 'Divergencias RSI y figuras en el tramo visible',
    ],
  };
  function pintarSugerencias() {
    $('sugerencias').innerHTML = SUGERENCIAS[nivel].map((s) => `<button class="chip" type="button">${escH(s)}</button>`).join('');
  }
  function saludar() {
    $('chat').innerHTML = '';
    A.decir(nivel === 'principiante'
      ? '<p>¡Hola! Soy <b>Obol</b>. Preguntame lo que quieras sobre inversiones o sobre el gráfico, y te lo explico con ejemplos. También puedo marcar cosas en el gráfico, probar estrategias y buscarte dónde rinde más tu plata.</p><p class="nota">Te doy información para que decidas vos; no es una recomendación personalizada.</p>'
      : '<p><b>Obol</b> listo. Pedime análisis técnico, backtests (presets u Obol Script), curva en pesos, soberanos, liquidez o cotizaciones. Ejecuto sobre la terminal y te devuelvo los números.</p>');
  }
  function ponerNivel(n) {
    nivel = n === 'profesional' ? 'profesional' : 'principiante';
    try { localStorage.setItem(CLAVE_NIVEL, nivel); } catch (_) { /* sin espacio */ }
    document.querySelectorAll('.ia-nivel button').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.nivel === nivel)));
    pintarSugerencias();
  }

  document.querySelector('.ia-nivel').addEventListener('click', (e) => {
    const b = e.target.closest('button[data-nivel]');
    if (!b || b.dataset.nivel === nivel) return;
    ponerNivel(b.dataset.nivel);
    if (!hist.length) saludar();
    else A.decir(`<p class="nota">Desde ahora te respondo en modo <b>${nivel}</b>.</p>`);
  });
  $('ia-nueva').addEventListener('click', () => {
    if (ocupado) return;
    hist = []; scriptsCharla.clear();
    saludar();
  });
  $('chat').addEventListener('click', (e) => {
    if (e.target.closest('[data-ia-ingresar]') && window.ObolCuenta) { window.ObolCuenta.abrirIngreso('ingresar'); return; }
    const b = e.target.closest('[data-ia-esp], [data-ia-lat]');
    if (!b) return;
    if (b.dataset.iaEsp) Mercado.abrir(b.dataset.iaEsp);
    else Lab.verPestana(b.dataset.iaLat);
  });

  ponerNivel(nivel);
  estado(null);
  saludar();
  // En la web, al abrir la terminal (o al entrar a la cuenta) se trae cuántas preguntas quedan hoy.
  if (WEB && window.ObolCuenta) {
    const traerUso = async (sesion) => {
      if (!sesion) { quedan = null; estado(null); return; }
      try {
        const r = await fetch(WEB.ia + '/uso', { headers: { Authorization: 'Bearer ' + sesion.access_token } });
        const d = r.ok ? await r.json() : null;
        if (d && typeof d.quedan === 'number') { quedan = d.quedan; estado(null); }
      } catch (_) { /* sin dato */ }
    };
    window.ObolCuenta.cuandoEste(traerUso);
    window.ObolCuenta.alCambiar(traerUso);
  }

  return { pedir, md, get nivel() { return nivel; }, ponerNivel, get historial() { return hist; }, herramientas: HERRAMIENTAS };
})();
window.ObolIA = ObolIA;
