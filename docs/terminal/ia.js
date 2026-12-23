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
  function verGrafico({ velas = 0 } = {}) {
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

  async function configurarGrafico({ moneda, escala_log, tipo, rango_dias }) {
    const hecho = [];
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

  function indicador({ accion, id, parametros }) {
    const def = Indicadores.porId[id];
    if (!def) return { error: `No existe el indicador "${id}". Ids válidos: ${Indicadores.CAT.map((d) => d.id).join(', ')}` };
    const p = {};
    for (const [k, val] of Object.entries(parametros || {})) if ((def.params || []).some((x) => x.k === k)) p[k] = val;
    if (accion === 'quitar') {
      const inst = p.n != null ? App.estado.ind.find((i) => i.id === id && i.p.n === p.n) : null;
      if (!App.tieneIndicador(id)) return { ok: true, nota: `${def.nombre} no estaba activo.` };
      App.quitarIndicador(inst ? inst.uid : id);
      return { ok: true, quitado: def.nombre };
    }
    if (!Object.keys(p).length && App.tieneIndicador(id)) return { ok: true, nota: `${def.nombre} ya estaba activo.` };
    App.agregarIndicador(id, p);
    return {
      ok: true, agregado: def.nombre, donde: def.lugar === 'panel' ? 'panel abajo del gráfico' : 'sobre el gráfico',
      parametros: { ...Indicadores.paramsPorDefecto(id), ...p },
      parametros_posibles: (def.params || []).map((x) => ({ k: x.k, nombre: x.nombre, por_defecto: x.def, ...(x.opciones ? { opciones: x.opciones } : {}) })),
    };
  }

  const ANALISIS = {
    resumen: () => H.resumen(), soportes: () => H.soportes(), tendencia: () => H.tendencia(), fibonacci: () => H.fibonacci(),
    hch: () => H.hch(false), hch_invertido: () => H.hch(true), doble: () => H.doble(), triple: () => H.triple(),
    figuras: () => H.geometricos(), bandera: () => H.bandera(), taza: () => H.taza(), armonicos: () => H.armonicos(),
    velas: () => H.velas(), divergencias: () => H.divergencias(), gaps: () => H.gaps(), perfil: () => H.perfil(), ichimoku: () => H.ichimoku(),
  };
  async function analisisTecnico({ tipo, rapida, lenta }) {
    cerrarMercado();
    if (tipo === 'limpiar') { App.dibujo.limpiar(); return { ok: true, hecho: 'Limpié los dibujos del gráfico.' }; }
    if (!App.estado.velas.length) return sinVelas();
    let html;
    if (tipo === 'cruces') {
      const r = Math.min(rapida || 50, lenta || 200), l = Math.max(rapida || 50, lenta || 200);
      html = H.cruces(r, l);
    } else if (ANALISIS[tipo]) html = ANALISIS[tipo]();
    else return { error: `Análisis desconocido: ${tipo}` };
    if (tipo === 'resumen') A.decir(html); // el medidor se ve mejor que contado
    const texto = aTexto(html);
    const nada = /^No (encontré|veo|hay)\s/.test(texto) && !/tracé|dibujé|marqué/i.test(texto.slice(0, 160));
    return { encontrado: !nada, dibujado_en_el_grafico: tipo !== 'resumen' && !nada, resultado: texto };
  }

  function metricas(res, comision) {
    const m = res.m;
    return {
      periodo_desde: iso(res.desde), periodo_hasta: iso(App.estado.velas[App.estado.velas.length - 1].time),
      velas_probadas: App.estado.velas.filter((x) => x.time >= res.desde).length,
      ...(m.cerradas < 10 ? { ojo: `sólo ${m.cerradas} operaciones cerradas: muy pocas para sacar conclusiones; un período más largo ayuda` } : {}),
      comision_por_operacion_pct: pc(comision), posicion_abierta_al_final: !!res.abierta,
      resultado_pct: pc(m.retorno), resultado_anual_pct: pc(m.anual),
      comprar_y_mantener_pct: pc(m.bh), comprar_y_mantener_anual_pct: pc(m.bhAnual),
      operaciones: m.operaciones, cerradas: m.cerradas, aciertos_pct: pc(m.aciertos, 1),
      ganancia_promedio_pct: pc(m.ganPromedio), perdida_promedio_pct: pc(m.perdPromedio),
      factor_beneficio: m.factor === Infinity ? 'infinito (sin operaciones perdedoras)' : red(m.factor),
      esperanza_por_operacion_pct: pc(m.esperanza), maxima_caida_pct: pc(m.caida), exposicion_pct: pc(m.exposicion, 1),
      sharpe: red(m.sharpe), mejor_operacion_pct: pc(m.mejor), peor_operacion_pct: pc(m.peorOp),
      duracion_promedio_velas: red(m.duracion, 1),
      ultimas_operaciones: res.ops.slice(-6).map((o) => ({ entrada: iso(o.desde), salida: iso(o.hasta), resultado_pct: pc(o.ret), motivo: { stop: 'stop', tp: 'objetivo', senal: 'señal' }[o.motivo] || o.motivo })),
    };
  }

  function probarEstrategia({ preset, stop, objetivo, medias, rsi }) {
    if (!App.estado.velas.length) return sinVelas();
    if (!Estrategias.PRESETS.some((p) => p.id === preset)) return { error: `Preset desconocido. Opciones: ${Estrategias.PRESETS.map((p) => p.id).join(', ')}` };
    cerrarMercado();
    Lab.cargarPreset(preset);
    const e = Lab.estrategia;
    if (Array.isArray(medias) && medias.length === 2) {
      const [a, b] = [Math.min(...medias), Math.max(...medias)].map((x) => Math.max(2, Math.min(400, Math.round(x))));
      for (const c of [...e.entrada, ...e.salida]) if (c.p.a != null) { c.p.a = a; c.p.b = b; }
    }
    if (Array.isArray(rsi) && rsi.length === 2) {
      for (const c of e.entrada) if (c.id.startsWith('rsi')) c.p.x = rsi[0];
      for (const c of e.salida) if (c.id.startsWith('rsi')) c.p.x = rsi[1];
    }
    $('lab-stop').value = stop ?? e.stop ?? '';
    $('lab-tp').value = objetivo ?? e.tp ?? '';
    if (medias || rsi) $('lab-preset').value = 'propia';
    const r = Lab.probar();
    if (!r) return sinVelas();
    return {
      instrumento: App.nombreSym(App.estado.tipo, App.estado.sym), estrategia: r.nombre,
      reglas: {
        compra: e.entrada.map(Estrategias.textoCond).join(' y '), venta: e.salida.map(Estrategias.textoCond).join(' o '),
        stop_pct: e.stop ?? null, objetivo_pct: e.tp ?? null,
      },
      ...metricas(r.res, r.comision),
      nota: 'Dibujé compras y ventas en el gráfico y la curva de capital abajo. El detalle está en la pestaña Estrategias.',
    };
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
    analisis_tecnico: analisisTecnico, probar_estrategia: probarEstrategia, aplicar_script: aplicarScript,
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
      case 'probar_estrategia': return `Pruebo la estrategia ${(Estrategias.PRESETS.find((p) => p.id === i.preset) || {}).nombre || i.preset}`;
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
  const USA_PRECIOS = new Set(['ver_grafico', 'cargar_instrumento', 'cotizaciones', 'mercado_argentino']);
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
