// Laboratorio de estrategias. Una estrategia es:
//   entrada: TODAS estas condiciones a la vez  -> compra al cierre
//   salida:  CUALQUIERA de estas condiciones    -> vende al cierre
//   stop loss / take profit opcionales (en %, se chequean dentro de la vela)
// Solo compras (no ventas en corto), una posicion a la vez, todo el capital.
'use strict';

const Estrategias = (() => {
  const I = Indicadores.calc;
  const cruzaArriba = (a, b) => a.map((x, i) => {
    if (i === 0) return false;
    const bi = typeof b === 'number' ? b : b[i], bp = typeof b === 'number' ? b : b[i - 1];
    return x != null && a[i - 1] != null && bi != null && bp != null && a[i - 1] <= bp && x > bi;
  });
  const cruzaAbajo = (a, b) => a.map((x, i) => {
    if (i === 0) return false;
    const bi = typeof b === 'number' ? b : b[i], bp = typeof b === 'number' ? b : b[i - 1];
    return x != null && a[i - 1] != null && bi != null && bp != null && a[i - 1] >= bp && x < bi;
  });
  const media = (v, tipo, n) => tipo === 'EMA' ? I.ema(I.cierres(v), n) : I.sma(I.cierres(v), n);
  const giro = (dir, hacia) => dir.map((d, i) => i > 0 && d === hacia && dir[i - 1] === -hacia);

  // Cada condicion: texto con {param}, parametros y evaluacion -> booleano por vela.
  const CONDICIONES = [
    { id: 'rsi_menor', texto: 'RSI ({n}) menor a {x}', params: { n: 14, x: 30 }, ev: (v, p) => I.rsi(v, p.n).map((r) => r != null && r < p.x) },
    { id: 'rsi_mayor', texto: 'RSI ({n}) mayor a {x}', params: { n: 14, x: 70 }, ev: (v, p) => I.rsi(v, p.n).map((r) => r != null && r > p.x) },
    { id: 'rsi_cruza_arriba', texto: 'RSI ({n}) cruza hacia arriba el {x}', params: { n: 14, x: 30 }, ev: (v, p) => cruzaArriba(I.rsi(v, p.n), p.x) },
    { id: 'rsi_cruza_abajo', texto: 'RSI ({n}) cruza hacia abajo el {x}', params: { n: 14, x: 70 }, ev: (v, p) => cruzaAbajo(I.rsi(v, p.n), p.x) },
    { id: 'precio_sobre_media', texto: 'Precio arriba de la {tipo} {n}', params: { tipo: 'SMA', n: 200 }, ev: (v, p) => { const m = media(v, p.tipo, p.n); return v.map((x, i) => m[i] != null && x.close > m[i]); } },
    { id: 'precio_bajo_media', texto: 'Precio abajo de la {tipo} {n}', params: { tipo: 'SMA', n: 50 }, ev: (v, p) => { const m = media(v, p.tipo, p.n); return v.map((x, i) => m[i] != null && x.close < m[i]); } },
    { id: 'medias_arriba', texto: 'La {tipo} {a} cruza arriba de la {b}', params: { tipo: 'SMA', a: 20, b: 50 }, ev: (v, p) => cruzaArriba(media(v, p.tipo, p.a), media(v, p.tipo, p.b)) },
    { id: 'medias_abajo', texto: 'La {tipo} {a} cruza abajo de la {b}', params: { tipo: 'SMA', a: 20, b: 50 }, ev: (v, p) => cruzaAbajo(media(v, p.tipo, p.a), media(v, p.tipo, p.b)) },
    { id: 'macd_arriba', texto: 'MACD cruza arriba de su señal', params: {}, ev: (v) => { const m = I.macd(v); return cruzaArriba(m.linea, m.senal); } },
    { id: 'macd_abajo', texto: 'MACD cruza abajo de su señal', params: {}, ev: (v) => { const m = I.macd(v); return cruzaAbajo(m.linea, m.senal); } },
    { id: 'macd_positivo', texto: 'MACD arriba de cero', params: {}, ev: (v) => I.macd(v).linea.map((x) => x != null && x > 0) },
    { id: 'bb_bajo', texto: 'Cierra abajo de la banda inferior de Bollinger ({n})', params: { n: 20 }, ev: (v, p) => { const b = I.bollinger(v, p.n, 2); return v.map((x, i) => b.abajo[i] != null && x.close < b.abajo[i]); } },
    { id: 'bb_alto', texto: 'Cierra arriba de la banda superior de Bollinger ({n})', params: { n: 20 }, ev: (v, p) => { const b = I.bollinger(v, p.n, 2); return v.map((x, i) => b.arriba[i] != null && x.close > b.arriba[i]); } },
    { id: 'bb_media', texto: 'Cruza arriba de la media de Bollinger ({n})', params: { n: 20 }, ev: (v, p) => cruzaArriba(I.cierres(v), I.bollinger(v, p.n, 2).medio) },
    { id: 'ruptura_max', texto: 'Supera el máximo de las últimas {n} velas', params: { n: 20 }, ev: (v, p) => { const hh = I.maximo(v.map((x) => x.high), p.n); return v.map((x, i) => i > 0 && hh[i - 1] != null && x.close > hh[i - 1]); } },
    { id: 'ruptura_min', texto: 'Perfora el mínimo de las últimas {n} velas', params: { n: 10 }, ev: (v, p) => { const ll = I.minimo(v.map((x) => x.low), p.n); return v.map((x, i) => i > 0 && ll[i - 1] != null && x.close < ll[i - 1]); } },
    { id: 'estoc_arriba', texto: 'Estocástico %K cruza arriba de %D por debajo de {x}', params: { x: 20 }, ev: (v, p) => { const e = I.estocastico(v); const c = cruzaArriba(e.k, e.d); return c.map((s, i) => s && e.k[i - 1] < p.x); } },
    { id: 'estoc_abajo', texto: 'Estocástico %K cruza abajo de %D por encima de {x}', params: { x: 80 }, ev: (v, p) => { const e = I.estocastico(v); const c = cruzaAbajo(e.k, e.d); return c.map((s, i) => s && e.k[i - 1] > p.x); } },
    { id: 'st_alcista', texto: 'Supertrend ({n}, {m}) gira alcista', params: { n: 10, m: 3 }, ev: (v, p) => giro(I.supertrend(v, p.n, p.m).dir, 1) },
    { id: 'st_bajista', texto: 'Supertrend ({n}, {m}) gira bajista', params: { n: 10, m: 3 }, ev: (v, p) => giro(I.supertrend(v, p.n, p.m).dir, -1) },
    { id: 'sar_alcista', texto: 'SAR parabólico gira alcista', params: {}, ev: (v) => giro(I.sar(v).dir, 1) },
    { id: 'sar_bajista', texto: 'SAR parabólico gira bajista', params: {}, ev: (v) => giro(I.sar(v).dir, -1) },
    { id: 'adx_mayor', texto: 'ADX ({n}) mayor a {x} (hay tendencia)', params: { n: 14, x: 25 }, ev: (v, p) => I.adx(v, p.n).adx.map((x) => x != null && x > p.x) },
    { id: 'ichi_alcista', texto: 'Ichimoku: precio arriba de la nube y Tenkan > Kijun', params: {}, ev: (v) => {
      const ich = I.ichimoku(v), d = ich.desplazamiento;
      return v.map((x, i) => {
        const a = ich.spanA[i - d], b = ich.spanB[i - d];
        return i >= d && a != null && b != null && ich.tenkan[i] != null && x.close > Math.max(a, b) && ich.tenkan[i] > ich.kijun[i];
      });
    } },
    { id: 'ichi_bajista', texto: 'Ichimoku: precio entra o cae debajo de la nube', params: {}, ev: (v) => {
      const ich = I.ichimoku(v), d = ich.desplazamiento;
      return v.map((x, i) => { const a = ich.spanA[i - d], b = ich.spanB[i - d]; return i >= d && a != null && b != null && x.close < Math.max(a, b); });
    } },
    { id: 'vol_alto', texto: 'Volumen mayor a {x} veces su promedio de 20', params: { x: 1.5 }, ev: (v, p) => { const m = I.sma(v.map((x) => x.volume), 20); return v.map((x, i) => m[i] != null && m[i] > 0 && x.volume > p.x * m[i]); } },
  ];
  const condPorId = Object.fromEntries(CONDICIONES.map((c) => [c.id, c]));
  const textoCond = (c) => condPorId[c.id].texto.replace(/\{(\w+)\}/g, (_, k) => String(c.p[k]).replace('.', ','));
  const cond = (id, p = {}) => ({ id, p: { ...condPorId[id].params, ...p } });

  const PRESETS = [
    { id: 'medias', nombre: 'Cruce de medias 20/50', que: 'Seguidora de tendencia clásica.', entrada: [cond('medias_arriba')], salida: [cond('medias_abajo')] },
    { id: 'golden', nombre: 'Cruce dorado 50/200', que: 'La versión lenta: pocas operaciones, tendencias largas.', entrada: [cond('medias_arriba', { a: 50, b: 200 })], salida: [cond('medias_abajo', { a: 50, b: 200 })] },
    { id: 'rsi', nombre: 'RSI sobreventa', que: 'Compra cuando el RSI sale de sobreventa y vende al salir de sobrecompra.', entrada: [cond('rsi_cruza_arriba')], salida: [cond('rsi_cruza_abajo')] },
    { id: 'macd', nombre: 'Cruce del MACD', que: 'Entra y sale con los cruces del MACD con su señal.', entrada: [cond('macd_arriba')], salida: [cond('macd_abajo')] },
    { id: 'bollinger', nombre: 'Rebote en Bollinger', que: 'Reversión a la media: compra exageraciones a la baja y vende al volver al promedio.', entrada: [cond('bb_bajo')], salida: [cond('bb_media')], stop: 8 },
    { id: 'tortugas', nombre: 'Tortugas (Donchian 20/10)', que: 'El sistema de ruptura de los "Turtle Traders": compra máximos de 20 velas y sale con mínimos de 10.', entrada: [cond('ruptura_max')], salida: [cond('ruptura_min')] },
    { id: 'supertrend', nombre: 'Supertrend', que: 'Sigue la tendencia con un stop que se ajusta a la volatilidad.', entrada: [cond('st_alcista')], salida: [cond('st_bajista')] },
    { id: 'ichimoku', nombre: 'Ichimoku', que: 'Compra con precio arriba de la nube y Tenkan sobre Kijun; sale al volver a la nube.', entrada: [cond('ichi_alcista')], salida: [cond('ichi_bajista')] },
    { id: 'estocastico', nombre: 'Estocástico', que: 'Cruces del estocástico en zonas extremas.', entrada: [cond('estoc_arriba')], salida: [cond('estoc_abajo')] },
    { id: 'sar', nombre: 'SAR parabólico', que: 'Siempre del lado del SAR: entra cuando gira alcista y sale cuando gira bajista.', entrada: [cond('sar_alcista')], salida: [cond('sar_bajista')] },
    { id: 'tendencia_rsi', nombre: 'Tendencia + RSI', que: 'Combina filtros: solo compra caídas (RSI) dentro de una tendencia alcista (media 200).', entrada: [cond('precio_sobre_media'), cond('rsi_cruza_arriba', { x: 35 })], salida: [cond('rsi_mayor', { x: 70 })], stop: 8 },
  ];

  // ---------------- Motor ----------------
  function correr(v, est, { comision = 0.005, desde = 0, porAnio = 252 } = {}) {
    // c.serie: señales ya calculadas (por ejemplo, las de un script de Obol Script)
    const evaluar = (c) => c.serie || condPorId[c.id].ev(v, c.p);
    const E = est.entrada.map(evaluar), S = est.salida.map(evaluar);
    const stop = est.stop ? est.stop / 100 : 0, tp = est.tp ? est.tp / 100 : 0;
    let inicio = v.findIndex((x) => x.time >= desde);
    if (inicio < 0) inicio = 0;

    let dentro = false, entrada = 0, iEntrada = 0, capital = 1, capitalEntrada = 1;
    const ops = [], marcas = [], curva = [], curvaBH = [];
    let enMercado = 0;
    const cerrar = (i, precio, motivo) => {
      const r = (precio / entrada) * (1 - comision);
      capital = capitalEntrada * r;
      ops.push({ desde: v[iEntrada].time, hasta: v[i].time, entrada, salida: precio, ret: r - 1, velas: i - iEntrada, motivo });
      marcas.push({ time: v[i].time, position: 'aboveBar', color: '#f0566c', shape: 'arrowDown', text: motivo === 'stop' ? 'Stop' : motivo === 'tp' ? 'Objetivo' : 'Venta' });
      dentro = false;
    };
    for (let i = inicio; i < v.length; i++) {
      const x = v[i];
      if (dentro && i > iEntrada) {
        const pStop = entrada * (1 - stop), pTp = entrada * (1 + tp);
        if (stop && x.low <= pStop) cerrar(i, Math.min(x.open, pStop), 'stop');
        else if (tp && x.high >= pTp) cerrar(i, Math.max(x.open, pTp), 'tp');
        else if (S.some((s) => s[i])) cerrar(i, x.close, 'senal');
      }
      if (!dentro && i < v.length - 1 && E.every((e) => e[i]) && !(ops.length && ops[ops.length - 1].hasta === x.time)) {
        dentro = true; entrada = x.close; iEntrada = i;
        capitalEntrada = capital * (1 - comision);
        marcas.push({ time: x.time, position: 'belowBar', color: '#2bc48a', shape: 'arrowUp', text: 'Compra' });
      }
      if (dentro) enMercado++;
      const valor = dentro ? capitalEntrada * (x.close / entrada) : capital;
      curva.push({ time: x.time, value: valor * 100 });
      curvaBH.push({ time: x.time, value: (x.close / v[inicio].close) * 100 });
    }
    const final = curva.length ? curva[curva.length - 1].value / 100 : 1;

    // metricas
    let pico = 0, peor = 0;
    const rets = [];
    curva.forEach((p, j) => {
      pico = Math.max(pico, p.value);
      peor = Math.min(peor, p.value / pico - 1);
      if (j > 0) rets.push(p.value / curva[j - 1].value - 1);
    });
    const prom = rets.reduce((s, r) => s + r, 0) / (rets.length || 1);
    const dev = Math.sqrt(rets.reduce((s, r) => s + (r - prom) ** 2, 0) / (rets.length || 1));
    const anios = (v[v.length - 1].time - v[inicio].time) / (365.25 * 86400);
    const anual = (x) => anios > 0.25 ? Math.pow(Math.max(x, 1e-9), 1 / anios) - 1 : null;
    const ganadas = ops.filter((o) => o.ret > 0), perdidas = ops.filter((o) => o.ret <= 0);
    const sumaG = ganadas.reduce((s, o) => s + o.ret, 0), sumaP = -perdidas.reduce((s, o) => s + o.ret, 0);
    const bh = v[v.length - 1].close / v[inicio].close;
    return {
      ops, marcas, curva, curvaBH, abierta: dentro, desde: v[inicio].time,
      m: {
        retorno: final - 1, anual: anual(final), bh: bh - 1, bhAnual: anual(bh),
        operaciones: ops.length + (dentro ? 1 : 0), cerradas: ops.length, aciertos: ops.length ? ganadas.length / ops.length : null,
        ganPromedio: ganadas.length ? sumaG / ganadas.length : null,
        perdPromedio: perdidas.length ? -sumaP / perdidas.length : null,
        factor: sumaP > 0 ? sumaG / sumaP : ganadas.length ? Infinity : null,
        esperanza: ops.length ? ops.reduce((s, o) => s + o.ret, 0) / ops.length : null,
        caida: peor, exposicion: enMercado / Math.max(1, curva.length),
        sharpe: dev > 0 ? (prom / dev) * Math.sqrt(porAnio) : null,
        mejor: ops.length ? Math.max(...ops.map((o) => o.ret)) : null,
        peorOp: ops.length ? Math.min(...ops.map((o) => o.ret)) : null,
        duracion: ops.length ? ops.reduce((s, o) => s + o.velas, 0) / ops.length : null,
      },
    };
  }

  return { CONDICIONES, condPorId, PRESETS, correr, textoCond, cond };
})();
