// Motor de analisis tecnico. Todo lo que el asistente "ve" en el grafico sale
// de aca: calculos deterministas y verificables. La IA (en la version real)
// decide que herramienta usar y lo explica, pero no inventa los niveles.
//
// Las velas son { time, open, high, low, close, volume } ordenadas por tiempo.
'use strict';

const Analisis = (() => {

  // ---------- Indicadores ----------
  function sma(velas, n) {
    const out = [];
    let suma = 0;
    for (let i = 0; i < velas.length; i++) {
      suma += velas[i].close;
      if (i >= n) suma -= velas[i - n].close;
      if (i >= n - 1) out.push({ time: velas[i].time, value: suma / n });
    }
    return out;
  }

  function bollinger(velas, n = 20, k = 2) {
    const arriba = [], medio = [], abajo = [];
    for (let i = n - 1; i < velas.length; i++) {
      let s = 0;
      for (let j = i - n + 1; j <= i; j++) s += velas[j].close;
      const m = s / n;
      let v = 0;
      for (let j = i - n + 1; j <= i; j++) v += (velas[j].close - m) ** 2;
      const d = Math.sqrt(v / n);
      const t = velas[i].time;
      arriba.push({ time: t, value: m + k * d });
      medio.push({ time: t, value: m });
      abajo.push({ time: t, value: m - k * d });
    }
    return { arriba, medio, abajo };
  }

  // RSI de Wilder.
  function rsi(velas, n = 14) {
    const out = [];
    if (velas.length <= n) return out;
    let g = 0, p = 0;
    for (let i = 1; i <= n; i++) {
      const d = velas[i].close - velas[i - 1].close;
      if (d >= 0) g += d; else p -= d;
    }
    g /= n; p /= n;
    out.push({ time: velas[n].time, value: p === 0 ? 100 : 100 - 100 / (1 + g / p) });
    for (let i = n + 1; i < velas.length; i++) {
      const d = velas[i].close - velas[i - 1].close;
      g = (g * (n - 1) + Math.max(d, 0)) / n;
      p = (p * (n - 1) + Math.max(-d, 0)) / n;
      out.push({ time: velas[i].time, value: p === 0 ? 100 : 100 - 100 / (1 + g / p) });
    }
    return out;
  }

  function atr(velas, n = 14) {
    if (velas.length < 2) return 0;
    const tr = [];
    for (let i = 1; i < velas.length; i++) {
      const v = velas[i], a = velas[i - 1].close;
      tr.push(Math.max(v.high - v.low, Math.abs(v.high - a), Math.abs(v.low - a)));
    }
    const ult = tr.slice(-n);
    return ult.reduce((s, x) => s + x, 0) / ult.length;
  }

  // ---------- Pivotes (maximos y minimos locales) ----------
  // Un maximo es pivote si es el mas alto de las k velas a cada lado.
  function pivotes(velas, k) {
    const altos = [], bajos = [];
    for (let i = k; i < velas.length - k; i++) {
      let esAlto = true, esBajo = true;
      for (let j = i - k; j <= i + k; j++) {
        if (j === i) continue;
        if (velas[j].high > velas[i].high) esAlto = false;
        if (velas[j].low < velas[i].low) esBajo = false;
      }
      if (esAlto) altos.push({ i, time: velas[i].time, precio: velas[i].high });
      if (esBajo) bajos.push({ i, time: velas[i].time, precio: velas[i].low });
    }
    return { altos, bajos };
  }

  const kPara = (n) => Math.max(3, Math.min(10, Math.round(n / 45)));

  // ---------- Soportes y resistencias ----------
  // Se juntan los pivotes que caen a la misma altura (dentro de una
  // tolerancia que depende de la volatilidad) y cada grupo es un nivel. Mas
  // toques y mas recientes = nivel mas relevante.
  function soportesResistencias(velas) {
    const k = kPara(velas.length);
    const { altos, bajos } = pivotes(velas, k);
    const ultimo = velas[velas.length - 1].close;
    const tol = Math.max(atr(velas) * 0.5, ultimo * 0.008);
    const puntos = [...altos, ...bajos].sort((a, b) => a.precio - b.precio);

    // se compara contra el promedio del grupo (no contra el ultimo punto):
    // si no, una escalera de pivotes cercanos armaba un "nivel" de 20% de alto
    const grupos = [];
    for (const p of puntos) {
      const g = grupos[grupos.length - 1];
      if (g && p.precio - g.prom <= tol) {
        g.puntos.push(p);
        g.prom = g.puntos.reduce((s, x) => s + x.precio, 0) / g.puntos.length;
      } else grupos.push({ puntos: [p], prom: p.precio });
    }
    const n = velas.length;
    const niveles = grupos.map((g) => {
      const precio = g.puntos.reduce((s, p) => s + p.precio, 0) / g.puntos.length;
      const ultimoToque = Math.max(...g.puntos.map((p) => p.i));
      const puntaje = g.puntos.length + (ultimoToque / n) * 1.5;
      return { precio, toques: g.puntos.length, ultimoToque: velas[ultimoToque].time, puntaje };
    }).filter((nv) => nv.toques >= 2 || nv.puntaje > 1.9);

    const elegir = (lista, cerca) => lista
      .sort((a, b) => b.puntaje - a.puntaje).slice(0, 3)
      .sort((a, b) => Math.abs(a.precio - cerca) - Math.abs(b.precio - cerca));

    const soportes = elegir(niveles.filter((nv) => nv.precio < ultimo), ultimo);
    const resistencias = elegir(niveles.filter((nv) => nv.precio >= ultimo), ultimo);
    // Con el precio en minimos (o maximos) del tramo no queda ningun nivel de
    // ese lado; el extremo del tramo es la unica referencia que hay.
    if (!soportes.length) {
      const i = velas.reduce((m, v, j) => v.low < velas[m].low ? j : m, 0);
      soportes.push({ precio: velas[i].low, toques: 1, ultimoToque: velas[i].time, extremo: true });
    }
    if (!resistencias.length) {
      const i = velas.reduce((m, v, j) => v.high > velas[m].high ? j : m, 0);
      resistencias.push({ precio: velas[i].high, toques: 1, ultimoToque: velas[i].time, extremo: true });
    }
    return { soportes, resistencias, ultimo };
  }

  // ---------- Tendencia ----------
  // La direccion sale de una regresion sobre los cierres. La linea se traza
  // uniendo dos minimos crecientes (alcista) o dos maximos decrecientes
  // (bajista), como la dibujaria a mano un analista.
  function tendencia(velas) {
    const n = velas.length;
    let sx = 0, sy = 0, sxy = 0, sxx = 0;
    velas.forEach((v, i) => { sx += i; sy += v.close; sxy += i * v.close; sxx += i * i; });
    const pend = (n * sxy - sx * sy) / (n * sxx - sx * sx);
    const base = (sy - pend * sx) / n;
    const cambio = (pend * (n - 1)) / base * 100;
    const direccion = Math.abs(cambio) < 4 ? 'lateral' : cambio > 0 ? 'alcista' : 'bajista';

    const { altos, bajos } = pivotes(velas, kPara(n));
    let p1 = null, p2 = null;
    if (direccion !== 'bajista') {
      // ultimo minimo, y el anterior mas bajo que el
      for (let a = bajos.length - 1; a > 0 && !p2; a--) {
        for (let b = a - 1; b >= 0; b--) {
          if (bajos[b].precio < bajos[a].precio && bajos[a].i - bajos[b].i >= 5) { p1 = bajos[b]; p2 = bajos[a]; break; }
        }
      }
    } else {
      for (let a = altos.length - 1; a > 0 && !p2; a--) {
        for (let b = a - 1; b >= 0; b--) {
          if (altos[b].precio > altos[a].precio && altos[a].i - altos[b].i >= 5) { p1 = altos[b]; p2 = altos[a]; break; }
        }
      }
    }
    let linea = null;
    if (p1 && p2) {
      const m = (p2.precio - p1.precio) / (p2.i - p1.i);
      const fin = n - 1;
      linea = [
        { time: p1.time, value: p1.precio },
        { time: p2.time, value: p2.precio },
        ...(fin > p2.i ? [{ time: velas[fin].time, value: p1.precio + m * (fin - p1.i) }] : []),
      ];
      // si el precio ya cruzo la linea, la tendencia se rompio
      const valorHoy = p1.precio + m * (fin - p1.i);
      const ultimo = velas[fin].close;
      linea.rota = direccion === 'bajista' ? ultimo > valorHoy : ultimo < valorHoy;
      linea.valorHoy = valorHoy;
    } else {
      const ini = 0, fin = n - 1;
      linea = [
        { time: velas[ini].time, value: base },
        { time: velas[fin].time, value: base + pend * fin },
      ];
      linea.regresion = true;
    }
    return { direccion, cambio, linea, p1, p2 };
  }

  // ---------- Fibonacci ----------
  const RATIOS = [0, 0.236, 0.382, 0.5, 0.618, 0.786, 1];
  function fibonacci(velas) {
    let iMax = 0, iMin = 0;
    velas.forEach((v, i) => {
      if (v.high > velas[iMax].high) iMax = i;
      if (v.low < velas[iMin].low) iMin = i;
    });
    const alto = velas[iMax].high, bajo = velas[iMin].low;
    const subida = iMin < iMax; // el ultimo tramo fue de suba
    const niveles = RATIOS.map((r) => ({
      ratio: r,
      precio: subida ? alto - r * (alto - bajo) : bajo + r * (alto - bajo),
    }));
    return { subida, alto, bajo, desde: velas[subida ? iMin : iMax].time, hasta: velas[subida ? iMax : iMin].time, niveles, ultimo: velas[velas.length - 1].close };
  }

  // ---------- Hombro-cabeza-hombro ----------
  // Tres maximos: el del medio (cabeza) mas alto, los de los costados
  // (hombros) parecidos entre si. La "linea de cuello" une los dos minimos
  // intermedios. En la version invertida es lo mismo con minimos.
  function hombroCabezaHombro(velas, invertido = false) {
    const a = atr(velas);
    for (const k of [kPara(velas.length), 3, 5, 8]) {
      const { altos, bajos } = pivotes(velas, k);
      const picos = invertido ? bajos : altos;
      const signo = invertido ? -1 : 1;
      for (let j = picos.length - 3; j >= 0; j--) {
        const [hi, ca, hd] = [picos[j], picos[j + 1], picos[j + 2]];
        const sobre = (x, y) => signo * (x - y);
        if (sobre(ca.precio, hi.precio) < a * 0.8 || sobre(ca.precio, hd.precio) < a * 0.8) continue;
        if (Math.abs(hi.precio - hd.precio) > Math.max(a * 1.5, ca.precio * 0.035)) continue;
        if (hd.i - hi.i < 8) continue;
        const valle = (desde, hasta) => {
          let m = desde + 1;
          for (let i = desde + 1; i < hasta; i++) {
            if (invertido ? velas[i].high > velas[m].high : velas[i].low < velas[m].low) m = i;
          }
          return { i: m, time: velas[m].time, precio: invertido ? velas[m].high : velas[m].low };
        };
        const v1 = valle(hi.i, ca.i), v2 = valle(ca.i, hd.i);
        // los hombros tienen que quedar claramente del lado de afuera del cuello
        if (sobre(hi.precio, v1.precio) < a * 0.5 || sobre(hd.precio, v2.precio) < a * 0.5) continue;
        const m = (v2.precio - v1.precio) / (v2.i - v1.i);
        const cuelloEn = (i) => v1.precio + m * (i - v1.i);
        // La ruptura vale si llega en un plazo comparable al ancho de la
        // figura. Estirar el cuello meses hacia adelante no tiene sentido:
        // una figura que nunca se confirmo y quedo atras simplemente fallo.
        const ancho = hd.i - hi.i;
        const plazo = Math.min(velas.length - 1, hd.i + ancho);
        let ruptura = null;
        for (let i = hd.i + 1; i <= plazo; i++) {
          if (sobre(cuelloEn(i), velas[i].close) > 0) { ruptura = { i, time: velas[i].time }; break; }
        }
        const fin = velas.length - 1;
        if (!ruptura && plazo < fin) continue; // vencida sin confirmarse
        // un patron viejo cuyo cuello se rompio hace mucho no interesa
        if (ruptura && fin - ruptura.i > Math.max(ancho * 1.5, velas.length * 0.2)) continue;
        const alturaPatron = Math.abs(ca.precio - cuelloEn(ca.i));
        const hastaI = ruptura ? Math.min(fin, ruptura.i + Math.round(ancho / 3)) : fin;
        return {
          invertido, hi, ca, hd, v1, v2, ruptura,
          cuello: [
            { time: v1.time, value: v1.precio },
            { time: v2.time, value: v2.precio },
            ...(hastaI > v2.i ? [{ time: velas[hastaI].time, value: cuelloEn(hastaI) }] : []),
          ],
          objetivo: cuelloEn(ruptura ? ruptura.i : fin) - signo * alturaPatron,
          ultimo: velas[fin].close,
        };
      }
    }
    return null;
  }

  // ---------- Doble techo / doble piso ----------
  function dobleTechoPiso(velas) {
    const a = atr(velas);
    const { altos, bajos } = pivotes(velas, kPara(velas.length));
    const buscar = (picos, techo) => {
      for (let j = picos.length - 2; j >= 0; j--) {
        const p1 = picos[j], p2 = picos[j + 1];
        if (p2.i - p1.i < 8) continue;
        if (Math.abs(p1.precio - p2.precio) > Math.max(a * 0.8, p1.precio * 0.02)) continue;
        let m = p1.i + 1;
        for (let i = p1.i + 1; i < p2.i; i++) {
          if (techo ? velas[i].low < velas[m].low : velas[i].high > velas[m].high) m = i;
        }
        const valle = techo ? velas[m].low : velas[m].high;
        const prof = Math.abs(p1.precio - valle);
        if (prof < Math.max(a * 1.5, p1.precio * 0.03)) continue;
        let ruptura = null;
        for (let i = p2.i + 1; i < velas.length; i++) {
          if (techo ? velas[i].close < valle : velas[i].close > valle) { ruptura = velas[i].time; break; }
        }
        return { techo, p1, p2, valle, ruptura, objetivo: techo ? valle - prof : valle + prof, recencia: p2.i };
      }
      return null;
    };
    const t = buscar(altos, true), p = buscar(bajos, false);
    if (t && p) return t.recencia > p.recencia ? t : p;
    return t || p;
  }

  // ---------- Cruces de medias ----------
  function cruces(velas, rapida = 50, lenta = 200) {
    const f = sma(velas, rapida), s = sma(velas, lenta);
    const porTiempo = new Map(f.map((x) => [x.time, x.value]));
    const out = [];
    for (let i = 1; i < s.length; i++) {
      const fa = porTiempo.get(s[i - 1].time), fb = porTiempo.get(s[i].time);
      if (fa == null || fb == null) continue;
      if (fa <= s[i - 1].value && fb > s[i].value) out.push({ time: s[i].time, tipo: 'dorado' });
      if (fa >= s[i - 1].value && fb < s[i].value) out.push({ time: s[i].time, tipo: 'muerte' });
    }
    return { rapida: f, lenta: s, cruces: out };
  }

  return {
    sma, bollinger, rsi, atr, pivotes, soportesResistencias, tendencia, fibonacci,
    hombroCabezaHombro, dobleTechoPiso, cruces,
  };
})();
