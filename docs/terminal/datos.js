// Fuentes de datos, todas gratuitas.
//  - DolarApi: cotizaciones del dolar.
//  - ArgentinaDatos: riesgo pais, inflacion e historico del CCL.
//  - data912: mercado argentino y EEUU con demora, e historicos diarios.
//  - BYMA (datos abiertos): S&P Merval e historicos que data912 no tiene.
//    Pasa por servidor.py porque no se puede leer directo desde el navegador.
//  - Binance: cripto en vivo (REST para el historico, WebSocket para el tick).
'use strict';

// Rutas del intermediario de datos: /api/... en el servidor local, o el
// endpoint de Modal cuando la terminal corre en la web (window.OBOL_WEB).
window.rutaDatos = (p) => ((window.OBOL_WEB && window.OBOL_WEB.datos) || '/api') + p;

// Todo pedido de datos tiene un tope de espera: si una fuente se queda sin
// responder (sin fallar), el pedido se corta y la pantalla muestra el error
// o el dato alternativo, en vez de quedar en "Cargando…" para siempre.
window.pedirConTope = (url, opciones = {}, ms = 15000) => {
  if (typeof AbortSignal !== 'undefined' && AbortSignal.timeout) return fetch(url, { ...opciones, signal: AbortSignal.timeout(ms) });
  const c = new AbortController();
  const t = setTimeout(() => c.abort(), ms);
  return fetch(url, { ...opciones, signal: c.signal }).finally(() => clearTimeout(t));
};

