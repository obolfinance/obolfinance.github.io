// Catalogo de indicadores tecnicos. Cada uno declara donde se dibuja
// ('grafico' encima de las velas, 'panel' en un panel propio abajo), sus
// parametros editables y una funcion que devuelve las series a dibujar.
//
// Todas las cuentas trabajan sobre arreglos alineados con las velas: la
// posicion i del resultado corresponde a la vela i (null = todavia no hay
// datos suficientes).
'use strict';

const Indicadores = (() => {
  // ---------------- Matematica base ----------------
  const cierres = (v) => v.map((x) => x.close);
  const hl2 = (v) => v.map((x) => (x.high + x.low) / 2);
  const tipico = (v) => v.map((x) => (x.high + x.low + x.close) / 3);

  function sma(a, n) {
    const out = new Array(a.length).fill(null);
    let s = 0, cuenta = 0;
    for (let i = 0; i < a.length; i++) {
      if (a[i] == null) { s = 0; cuenta = 0; continue; }
      s += a[i]; cuenta++;
      if (cuenta > n) { s -= a[i - n]; cuenta = n; }
      if (cuenta === n) out[i] = s / n;
    }
    return out;
  }
  function ema(a, n) {
    const out = new Array(a.length).fill(null);
    const k = 2 / (n + 1);
    let prev = null, s = 0, cuenta = 0;
    for (let i = 0; i < a.length; i++) {
      if (a[i] == null) continue;
      if (prev == null) {
        s += a[i]; cuenta++;
        if (cuenta === n) { prev = s / n; out[i] = prev; }
      } else { prev = a[i] * k + prev * (1 - k); out[i] = prev; }
    }
    return out;
  }
  // media de Wilder (la que usan RSI, ATR y ADX)
  function rma(a, n) {
    const out = new Array(a.length).fill(null);
    let prev = null, s = 0, cuenta = 0;
    for (let i = 0; i < a.length; i++) {
      if (a[i] == null) continue;
      if (prev == null) {
        s += a[i]; cuenta++;
        if (cuenta === n) { prev = s / n; out[i] = prev; }
      } else { prev = (prev * (n - 1) + a[i]) / n; out[i] = prev; }
    }
    return out;
  }
  function wma(a, n) {
    const out = new Array(a.length).fill(null);
    const den = (n * (n + 1)) / 2;
    for (let i = n - 1; i < a.length; i++) {
      let s = 0, ok = true;
      for (let j = 0; j < n; j++) {
        const x = a[i - j];
        if (x == null) { ok = false; break; }
        s += x * (n - j);
      }
      if (ok) out[i] = s / den;
    }
    return out;
  }
  function desvio(a, n) {
    const m = sma(a, n);
    return a.map((_, i) => {
      if (m[i] == null) return null;
      let s = 0;
      for (let j = i - n + 1; j <= i; j++) s += (a[j] - m[i]) ** 2;
      return Math.sqrt(s / n);
    });
  }
  const maximo = (a, n) => a.map((_, i) => i < n - 1 ? null : Math.max(...a.slice(i - n + 1, i + 1)));
  const minimo = (a, n) => a.map((_, i) => i < n - 1 ? null : Math.min(...a.slice(i - n + 1, i + 1)));
  const restar = (a, b) => a.map((x, i) => x == null || b[i] == null ? null : x - b[i]);

  function rsi(v, n = 14) {
    const c = cierres(v);
    const sube = c.map((x, i) => i === 0 ? null : Math.max(x - c[i - 1], 0));
    const baja = c.map((x, i) => i === 0 ? null : Math.max(c[i - 1] - x, 0));
    const s = rma(sube, n), b = rma(baja, n);
    return s.map((x, i) => x == null ? null : b[i] === 0 ? 100 : 100 - 100 / (1 + x / b[i]));
  }
  function rangoVerdadero(v) {
    return v.map((x, i) => i === 0 ? x.high - x.low
      : Math.max(x.high - x.low, Math.abs(x.high - v[i - 1].close), Math.abs(x.low - v[i - 1].close)));
  }
  const atr = (v, n = 14) => rma(rangoVerdadero(v), n);

  function macd(v, rapida = 12, lenta = 26, senal = 9) {
    const c = cierres(v);
    const linea = restar(ema(c, rapida), ema(c, lenta));
    const sen = ema(linea, senal);
    return { linea, senal: sen, hist: restar(linea, sen) };
  }
  function estocastico(v, n = 14, suavK = 3, d = 3) {
    const hh = maximo(v.map((x) => x.high), n), ll = minimo(v.map((x) => x.low), n);
    const crudo = v.map((x, i) => hh[i] == null ? null : hh[i] === ll[i] ? 50 : (x.close - ll[i]) / (hh[i] - ll[i]) * 100);
    const k = sma(crudo, suavK);
    return { k, d: sma(k, d) };
  }
  function bollinger(v, n = 20, mult = 2) {
    const c = cierres(v), m = sma(c, n), d = desvio(c, n);
    return { medio: m, arriba: m.map((x, i) => x == null ? null : x + mult * d[i]), abajo: m.map((x, i) => x == null ? null : x - mult * d[i]) };
  }
  function adx(v, n = 14) {
    const mas = v.map((x, i) => {
      if (i === 0) return null;
      const up = x.high - v[i - 1].high, dn = v[i - 1].low - x.low;
      return up > dn && up > 0 ? up : 0;
    });
    const menos = v.map((x, i) => {
      if (i === 0) return null;
      const up = x.high - v[i - 1].high, dn = v[i - 1].low - x.low;
      return dn > up && dn > 0 ? dn : 0;
    });
    const tr = rma(rangoVerdadero(v).map((x, i) => i === 0 ? null : x), n);
    const pdi = rma(mas, n).map((x, i) => x == null || !tr[i] ? null : 100 * x / tr[i]);
    const mdi = rma(menos, n).map((x, i) => x == null || !tr[i] ? null : 100 * x / tr[i]);
    const dx = pdi.map((x, i) => x == null || mdi[i] == null || x + mdi[i] === 0 ? null : 100 * Math.abs(x - mdi[i]) / (x + mdi[i]));
    return { pdi, mdi, adx: rma(dx, n) };
  }
  function supertrend(v, n = 10, mult = 3) {
    const a = atr(v, n), med = hl2(v);
    const linea = new Array(v.length).fill(null), dir = new Array(v.length).fill(null);
    let finArriba = null, finAbajo = null, d = 1;
    for (let i = 0; i < v.length; i++) {
      if (a[i] == null) continue;
      const arriba = med[i] + mult * a[i], abajo = med[i] - mult * a[i];
      const cPrev = i > 0 ? v[i - 1].close : v[i].close;
      finArriba = finArriba == null || arriba < finArriba || cPrev > finArriba ? arriba : finArriba;
      finAbajo = finAbajo == null || abajo > finAbajo || cPrev < finAbajo ? abajo : finAbajo;
      if (d === 1 && v[i].close < finAbajo) d = -1;
      else if (d === -1 && v[i].close > finArriba) d = 1;
      dir[i] = d;
      linea[i] = d === 1 ? finAbajo : finArriba;
    }
    return { linea, dir };
  }
  function sar(v, paso = 0.02, tope = 0.2) {
    const out = new Array(v.length).fill(null), dir = new Array(v.length).fill(null);
    if (v.length < 3) return { valor: out, dir };
    let alza = v[1].close >= v[0].close;
    let s = alza ? v[0].low : v[0].high, ep = alza ? v[1].high : v[1].low, af = paso;
    for (let i = 1; i < v.length; i++) {
      s = s + af * (ep - s);
      if (alza) {
        s = Math.min(s, v[i - 1].low, i > 1 ? v[i - 2].low : v[i - 1].low);
        if (v[i].low < s) { alza = false; s = ep; ep = v[i].low; af = paso; }
        else if (v[i].high > ep) { ep = v[i].high; af = Math.min(af + paso, tope); }
      } else {
        s = Math.max(s, v[i - 1].high, i > 1 ? v[i - 2].high : v[i - 1].high);
        if (v[i].high > s) { alza = true; s = ep; ep = v[i].high; af = paso; }
        else if (v[i].low < ep) { ep = v[i].low; af = Math.min(af + paso, tope); }
      }
      out[i] = s; dir[i] = alza ? 1 : -1;
    }
    return { valor: out, dir };
  }
  function ichimoku(v, t = 9, k = 26, b = 52) {
    const h = v.map((x) => x.high), l = v.map((x) => x.low);
    // punto medio entre el maximo y el minimo de las ultimas n velas
    const mid = (n) => { const hh = maximo(h, n), ll = minimo(l, n); return hh.map((x, i) => x == null ? null : (x + ll[i]) / 2); };
    const tenkan = mid(t), kijun = mid(k), spanB = mid(b);
    const spanA = tenkan.map((x, i) => x == null || kijun[i] == null ? null : (x + kijun[i]) / 2);
    return { tenkan, kijun, spanA, spanB, desplazamiento: k };
  }
  function obv(v) {
    let acc = 0;
    return v.map((x, i) => {
      if (i > 0) acc += x.close > v[i - 1].close ? x.volume : x.close < v[i - 1].close ? -x.volume : 0;
      return acc;
    });
  }
  const multiplicadorAD = (x) => x.high === x.low ? 0 : ((x.close - x.low) - (x.high - x.close)) / (x.high - x.low);
  function acumDist(v) {
    let acc = 0;
    return v.map((x) => (acc += multiplicadorAD(x) * x.volume));
  }
  function cmf(v, n = 20) {
    const mfv = v.map((x) => multiplicadorAD(x) * x.volume), vol = v.map((x) => x.volume);
    const s1 = sma(mfv, n), s2 = sma(vol, n);
    return s1.map((x, i) => x == null || !s2[i] ? null : x / s2[i]);
  }
  function mfi(v, n = 14) {
    const tp = tipico(v);
    const pos = tp.map((x, i) => i === 0 ? null : x > tp[i - 1] ? x * v[i].volume : 0);
    const neg = tp.map((x, i) => i === 0 ? null : x < tp[i - 1] ? x * v[i].volume : 0);
    const sp = sma(pos, n), sn = sma(neg, n);
    return sp.map((x, i) => x == null ? null : sn[i] === 0 ? 100 : 100 - 100 / (1 + x / sn[i]));
  }
  function cci(v, n = 20) {
    const tp = tipico(v), m = sma(tp, n);
    return tp.map((x, i) => {
      if (m[i] == null) return null;
      let dm = 0;
      for (let j = i - n + 1; j <= i; j++) dm += Math.abs(tp[j] - m[i]);
      dm /= n;
      return dm === 0 ? 0 : (x - m[i]) / (0.015 * dm);
    });
  }
  function williams(v, n = 14) {
    const hh = maximo(v.map((x) => x.high), n), ll = minimo(v.map((x) => x.low), n);
    return v.map((x, i) => hh[i] == null || hh[i] === ll[i] ? null : (hh[i] - x.close) / (hh[i] - ll[i]) * -100);
  }
  function aroon(v, n = 25) {
    const arriba = [], abajo = [];
    for (let i = 0; i < v.length; i++) {
      if (i < n) { arriba.push(null); abajo.push(null); continue; }
      let iMax = i, iMin = i;
      for (let j = i - n; j <= i; j++) {
        if (v[j].high >= v[iMax].high) iMax = j;
        if (v[j].low <= v[iMin].low) iMin = j;
      }
      arriba.push(100 * (n - (i - iMax)) / n);
      abajo.push(100 * (n - (i - iMin)) / n);
    }
    return { arriba, abajo };
  }
  function vwap(v, reinicio) {
    let pv = 0, vol = 0, clave = null;
    return v.map((x) => {
      const k = reinicio(x.time);
      if (k !== clave) { pv = 0; vol = 0; clave = k; }
      const tp = (x.high + x.low + x.close) / 3;
      pv += tp * x.volume; vol += x.volume;
      return vol ? pv / vol : tp;
    });
  }

  // Heikin Ashi: velas "promediadas" que filtran el ruido.
  function heikinAshi(v) {
    const out = [];
    v.forEach((x, i) => {
      const close = (x.open + x.high + x.low + x.close) / 4;
      const open = i === 0 ? (x.open + x.close) / 2 : (out[i - 1].open + out[i - 1].close) / 2;
      out.push({ ...x, open, close, high: Math.max(x.high, open, close), low: Math.min(x.low, open, close) });
    });
    return out;
  }

  // ---------------- Salida para el grafico ----------------
  const aLinea = (v, a) => a.map((x, i) => x == null ? null : { time: v[i].time, value: x }).filter(Boolean);
  const C = {
    azul: '#4fc3f7', amarillo: '#f2b544', violeta: '#e879f9', indigo: '#8b8ef8', verde: '#2bc48a',
    rojo: '#f0566c', naranja: '#fb923c', gris: '#8f93bd', celeste: '#67e8f9', rosa: '#f472b6',
  };
  const linea = (datos, color, titulo, extra = {}) => ({ tipo: 'linea', datos, color, titulo, ...extra });
  const hist = (v, a, colorFn) => ({
    tipo: 'histograma',
    datos: a.map((x, i) => x == null ? null : { time: v[i].time, value: x, color: colorFn(x, i, a) }).filter(Boolean),
  });

  // tiempos hacia adelante (para la nube de Ichimoku, que se proyecta al futuro)
  function tiemposFuturos(v, n) {
    const paso = v.length > 1 ? v[v.length - 1].time - v[v.length - 2].time : 86400;
    return Array.from({ length: n }, (_, j) => v[v.length - 1].time + paso * (j + 1));
  }

  // ---- mas medias y osciladores ----
  const sumaMovil = (a, n) => sma(a, n).map((x) => x == null ? null : x * n);
  const anterior = (v) => v.map((x, i) => i === 0 ? null : v[i - 1].close);
  function dema(a, n) { const e1 = ema(a, n), e2 = ema(e1, n); return e1.map((x, i) => x == null || e2[i] == null ? null : 2 * x - e2[i]); }
  function tema(a, n) { const e1 = ema(a, n), e2 = ema(e1, n), e3 = ema(e2, n); return e1.map((x, i) => x == null || e2[i] == null || e3[i] == null ? null : 3 * x - 3 * e2[i] + e3[i]); }
  // media adaptativa de Kaufman: rapida cuando el precio va derecho, lenta cuando zigzaguea
  function kama(a, n = 10, rapida = 2, lenta = 30) {
    const out = new Array(a.length).fill(null);
    const fr = 2 / (rapida + 1), fl = 2 / (lenta + 1);
    for (let i = n; i < a.length; i++) {
      let ruido = 0;
      for (let j = i - n + 1; j <= i; j++) ruido += Math.abs(a[j] - a[j - 1]);
      const er = ruido ? Math.abs(a[i] - a[i - n]) / ruido : 0;
      const sc = (er * (fr - fl) + fl) ** 2;
      const prev = out[i - 1] ?? a[i - 1];
      out[i] = prev + sc * (a[i] - prev);
    }
    return out;
  }
  function vwma(v, n) {
    const pv = sma(v.map((x) => x.close * (x.volume || 0)), n), vol = sma(v.map((x) => x.volume || 0), n);
    return pv.map((x, i) => x == null || !vol[i] ? null : x / vol[i]);
  }
  function tsi(v, larga = 25, corta = 13) {
    const m = v.map((x, i) => i === 0 ? null : x.close - v[i - 1].close);
    const num = ema(ema(m, larga), corta), den = ema(ema(m.map((x) => x == null ? null : Math.abs(x)), larga), corta);
    return num.map((x, i) => x == null || !den[i] ? null : 100 * x / den[i]);
  }
  function ultimate(v, a = 7, b = 14, c = 28) {
    const pc = anterior(v);
    const bp = v.map((x, i) => pc[i] == null ? null : x.close - Math.min(x.low, pc[i]));
    const tr = v.map((x, i) => pc[i] == null ? null : Math.max(x.high, pc[i]) - Math.min(x.low, pc[i]));
    const prom = (n) => { const sb = sumaMovil(bp, n), st = sumaMovil(tr, n); return sb.map((x, i) => x == null || !st[i] ? null : x / st[i]); };
    const pa = prom(a), pb = prom(b), pcc = prom(c);
    return pa.map((x, i) => x == null || pb[i] == null || pcc[i] == null ? null : 100 * (4 * x + 2 * pb[i] + pcc[i]) / 7);
  }
  function vortex(v, n = 14) {
    const mas = v.map((x, i) => i === 0 ? null : Math.abs(x.high - v[i - 1].low));
    const menos = v.map((x, i) => i === 0 ? null : Math.abs(x.low - v[i - 1].high));
    const tr = rangoVerdadero(v).map((x, i) => i === 0 ? null : x);
    const sm = sumaMovil(mas, n), sn = sumaMovil(menos, n), st = sumaMovil(tr, n);
    return { mas: sm.map((x, i) => x == null || !st[i] ? null : x / st[i]), menos: sn.map((x, i) => x == null || !st[i] ? null : x / st[i]) };
  }
  // indice de "serrucho": alto = mercado lateral, bajo = tendencia
  function choppiness(v, n = 14) {
    const st = sumaMovil(rangoVerdadero(v), n);
    const hh = maximo(v.map((x) => x.high), n), ll = minimo(v.map((x) => x.low), n);
    return st.map((x, i) => x == null || hh[i] == null || hh[i] === ll[i] ? null : 100 * Math.log10(x / (hh[i] - ll[i])) / Math.log10(n));
  }

  const claveDia = (t) => Math.floor(t / 86400);
  const claveMes = (t) => { const d = new Date(t * 1000); return d.getUTCFullYear() * 12 + d.getUTCMonth(); };
  const claveAnio = (t) => new Date(t * 1000).getUTCFullYear();
  const claveSemana = (t) => Math.floor((t / 86400 + 3) / 7);

  // ---------------- Catalogo ----------------
  const CAT = [
    // ===== Tendencia (sobre el grafico) =====
    { id: 'sma', nombre: 'Media móvil simple (SMA)', cat: 'Tendencia', lugar: 'grafico', params: [{ k: 'n', nombre: 'Períodos', def: 20 }],
      corto: (p) => `SMA ${p.n}`,
      calc: (v, p, ctx) => ({ series: [linea(aLinea(v, sma(cierres(v), p.n)), ctx.color || C.amarillo)] }) },
    { id: 'ema', nombre: 'Media móvil exponencial (EMA)', cat: 'Tendencia', lugar: 'grafico', params: [{ k: 'n', nombre: 'Períodos', def: 21 }],
      corto: (p) => `EMA ${p.n}`,
      calc: (v, p, ctx) => ({ series: [linea(aLinea(v, ema(cierres(v), p.n)), ctx.color || C.celeste)] }) },
    { id: 'wma', nombre: 'Media móvil ponderada (WMA)', cat: 'Tendencia', lugar: 'grafico', params: [{ k: 'n', nombre: 'Períodos', def: 20 }],
      corto: (p) => `WMA ${p.n}`,
      calc: (v, p, ctx) => ({ series: [linea(aLinea(v, wma(cierres(v), p.n)), ctx.color || C.naranja)] }) },
    { id: 'hma', nombre: 'Media de Hull (HMA)', cat: 'Tendencia', lugar: 'grafico', params: [{ k: 'n', nombre: 'Períodos', def: 21 }],
      corto: (p) => `Hull ${p.n}`,
      calc: (v, p, ctx) => {
        const c = cierres(v);
        const crudo = restar(wma(c, Math.round(p.n / 2)).map((x) => x == null ? null : 2 * x), wma(c, p.n));
        return { series: [linea(aLinea(v, wma(crudo, Math.round(Math.sqrt(p.n)))), ctx.color || C.rosa)] };
      } },
    { id: 'vwap', nombre: 'VWAP (precio promedio por volumen)', cat: 'Tendencia', lugar: 'grafico', params: [],
      corto: () => 'VWAP',
      calc: (v, p, ctx) => {
        const reinicio = ctx.intradiario ? claveDia : claveAnio;
        return { series: [linea(aLinea(v, vwap(v, reinicio)), C.violeta, null, { ancho: 2 })] };
      } },
    { id: 'ichimoku', nombre: 'Nube de Ichimoku', cat: 'Tendencia', lugar: 'grafico',
      params: [{ k: 't', nombre: 'Tenkan', def: 9 }, { k: 'k', nombre: 'Kijun', def: 26 }, { k: 'b', nombre: 'Senkou B', def: 52 }],
      corto: (p) => `Ichimoku ${p.t}/${p.k}/${p.b}`,
      calc: (v, p) => {
        const ich = ichimoku(v, p.t, p.k, p.b);
        const d = ich.desplazamiento;
        const fut = tiemposFuturos(v, d);
        const tiempos = [...v.map((x) => x.time), ...fut];
        const adelantar = (a) => a.map((x, i) => x == null ? null : { time: tiempos[i + d], value: x }).filter(Boolean);
        const chikou = v.map((x, i) => i - d < 0 ? null : { time: v[i - d].time, value: x.close }).filter(Boolean);
        return { series: [
          linea(aLinea(v, ich.tenkan), C.azul, 'Tenkan', { ancho: 1 }),
          linea(aLinea(v, ich.kijun), C.rojo, 'Kijun', { ancho: 1 }),
          linea(adelantar(ich.spanA), C.verde, 'Senkou A', { ancho: 1 }),
          linea(adelantar(ich.spanB), C.rojo, 'Senkou B', { ancho: 1, punteada: true }),
          linea(chikou, C.gris, 'Chikou', { ancho: 1 }),
        ] };
      } },
    { id: 'sar', nombre: 'SAR parabólico', cat: 'Tendencia', lugar: 'grafico',
      params: [{ k: 'paso', nombre: 'Paso', def: 0.02 }, { k: 'tope', nombre: 'Máximo', def: 0.2 }],
      corto: () => 'SAR',
      calc: (v, p) => {
        const s = sar(v, p.paso, p.tope);
        return { series: [linea(s.valor.map((x, i) => x == null ? null : { time: v[i].time, value: x, color: s.dir[i] > 0 ? C.verde : C.rojo }).filter(Boolean), C.verde, null, { puntos: true })] };
      } },
    { id: 'supertrend', nombre: 'Supertrend', cat: 'Tendencia', lugar: 'grafico',
      params: [{ k: 'n', nombre: 'ATR', def: 10 }, { k: 'mult', nombre: 'Multiplicador', def: 3 }],
      corto: (p) => `Supertrend ${p.n}/${p.mult}`,
      calc: (v, p) => {
        const s = supertrend(v, p.n, p.mult);
        return { series: [linea(s.linea.map((x, i) => x == null ? null : { time: v[i].time, value: x, color: s.dir[i] > 0 ? C.verde : C.rojo }).filter(Boolean), C.verde, null, { ancho: 2 })] };
      } },
    { id: 'regresion', nombre: 'Canal de regresión lineal', cat: 'Tendencia', lugar: 'grafico',
      params: [{ k: 'n', nombre: 'Velas', def: 100 }, { k: 'mult', nombre: 'Desvíos', def: 2 }],
      corto: (p) => `Regresión ${p.n}`,
      calc: (v, p) => {
        const n = Math.min(p.n, v.length), ini = v.length - n;
        let sx = 0, sy = 0, sxy = 0, sxx = 0;
        for (let i = 0; i < n; i++) { const y = v[ini + i].close; sx += i; sy += y; sxy += i * y; sxx += i * i; }
        const m = (n * sxy - sx * sy) / (n * sxx - sx * sx), b = (sy - m * sx) / n;
        let e = 0;
        for (let i = 0; i < n; i++) e += (v[ini + i].close - (b + m * i)) ** 2;
        const d = Math.sqrt(e / n) * p.mult;
        const tramo = (off) => [{ time: v[ini].time, value: b + off }, { time: v[v.length - 1].time, value: b + m * (n - 1) + off }];
        return { series: [linea(tramo(0), C.indigo, null, { ancho: 1 }), linea(tramo(d), C.indigo, null, { ancho: 1, punteada: true }), linea(tramo(-d), C.indigo, null, { ancho: 1, punteada: true })] };
      } },
    { id: 'pivotes', nombre: 'Puntos pivote', cat: 'Tendencia', lugar: 'grafico',
      params: [{ k: 'tipo', nombre: 'Tipo', def: 'Clásicos', opciones: ['Clásicos', 'Fibonacci', 'Camarilla'] }],
      corto: (p) => `Pivotes ${p.tipo.toLowerCase()}`,
      calc: (v, p, ctx) => {
        // periodo de referencia: dia para graficos intradiarios, mes para
        // diarios, año para semanales
        const clave = ctx.intradiario ? claveDia : ctx.semanal ? claveAnio : claveMes;
        const grupos = [];
        v.forEach((x, i) => {
          const k = clave(x.time), g = grupos[grupos.length - 1];
          if (g && g.k === k) { g.h = Math.max(g.h, x.high); g.l = Math.min(g.l, x.low); g.c = x.close; g.fin = i; }
          else grupos.push({ k, h: x.high, l: x.low, c: x.close, ini: i, fin: i });
        });
        const nombres = ['R3', 'R2', 'R1', 'P', 'S1', 'S2', 'S3'];
        const lineas = Object.fromEntries(nombres.map((n) => [n, []]));
        for (let g = 1; g < grupos.length; g++) {
          const { h, l, c } = grupos[g - 1], r = h - l, P = (h + l + c) / 3;
          let niv;
          if (p.tipo === 'Fibonacci') niv = { R3: P + r, R2: P + 0.618 * r, R1: P + 0.382 * r, P, S1: P - 0.382 * r, S2: P - 0.618 * r, S3: P - r };
          else if (p.tipo === 'Camarilla') niv = { R3: c + r * 1.1 / 4, R2: c + r * 1.1 / 6, R1: c + r * 1.1 / 12, P, S1: c - r * 1.1 / 12, S2: c - r * 1.1 / 6, S3: c - r * 1.1 / 4 };
          else niv = { R3: h + 2 * (P - l), R2: P + r, R1: 2 * P - l, P, S1: 2 * P - h, S2: P - r, S3: l - 2 * (h - P) };
          for (let i = grupos[g].ini; i <= grupos[g].fin; i++) nombres.forEach((n) => lineas[n].push({ time: v[i].time, value: niv[n] }));
        }
        const color = (n) => n === 'P' ? C.amarillo : n[0] === 'R' ? C.rojo : C.verde;
        return { series: nombres.map((n) => linea(lineas[n], color(n), n, { ancho: 1, escalon: true, etiqueta: true })) };
      } },

    // ===== Volatilidad (sobre el grafico) =====
    { id: 'bb', nombre: 'Bandas de Bollinger', cat: 'Volatilidad', lugar: 'grafico',
      params: [{ k: 'n', nombre: 'Períodos', def: 20 }, { k: 'mult', nombre: 'Desvíos', def: 2 }],
      corto: (p) => `Bollinger ${p.n}/${p.mult}`,
      calc: (v, p) => {
        const b = bollinger(v, p.n, p.mult);
        return { series: [linea(aLinea(v, b.arriba), C.indigo, null, { ancho: 1 }), linea(aLinea(v, b.medio), C.indigo, null, { ancho: 1, punteada: true }), linea(aLinea(v, b.abajo), C.indigo, null, { ancho: 1 })] };
      } },
    { id: 'keltner', nombre: 'Canal de Keltner', cat: 'Volatilidad', lugar: 'grafico',
      params: [{ k: 'n', nombre: 'Períodos', def: 20 }, { k: 'mult', nombre: 'ATR ×', def: 2 }],
      corto: (p) => `Keltner ${p.n}`,
      calc: (v, p) => {
        const m = ema(cierres(v), p.n), a = atr(v, 10);
        return { series: [
          linea(aLinea(v, m.map((x, i) => x == null || a[i] == null ? null : x + p.mult * a[i])), C.naranja, null, { ancho: 1 }),
          linea(aLinea(v, m), C.naranja, null, { ancho: 1, punteada: true }),
          linea(aLinea(v, m.map((x, i) => x == null || a[i] == null ? null : x - p.mult * a[i])), C.naranja, null, { ancho: 1 }),
        ] };
      } },
    { id: 'donchian', nombre: 'Canal de Donchian', cat: 'Volatilidad', lugar: 'grafico', params: [{ k: 'n', nombre: 'Períodos', def: 20 }],
      corto: (p) => `Donchian ${p.n}`,
      calc: (v, p) => {
        const hh = maximo(v.map((x) => x.high), p.n), ll = minimo(v.map((x) => x.low), p.n);
        return { series: [linea(aLinea(v, hh), C.celeste, null, { ancho: 1 }), linea(aLinea(v, hh.map((x, i) => x == null ? null : (x + ll[i]) / 2)), C.celeste, null, { ancho: 1, punteada: true }), linea(aLinea(v, ll), C.celeste, null, { ancho: 1 })] };
      } },
    { id: 'envolventes', nombre: 'Envolventes de media', cat: 'Volatilidad', lugar: 'grafico',
      params: [{ k: 'n', nombre: 'Períodos', def: 20 }, { k: 'pct', nombre: '%', def: 5 }],
      corto: (p) => `Envolventes ${p.n}/${p.pct}%`,
      calc: (v, p) => {
        const m = sma(cierres(v), p.n);
        return { series: [linea(aLinea(v, m.map((x) => x == null ? null : x * (1 + p.pct / 100))), C.gris, null, { ancho: 1 }), linea(aLinea(v, m.map((x) => x == null ? null : x * (1 - p.pct / 100))), C.gris, null, { ancho: 1 })] };
      } },

    // ===== Volumen =====
    { id: 'vol', nombre: 'Volumen', cat: 'Volumen', lugar: 'volumen', params: [], corto: () => 'Volumen', calc: () => ({ series: [] }) },
    { id: 'perfil', nombre: 'Perfil de volumen (lo visible)', cat: 'Volumen', lugar: 'perfil', params: [{ k: 'filas', nombre: 'Filas', def: 30 }],
      corto: () => 'Perfil de volumen', calc: () => ({ series: [] }) },
    { id: 'obv', nombre: 'On Balance Volume (OBV)', cat: 'Volumen', lugar: 'panel', params: [],
      corto: () => 'OBV', calc: (v) => ({ series: [linea(aLinea(v, obv(v)), C.celeste)] }) },
    { id: 'ad', nombre: 'Acumulación / Distribución', cat: 'Volumen', lugar: 'panel', params: [],
      corto: () => 'A/D', calc: (v) => ({ series: [linea(aLinea(v, acumDist(v)), C.naranja)] }) },
    { id: 'cmf', nombre: 'Chaikin Money Flow', cat: 'Volumen', lugar: 'panel', params: [{ k: 'n', nombre: 'Períodos', def: 20 }],
      corto: (p) => `CMF ${p.n}`, niveles: [0],
      calc: (v, p) => ({ series: [hist(v, cmf(v, p.n), (x) => x >= 0 ? 'rgba(43,196,138,.7)' : 'rgba(240,86,108,.7)')] }) },
    { id: 'mfi', nombre: 'Money Flow Index (MFI)', cat: 'Volumen', lugar: 'panel', params: [{ k: 'n', nombre: 'Períodos', def: 14 }],
      corto: (p) => `MFI ${p.n}`, niveles: [80, 20],
      calc: (v, p) => ({ series: [linea(aLinea(v, mfi(v, p.n)), C.verde)] }) },

    // ===== Momento (paneles) =====
    { id: 'rsi', nombre: 'RSI (fuerza relativa)', cat: 'Momento', lugar: 'panel', params: [{ k: 'n', nombre: 'Períodos', def: 14 }],
      corto: (p) => `RSI ${p.n}`, niveles: [70, 30],
      calc: (v, p) => ({ series: [linea(aLinea(v, rsi(v, p.n)), C.indigo)] }) },
    { id: 'macd', nombre: 'MACD', cat: 'Momento', lugar: 'panel',
      params: [{ k: 'r', nombre: 'Rápida', def: 12 }, { k: 'l', nombre: 'Lenta', def: 26 }, { k: 's', nombre: 'Señal', def: 9 }],
      corto: (p) => `MACD ${p.r}/${p.l}/${p.s}`, niveles: [0],
      calc: (v, p) => {
        const m = macd(v, p.r, p.l, p.s);
        return { series: [
          hist(v, m.hist, (x, i, a) => x >= 0 ? (i > 0 && a[i - 1] != null && x < a[i - 1] ? 'rgba(43,196,138,.45)' : 'rgba(43,196,138,.85)') : (i > 0 && a[i - 1] != null && x > a[i - 1] ? 'rgba(240,86,108,.45)' : 'rgba(240,86,108,.85)')),
          linea(aLinea(v, m.linea), C.azul, 'MACD'), linea(aLinea(v, m.senal), C.naranja, 'Señal'),
        ] };
      } },
    { id: 'estoc', nombre: 'Estocástico', cat: 'Momento', lugar: 'panel',
      params: [{ k: 'n', nombre: '%K', def: 14 }, { k: 'sk', nombre: 'Suavizado', def: 3 }, { k: 'd', nombre: '%D', def: 3 }],
      corto: (p) => `Estocástico ${p.n}/${p.sk}/${p.d}`, niveles: [80, 20],
      calc: (v, p) => { const e = estocastico(v, p.n, p.sk, p.d); return { series: [linea(aLinea(v, e.k), C.azul, '%K'), linea(aLinea(v, e.d), C.naranja, '%D')] }; } },
    { id: 'stochrsi', nombre: 'RSI estocástico', cat: 'Momento', lugar: 'panel',
      params: [{ k: 'r', nombre: 'RSI', def: 14 }, { k: 'n', nombre: 'Estocástico', def: 14 }, { k: 'k', nombre: '%K', def: 3 }, { k: 'd', nombre: '%D', def: 3 }],
      corto: (p) => `RSI estocástico ${p.r}/${p.n}`, niveles: [80, 20],
      calc: (v, p) => {
        const r = rsi(v, p.r), hh = maximo(r.map((x) => x ?? -Infinity), p.n), ll = minimo(r.map((x) => x ?? Infinity), p.n);
        const crudo = r.map((x, i) => x == null || hh[i] == null || !isFinite(hh[i]) || !isFinite(ll[i]) ? null : hh[i] === ll[i] ? 50 : (x - ll[i]) / (hh[i] - ll[i]) * 100);
        const k = sma(crudo, p.k);
        return { series: [linea(aLinea(v, k), C.azul, '%K'), linea(aLinea(v, sma(k, p.d)), C.naranja, '%D')] };
      } },
    { id: 'cci', nombre: 'CCI (canal de materias primas)', cat: 'Momento', lugar: 'panel', params: [{ k: 'n', nombre: 'Períodos', def: 20 }],
      corto: (p) => `CCI ${p.n}`, niveles: [100, -100],
      calc: (v, p) => ({ series: [linea(aLinea(v, cci(v, p.n)), C.celeste)] }) },
    { id: 'williams', nombre: 'Williams %R', cat: 'Momento', lugar: 'panel', params: [{ k: 'n', nombre: 'Períodos', def: 14 }],
      corto: (p) => `%R ${p.n}`, niveles: [-20, -80],
      calc: (v, p) => ({ series: [linea(aLinea(v, williams(v, p.n)), C.violeta)] }) },
    { id: 'roc', nombre: 'Tasa de cambio (ROC)', cat: 'Momento', lugar: 'panel', params: [{ k: 'n', nombre: 'Períodos', def: 12 }],
      corto: (p) => `ROC ${p.n}`, niveles: [0],
      calc: (v, p) => ({ series: [linea(aLinea(v, v.map((x, i) => i < p.n ? null : (x.close / v[i - p.n].close - 1) * 100)), C.amarillo)] }) },
    { id: 'ao', nombre: 'Awesome Oscillator', cat: 'Momento', lugar: 'panel', params: [],
      corto: () => 'Awesome', niveles: [0],
      calc: (v) => {
        const m = hl2(v), ao = restar(sma(m, 5), sma(m, 34));
        return { series: [hist(v, ao, (x, i, a) => i > 0 && a[i - 1] != null && x >= a[i - 1] ? 'rgba(43,196,138,.8)' : 'rgba(240,86,108,.8)')] };
      } },

    // ===== Fuerza de tendencia (paneles) =====
    { id: 'adx', nombre: 'ADX / DMI (fuerza de tendencia)', cat: 'Tendencia', lugar: 'panel', params: [{ k: 'n', nombre: 'Períodos', def: 14 }],
      corto: (p) => `ADX ${p.n}`, niveles: [25],
      calc: (v, p) => { const a = adx(v, p.n); return { series: [linea(aLinea(v, a.adx), C.amarillo, 'ADX', { ancho: 2 }), linea(aLinea(v, a.pdi), C.verde, '+DI', { ancho: 1 }), linea(aLinea(v, a.mdi), C.rojo, '−DI', { ancho: 1 })] }; } },
    { id: 'aroon', nombre: 'Aroon', cat: 'Tendencia', lugar: 'panel', params: [{ k: 'n', nombre: 'Períodos', def: 25 }],
      corto: (p) => `Aroon ${p.n}`, niveles: [70, 30],
      calc: (v, p) => { const a = aroon(v, p.n); return { series: [linea(aLinea(v, a.arriba), C.verde, 'Arriba'), linea(aLinea(v, a.abajo), C.rojo, 'Abajo')] }; } },

    // ===== Volatilidad (paneles) =====
    { id: 'atr', nombre: 'ATR (rango verdadero promedio)', cat: 'Volatilidad', lugar: 'panel', params: [{ k: 'n', nombre: 'Períodos', def: 14 }],
      corto: (p) => `ATR ${p.n}`, calc: (v, p) => ({ series: [linea(aLinea(v, atr(v, p.n)), C.naranja)] }) },
    { id: 'hv', nombre: 'Volatilidad histórica (anual %)', cat: 'Volatilidad', lugar: 'panel', params: [{ k: 'n', nombre: 'Períodos', def: 20 }],
      corto: (p) => `Volatilidad ${p.n}`,
      calc: (v, p, ctx) => {
        const r = v.map((x, i) => i === 0 ? null : Math.log(x.close / v[i - 1].close));
        const d = desvio(r.map((x) => x ?? 0), p.n).map((x, i) => i < p.n ? null : x);
        return { series: [linea(aLinea(v, d.map((x) => x == null ? null : x * Math.sqrt(ctx.porAnio) * 100)), C.rosa)] };
      } },
    { id: 'bbw', nombre: 'Ancho de Bollinger', cat: 'Volatilidad', lugar: 'panel', params: [{ k: 'n', nombre: 'Períodos', def: 20 }],
      corto: (p) => `Ancho BB ${p.n}`,
      calc: (v, p) => { const b = bollinger(v, p.n, 2); return { series: [linea(aLinea(v, b.medio.map((m, i) => m == null ? null : (b.arriba[i] - b.abajo[i]) / m * 100)), C.indigo)] }; } },

    // ===== Mas medias (sobre el grafico) =====
    { id: 'dema', nombre: 'Media exponencial doble (DEMA)', cat: 'Tendencia', lugar: 'grafico', params: [{ k: 'n', nombre: 'Períodos', def: 21 }],
      corto: (p) => `DEMA ${p.n}`,
      calc: (v, p, ctx) => ({ series: [linea(aLinea(v, dema(cierres(v), p.n)), ctx.color || C.verde)] }) },
    { id: 'tema', nombre: 'Media exponencial triple (TEMA)', cat: 'Tendencia', lugar: 'grafico', params: [{ k: 'n', nombre: 'Períodos', def: 21 }],
      corto: (p) => `TEMA ${p.n}`,
      calc: (v, p, ctx) => ({ series: [linea(aLinea(v, tema(cierres(v), p.n)), ctx.color || C.violeta)] }) },
    { id: 'kama', nombre: 'Media adaptativa de Kaufman (KAMA)', cat: 'Tendencia', lugar: 'grafico',
      params: [{ k: 'n', nombre: 'Eficiencia', def: 10 }, { k: 'r', nombre: 'Rápida', def: 2 }, { k: 'l', nombre: 'Lenta', def: 30 }],
      corto: (p) => `KAMA ${p.n}/${p.r}/${p.l}`,
      calc: (v, p, ctx) => ({ series: [linea(aLinea(v, kama(cierres(v), p.n, p.r, p.l)), ctx.color || C.amarillo, null, { ancho: 2 })] }) },
    { id: 'vwma', nombre: 'Media ponderada por volumen (VWMA)', cat: 'Volumen', lugar: 'grafico', params: [{ k: 'n', nombre: 'Períodos', def: 20 }],
      corto: (p) => `VWMA ${p.n}`,
      calc: (v, p, ctx) => ({ series: [linea(aLinea(v, vwma(v, p.n)), ctx.color || C.celeste)] }) },
    { id: 'chandelier', nombre: 'Chandelier Exit (stop por volatilidad)', cat: 'Volatilidad', lugar: 'grafico',
      params: [{ k: 'n', nombre: 'Períodos', def: 22 }, { k: 'mult', nombre: 'ATR ×', def: 3 }],
      corto: (p) => `Chandelier ${p.n}/${p.mult}`,
      calc: (v, p) => {
        const a = atr(v, p.n), hh = maximo(v.map((x) => x.high), p.n), ll = minimo(v.map((x) => x.low), p.n);
        return { series: [
          linea(aLinea(v, hh.map((x, i) => x == null || a[i] == null ? null : x - p.mult * a[i])), C.verde, 'Stop compra', { ancho: 1, escalon: true }),
          linea(aLinea(v, ll.map((x, i) => x == null || a[i] == null ? null : x + p.mult * a[i])), C.rojo, 'Stop venta', { ancho: 1, escalon: true, punteada: true }),
        ] };
      } },

    // ===== Mas osciladores (paneles) =====
    { id: 'trix', nombre: 'TRIX (triple exponencial)', cat: 'Momento', lugar: 'panel', params: [{ k: 'n', nombre: 'Períodos', def: 15 }, { k: 's', nombre: 'Señal', def: 9 }],
      corto: (p) => `TRIX ${p.n}`, niveles: [0],
      calc: (v, p) => {
        const e3 = ema(ema(ema(cierres(v), p.n), p.n), p.n);
        const t = e3.map((x, i) => x == null || i === 0 || e3[i - 1] == null ? null : (x / e3[i - 1] - 1) * 100);
        return { series: [linea(aLinea(v, t), C.celeste, 'TRIX'), linea(aLinea(v, ema(t, p.s)), C.naranja, 'Señal')] };
      } },
    { id: 'ppo', nombre: 'PPO (MACD en %)', cat: 'Momento', lugar: 'panel',
      params: [{ k: 'r', nombre: 'Rápida', def: 12 }, { k: 'l', nombre: 'Lenta', def: 26 }, { k: 's', nombre: 'Señal', def: 9 }],
      corto: (p) => `PPO ${p.r}/${p.l}/${p.s}`, niveles: [0],
      calc: (v, p) => {
        const c = cierres(v), er = ema(c, p.r), el = ema(c, p.l);
        const ppo = er.map((x, i) => x == null || !el[i] ? null : (x / el[i] - 1) * 100);
        const sen = ema(ppo, p.s), h = restar(ppo, sen);
        return { series: [hist(v, h, (x) => x >= 0 ? 'rgba(43,196,138,.7)' : 'rgba(240,86,108,.7)'), linea(aLinea(v, ppo), C.azul, 'PPO'), linea(aLinea(v, sen), C.naranja, 'Señal')] };
      } },
    { id: 'tsi', nombre: 'TSI (fuerza verdadera)', cat: 'Momento', lugar: 'panel',
      params: [{ k: 'l', nombre: 'Larga', def: 25 }, { k: 'c', nombre: 'Corta', def: 13 }, { k: 's', nombre: 'Señal', def: 7 }],
      corto: (p) => `TSI ${p.l}/${p.c}`, niveles: [25, 0, -25],
      calc: (v, p) => { const t = tsi(v, p.l, p.c); return { series: [linea(aLinea(v, t), C.verde, 'TSI'), linea(aLinea(v, ema(t, p.s)), C.rojo, 'Señal')] }; } },
    { id: 'ultimate', nombre: 'Oscilador definitivo (Ultimate)', cat: 'Momento', lugar: 'panel',
      params: [{ k: 'a', nombre: 'Corto', def: 7 }, { k: 'b', nombre: 'Medio', def: 14 }, { k: 'c', nombre: 'Largo', def: 28 }],
      corto: (p) => `Ultimate ${p.a}/${p.b}/${p.c}`, niveles: [70, 30],
      calc: (v, p) => ({ series: [linea(aLinea(v, ultimate(v, p.a, p.b, p.c)), C.violeta)] }) },
    { id: 'zscore', nombre: 'Z-score (desvíos contra la media)', cat: 'Momento', lugar: 'panel', params: [{ k: 'n', nombre: 'Períodos', def: 20 }],
      corto: (p) => `Z-score ${p.n}`, niveles: [2, 0, -2],
      calc: (v, p) => {
        const c = cierres(v), m = sma(c, p.n), d = desvio(c, p.n);
        return { series: [hist(v, c.map((x, i) => m[i] == null || !d[i] ? null : (x - m[i]) / d[i]), (x) => x >= 2 ? 'rgba(240,86,108,.85)' : x <= -2 ? 'rgba(43,196,138,.85)' : 'rgba(139,142,248,.55)')] };
      } },
    { id: 'vortex', nombre: 'Vortex (dirección de la tendencia)', cat: 'Tendencia', lugar: 'panel', params: [{ k: 'n', nombre: 'Períodos', def: 14 }],
      corto: (p) => `Vortex ${p.n}`, niveles: [1],
      calc: (v, p) => { const x = vortex(v, p.n); return { series: [linea(aLinea(v, x.mas), C.verde, 'VI+'), linea(aLinea(v, x.menos), C.rojo, 'VI−')] }; } },
    { id: 'chop', nombre: 'Choppiness (¿tendencia o lateral?)', cat: 'Tendencia', lugar: 'panel', params: [{ k: 'n', nombre: 'Períodos', def: 14 }],
      corto: (p) => `Choppiness ${p.n}`, niveles: [61.8, 38.2],
      calc: (v, p) => ({ series: [linea(aLinea(v, choppiness(v, p.n)), C.amarillo)] }) },
    { id: 'efi', nombre: 'Force Index de Elder', cat: 'Volumen', lugar: 'panel', params: [{ k: 'n', nombre: 'Períodos', def: 13 }],
      corto: (p) => `Force Index ${p.n}`, niveles: [0],
      calc: (v, p) => {
        const f = ema(v.map((x, i) => i === 0 ? null : (x.close - v[i - 1].close) * (x.volume || 0)), p.n);
        return { series: [hist(v, f, (x) => x >= 0 ? 'rgba(43,196,138,.7)' : 'rgba(240,86,108,.7)')] };
      } },
  ];

  const porId = Object.fromEntries(CAT.map((d) => [d.id, d]));
  const paramsPorDefecto = (id) => Object.fromEntries((porId[id].params || []).map((p) => [p.k, p.def]));

  return {
    CAT, porId, paramsPorDefecto, heikinAshi,
    calc: { sma, ema, rma, wma, rsi, atr, macd, estocastico, bollinger, adx, supertrend, sar, ichimoku, obv, cmf, mfi, cci, williams, aroon, maximo, minimo, cierres },
  };
})();
