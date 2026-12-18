// Deteccion de patrones. Igual que analisis.js: reglas geometricas fijas y
// verificables, con tolerancias que dependen de la volatilidad (ATR) para que
// sirvan igual en un bono que en bitcoin. Si una figura no cumple las reglas
// no se informa: forzar patrones es el error mas comun del analisis tecnico.
'use strict';

const Patrones = (() => {
  const { pivotes, atr } = Analisis;

  // Zigzag: pivotes alternados maximo/minimo/maximo...
  function zigzag(v, k) {
    const { altos, bajos } = pivotes(v, k);
    const todos = [...altos.map((p) => ({ ...p, tipo: 'H' })), ...bajos.map((p) => ({ ...p, tipo: 'L' }))].sort((a, b) => a.i - b.i);
    const out = [];
    for (const p of todos) {
      const u = out[out.length - 1];
      if (u && u.tipo === p.tipo) {
        if ((p.tipo === 'H' && p.precio > u.precio) || (p.tipo === 'L' && p.precio < u.precio)) out[out.length - 1] = p;
      } else out.push(p);
    }
    return out;
  }

  function ajustar(puntos) {
    const n = puntos.length;
    let sx = 0, sy = 0, sxy = 0, sxx = 0;
    for (const p of puntos) { sx += p.i; sy += p.precio; sxy += p.i * p.precio; sxx += p.i * p.i; }
    const den = n * sxx - sx * sx;
    const m = den === 0 ? 0 : (n * sxy - sx * sy) / den;
    const b = (sy - m * sx) / n;
    const err = Math.max(...puntos.map((p) => Math.abs(p.precio - (b + m * p.i))));
    return { m, b, err, en: (i) => b + m * i };
  }

  // ---------------- Triangulos, cunas, canales, rectangulos ----------------
  function geometricos(v) {
    const a = atr(v);
    const n = v.length;
    let mejor = null;
    for (const largo of [40, 60, 90, 130, 180]) {
      if (largo > n) break;
      const ini = n - largo;
      const tramo = v.slice(ini);
      const k = Math.max(2, Math.round(largo / 25));
      const { altos, bajos } = pivotes(tramo, k);
      const H = altos.map((p) => ({ ...p, i: p.i + ini })).slice(-5);
      const L = bajos.map((p) => ({ ...p, i: p.i + ini })).slice(-5);
      if (H.length < 2 || L.length < 2) continue;
      const fh = ajustar(H), fl = ajustar(L);
      if (fh.err > a * 0.9 || fl.err > a * 0.9) continue;
      const desde = Math.min(H[0].i, L[0].i), hasta = n - 1;
      const anchoIni = fh.en(desde) - fl.en(desde), anchoFin = fh.en(hasta) - fl.en(hasta);
      if (anchoIni <= 0 || anchoFin <= 0) continue;
      // pendientes medidas en ATR a lo largo de la figura
      const span = hasta - desde;
      const sH = fh.m * span / a, sL = fl.m * span / a;
      const plano = 1.2;
      const conv = anchoFin / anchoIni;
      let tipo;
      if (Math.abs(sH) < plano && Math.abs(sL) < plano) tipo = 'rectangulo';
      else if (Math.abs(sH) < plano && sL >= plano) tipo = 'triangulo_asc';
      else if (sH <= -plano && Math.abs(sL) < plano) tipo = 'triangulo_desc';
      else if (sH <= -plano && sL >= plano) tipo = 'triangulo_sim';
      else if (sH >= plano && sL <= -plano) tipo = 'expansion';
      else if (sH > 0 && sL > 0) tipo = conv < 0.72 ? 'cuna_asc' : conv > 1.35 ? 'expansion' : 'canal_alc';
      else if (sH < 0 && sL < 0) tipo = conv < 0.72 ? 'cuna_desc' : conv > 1.35 ? 'expansion' : 'canal_baj';
      else continue;
      // un triangulo tiene que estrecharse de verdad
      if (tipo.startsWith('triangulo') && conv > 0.75) continue;
      const toques = H.length + L.length;
      const ult = v[n - 1].close;
      const ruptura = ult > fh.en(hasta) + a * 0.2 ? 'arriba' : ult < fl.en(hasta) - a * 0.2 ? 'abajo' : null;
      const puntaje = toques - (fh.err + fl.err) / a + largo / 200;
      if (!mejor || puntaje > mejor.puntaje) {
        mejor = { tipo, H, L, desde, hasta, techo: fh, piso: fl, ruptura, puntaje, toques,
          lineaTecho: [{ time: v[desde].time, value: fh.en(desde) }, { time: v[hasta].time, value: fh.en(hasta) }],
          lineaPiso: [{ time: v[desde].time, value: fl.en(desde) }, { time: v[hasta].time, value: fl.en(hasta) }],
          altura: anchoIni };
      }
    }
    return mejor;
  }

  const INFO_GEOM = {
    rectangulo: { nombre: 'rectángulo (lateral)', sesgo: 'neutral', que: 'El precio rebota entre un techo y un piso horizontales. Se opera la ruptura: el lado por el que salga marca la dirección.' },
    triangulo_asc: { nombre: 'triángulo ascendente', sesgo: 'alcista', que: 'Techo plano y mínimos cada vez más altos: los compradores aprietan contra una resistencia. Suele romper hacia arriba.' },
    triangulo_desc: { nombre: 'triángulo descendente', sesgo: 'bajista', que: 'Piso plano y máximos cada vez más bajos: los vendedores presionan sobre un soporte. Suele romper hacia abajo.' },
    triangulo_sim: { nombre: 'triángulo simétrico', sesgo: 'neutral', que: 'Máximos más bajos y mínimos más altos: el mercado se comprime. Indica una ruptura próxima, pero no su dirección.' },
    cuna_asc: { nombre: 'cuña ascendente', sesgo: 'bajista', que: 'Sube, pero cada vez con menos recorrido. Es una figura de agotamiento: suele romper hacia abajo.' },
    cuna_desc: { nombre: 'cuña descendente', sesgo: 'alcista', que: 'Baja, pero cada vez con menos fuerza. Suele resolverse con una ruptura hacia arriba.' },
    canal_alc: { nombre: 'canal alcista', sesgo: 'alcista', que: 'Máximos y mínimos crecientes en líneas paralelas. Mientras el precio siga adentro, la tendencia sigue.' },
    canal_baj: { nombre: 'canal bajista', sesgo: 'bajista', que: 'Máximos y mínimos decrecientes en líneas paralelas. Mientras el precio siga adentro, la baja continúa.' },
    expansion: { nombre: 'triángulo expansivo (megáfono)', sesgo: 'neutral', que: 'Las oscilaciones se agrandan: máximos más altos y mínimos más bajos. Mercado nervioso y sin dirección clara.' },
  };

  // ---------------- Banderas y banderines ----------------
  function bandera(v) {
    const a = atr(v), n = v.length;
    for (let largoC = 4; largoC <= 25; largoC++) {
      const finMastil = n - 1 - largoC;
      if (finMastil < 12) break;
      for (let largoM = 3; largoM <= 12; largoM++) {
        const iniMastil = finMastil - largoM;
        if (iniMastil < 0) break;
        const mov = v[finMastil].close - v[iniMastil].close;
        const pctMov = Math.abs(mov) / v[iniMastil].close;
        if (Math.abs(mov) < a * 4 || pctMov < 0.06) continue;
        const alza = mov > 0;
        const cons = v.slice(finMastil + 1);
        const hi = Math.max(...cons.map((x) => x.high)), lo = Math.min(...cons.map((x) => x.low));
        const retroceso = alza ? (v[finMastil].close - lo) / mov : (hi - v[finMastil].close) / -mov;
        if (retroceso > 0.5 || retroceso < 0) continue;
        if (hi - lo > Math.abs(mov) * 0.6) continue;
        const H = cons.map((x, j) => ({ i: finMastil + 1 + j, precio: x.high }));
        const L = cons.map((x, j) => ({ i: finMastil + 1 + j, precio: x.low }));
        const fh = ajustar(H), fl = ajustar(L);
        const conv = (fh.en(n - 1) - fl.en(n - 1)) / Math.max(1e-9, fh.en(finMastil + 1) - fl.en(finMastil + 1));
        const tipo = conv < 0.6 ? 'banderin' : 'bandera';
        const ult = v[n - 1].close;
        const ruptura = alza ? ult > fh.en(n - 1) : ult < fl.en(n - 1);
        return {
          alza, tipo, iniMastil, finMastil, ruptura, mov,
          mastil: [{ time: v[iniMastil].time, value: v[iniMastil].close }, { time: v[finMastil].time, value: v[finMastil].close }],
          techo: [{ time: v[finMastil + 1].time, value: fh.en(finMastil + 1) }, { time: v[n - 1].time, value: fh.en(n - 1) }],
          piso: [{ time: v[finMastil + 1].time, value: fl.en(finMastil + 1) }, { time: v[n - 1].time, value: fl.en(n - 1) }],
          objetivo: (alza ? fh.en(n - 1) : fl.en(n - 1)) + mov,
        };
      }
    }
    return null;
  }

  // ---------------- Triple techo / triple piso ----------------
  function triple(v) {
    const a = atr(v);
    const { altos, bajos } = pivotes(v, Math.max(3, Math.round(v.length / 50)));
    const buscar = (picos, techo) => {
      for (let j = picos.length - 3; j >= 0; j--) {
        const [p1, p2, p3] = picos.slice(j, j + 3);
        const precios = [p1.precio, p2.precio, p3.precio];
        if (Math.max(...precios) - Math.min(...precios) > Math.max(a, p1.precio * 0.025)) continue;
        if (p2.i - p1.i < 5 || p3.i - p2.i < 5) continue;
        const valleEntre = (x, y) => {
          let ext = techo ? Infinity : -Infinity;
          for (let i = x.i + 1; i < y.i; i++) ext = techo ? Math.min(ext, v[i].low) : Math.max(ext, v[i].high);
          return ext;
        };
        const v1 = valleEntre(p1, p2), v2 = valleEntre(p2, p3);
        const cuello = techo ? Math.min(v1, v2) : Math.max(v1, v2);
        const prof = Math.abs(p1.precio - cuello);
        if (prof < Math.max(a * 1.5, p1.precio * 0.03)) continue;
        let ruptura = null;
        for (let i = p3.i + 1; i < v.length; i++) {
          if (techo ? v[i].close < cuello : v[i].close > cuello) { ruptura = v[i].time; break; }
        }
        return { techo, picos: [p1, p2, p3], cuello, ruptura, objetivo: techo ? cuello - prof : cuello + prof, recencia: p3.i };
      }
      return null;
    };
    const t = buscar(altos, true), p = buscar(bajos, false);
    if (t && p) return t.recencia > p.recencia ? t : p;
    return t || p;
  }

  // ---------------- Taza con asa ----------------
  function tazaConAsa(v) {
    const n = v.length;
    const { altos } = pivotes(v, 3);
    for (let r = altos.length - 1; r > 0; r--) {
      const R = altos[r];
      const asa = n - 1 - R.i;
      for (let l = r - 1; l >= 0; l--) {
        const L = altos[l];
        const largo = R.i - L.i;
        if (largo < 30) continue;
        if (Math.abs(R.precio - L.precio) / L.precio > 0.06) continue;
        let iFondo = L.i;
        for (let i = L.i; i <= R.i; i++) if (v[i].low < v[iFondo].low) iFondo = i;
        const borde = Math.min(L.precio, R.precio);
        const prof = (borde - v[iFondo].low) / borde;
        if (prof < 0.12 || prof > 0.5) continue;
        const pos = (iFondo - L.i) / largo;
        if (pos < 0.25 || pos > 0.75) continue;
        // forma de U: el fondo es ancho, no un pico hacia abajo
        const zona = v[iFondo].low + (borde - v[iFondo].low) * 0.3;
        let enFondo = 0;
        for (let i = L.i; i <= R.i; i++) if (v[i].close <= zona) enFondo++;
        if (enFondo / largo < 0.2) continue;
        if (asa < 3 || asa > largo / 2.5) continue;
        const asaMin = Math.min(...v.slice(R.i + 1).map((x) => x.low));
        if (asaMin < borde - (borde - v[iFondo].low) * 0.5) continue;
        const ult = v[n - 1].close;
        return {
          L, R, fondo: { i: iFondo, time: v[iFondo].time, precio: v[iFondo].low }, prof,
          ruptura: ult > R.precio, objetivo: R.precio + (borde - v[iFondo].low),
        };
      }
    }
    return null;
  }

  // ---------------- Armonicos (XABCD) ----------------
  const ARMONICOS = [
    { nombre: 'Gartley', AB: [0.58, 0.66], BC: [0.382, 0.886], CD: [1.13, 1.618], AD: [0.75, 0.82] },
    { nombre: 'Murciélago', AB: [0.382, 0.5], BC: [0.382, 0.886], CD: [1.618, 2.618], AD: [0.85, 0.92] },
    { nombre: 'Mariposa', AB: [0.75, 0.82], BC: [0.382, 0.886], CD: [1.618, 2.618], AD: [1.24, 1.65] },
    { nombre: 'Cangrejo', AB: [0.382, 0.618], BC: [0.382, 0.886], CD: [2.24, 3.618], AD: [1.55, 1.68] },
  ];
  function armonicos(v) {
    const dentro = (x, [lo, hi]) => x >= lo * 0.97 && x <= hi * 1.03;
    for (const k of [3, 4, 5, 2]) {
      const z = zigzag(v, k);
      for (let j = z.length - 5; j >= Math.max(0, z.length - 12); j--) {
        const [X, A, B, C, D] = z.slice(j, j + 5);
        const XA = Math.abs(A.precio - X.precio), AB = Math.abs(B.precio - A.precio);
        const BC = Math.abs(C.precio - B.precio), CD = Math.abs(D.precio - C.precio), AD = Math.abs(A.precio - D.precio);
        if (!XA || !AB || !BC) continue;
        const r = { AB: AB / XA, BC: BC / AB, CD: CD / BC, AD: AD / XA };
        for (const pat of ARMONICOS) {
          if (dentro(r.AB, pat.AB) && dentro(r.BC, pat.BC) && dentro(r.CD, pat.CD) && dentro(r.AD, pat.AD)) {
            // alcista si D es un minimo (se espera rebote desde D)
            return { patron: pat.nombre, alcista: D.tipo === 'L', puntos: { X, A, B, C, D }, ratios: r, reciente: v.length - 1 - D.i };
          }
        }
      }
    }
    return null;
  }

  // ---------------- Velas japonesas ----------------
  function velas(v, desde = 0) {
    const out = [];
    const cuerpo = (x) => Math.abs(x.close - x.open);
    const sube = (x) => x.close > x.open;
    const a = atr(v);
    const cuerpoProm = (i) => {
      let s = 0, c = 0;
      for (let j = Math.max(0, i - 20); j < i; j++) { s += cuerpo(v[j]); c++; }
      return c ? s / c : cuerpo(v[i]);
    };
    // contexto: cayendo o subiendo en las 6 velas previas
    const previa = (i) => i < 6 ? 0 : v[i - 1].close < v[i - 6].close * 0.985 ? -1 : v[i - 1].close > v[i - 6].close * 1.015 ? 1 : 0;
    const usado = new Set();
    const agregar = (i, nombre, sesgo, ancho = 1) => {
      for (let j = i - ancho + 1; j <= i; j++) if (usado.has(j)) return;
      for (let j = i - ancho + 1; j <= i; j++) usado.add(j);
      out.push({ i, time: v[i].time, nombre, sesgo });
    };
    for (let i = Math.max(desde, 3); i < v.length; i++) {
      const x = v[i], p = v[i - 1], pp = v[i - 2];
      const cp = cuerpoProm(i), t = previa(i - (0));
      // ---- tres velas ----
      if (t === -1 && !sube(pp) && cuerpo(pp) > cp && cuerpo(p) < cuerpo(pp) * 0.35 && Math.max(p.open, p.close) < pp.close + cuerpo(pp) * 0.2
        && sube(x) && x.close > (pp.open + pp.close) / 2) { agregar(i, 'Estrella de la mañana', 'alcista', 3); continue; }
      if (t === 1 && sube(pp) && cuerpo(pp) > cp && cuerpo(p) < cuerpo(pp) * 0.35 && Math.min(p.open, p.close) > pp.close - cuerpo(pp) * 0.2
        && !sube(x) && x.close < (pp.open + pp.close) / 2) { agregar(i, 'Estrella de la tarde', 'bajista', 3); continue; }
      if ([pp, p, x].every((y) => sube(y) && cuerpo(y) > cp * 0.9) && p.close > pp.close && x.close > p.close
        && p.open > pp.open && x.open > p.open && p.open < pp.close && x.open < p.close) { agregar(i, 'Tres soldados blancos', 'alcista', 3); continue; }
      if ([pp, p, x].every((y) => !sube(y) && cuerpo(y) > cp * 0.9) && p.close < pp.close && x.close < p.close
        && p.open < pp.open && x.open < p.open && p.open > pp.close && x.open > p.close) { agregar(i, 'Tres cuervos negros', 'bajista', 3); continue; }
      // ---- dos velas ----
      if (t === -1 && !sube(p) && sube(x) && x.open <= p.close && x.close >= p.open && cuerpo(x) > cuerpo(p)) { agregar(i, 'Envolvente alcista', 'alcista', 2); continue; }
      if (t === 1 && sube(p) && !sube(x) && x.open >= p.close && x.close <= p.open && cuerpo(x) > cuerpo(p)) { agregar(i, 'Envolvente bajista', 'bajista', 2); continue; }
      if (t === -1 && !sube(p) && cuerpo(p) > cp && sube(x) && cuerpo(x) < cuerpo(p) * 0.5 && x.close < p.open && x.open > p.close) { agregar(i, 'Harami alcista', 'alcista', 2); continue; }
      if (t === 1 && sube(p) && cuerpo(p) > cp && !sube(x) && cuerpo(x) < cuerpo(p) * 0.5 && x.close > p.open && x.open < p.close) { agregar(i, 'Harami bajista', 'bajista', 2); continue; }
      if (t === -1 && !sube(p) && cuerpo(p) > cp && sube(x) && x.open < p.close && x.close > (p.open + p.close) / 2 && x.close < p.open) { agregar(i, 'Línea penetrante', 'alcista', 2); continue; }
      if (t === 1 && sube(p) && cuerpo(p) > cp && !sube(x) && x.open > p.close && x.close < (p.open + p.close) / 2 && x.close > p.open) { agregar(i, 'Nube oscura', 'bajista', 2); continue; }
      if (t === 1 && Math.abs(x.high - p.high) < a * 0.08 && sube(p) && !sube(x)) { agregar(i, 'Pinzas de techo', 'bajista', 2); continue; }
      if (t === -1 && Math.abs(x.low - p.low) < a * 0.08 && !sube(p) && sube(x)) { agregar(i, 'Pinzas de piso', 'alcista', 2); continue; }
      // ---- una vela ----
      const rango = x.high - x.low;
      if (!rango) continue;
      const c = cuerpo(x), sup = x.high - Math.max(x.open, x.close), inf = Math.min(x.open, x.close) - x.low;
      if (c > rango * 0.05 && inf >= 2 * c && sup <= rango * 0.12 && rango > a * 0.6) {
        if (t === -1) { agregar(i, 'Martillo', 'alcista'); continue; }
        if (t === 1) { agregar(i, 'Hombre colgado', 'bajista'); continue; }
      }
      if (c > rango * 0.05 && sup >= 2 * c && inf <= rango * 0.12 && rango > a * 0.6) {
        if (t === 1) { agregar(i, 'Estrella fugaz', 'bajista'); continue; }
        if (t === -1) { agregar(i, 'Martillo invertido', 'alcista'); continue; }
      }
      if (c >= rango * 0.93 && c > cp * 1.6) { agregar(i, sube(x) ? 'Marubozu alcista' : 'Marubozu bajista', sube(x) ? 'alcista' : 'bajista'); continue; }
      if (c <= rango * 0.06 && rango > a * 0.8 && t !== 0) { agregar(i, 'Doji', 'neutral'); continue; }
    }
    return out;
  }

  // ---------------- Divergencias con el RSI ----------------
  function divergencias(v, desde = 0) {
    const r = Indicadores.calc.rsi(v, 14);
    const tramo = v.slice(desde);
    const { altos, bajos } = pivotes(tramo, 4);
    const out = [];
    const ver = (lista, esMin) => {
      for (let j = 1; j < lista.length; j++) {
        const p1 = lista[j - 1], p2 = lista[j];
        const i1 = p1.i + desde, i2 = p2.i + desde;
        if (i2 - i1 < 5 || i2 - i1 > 80 || r[i1] == null || r[i2] == null) continue;
        const dp = p2.precio - p1.precio, dr = r[i2] - r[i1];
        let tipo = null;
        if (esMin && dp < 0 && dr > 3) tipo = { nombre: 'Divergencia alcista', sesgo: 'alcista', oculta: false };
        if (esMin && dp > 0 && dr < -3) tipo = { nombre: 'Divergencia alcista oculta', sesgo: 'alcista', oculta: true };
        if (!esMin && dp > 0 && dr < -3) tipo = { nombre: 'Divergencia bajista', sesgo: 'bajista', oculta: false };
        if (!esMin && dp < 0 && dr > 3) tipo = { nombre: 'Divergencia bajista oculta', sesgo: 'bajista', oculta: true };
        if (tipo) out.push({ ...tipo, p1: { time: v[i1].time, precio: p1.precio, rsi: r[i1] }, p2: { time: v[i2].time, precio: p2.precio, rsi: r[i2] }, i: i2 });
      }
    };
    ver(bajos, true); ver(altos, false);
    return out.sort((a, b) => a.i - b.i);
  }

  // ---------------- Gaps ----------------
  function gaps(v, desde = 0) {
    const a = atr(v);
    const out = [];
    for (let i = Math.max(1, desde); i < v.length; i++) {
      const p = v[i - 1], x = v[i];
      let g = null;
      if (x.low > p.high && x.low - p.high > a * 0.25) g = { alcista: true, abajo: p.high, arriba: x.low };
      if (x.high < p.low && p.low - x.high > a * 0.25) g = { alcista: false, abajo: x.high, arriba: p.low };
      if (!g) continue;
      let cerrado = null;
      for (let j = i + 1; j < v.length; j++) {
        if (g.alcista ? v[j].low <= g.abajo : v[j].high >= g.arriba) { cerrado = v[j].time; break; }
      }
      out.push({ ...g, i, time: x.time, cerrado });
    }
    return out;
  }

  return { zigzag, geometricos, INFO_GEOM, bandera, triple, tazaConAsa, armonicos, velas, divergencias, gaps };
})();
