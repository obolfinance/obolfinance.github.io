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
    { id: 'precio_cruza_arriba', texto: 'Precio cruza arriba de la {tipo} {n}', params: { tipo: 'EMA', n: 20 }, ev: (v, p) => cruzaArriba(I.cierres(v), media(v, p.tipo, p.n)) },
    { id: 'precio_cruza_abajo', texto: 'Precio cruza abajo de la {tipo} {n}', params: { tipo: 'SMA', n: 50 }, ev: (v, p) => cruzaAbajo(I.cierres(v), media(v, p.tipo, p.n)) },
    { id: 'medias_ordenadas', texto: 'La {tipo} {a} está arriba de la {b}', params: { tipo: 'SMA', a: 50, b: 200 }, ev: (v, p) => { const a = media(v, p.tipo, p.a), b = media(v, p.tipo, p.b); return a.map((x, i) => x != null && b[i] != null && x > b[i]); } },
    { id: 'lejos_abajo', texto: 'Precio {x}% o más abajo de la {tipo} {n}', params: { x: 10, tipo: 'SMA', n: 50 }, ev: (v, p) => { const m = media(v, p.tipo, p.n); return v.map((x, i) => m[i] != null && x.close <= m[i] * (1 - p.x / 100)); } },
    { id: 'cerca_max', texto: 'Precio a menos de {x}% del máximo de {n} velas', params: { x: 5, n: 250 }, ev: (v, p) => { const hh = I.maximo(v.map((x) => x.high), p.n); return v.map((x, i) => hh[i] != null && x.close >= hh[i] * (1 - p.x / 100)); } },
    { id: 'macd_negativo', texto: 'MACD abajo de cero', params: {}, ev: (v) => I.macd(v).linea.map((x) => x != null && x < 0) },
    { id: 'adx_menor', texto: 'ADX ({n}) menor a {x} (mercado lateral)', params: { n: 14, x: 20 }, ev: (v, p) => I.adx(v, p.n).adx.map((x) => x != null && x < p.x) },
    { id: 'vol_alto', texto: 'Volumen mayor a {x} veces su promedio de 20', params: { x: 1.5 }, ev: (v, p) => { const m = I.sma(v.map((x) => x.volume), 20); return v.map((x, i) => m[i] != null && m[i] > 0 && x.volume > p.x * m[i]); } },
  ];
  const condPorId = Object.fromEntries(CONDICIONES.map((c) => [c.id, c]));
  const textoCond = (c) => condPorId[c.id].texto.replace(/\{(\w+)\}/g, (_, k) => String(c.p[k]).replace('.', ','));
  const cond = (id, p = {}) => ({ id, p: { ...condPorId[id].params, ...p } });

  // Que indicador hay que ver en el grafico para entender cada condicion.
  // `solo`: que lineas del indicador (Donchian tiene techo, medio y piso).
  function trazos(c) {
    const p = c.p || {}, m = (n) => ({ id: p.tipo === 'EMA' ? 'ema' : 'sma', p: { n } });
    switch (c.id) {
      case 'rsi_menor': case 'rsi_mayor': case 'rsi_cruza_arriba': case 'rsi_cruza_abajo': return [{ id: 'rsi', p: { n: p.n } }];
      case 'precio_sobre_media': case 'precio_bajo_media': case 'precio_cruza_arriba': case 'precio_cruza_abajo': case 'lejos_abajo': return [m(p.n)];
      case 'medias_arriba': case 'medias_abajo': case 'medias_ordenadas': return [m(p.a), m(p.b)];
      case 'macd_arriba': case 'macd_abajo': case 'macd_positivo': case 'macd_negativo': return [{ id: 'macd', p: {} }];
      case 'bb_bajo': case 'bb_alto': case 'bb_media': return [{ id: 'bb', p: { n: p.n, mult: 2 } }];
      case 'ruptura_max': return [{ id: 'donchian', p: { n: p.n }, solo: 0, nombre: `Máximo de ${p.n} velas` }];
      case 'cerca_max': return [{ id: 'donchian', p: { n: p.n }, solo: 0, nombre: `Máximo de ${p.n} velas` }];
      case 'ruptura_min': return [{ id: 'donchian', p: { n: p.n }, solo: 2, nombre: `Mínimo de ${p.n} velas` }];
      case 'estoc_arriba': case 'estoc_abajo': return [{ id: 'estoc', p: {} }];
      case 'st_alcista': case 'st_bajista': return [{ id: 'supertrend', p: { n: p.n, mult: p.m } }];
      case 'sar_alcista': case 'sar_bajista': return [{ id: 'sar', p: {} }];
      case 'adx_mayor': case 'adx_menor': return [{ id: 'adx', p: { n: p.n } }];
      case 'ichi_alcista': case 'ichi_bajista': return [{ id: 'ichimoku', p: {} }];
      case 'vol_alto': return [{ id: 'vol', p: {} }];
      default: return [];
    }
  }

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
    { id: 'media200', nombre: 'Precio sobre la media de 200', que: 'La más simple de tendencia: comprado mientras el precio está arriba de la media de 200, afuera cuando está abajo.', entrada: [cond('precio_sobre_media')], salida: [cond('precio_bajo_media', { n: 200 })] },
    { id: 'pullback', nombre: 'Retroceso en tendencia', que: 'Con la media de 50 arriba de la de 200, compra cuando el precio recupera la EMA de 20 después de una baja; sale si pierde la media de 50.', entrada: [cond('medias_ordenadas'), cond('precio_cruza_arriba')], salida: [cond('precio_cruza_abajo')], stop: 8 },
    { id: 'ruptura_volumen', nombre: 'Ruptura con volumen', que: 'Compra máximos de 55 velas solo si el volumen es 1,5 veces el normal; sale con mínimos de 20.', entrada: [cond('ruptura_max', { n: 55 }), cond('vol_alto')], salida: [cond('ruptura_min', { n: 20 })] },
    { id: 'lateral', nombre: 'Rebote en mercado lateral', que: 'Solo cuando no hay tendencia (ADX bajo): compra con RSI bajo y vende al recuperarse.', entrada: [cond('adx_menor'), cond('rsi_menor', { x: 35 })], salida: [cond('rsi_mayor', { x: 60 })], stop: 6 },
  ];

  // ---------------- Motor ----------------
  function correr(v, est, { comision = 0.005, desde = 0, porAnio = 252 } = {}) {
    // c.serie: señales ya calculadas (por ejemplo, las de un script de Obol Script)
    const evaluar = (c) => c.serie || condPorId[c.id].ev(v, c.p);
    const E = est.entrada.map(evaluar), S = est.salida.map(evaluar);
    const stop = est.stop ? est.stop / 100 : 0, tp = est.tp ? est.tp / 100 : 0;
    const movil = est.movil ? est.movil / 100 : 0; // stop que sube con el maximo desde la compra
    let inicio = v.findIndex((x) => x.time >= desde);
    if (inicio < 0) inicio = 0;

    let dentro = false, entrada = 0, iEntrada = 0, tope = 0, capital = 1, capitalEntrada = 1;
    const ops = [], marcas = [], curva = [], curvaBH = [];
    let enMercado = 0;
    const cerrar = (i, precio, motivo) => {
      const r = (precio / entrada) * (1 - comision);
      capital = capitalEntrada * r;
      ops.push({ desde: v[iEntrada].time, hasta: v[i].time, entrada, salida: precio, ret: r - 1, velas: i - iEntrada, motivo });
      marcas.push({ time: v[i].time, position: 'aboveBar', color: '#f0566c', shape: 'arrowDown', text: motivo === 'stop' ? 'Stop' : motivo === 'movil' ? 'Stop móvil' : motivo === 'tp' ? 'Objetivo' : 'Venta' });
      dentro = false;
    };
    for (let i = inicio; i < v.length; i++) {
      const x = v[i];
      if (dentro && i > iEntrada) {
        // el maximo que mueve el stop es el de las velas anteriores: el de hoy
        // todavia no se conocia cuando se toco el minimo
        const pFijo = stop ? entrada * (1 - stop) : 0, pMovil = movil ? tope * (1 - movil) : 0;
        const pStop = Math.max(pFijo, pMovil), pTp = entrada * (1 + tp);
        if (pStop && x.low <= pStop) cerrar(i, Math.min(x.open, pStop), pMovil > pFijo ? 'movil' : 'stop');
        else if (tp && x.high >= pTp) cerrar(i, Math.max(x.open, pTp), 'tp');
        else if (S.some((s) => s[i])) cerrar(i, x.close, 'senal');
        else tope = Math.max(tope, x.high);
      }
      if (!dentro && i < v.length - 1 && E.length && E.every((e) => e[i]) && !(ops.length && ops[ops.length - 1].hasta === x.time)) {
        dentro = true; entrada = x.close; iEntrada = i; tope = x.close;
        capitalEntrada = capital * (1 - comision);
        marcas.push({ time: x.time, position: 'belowBar', color: '#2bc48a', shape: 'arrowUp', text: 'Compra' });
      }
      if (dentro) enMercado++;
      const valor = dentro ? capitalEntrada * (x.close / entrada) : capital;
      curva.push({ time: x.time, value: valor * 100 });
      curvaBH.push({ time: x.time, value: (x.close / v[inicio].close) * 100 });
    }
    const final = curva.length ? curva[curva.length - 1].value / 100 : 1;

    // metricas: las mismas para la estrategia y para quedarse comprado
    const riesgo = (serie) => {
      let pico = 0, peor = 0;
      const rets = [];
      serie.forEach((p, j) => {
        pico = Math.max(pico, p.value);
        peor = Math.min(peor, p.value / pico - 1);
        if (j > 0) rets.push(p.value / serie[j - 1].value - 1);
      });
      const prom = rets.reduce((s, r) => s + r, 0) / (rets.length || 1);
      const dev = Math.sqrt(rets.reduce((s, r) => s + (r - prom) ** 2, 0) / (rets.length || 1));
      return { caida: peor, sharpe: dev > 0 ? (prom / dev) * Math.sqrt(porAnio) : null };
    };
    const rEst = riesgo(curva), rBH = riesgo(curvaBH);
    // resultado de cada año calendario
    const porAnioCal = [];
    curva.forEach((p, j) => {
      const a = new Date(p.time * 1000).getUTCFullYear(), u = porAnioCal[porAnioCal.length - 1];
      if (!u || u.anio !== a) porAnioCal.push({ anio: a, e0: j ? curva[j - 1].value : 100, b0: j ? curvaBH[j - 1].value : 100, e1: p.value, b1: curvaBH[j].value });
      else { u.e1 = p.value; u.b1 = curvaBH[j].value; }
    });
    const anios = (v[v.length - 1].time - v[inicio].time) / (365.25 * 86400);
    const anual = (x) => anios > 0.25 ? Math.pow(Math.max(x, 1e-9), 1 / anios) - 1 : null;
    const ganadas = ops.filter((o) => o.ret > 0), perdidas = ops.filter((o) => o.ret <= 0);
    const sumaG = ganadas.reduce((s, o) => s + o.ret, 0), sumaP = -perdidas.reduce((s, o) => s + o.ret, 0);
    const bh = v[v.length - 1].close / v[inicio].close;
    const mejorOp = ops.length ? Math.max(...ops.map((o) => o.ret)) : null;
    const ult = v.length - 1;
    return {
      ops, marcas, curva, curvaBH, abierta: dentro, desde: v[inicio].time,
      // la posicion que quedo abierta y donde tiene hoy el stop y el objetivo
      posicion: dentro ? { desde: v[iEntrada].time, entrada, ret: v[ult].close / entrada - 1,
        stop: stop || movil ? Math.max(stop ? entrada * (1 - stop) : 0, movil ? tope * (1 - movil) : 0) : null, objetivo: tp ? entrada * (1 + tp) : null } : null,
      // que condiciones se cumplen en la ultima vela
      hoy: { entrada: E.map((e) => !!e[ult]), salida: S.map((s) => !!s[ult]) },
      anios: porAnioCal.map((a) => ({ anio: a.anio, estrategia: a.e1 / a.e0 - 1, mantener: a.b1 / a.b0 - 1 })),
      m: {
        retorno: final - 1, anual: anual(final), bh: bh - 1, bhAnual: anual(bh),
        operaciones: ops.length + (dentro ? 1 : 0), cerradas: ops.length, aciertos: ops.length ? ganadas.length / ops.length : null,
        ganPromedio: ganadas.length ? sumaG / ganadas.length : null,
        perdPromedio: perdidas.length ? -sumaP / perdidas.length : null,
        factor: sumaP > 0 ? sumaG / sumaP : ganadas.length ? Infinity : null,
        esperanza: ops.length ? ops.reduce((s, o) => s + o.ret, 0) / ops.length : null,
        caida: rEst.caida, bhCaida: rBH.caida, bhSharpe: rBH.sharpe, sinMejor: mejorOp != null ? final / (1 + mejorOp) - 1 : null, exposicion: enMercado / Math.max(1, curva.length),
        sharpe: rEst.sharpe,
        mejor: mejorOp,
        peorOp: ops.length ? Math.min(...ops.map((o) => o.ret)) : null,
        duracion: ops.length ? ops.reduce((s, o) => s + o.velas, 0) / ops.length : null,
      },
    };
  }

  // ---------------- Planes ----------------
  // Un plan es una idea clasica llevada a precios concretos de este grafico:
  // donde se activa, donde se demuestra equivocada (stop) y hasta donde
  // apunta. Todo sale de soportes, resistencias, medias y ATR; nada a ojo.
  // `v`: toda la historia; `vis`: el tramo visible (de ahi salen los niveles).
  const PLANES = {
    ruptura: 'Ruptura de resistencia', rebote: 'Rebote en soporte', retroceso: 'Retroceso a la media',
    tendencia: 'Seguir la tendencia', rango: 'Rango: de piso a techo', fibonacci: 'Retroceso de Fibonacci',
  };
  const final = (a) => { for (let i = a.length - 1; i >= 0; i--) if (a[i] != null) return a[i]; return null; };
  function plan(tipo, v, vis, { media: nMedia = 50 } = {}) {
    const c = I.cierres(v), n = v.length - 1, ult = v[n].close;
    const atr = final(I.atr(v, 14)), adx = final(I.adx(v, 14).adx), rsi = final(I.rsi(v, 14));
    const s50 = final(I.sma(c, 50)), s200 = final(I.sma(c, 200));
    const sr = Analisis.soportesResistencias(vis), R = sr.resistencias[0], S = sr.soportes[0];
    const vol20 = final(I.sma(v.map((x) => x.volume), 20));
    if (!(atr > 0)) return { tipo, nombre: PLANES[tipo], sirve: false, porque: 'El precio casi no se mueve: no hay volatilidad para armar un plan.', condiciones: [] };
    const cs = []; // condiciones que tienen que darse, con su valor de hoy
    const pide = (que, ok, valor = null) => { cs.push({ que, cumple: ok == null ? null : !!ok, valor }); return !!ok; };
    const p = { tipo, nombre: PLANES[tipo], ultimo: ult, atr, condiciones: cs, trazos: [], zona: null };
    const no = (porque) => ({ ...p, sirve: false, porque });

    if (tipo === 'ruptura') {
      p.entrada = R.precio; p.stop = R.precio - 1.5 * atr;
      p.objetivo = S.extremo && S.precio <= 0 ? null : R.precio + (R.precio - S.precio);
      p.regla = 'Se activa con un cierre arriba de la resistencia. El stop va 1,5 ATR por debajo del nivel roto; el objetivo repite hacia arriba la altura entre el soporte y la resistencia.';
      pide(R.extremo ? 'Cierre arriba del máximo del tramo' : `Cierre arriba de la resistencia (${R.toques} toques)`, ult > R.precio);
      if (vol20 > 0) pide('Volumen de la última vela mayor a 1,5 veces su promedio', v[n].volume > 1.5 * vol20, v[n].volume / vol20);
      if (s200 != null) pide('Precio arriba de la media de 200 (a favor de la tendencia larga)', ult > s200);
      p.estado = 'esperando la ruptura';
    } else if (tipo === 'rebote') {
      if (S.extremo) return no('No quedan soportes probados debajo del precio en este tramo: comprar ahí sería adivinar el piso.');
      p.entrada = S.precio; p.stop = S.precio - atr; p.objetivo = R.precio;
      p.zona = [S.precio - 0.25 * atr, S.precio + 0.5 * atr];
      p.regla = 'Se compra cerca del soporte solo si el precio llega y frena ahí. El stop va 1 ATR por debajo; el objetivo es la resistencia más cercana.';
      p.estado = pide('Precio en la zona del soporte', ult <= p.zona[1]) ? 'en la zona' : 'esperando que baje al soporte';
      if (rsi != null) pide('RSI menor a 45 (el rebote parte de debilidad)', rsi < 45, rsi);
      if (s200 != null) pide('Precio arriba de la media de 200 (a favor de la tendencia larga)', ult > s200);
    } else if (tipo === 'retroceso') {
      const serie = I.sma(c, nMedia), m = final(serie), antes = serie[n - 10];
      if (m == null) return no(`Hacen falta al menos ${nMedia} velas.`);
      p.trazos.push({ id: 'sma', p: { n: nMedia } });
      if (ult < m) return no(`El precio ya está abajo de la media de ${nMedia}: no hay una tendencia alcista a la cual subirse en un retroceso.`);
      p.entrada = m; p.stop = m - 1.5 * atr; p.objetivo = Math.max(...v.slice(-60).map((x) => x.high));
      p.zona = [m - 0.25 * atr, m + 0.5 * atr];
      p.regla = `Se espera que el precio vuelva a la media de ${nMedia} dentro de una suba. El stop va 1,5 ATR por debajo de la media; el objetivo es el último máximo (60 velas).`;
      p.estado = pide(`Precio cerca de la media de ${nMedia}`, ult <= p.zona[1]) ? 'en la zona' : 'esperando el retroceso';
      pide(`La media de ${nMedia} está subiendo`, antes != null && m > antes);
      if (s200 != null && nMedia < 200) pide('Precio arriba de la media de 200', ult > s200);
    } else if (tipo === 'tendencia') {
      p.trazos.push({ id: 'sma', p: { n: 50 } }, { id: 'chandelier', p: {} });
      const stop = Math.max(...v.slice(-22).map((x) => x.high)) - 3 * atr;
      if (stop >= ult) return no('El precio ya cayó más de 3 ATR desde el máximo de 22 velas: el stop de esta idea ya habría saltado.');
      p.entrada = ult; p.stop = stop; p.objetivo = null;
      p.regla = 'Se acompaña la tendencia sin objetivo fijo: el stop se va subiendo a 3 ATR por debajo del máximo de las últimas 22 velas (Chandelier) y se sale cuando lo toca.';
      const a = s50 != null && pide('Precio arriba de la media de 50', ult > s50);
      const b = s200 == null || pide('Media de 50 arriba de la de 200', s50 > s200);
      const d = adx != null && pide('ADX mayor a 20 (hay tendencia)', adx > 20, adx);
      p.estado = a && b && d ? 'condiciones dadas' : 'falta confirmación';
    } else if (tipo === 'rango') {
      if (S.extremo || R.extremo) return no('El precio está en un extremo del tramo: falta un techo o un piso probado para hablar de rango.');
      const alto = R.precio - S.precio;
      if (alto < 2.5 * atr) return no('El rango es demasiado angosto para la volatilidad que tiene: el ruido de un par de ruedas alcanza para tocar el stop.');
      p.entrada = S.precio + 0.1 * alto; p.stop = S.precio - atr; p.objetivo = R.precio - 0.1 * alto;
      p.zona = [S.precio, S.precio + 0.2 * alto];
      p.regla = 'Se compra en el quinto inferior del rango y se vende antes del techo. El stop va 1 ATR por debajo del piso: si lo pierde, el rango se rompió.';
      p.estado = pide('Precio en el quinto inferior del rango', ult <= p.zona[1] && ult >= S.precio) ? 'en la zona' : 'esperando que baje al piso';
      if (adx != null) pide('ADX menor a 25 (mercado lateral)', adx < 25, adx);
      pide('Piso y techo con 2 toques o más', S.toques >= 2 && R.toques >= 2);
    } else if (tipo === 'fibonacci') {
      const f = Analisis.fibonacci(vis);
      if (!f.subida) return no('El último gran tramo es de baja: los retrocesos marcarían un rebote contra la tendencia, no una compra a favor.');
      const nv = (r) => f.niveles.find((x) => x.ratio === r).precio;
      if (ult < nv(0.786)) return no('El precio ya perdió el retroceso del 78,6%: la suba quedó anulada para esta idea.');
      p.zona = [nv(0.618), nv(0.5)]; p.entrada = (nv(0.5) + nv(0.618)) / 2; p.stop = nv(0.786) - 0.25 * atr; p.objetivo = f.alto;
      p.niveles = f.niveles;
      p.regla = 'Se espera un retroceso a la zona del 50% al 61,8% de la última suba. El stop va debajo del 78,6%; el objetivo es volver al máximo.';
      p.estado = pide('Precio en la zona del 50% al 61,8%', ult <= p.zona[1] && ult >= p.zona[0]) ? 'en la zona' : ult > p.zona[1] ? 'esperando el retroceso' : 'pasó de largo la zona';
      if (s200 != null) pide('Precio arriba de la media de 200', ult > s200);
    } else return null;

    if (p.objetivo != null && p.objetivo <= p.entrada) p.objetivo = null;
    if (!(p.stop > 0) || p.stop >= p.entrada) return no('Con esta volatilidad el stop no queda en un precio posible.');
    p.riesgo = 1 - p.stop / p.entrada;
    p.beneficio = p.objetivo != null ? p.objetivo / p.entrada - 1 : null;
    p.rr = p.objetivo != null ? (p.objetivo - p.entrada) / (p.entrada - p.stop) : null;
    p.distancia = p.entrada / ult - 1;
    p.sirve = true;
    return p;
  }

  return { CONDICIONES, condPorId, PRESETS, PLANES, correr, textoCond, cond, trazos, plan };
})();