const Datos = (() => {
  const D912 = 'https://data912.com';
  const BINANCE = 'https://api.binance.com/api/v3';
  const BINANCE_WS = 'wss://stream.binance.com:9443';

  async function json(url) {
    const r = await pedirConTope(url);
    if (!r.ok) throw Object.assign(new Error(`${r.status} en ${url}`), { estado: r.status });
    return r.json();
  }

  // data912 corta cuando recibe muchos pedidos juntos (y la respuesta de
  // rechazo viene sin CORS, asi que el navegador la ve como error de red).
  // Todo pasa por esta cola: hasta 3 pedidos a la vez, reintento con espera
  // si corta, y si dos partes piden lo mismo en poco tiempo se comparte.
  const cola912 = [];
  let activos912 = 0;
  const pedidos912 = new Map();
  const turno912 = () => new Promise((r) => { if (activos912 < 3) { activos912++; r(); } else cola912.push(r); });
  const libera912 = () => { const s = cola912.shift(); if (s) s(); else activos912--; };
  // Un pedido cortado por el tope de espera no se reintenta: los reintentos son
  // para cuando data912 rechaza por exceso de pedidos, no para cuando no responde.
  const reintentable = (e) => e.name !== 'TimeoutError' && e.name !== 'AbortError' && (!e.estado || e.estado === 429 || e.estado >= 500);

  function d912(ruta, vida = 15000) {
    const url = D912 + ruta;
    const previo = pedidos912.get(url);
    if (previo && Date.now() - previo.t < vida) return previo.p;
    const p = (async () => {
      for (let intento = 0; ; intento++) {
        await turno912();
        try {
          return await json(url);
        } catch (e) {
          if (intento >= 2 || !reintentable(e)) throw e;
        } finally {
          libera912();
        }
        await new Promise((r) => setTimeout(r, 1500 * (intento + 1) ** 2));
      }
    })();
    pedidos912.set(url, { t: Date.now(), p });
    p.catch(() => pedidos912.delete(url));
    return p;
  }

  const aSegundos = (fecha) => Math.floor(Date.parse(fecha + 'T00:00:00Z') / 1000);

  // ---- Dolar y macro ----
  const dolares = () => json('https://dolarapi.com/v1/dolares');
  const riesgoPais = () => json('https://api.argentinadatos.com/v1/finanzas/indices/riesgo-pais/ultimo');
  // Cualquier serie de ArgentinaDatos ({fecha, valor}), pedida una sola vez
  // por sesion y pasada a {time, valor}. Ej.: 'finanzas/indices/inflacion'.
  const seriesAD = {};
  function serieArgDatos(ruta, campo = 'valor') {
    const k = ruta + ':' + campo;
    if (!seriesAD[k]) {
      seriesAD[k] = json(`https://api.argentinadatos.com/v1/${ruta}`)
        .then((filas) => filas.filter((f) => f[campo] != null).map((f) => ({ time: aSegundos(f.fecha), valor: f[campo] })))
        .catch((e) => { delete seriesAD[k]; throw e; });
    }
    return seriesAD[k];
  }
  async function inflacion() {
    const serie = await json('https://api.argentinadatos.com/v1/finanzas/indices/inflacion');
    const ult = serie.slice(-12);
    const interanual = (ult.reduce((acc, m) => acc * (1 + m.valor / 100), 1) - 1) * 100;
    return { mensual: serie[serie.length - 1], interanual, desde: ult[0].fecha };
  }

  // Historico del dolar CCL, para pasar precios en pesos a dolares. Se pide
  // una sola vez: son 13 años de datos.
  let cclCache = null;
  function cclHistorico() {
    if (!cclCache) {
      cclCache = json('https://api.argentinadatos.com/v1/cotizaciones/dolares/contadoconliqui')
        .then((filas) => filas.filter((f) => f.venta > 0).map((f) => ({ time: aSegundos(f.fecha), valor: f.venta })))
        .catch((e) => { cclCache = null; throw e; });
    }
    return cclCache;
  }

  // ---- Mercado argentino y EEUU (data912) ----
  // Paneles en vivo de cada pestaña. EEUU junta los ADR (las argentinas que
  // cotizan en Nueva York primero) con el resto de Wall Street.
  const RUTA_VIVO = {
    stocks: ['arg_stocks'], bonds: ['arg_bonds'], letras: ['arg_notes'], ons: ['arg_corp'],
    cedears: ['arg_cedears'], eeuu: ['usa_adrs', 'usa_stocks'],
  };
  const RUTA_HIST = { stocks: 'stocks', bonds: 'bonds', cedears: 'cedears' };

  // ---- Mercados del mundo (Hyperliquid, mercados HIP-3 del dex "xyz") ----
  // API publica y documentada, sin clave y con CORS abierto. Son contratos
  // perpetuos que siguen al indice, la materia prima o la moneda y operan
  // 24/7: el precio es el de ese contrato, no la cotizacion oficial.
  // (Idea tomada de Outliners Charts; el codigo es propio.)
  const HL = 'https://api.hyperliquid.xyz/info';
  const MUNDO = [
    ['SP500', 'S&P 500', 'Índices'], ['XYZ100', 'Nasdaq 100', 'Índices'], ['JP225', 'Nikkei 225', 'Índices'],
    ['KR200', 'KOSPI 200', 'Índices'], ['NIFTY', 'Nifty 50', 'Índices'],
    ['GOLD', 'Oro', 'Materias primas'], ['SILVER', 'Plata', 'Materias primas'], ['PLATINUM', 'Platino', 'Materias primas'],
    ['PALLADIUM', 'Paladio', 'Materias primas'], ['COPPER', 'Cobre', 'Materias primas'], ['CL', 'WTI', 'Materias primas'],
    ['BRENTOIL', 'Brent', 'Materias primas'], ['NATGAS', 'Gas natural', 'Materias primas'], ['HO', 'Gasoil', 'Materias primas'],
    ['EUR', 'EUR/USD', 'Monedas'], ['GBP', 'GBP/USD', 'Monedas'], ['JPY', 'USD/JPY', 'Monedas'],
    ['EWZ', 'EWZ Brasil', 'ETFs'], ['EWJ', 'EWJ Japón', 'ETFs'], ['EWY', 'EWY Corea', 'ETFs'], ['EWT', 'EWT Taiwán', 'ETFs'],
    ['TLT', 'TLT Bonos EE.UU.', 'ETFs'], ['XLE', 'XLE Energía', 'ETFs'], ['SMH', 'SMH Chips', 'ETFs'],
    ['KRE', 'KRE Bancos', 'ETFs'], ['XBI', 'XBI Biotech', 'ETFs'], ['URNM', 'URNM Uranio', 'ETFs'],
  ];
  const NOMBRE_MUNDO = Object.fromEntries(MUNDO.map(([s, n]) => [s, n]));
  const hlPost = (cuerpo) => pedirConTope(HL, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(cuerpo) })
    .then((r) => { if (!r.ok) throw new Error('Hyperliquid ' + r.status); return r.json(); });
  async function panelMundo() {
    const [meta, ctxs] = await hlPost({ type: 'metaAndAssetCtxs', dex: 'xyz' });
    const porNombre = new Map(meta.universe.map((u, i) => [u.name.replace(/^xyz:/, ''), { u, c: ctxs[i] }]));
    return MUNDO.map(([sym, nombre, grupo]) => {
      const x = porNombre.get(sym);
      if (!x || x.u.isDelisted) return null;
      const precio = Number(x.c.midPx ?? x.c.markPx), prev = Number(x.c.prevDayPx);
      return { sym, nombre, grupo, precio, var: prev ? (precio / prev - 1) * 100 : null, vol: Number(x.c.dayNtlVlm) || 0, monto: Number(x.c.dayNtlVlm) || 0 };
    }).filter((f) => f && f.precio > 0);
  }
  async function historicoMundo(sym) {
    const velas = await hlPost({ type: 'candleSnapshot', req: { coin: 'xyz:' + sym, interval: '1d', startTime: Date.now() - 5000 * 864e5 } });
    return conFuente(velas.map((v) => ({
      time: Math.floor(v.t / 1000), open: +v.o, high: +v.h, low: +v.l, close: +v.c, volume: +v.v || 0,
    })).filter((v) => v.close > 0), 'Hyperliquid');
  }

  async function panel(tipo) {
    if (tipo === 'mundo') return panelMundo();
    const listas = await Promise.all(RUTA_VIVO[tipo].map((r) => d912(`/live/${r}`)));
    const vistos = new Set();
    return listas.flat()
      .filter((f) => f.c > 0 && !vistos.has(f.symbol) && vistos.add(f.symbol))
      .map((f) => ({
        sym: f.symbol, precio: f.c, var: f.pct_change, vol: f.v,
        monto: (f.v || 0) * f.c, compra: f.px_bid, venta: f.px_ask,
      }));
  }

  // Historico diario. data912 tiene muchos años de acciones, bonos y CEDEARs;
  // lo que no tiene (letras, LECAPs, ONs, bonos chicos) sale de BYMA, que
  // cubre los ultimos dos años de todo lo que cotiza. BYMA pasa por el
  // servidor de la terminal porque no se puede leer directo desde el navegador.
  async function historicoAR(tipo, sym) {
    if (tipo === 'eeuu') return historicoEEUU(sym);
    if (tipo === 'mundo') return historicoMundo(sym);
    if (tipo === 'indices') return conFuente(await json(rutaDatos(`/byma/indice?sym=${encodeURIComponent(sym)}`)), 'BYMA');
    if (RUTA_HIST[tipo]) {
      const filas = await d912(`/historical/${RUTA_HIST[tipo]}/${encodeURIComponent(sym)}`).catch(() => null);
      if (Array.isArray(filas) && filas.length) { // si no tiene el ticker responde un objeto de error
        return conFuente(limpiar(filas
          .filter((f) => f.o > 0 && f.h > 0 && f.l > 0 && f.c > 0)
          .map((f) => ({
            time: aSegundos(f.date),
            open: f.o, high: Math.max(f.h, f.o, f.c), low: Math.min(f.l, f.o, f.c), close: f.c,
            volume: f.v || 0,
          }))), 'data912');
      }
    }
    return conFuente(await json(rutaDatos(`/byma/historico?sym=${encodeURIComponent(sym)}`)), 'BYMA');
  }

  // data912 da precios sin ajustar: un split (YPFD 10 a 1 en agosto de 2026)
  // aparece como una caida del 90% en un dia, y hay algun dato suelto roto.
  // 1) Un dia que se aleja mucho y al dia siguiente vuelve se descarta.
  // 2) Un salto que coincide con un split limpio (2, 3, 4, 5, 10, 20, 25, 50,
  //    100 a 1, o al reves) y se sostiene se ajusta hacia atras, como hacen
  //    las plataformas.
  const FACTORES = [2, 3, 4, 5, 10, 20, 25, 50, 100];
  function limpiar(v) {
    const ok = v.filter((x, i) => {
      if (i === 0 || i === v.length - 1) return true;
      const r = x.close / v[i - 1].close, vuelta = v[i + 1].close / v[i - 1].close;
      return !((r < 0.6 || r > 1.65) && vuelta > 0.85 && vuelta < 1.18);
    });
    for (let i = ok.length - 1; i > 0; i--) {
      const r = ok[i].open / ok[i - 1].close;
      if (r > 0.4 && r < 1.8) continue;
      const sigue = ok.slice(i, i + 5).every((x) => Math.abs(x.close / ok[i].close - 1) < 0.35);
      if (!sigue) continue;
      let f = null;
      for (const n of FACTORES) {
        const tol = n === 2 ? 0.06 : 0.15;
        if (Math.abs(r * n - 1) < tol) f = 1 / n;
        else if (Math.abs(r / n - 1) < tol) f = n;
      }
      if (!f) continue;
      for (let j = 0; j < i; j++) {
        const x = ok[j];
        ok[j] = { ...x, open: x.open * f, high: x.high * f, low: x.low * f, close: x.close * f, volume: x.volume / f };
      }
    }
    return ok;
  }
  const conFuente = (v, fuente, extra = {}) => Object.assign(Array.isArray(v) ? v : [], { fuente }, extra);

  // data912 publica solo el cierre de las acciones de EEUU.
  async function historicoEEUU(sym) {
    const d = await d912(`/historical/usa_stocks/${encodeURIComponent(sym)}`);
    if (!d || !Array.isArray(d.dates)) return conFuente([], 'data912');
    const v = d.dates.map((f, i) => {
      const c = d.prices[i];
      return { time: aSegundos(f), open: c, high: c, low: c, close: c, volume: 0 };
    }).filter((x) => x.close > 0);
    return conFuente(v, 'data912', { soloCierre: true });
  }

  // Historico de cualquier instrumento, con cache de 10 minutos: lo usan el
  // screener, la correlacion, los ratios y el multigrafico.
  const cacheHist = new Map();
  function historico(tipo, sym, intervalo = null) {
    const clave = `${tipo}:${sym}:${intervalo || ''}`;
    const g = cacheHist.get(clave);
    if (g && Date.now() - g.t < 600000) return g.p;
    const p = (tipo === 'cripto' ? velasCripto(sym, intervalo || '1d') : historicoAR(tipo, sym))
      .catch((e) => { cacheHist.delete(clave); throw e; });
    cacheHist.set(clave, { t: Date.now(), p });
    return p;
  }

  // Dolar implicito en cada especie: cuantos pesos se pagan por cada dolar
  // comprando el activo en pesos y vendiendolo en dolares.
  const cclImplicito = () => d912(`/live/ccl`);
  const mepImplicito = () => d912(`/live/mep`);
  const opciones = () => d912(`/live/arg_options`);
  // Tasa de referencia en pesos: depositos a 30 dias (serie del BCRA).
  async function tasaPesos() {
    const s = await json('https://api.argentinadatos.com/v1/finanzas/tasas/depositos30Dias');
    return s[s.length - 1];
  }

  // Indices de BYMA (por ahora el S&P Merval). Precio y variacion salen de
  // las dos ultimas velas.
  const INDICES = { M: 'S&P Merval' };
  async function panelIndices() {
    const res = await Promise.allSettled(Object.keys(INDICES).map(async (sym) => {
      const v = await historicoAR('indices', sym);
      const u = v[v.length - 1], a = v[v.length - 2];
      return { sym, precio: u.close, var: a ? (u.close / a.close - 1) * 100 : 0, vol: 0, monto: 0, fecha: u.time };
    }));
    return res.filter((r) => r.status === 'fulfilled').map((r) => r.value);
  }

  // ---- Cripto (Binance) ----
  const CRIPTOS = ['BTCUSDT', 'ETHUSDT', 'SOLUSDT', 'BNBUSDT', 'XRPUSDT', 'DOGEUSDT', 'ADAUSDT',
    'AVAXUSDT', 'LINKUSDT', 'DOTUSDT', 'TRXUSDT', 'LTCUSDT', 'USDTARS'];

  async function panelCripto() {
    const q = encodeURIComponent(JSON.stringify(CRIPTOS));
    const filas = await json(`${BINANCE}/ticker/24hr?symbols=${q}`);
    return filas.map((f) => ({
      sym: f.symbol, precio: +f.lastPrice, var: +f.priceChangePercent, vol: +f.quoteVolume,
    }));
  }

  async function velasCripto(sym, intervalo) {
    const filas = await json(`${BINANCE}/klines?symbol=${sym}&interval=${intervalo}&limit=1000`);
    return filas.map((k) => ({
      time: Math.floor(k[0] / 1000), open: +k[1], high: +k[2], low: +k[3], close: +k[4], volume: +k[5],
    }));
  }

  // Tick de todas las criptos de la lista (precio y variacion de 24 h).
  function tickerCripto(alRecibir) {
    const streams = CRIPTOS.map((s) => s.toLowerCase() + '@miniTicker').join('/');
    return conectar(`${BINANCE_WS}/stream?streams=${streams}`, (m) => {
      const d = m.data;
      if (!d) return;
      const precio = +d.c, apertura = +d.o;
      alRecibir({ sym: d.s, precio, var: apertura ? (precio / apertura - 1) * 100 : 0 });
    });
  }

  // Vela en formacion del grafico abierto.
  function velaEnVivo(sym, intervalo, alRecibir) {
    return conectar(`${BINANCE_WS}/ws/${sym.toLowerCase()}@kline_${intervalo}`, (m) => {
      const k = m.k;
      if (!k) return;
      alRecibir({
        time: Math.floor(k.t / 1000), open: +k.o, high: +k.h, low: +k.l, close: +k.c, volume: +k.v,
      });
    });
  }

  // WebSocket que se reconecta solo si se corta.
  function conectar(url, alMensaje) {
    let ws, cerrado = false, espera = 1000;
    const abrir = () => {
      ws = new WebSocket(url);
      ws.onopen = () => { espera = 1000; };
      ws.onmessage = (e) => { try { alMensaje(JSON.parse(e.data)); } catch (_) { /* mensaje raro */ } };
      ws.onclose = () => {
        if (cerrado) return;
        setTimeout(abrir, espera);
        espera = Math.min(espera * 2, 30000);
      };
    };
    abrir();
    return { cerrar: () => { cerrado = true; ws && ws.close(); } };
  }

  return {
    dolares, riesgoPais, inflacion, cclHistorico, panel, historicoAR, panelCripto, velasCripto,
    tickerCripto, velaEnVivo, panelIndices, CRIPTOS, INDICES,
    historico, cclImplicito, mepImplicito, opciones, tasaPesos, serieArgDatos,
    MUNDO, NOMBRE_MUNDO, panelMundo, historicoMundo,
  };
})();
