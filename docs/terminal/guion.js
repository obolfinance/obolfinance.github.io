// Obol Script: un lenguaje chico para escribir indicadores y estrategias
// propios. Sintaxis parecida a la de los indicadores de TradingView (para que
// adaptar uno simple sea facil), con nombres en español o en ingles.
//
// Es un interprete propio: el texto del usuario se lee y se evalua vela por
// vela, nunca se ejecuta como JavaScript. Un script compartido no puede tocar
// nada fuera del grafico.
//
// Cada script guardado se registra como un indicador mas del catalogo
// (Indicadores.CAT): la terminal lo dibuja, edita sus parametros y lo guarda
// igual que a los demas.
'use strict';

const Guion = (() => {
  class ErrorGuion extends Error {
    constructor(msg, linea, col) { super(msg); this.linea = linea; this.col = col; }
  }
  const falla = (msg, tok) => { throw new ErrorGuion(msg, tok?.linea ?? null, tok?.col ?? null); };

  // ======================= LEXICO =======================
  const OPS = [':=', '==', '!=', '<=', '>=', '=>', '&&', '||', '+=', '-=', '*=', '/=', '+', '-', '*', '/', '%', '<', '>', '=', '?', ':', '(', ')', '[', ']', ',', '!'];
  const PALABRAS = new Set(['if', 'si', 'else', 'sino', 'var', 'and', 'or', 'not', 'true', 'false', 'na', 'verdadero', 'falso']);
  const CONTINUA = new Set(['+', '-', '*', '/', '%', '<', '>', '<=', '>=', '==', '!=', '=', ':=', '?', ':', ',', '&&', '||', 'and', 'or', 'not', '(', '[', '+=', '-=', '*=', '/=', '=>']);

  function lexico(texto) {
    const toks = [];
    const lineas = texto.replace(/\r\n?/g, '\n').split('\n');
    const pila = [0];
    let parens = 0, ultimo = null;
    const emitir = (t) => { toks.push(t); if (t.tipo !== 'nl') ultimo = t; };
    for (let nl = 0; nl < lineas.length; nl++) {
      const L = lineas[nl];
      let j = 0, ancho = 0;
      while (j < L.length && (L[j] === ' ' || L[j] === '\t')) { ancho += L[j] === '\t' ? 4 : 1; j++; }
      const resto = L.slice(j);
      if (!resto.trim() || resto.trim().startsWith('//')) continue;
      // continuacion: dentro de parentesis o despues de un operador
      const continua = parens > 0 || (ultimo && toks.length && toks[toks.length - 1].tipo !== 'nl' && CONTINUA.has(ultimo.v));
      if (!continua) {
        if (toks.length && toks[toks.length - 1].tipo !== 'nl') emitir({ tipo: 'nl', v: '\n', linea: nl, col: 0 });
        const tope = pila[pila.length - 1];
        if (ancho > tope) { pila.push(ancho); toks.push({ tipo: 'indent', linea: nl + 1, col: 1 }); }
        else {
          while (ancho < pila[pila.length - 1]) { pila.pop(); toks.push({ tipo: 'dedent', linea: nl + 1, col: 1 }); }
          if (ancho !== pila[pila.length - 1]) falla('La sangría no coincide con ningún bloque anterior.', { linea: nl + 1, col: 1 });
        }
      }
      let k = j;
      while (k < L.length) {
        const ch = L[k];
        const col = k + 1, linea = nl + 1;
        if (ch === ' ' || ch === '\t') { k++; continue; }
        if (ch === '/' && L[k + 1] === '/') break;
        if (/[0-9]/.test(ch) || (ch === '.' && /[0-9]/.test(L[k + 1] || ''))) {
          const m = /^(\d+\.?\d*|\.\d+)([eE][-+]?\d+)?/.exec(L.slice(k));
          emitir({ tipo: 'num', v: parseFloat(m[0]), linea, col }); k += m[0].length; continue;
        }
        if (ch === '"' || ch === "'") {
          let f = k + 1, s = '';
          while (f < L.length && L[f] !== ch) { if (L[f] === '\\' && f + 1 < L.length) { s += L[f + 1]; f += 2; } else s += L[f++]; }
          if (f >= L.length) falla('Falta cerrar las comillas.', { linea, col });
          emitir({ tipo: 'str', v: s, linea, col }); k = f + 1; continue;
        }
        if (/[A-Za-z_áéíóúñÁÉÍÓÚÑ]/.test(ch)) {
          const m = /^[A-Za-z_áéíóúñÁÉÍÓÚÑ][A-Za-z0-9_áéíóúñÁÉÍÓÚÑ]*(\.[A-Za-z_][A-Za-z0-9_]*)*/.exec(L.slice(k));
          const w = m[0];
          emitir({ tipo: PALABRAS.has(w) ? 'pal' : 'id', v: w, linea, col }); k += w.length; continue;
        }
        const op = OPS.find((o) => L.startsWith(o, k));
        if (!op) falla(`No entiendo el carácter "${ch}".`, { linea, col });
        if (op === '(' || op === '[') parens++;
        if (op === ')' || op === ']') parens = Math.max(0, parens - 1);
        emitir({ tipo: 'op', v: op, linea, col }); k += op.length;
      }
    }
    if (parens > 0) falla('Falta cerrar un paréntesis o corchete.', ultimo);
    if (toks.length && toks[toks.length - 1].tipo !== 'nl') toks.push({ tipo: 'nl', v: '\n', linea: lineas.length, col: 0 });
    while (pila.length > 1) { pila.pop(); toks.push({ tipo: 'dedent', linea: lineas.length, col: 0 }); }
    toks.push({ tipo: 'fin', linea: lineas.length, col: 0 });
    return toks;
  }

  // ======================= SINTAXIS =======================
  function sintaxis(toks) {
    let p = 0, idNodo = 0;
    const ver = (o = 0) => toks[p + o];
    const es = (v, o = 0) => { const t = ver(o); return t && (t.tipo === 'op' || t.tipo === 'pal') && t.v === v; };
    const tomar = () => toks[p++];
    const esperar = (v, que) => { if (!es(v)) falla(`Esperaba "${v}"${que ? ' ' + que : ''}.`, ver()); return tomar(); };
    const nodo = (t, tok, extra) => ({ t, id: ++idNodo, linea: tok?.linea, col: tok?.col, ...extra });
    const saltarNL = () => { while (ver().tipo === 'nl') p++; };

    function bloque() {
      const out = [];
      saltarNL();
      while (ver().tipo !== 'fin' && ver().tipo !== 'dedent') {
        if (ver().tipo === 'indent') falla('Esta línea tiene sangría pero no está dentro de un "if".', ver());
        if (ver().tipo === 'id' && ['while', 'for', 'mientras', 'para'].includes(ver().v)) falla('Obol Script no tiene bucles: cada línea ya se repite sola, vela por vela. Para mirar velas anteriores usá x[1], x[2]…', ver());
        const s = sentencia();
        out.push(s);
        const t = ver();
        if (s.t !== 'if' && t.tipo !== 'nl' && t.tipo !== 'fin' && t.tipo !== 'dedent') falla(`Sobra "${t.v ?? t.tipo}" al final de la instrucción.`, t);
        saltarNL();
      }
      return out;
    }
    function cuerpoIndentado(que) {
      if (ver().tipo !== 'nl') falla(`Después de "${que}" va un salto de línea y el bloque con sangría.`, ver());
      saltarNL();
      if (ver().tipo !== 'indent') falla(`El bloque de "${que}" tiene que ir con sangría (por ejemplo 4 espacios).`, ver());
      p++;
      const b = bloque();
      if (ver().tipo === 'dedent') p++;
      return b;
    }
    function sentencia() {
      const t = ver();
      if (es('if') || es('si')) {
        tomar();
        const cond = expresion();
        const entonces = cuerpoIndentado('if');
        let sino = null;
        let q = p; while (toks[q].tipo === 'nl') q++;
        if (toks[q].tipo === 'pal' && (toks[q].v === 'else' || toks[q].v === 'sino')) {
          p = q + 1;
          if (es('if') || es('si')) sino = [sentencia()];
          else sino = cuerpoIndentado('else');
        }
        return nodo('if', t, { cond, entonces, sino });
      }
      if (es('var')) {
        tomar();
        const nom = tomar();
        if (nom.tipo !== 'id') falla('Después de "var" va el nombre de la variable.', nom);
        esperar('=', 'para darle un valor inicial');
        return nodo('asig', t, { nombre: nom.v, op: '=', esVar: true, expr: expresion() });
      }
      // [a, b, c] = funcion(...)
      if (es('[')) {
        let q = p + 1; const nombres = [];
        while (toks[q] && toks[q].tipo === 'id') { nombres.push(toks[q].v); q++; if (toks[q].v === ',') q++; else break; }
        if (toks[q]?.v === ']' && toks[q + 1]?.v === '=' && nombres.length) {
          p = q + 2;
          return nodo('destr', t, { nombres, expr: expresion() });
        }
      }
      if (t.tipo === 'id') {
        // funcion propia de una linea: nombre(a, b) => expresion
        if (es('(', 1)) {
          let q = p + 2, prof = 1;
          while (prof > 0 && toks[q].tipo !== 'fin') { if (toks[q].v === '(') prof++; if (toks[q].v === ')') prof--; q++; }
          if (toks[q]?.v === '=>') {
            tomar(); tomar();
            const params = [];
            while (!es(')')) { const a = tomar(); if (a.tipo !== 'id') falla('Los parámetros de una función son nombres.', a); params.push(a.v); if (es(',')) tomar(); }
            tomar(); tomar();
            if (ver().tipo === 'nl') falla('Las funciones propias van en una sola línea: nombre(a, b) => expresión.', ver());
            return nodo('fn', t, { nombre: t.v, params, cuerpo: expresion() });
          }
        }
        const sig = ver(1);
        if (sig && sig.tipo === 'op' && ['=', ':=', '+=', '-=', '*=', '/='].includes(sig.v)) {
          tomar(); tomar();
          return nodo('asig', t, { nombre: t.v, op: sig.v, expr: expresion() });
        }
      }
      return nodo('expr', t, { expr: expresion() });
    }

    // expresiones, de menor a mayor precedencia
    function expresion() { return ternario(); }
    function ternario() {
      const c = oLogico();
      if (es('?')) {
        const t = tomar();
        const a = ternario(); esperar(':', 'en la expresión "condición ? a : b"');
        return nodo('tern', t, { c, a, b: ternario() });
      }
      return c;
    }
    function oLogico() {
      let a = yLogico();
      while (es('or') || es('||')) { const t = tomar(); a = nodo('bin', t, { op: 'or', a, b: yLogico() }); }
      return a;
    }
    function yLogico() {
      let a = negacion();
      while (es('and') || es('&&')) { const t = tomar(); a = nodo('bin', t, { op: 'and', a, b: negacion() }); }
      return a;
    }
    function negacion() {
      if (es('not') || es('!')) { const t = tomar(); return nodo('un', t, { op: 'not', a: negacion() }); }
      return comparacion();
    }
    function comparacion() {
      let a = suma();
      while (['==', '!=', '<', '>', '<=', '>='].some((o) => es(o))) { const t = tomar(); a = nodo('bin', t, { op: t.v, a, b: suma() }); }
      return a;
    }
    function suma() {
      let a = producto();
      while (es('+') || es('-')) { const t = tomar(); a = nodo('bin', t, { op: t.v, a, b: producto() }); }
      return a;
    }
    function producto() {
      let a = unario();
      while (es('*') || es('/') || es('%')) { const t = tomar(); a = nodo('bin', t, { op: t.v, a, b: unario() }); }
      return a;
    }
    function unario() {
      if (es('-')) { const t = tomar(); return nodo('un', t, { op: '-', a: unario() }); }
      if (es('+')) { tomar(); return unario(); }
      return sufijo();
    }
    function sufijo() {
      let a = primario();
      for (;;) {
        if (es('[')) {
          const t = tomar();
          const k = expresion(); esperar(']');
          a = nodo('idx', t, { obj: a, k });
        } else break;
      }
      return a;
    }
    function primario() {
      const t = tomar();
      if (t.tipo === 'num') return nodo('num', t, { v: t.v });
      if (t.tipo === 'str') return nodo('str', t, { v: t.v });
      if (t.tipo === 'pal' && ['true', 'verdadero'].includes(t.v)) return nodo('bool', t, { v: true });
      if (t.tipo === 'pal' && ['false', 'falso'].includes(t.v)) return nodo('bool', t, { v: false });
      if (t.tipo === 'pal' && t.v === 'na') return nodo('na', t);
      if (t.tipo === 'op' && t.v === '(') { const e = expresion(); esperar(')'); return e; }
      if (t.tipo === 'id') {
        if (es('(')) {
          tomar();
          const args = [], nombrados = {};
          while (!es(')')) {
            if (ver().tipo === 'id' && es('=', 1)) { const n = tomar().v; tomar(); nombrados[n] = expresion(); }
            else args.push(expresion());
            if (es(',')) tomar(); else if (!es(')')) falla('Esperaba "," o ")" en la llamada.', ver());
          }
          tomar();
          return nodo('call', t, { nombre: t.v, args, nombrados });
        }
        return nodo('id', t, { nombre: t.v });
      }
      if (t.tipo === 'fin' || t.tipo === 'nl') falla('La línea termina antes de tiempo.', t);
      falla(`No esperaba "${t.v ?? t.tipo}" acá.`, t);
    }

    const prog = bloque();
    if (ver().tipo !== 'fin') falla('Hay un bloque con sangría que no corresponde a ningún "if".', ver());
    return prog;
  }

  // ======================= BIBLIOTECA =======================
  const COLORES = {
    verde: '#2bc48a', green: '#2bc48a', rojo: '#f0566c', red: '#f0566c', azul: '#4fc3f7', blue: '#4fc3f7',
    amarillo: '#f2b544', yellow: '#f2b544', naranja: '#fb923c', orange: '#fb923c', violeta: '#e879f9', purple: '#a78bfa',
    gris: '#8f93bd', gray: '#8f93bd', silver: '#c0c4e0', blanco: '#e6e7f6', white: '#e6e7f6', negro: '#0b0d1f', black: '#0b0d1f',
    celeste: '#67e8f9', aqua: '#67e8f9', teal: '#2dd4bf', rosa: '#f472b6', fuchsia: '#f472b6', lime: '#a3e635', maroon: '#b91c1c', navy: '#3b5bdb', olive: '#a3a33a', indigo: '#8b8ef8',
  };
  const CONSTANTES = {
    ...Object.fromEntries(Object.entries(COLORES).map(([k, v]) => ['color.' + k, v])),
    'location.belowbar': 'abajo', 'location.abovebar': 'arriba', 'location.top': 'arriba', 'location.bottom': 'abajo',
    'plot.style_line': 'linea', 'plot.style_histogram': 'histograma', 'plot.style_columns': 'histograma',
    'plot.style_circles': 'puntos', 'plot.style_cross': 'puntos', 'plot.style_stepline': 'escalon', 'plot.style_linebr': 'linea',
    'shape.triangleup': 'arrowUp', 'shape.triangledown': 'arrowDown', 'shape.arrowup': 'arrowUp', 'shape.arrowdown': 'arrowDown',
    'shape.labelup': 'arrowUp', 'shape.labeldown': 'arrowDown', 'shape.circle': 'circle', 'shape.square': 'square',
    'shape.diamond': 'square', 'shape.xcross': 'circle', 'shape.cross': 'circle', 'shape.flag': 'square',
  };
  // nombres en español que se aceptan para las funciones
  const ALIAS_FN = {
    indicador: 'indicator', graficar: 'plot', marca: 'plotshape', nivel: 'hline', parametro: 'input', 'parametro.lista': 'input.source',
    comprar: 'entrada', vender: 'salida', cruza_arriba: 'crossover', cruza_abajo: 'crossunder', cruza: 'cross',
    media: 'sma', media_exp: 'ema', maximo_de: 'highest', minimo_de: 'lowest', desvio: 'stdev', cambio: 'change',
    sube: 'rising', baja: 'falling', velas_desde: 'barssince', valor_cuando: 'valuewhen', acumulado: 'cum',
    williams: 'wpr', canal_donchian: 'donchian',
    'input.int': 'input', 'input.float': 'input', 'color.nuevo': 'color.new',
  };
  const ALIAS_ARG = {
    titulo: 'title', ancho: 'linewidth', estilo: 'style', superpuesto: 'overlay', ubicacion: 'location', texto: 'text',
    forma: 'style', minimo: 'minval', maximo: 'maxval', defval: 'defval', valor: 'price', precio: 'price',
  };
  const SERIES = {
    open: (v, i) => v[i].open, high: (v, i) => v[i].high, low: (v, i) => v[i].low, close: (v, i) => v[i].close, volume: (v, i) => v[i].volume ?? 0,
    apertura: (v, i) => v[i].open, maximo: (v, i) => v[i].high, minimo: (v, i) => v[i].low, cierre: (v, i) => v[i].close, volumen: (v, i) => v[i].volume ?? 0,
    hl2: (v, i) => (v[i].high + v[i].low) / 2, hlc3: (v, i) => (v[i].high + v[i].low + v[i].close) / 3,
    ohlc4: (v, i) => (v[i].open + v[i].high + v[i].low + v[i].close) / 4,
    time: (v, i) => v[i].time * 1000, bar_index: (v, i) => i, vela: (v, i) => i,
    year: (v, i) => new Date(v[i].time * 1000).getUTCFullYear(), month: (v, i) => new Date(v[i].time * 1000).getUTCMonth() + 1,
    dayofmonth: (v, i) => new Date(v[i].time * 1000).getUTCDate(), dayofweek: (v, i) => new Date(v[i].time * 1000).getUTCDay() + 1,
  };
  const FUENTES = ['close', 'open', 'high', 'low', 'hl2', 'hlc3', 'ohlc4'];
  // los textos del usuario terminan en menus y leyendas: sin caracteres de HTML
  const limpio = (s, n) => String(s).replace(/[<>&"'`]/g, '').replace(/\s+/g, ' ').trim().slice(0, n);

  const num = (x) => (typeof x === 'number' && isFinite(x) ? x : x === true ? 1 : x === false ? 0 : null);
  const verdad = (x) => x != null && x !== false && x !== 0 && !Number.isNaN(x);
  // ventana: los ultimos n valores (todos deben existir)
  function ventana(s, x, n) {
    (s.h ||= []).push(x);
    if (s.h.length > n + 5000) s.h.splice(0, s.h.length - n - 1);
    if (s.h.length < n) return null;
    const w = s.h.slice(-n);
    return w.some((y) => y == null) ? null : w;
  }
  const sub = (s, k) => (s[k] ||= {});
  function fSma(s, x, n) { const w = ventana(s, num(x), n); return w ? w.reduce((a, b) => a + b, 0) / n : null; }
  function fSuave(s, x, n, alfa) { // ema / rma: arranca con la media simple
    x = num(x);
    if (x == null) return null;
    if (s.prev == null) { s.suma = (s.suma || 0) + x; s.cuenta = (s.cuenta || 0) + 1; if (s.cuenta >= n) s.prev = s.suma / n; return s.prev ?? null; }
    s.prev = alfa * x + (1 - alfa) * s.prev; return s.prev;
  }
  const fEma = (s, x, n) => fSuave(s, x, n, 2 / (n + 1));
  const fRma = (s, x, n) => fSuave(s, x, n, 1 / n);
  function fWma(s, x, n) { const w = ventana(s, num(x), n); if (!w) return null; let a = 0; w.forEach((y, j) => { a += y * (j + 1); }); return a / (n * (n + 1) / 2); }
  function fStdev(s, x, n) { const w = ventana(s, num(x), n); if (!w) return null; const m = w.reduce((a, b) => a + b, 0) / n; return Math.sqrt(w.reduce((a, b) => a + (b - m) ** 2, 0) / n); }
  function fExtremo(s, x, n, f) { const w = ventana(s, num(x), n); return w ? f(...w) : null; }
  function fPrevio(s, x, n) { (s.h ||= []).push(num(x)); const L = s.h.length; return L > n ? s.h[L - 1 - n] : null; }
  function fSuma(s, x, n) { const w = ventana(s, num(x), n); return w ? w.reduce((a, b) => a + b, 0) : null; }
  // DMI de Wilder: [+DI, -DI, ADX], con el mismo suavizado (rma) que el ATR
  function fDmi(s, c, n, m) {
    const v = c.velas, i = c.i;
    let mas = null, menos = null;
    if (i > 0) {
      const sube = v[i].high - v[i - 1].high, baja = v[i - 1].low - v[i].low;
      mas = sube > baja && sube > 0 ? sube : 0;
      menos = baja > sube && baja > 0 ? baja : 0;
    }
    const tr = fRma(sub(s, 'tr'), i > 0 ? fTr(c) : null, n);
    const pm = fRma(sub(s, 'pm'), mas, n), mm = fRma(sub(s, 'mm'), menos, n);
    if (!tr || pm == null || mm == null) return [null, null, null];
    const dip = 100 * pm / tr, dim = 100 * mm / tr, suma = dip + dim;
    const adx = fRma(sub(s, 'adx'), suma === 0 ? null : 100 * Math.abs(dip - dim) / suma, m);
    return [dip, dim, adx];
  }
  const fTr = (c) => { const v = c.velas, i = c.i; if (i === 0) return v[i].high - v[i].low; const pc = v[i - 1].close; return Math.max(v[i].high - v[i].low, Math.abs(v[i].high - pc), Math.abs(v[i].low - pc)); };

  // nombre -> { a: [argumentos], f(estado, args, ctx) } ; 'n' = largo entero >= 1
  const LARGO = (n, nombre, nodo) => { const k = Math.round(num(n)); if (!(k >= 1 && k <= 5000)) falla(`El largo de ${nombre} tiene que ser un entero entre 1 y 5000.`, nodo); return k; };
  const TA = {
    sma: { a: ['source', 'length'], f: (s, [x, n], c) => fSma(s, x, LARGO(n, 'sma', c.nodo)) },
    ema: { a: ['source', 'length'], f: (s, [x, n], c) => fEma(s, x, LARGO(n, 'ema', c.nodo)) },
    rma: { a: ['source', 'length'], f: (s, [x, n], c) => fRma(s, x, LARGO(n, 'rma', c.nodo)) },
    wma: { a: ['source', 'length'], f: (s, [x, n], c) => fWma(s, x, LARGO(n, 'wma', c.nodo)) },
    hma: { a: ['source', 'length'], f: (s, [x, n], c) => {
      n = LARGO(n, 'hma', c.nodo);
      const a = fWma(sub(s, 'a'), x, Math.max(1, Math.round(n / 2))), b = fWma(sub(s, 'b'), x, n);
      return fWma(sub(s, 'c'), a == null || b == null ? null : 2 * a - b, Math.max(1, Math.round(Math.sqrt(n))));
    } },
    vwma: { a: ['source', 'length'], f: (s, [x, n], c) => {
      n = LARGO(n, 'vwma', c.nodo); const vol = SERIES.volume(c.velas, c.i);
      const a = fSma(sub(s, 'a'), num(x) == null ? null : x * vol, n), b = fSma(sub(s, 'b'), vol, n);
      return a == null || !b ? null : a / b;
    } },
    stdev: { a: ['source', 'length'], f: (s, [x, n], c) => fStdev(s, x, LARGO(n, 'stdev', c.nodo)) },
    highest: { a: ['source', 'length'], f: (s, args, c) => { const [x, n] = args.length === 1 ? [SERIES.high(c.velas, c.i), args[0]] : args; return fExtremo(s, x, LARGO(n, 'highest', c.nodo), Math.max); } },
    lowest: { a: ['source', 'length'], f: (s, args, c) => { const [x, n] = args.length === 1 ? [SERIES.low(c.velas, c.i), args[0]] : args; return fExtremo(s, x, LARGO(n, 'lowest', c.nodo), Math.min); } },
    change: { a: ['source', 'length'], f: (s, [x, n = 1]) => { const p = fPrevio(s, x, Math.max(1, Math.round(n))); return p == null || num(x) == null ? null : x - p; } },
    mom: { a: ['source', 'length'], f: (s, [x, n = 10]) => { const p = fPrevio(s, x, Math.max(1, Math.round(n))); return p == null || num(x) == null ? null : x - p; } },
    roc: { a: ['source', 'length'], f: (s, [x, n = 10]) => { const p = fPrevio(s, x, Math.max(1, Math.round(n))); return !p || num(x) == null ? null : (x / p - 1) * 100; } },
    rsi: { a: ['source', 'length'], f: (s, [x, n], c) => {
      n = LARGO(n, 'rsi', c.nodo);
      const p = fPrevio(sub(s, 'p'), x, 1);
      const d = p == null || num(x) == null ? null : x - p;
      const up = fRma(sub(s, 'u'), d == null ? null : Math.max(d, 0), n), dn = fRma(sub(s, 'd'), d == null ? null : Math.max(-d, 0), n);
      if (up == null || dn == null) return null;
      return dn === 0 ? 100 : 100 - 100 / (1 + up / dn);
    } },
    tr: { a: [], f: (s, a, c) => fTr(c) },
    atr: { a: ['length'], f: (s, [n], c) => fRma(s, fTr(c), LARGO(n, 'atr', c.nodo)) },
    cci: { a: ['source', 'length'], f: (s, [x, n], c) => {
      n = LARGO(n, 'cci', c.nodo); const w = ventana(s, num(x), n); if (!w) return null;
      const m = w.reduce((a, b) => a + b, 0) / n, dev = w.reduce((a, b) => a + Math.abs(b - m), 0) / n;
      return dev === 0 ? 0 : (x - m) / (0.015 * dev);
    } },
    stoch: { a: ['source', 'high', 'low', 'length'], f: (s, [x, h, l, n], c) => {
      n = LARGO(n, 'stoch', c.nodo);
      const hh = fExtremo(sub(s, 'h'), h, n, Math.max), ll = fExtremo(sub(s, 'l'), l, n, Math.min);
      return hh == null || ll == null || num(x) == null ? null : hh === ll ? 50 : (x - ll) / (hh - ll) * 100;
    } },
    macd: { a: ['source', 'fastlen', 'slowlen', 'siglen'], tupla: 3, f: (s, [x, f = 12, l = 26, g = 9]) => {
      const a = fEma(sub(s, 'a'), x, f), b = fEma(sub(s, 'b'), x, l);
      const m = a == null || b == null ? null : a - b;
      const sig = fEma(sub(s, 's'), m, g);
      return [m, sig, m == null || sig == null ? null : m - sig];
    } },
    bb: { a: ['source', 'length', 'mult'], tupla: 3, f: (s, [x, n = 20, k = 2], c) => {
      n = LARGO(n, 'bb', c.nodo);
      const m = fSma(sub(s, 'm'), x, n), d = fStdev(sub(s, 'd'), x, n);
      return m == null || d == null ? [null, null, null] : [m, m + k * d, m - k * d];
    } },
    // DMI de Wilder: [+DI, -DI, ADX]
    dmi: { a: ['dilength', 'adxsmoothing'], tupla: 3, f: (s, [n = 14, m = 14], c) => fDmi(s, c, LARGO(n, 'dmi', c.nodo), LARGO(m, 'dmi', c.nodo)) },
    adx: { a: ['length', 'adxsmoothing'], f: (s, [n = 14, m], c) => { n = LARGO(n, 'adx', c.nodo); return fDmi(s, c, n, m == null ? n : LARGO(m, 'adx', c.nodo))[2]; } },
    // [linea, direccion]: direccion 1 = alcista (la linea va abajo del precio), -1 = bajista
    supertrend: { a: ['factor', 'atrperiod'], tupla: 2, f: (s, [k = 3, n = 10], c) => {
      n = LARGO(n, 'supertrend', c.nodo); k = num(k);
      if (!(k > 0)) falla('El factor de supertrend tiene que ser mayor que 0.', c.nodo);
      const v = c.velas[c.i], atr = fRma(sub(s, 'atr'), fTr(c), n);
      const r = s.r || (s.r = {});
      if (atr == null) { r.cierre = v.close; return [null, null]; }
      const medio = (v.high + v.low) / 2;
      let abajo = medio - k * atr, arriba = medio + k * atr;
      if (r.abajo != null && !(abajo > r.abajo || r.cierre < r.abajo)) abajo = r.abajo;
      if (r.arriba != null && !(arriba < r.arriba || r.cierre > r.arriba)) arriba = r.arriba;
      // arranca alcista, como el Supertrend del grafico (indicadores.js)
      const antes = r.dir ?? 1;
      const dir = antes === -1 ? (v.close > arriba ? 1 : -1) : (v.close < abajo ? -1 : 1);
      Object.assign(r, { abajo, arriba, dir, cierre: v.close });
      return [dir === 1 ? abajo : arriba, dir];
    } },
    // canal de Donchian: [superior, inferior, medio] con maximos y minimos de n velas (incluye la actual)
    donchian: { a: ['length'], tupla: 3, f: (s, [n = 20], c) => {
      n = LARGO(n, 'donchian', c.nodo);
      const hh = fExtremo(sub(s, 'h'), SERIES.high(c.velas, c.i), n, Math.max), ll = fExtremo(sub(s, 'l'), SERIES.low(c.velas, c.i), n, Math.min);
      return hh == null || ll == null ? [null, null, null] : [hh, ll, (hh + ll) / 2];
    } },
    // Money Flow Index (0-100) sobre la fuente (por defecto hlc3) y el volumen
    mfi: { a: ['source', 'length'], f: (s, args, c) => {
      const v = c.velas, i = c.i;
      const [x, n] = args.length === 1 ? [SERIES.hlc3(v, i), args[0]] : args;
      const L = LARGO(n, 'mfi', c.nodo), p = fPrevio(sub(s, 'p'), x, 1), vol = SERIES.volume(v, i);
      const flujo = num(x) == null ? null : x * vol;
      const pos = fSuma(sub(s, 'pos'), p == null || flujo == null ? null : x > p ? flujo : 0, L);
      const neg = fSuma(sub(s, 'neg'), p == null || flujo == null ? null : x < p ? flujo : 0, L);
      if (pos == null || neg == null) return null;
      return neg === 0 ? 100 : 100 - 100 / (1 + pos / neg);
    } },
    // Williams %R: de -100 (en el minimo de n velas) a 0 (en el maximo)
    wpr: { a: ['length'], f: (s, [n = 14], c) => {
      n = LARGO(n, 'wpr', c.nodo);
      const hh = fExtremo(sub(s, 'h'), SERIES.high(c.velas, c.i), n, Math.max), ll = fExtremo(sub(s, 'l'), SERIES.low(c.velas, c.i), n, Math.min);
      if (hh == null || ll == null) return null;
      return hh === ll ? null : (SERIES.close(c.velas, c.i) - hh) / (hh - ll) * 100;
    } },
    crossover: { a: ['a', 'b'], f: (s, [a, b]) => { const r = s.pa != null && s.pb != null && num(a) != null && num(b) != null && s.pa <= s.pb && a > b; s.pa = num(a); s.pb = num(b); return r; } },
    crossunder: { a: ['a', 'b'], f: (s, [a, b]) => { const r = s.pa != null && s.pb != null && num(a) != null && num(b) != null && s.pa >= s.pb && a < b; s.pa = num(a); s.pb = num(b); return r; } },
    cross: { a: ['a', 'b'], f: (s, [a, b]) => { const r = s.pa != null && s.pb != null && num(a) != null && num(b) != null && Math.sign(s.pa - s.pb) !== Math.sign(a - b) && a !== b; s.pa = num(a); s.pb = num(b); return r; } },
    rising: { a: ['source', 'length'], f: (s, [x, n = 1]) => { const w = ventana(s, num(x), Math.round(n) + 1); return w ? w.slice(0, -1).every((y) => x > y) : false; } },
    falling: { a: ['source', 'length'], f: (s, [x, n = 1]) => { const w = ventana(s, num(x), Math.round(n) + 1); return w ? w.slice(0, -1).every((y) => x < y) : false; } },
    barssince: { a: ['condition'], f: (s, [cond], c) => { if (verdad(cond)) s.ult = c.i; return s.ult == null ? null : c.i - s.ult; } },
    valuewhen: { a: ['condition', 'source', 'occurrence'], f: (s, [cond, x, o = 0]) => { s.v ||= []; if (verdad(cond)) s.v.push(num(x)); return s.v[s.v.length - 1 - Math.round(o)] ?? null; } },
    cum: { a: ['source'], f: (s, [x]) => { s.t = (s.t || 0) + (num(x) ?? 0); return s.t; } },
    obv: { a: [], f: (s, a, c) => { const v = c.velas, i = c.i; if (i > 0) s.t = (s.t || 0) + Math.sign(v[i].close - v[i - 1].close) * (v[i].volume ?? 0); return s.t || 0; } },
    linreg: { a: ['source', 'length', 'offset'], f: (s, [x, n, o = 0], c) => {
      n = LARGO(n, 'linreg', c.nodo); const w = ventana(s, num(x), n); if (!w) return null;
      const mx = (n - 1) / 2, my = w.reduce((a, b) => a + b, 0) / n;
      let sxy = 0, sxx = 0; w.forEach((y, j) => { sxy += (j - mx) * (y - my); sxx += (j - mx) ** 2; });
      const b = sxx ? sxy / sxx : 0;
      return my + b * (n - 1 - o - mx);
    } },
  };
  // funciones sin estado
  const MATE = {
    abs: Math.abs, sqrt: Math.sqrt, log: Math.log, log10: Math.log10, exp: Math.exp, pow: Math.pow, floor: Math.floor, ceil: Math.ceil, sign: Math.sign,
    round: (x, d = 0) => { const k = 10 ** Math.round(d); return Math.round(x * k) / k; },
    max: (...a) => Math.max(...a), min: (...a) => Math.min(...a), avg: (...a) => a.reduce((s, x) => s + x, 0) / a.length,
  };
  const SIN_ESTADO = new Set(['nz', 'na', 'iff', 'color.new', 'color.rgb', ...Object.keys(MATE)]);
  const SALIDAS = new Set(['indicator', 'study', 'strategy', 'plot', 'plotshape', 'plotchar', 'hline', 'input', 'input.source', 'input.bool', 'entrada', 'salida', 'stop', 'objetivo']);
  const nombreFn = (n) => {
    let x = ALIAS_FN[n] || n;
    if (x.startsWith('ta.')) x = x.slice(3);
    else if (x.startsWith('math.')) x = x.slice(5);
    return ALIAS_FN[x] || x;
  };
  const conocida = (n) => n in TA || SIN_ESTADO.has(n) || SALIDAS.has(n);

  // valor de una expresion que tiene que ser fija (titulos, opciones)
  function literal(n) {
    if (!n) return undefined;
    if (['num', 'str', 'bool'].includes(n.t)) return n.v;
    if (n.t === 'un' && n.op === '-' && n.a.t === 'num') return -n.a.v;
    if (n.t === 'id' && n.nombre in CONSTANTES) return CONSTANTES[n.nombre];
    if (n.t === 'id' && FUENTES.includes(n.nombre)) return n.nombre;
    if (n.t === 'call' && nombreFn(n.nombre) === 'color.new') { const c = literal(n.args[0]); const t = literal(n.args[1]); return c ? colorNuevo(c, t) : undefined; }
    return undefined;
  }
  function colorNuevo(c, transp = 0) {
    const m = /^#([0-9a-f]{6})$/i.exec(String(c));
    if (!m) return c;
    const n = parseInt(m[1], 16), a = Math.max(0, Math.min(1, 1 - (num(transp) ?? 0) / 100));
    return `rgba(${n >> 16},${(n >> 8) & 255},${n & 255},${a})`;
  }
  // argumentos posicionales + nombrados, segun la lista de nombres de la funcion
  function argsDe(n, nombres) {
    const out = {};
    n.args.forEach((a, j) => { if (nombres[j]) out[nombres[j]] = a; });
    for (const [k, v] of Object.entries(n.nombrados)) out[ALIAS_ARG[k] || k] = v;
    return out;
  }
  const FIRMAS = {
    indicator: ['title', 'shorttitle', 'overlay'], study: ['title', 'shorttitle', 'overlay'], strategy: ['title', 'shorttitle', 'overlay'],
    plot: ['series', 'title', 'color', 'linewidth', 'style'], plotshape: ['series', 'title', 'style', 'location', 'color', 'text'],
    plotchar: ['series', 'title', 'char', 'location', 'color', 'text'],
    hline: ['price', 'title', 'color'], input: ['defval', 'title', 'minval', 'maxval'], 'input.bool': ['defval', 'title'], 'input.source': ['defval', 'title'],
    entrada: ['condition'], salida: ['condition'], stop: ['percent'], objetivo: ['percent'],
  };

  // ======================= COMPILAR =======================
  function compilar(texto) {
    if (texto.length > 50000) falla('El script es demasiado largo (máximo 50.000 caracteres).');
    const prog = sintaxis(lexico(texto));
    const meta = {
      titulo: 'Mi script', superpuesto: false, params: [], plots: [], formas: [], niveles: [],
      estrategia: { entrada: null, salida: null, stop: null, objetivo: null }, inputPorNodo: {},
    };
    const funciones = {}, variables = new Set(), varDecl = new Set();
    let tieneIndicador = false;
    // primera pasada: funciones y variables
    const recorrerSent = (lista) => lista.forEach((s) => {
      if (s.t === 'fn') { if (conocida(nombreFn(s.nombre))) falla(`"${s.nombre}" ya es una función de Obol Script: usá otro nombre.`, s); funciones[s.nombre] = s; }
      if (s.t === 'asig') { variables.add(s.nombre); if (s.esVar) varDecl.add(s.nombre); }
      if (s.t === 'destr') s.nombres.forEach((x) => variables.add(x));
      if (s.t === 'if') { recorrerSent(s.entonces); if (s.sino) recorrerSent(s.sino); }
    });
    recorrerSent(prog);
    // segunda pasada: validar y juntar las salidas
    const visitar = (n, locales = null) => {
      if (!n || typeof n !== 'object') return;
      switch (n.t) {
        case 'id':
          if (locales && locales.includes(n.nombre)) return;
          if (variables.has(n.nombre) || n.nombre in SERIES || n.nombre in CONSTANTES) return;
          falla(`No conozco "${n.nombre}". ¿Es una variable que todavía no definiste?`, n);
          break;
        case 'idx':
          visitar(n.obj, locales); visitar(n.k, locales); break;
        case 'un': visitar(n.a, locales); break;
        case 'bin': visitar(n.a, locales); visitar(n.b, locales); break;
        case 'tern': visitar(n.c, locales); visitar(n.a, locales); visitar(n.b, locales); break;
        case 'call': {
          const f = nombreFn(n.nombre);
          if (funciones[n.nombre]) {
            if (n.args.length !== funciones[n.nombre].params.length) falla(`${n.nombre} espera ${funciones[n.nombre].params.length} argumentos.`, n);
          } else if (!conocida(f)) falla(`No conozco la función "${n.nombre}".`, n);
          if (SALIDAS.has(f) && locales) falla(`"${n.nombre}" no se puede usar dentro de una función propia.`, n);
          n.f = f;
          n.args.forEach((a) => visitar(a, locales));
          Object.values(n.nombrados).forEach((a) => visitar(a, locales));
          registrarSalida(n);
          break;
        }
        default:
      }
    };
    // un numero fijo, o un input(...) numerico (directo o guardado en una variable):
    // asi nivel(sobreventa) y stop(riesgo) siguen al parametro que toca el usuario
    const inputsDeVar = new Map();
    const asignaciones = new Map();
    const contar = (lista) => lista.forEach((s) => {
      if (s.t === 'asig') asignaciones.set(s.nombre, (asignaciones.get(s.nombre) || 0) + 1);
      if (s.t === 'if') { contar(s.entonces); if (s.sino) contar(s.sino); }
    });
    contar(prog);
    prog.forEach((s) => { if (s.t === 'asig' && s.expr && s.expr.t === 'call' && nombreFn(s.expr.nombre) === 'input' && asignaciones.get(s.nombre) === 1) inputsDeVar.set(s.nombre, s.expr); });
    function numeroOInput(x) {
      const v = literal(x);
      if (typeof v === 'number') return v;
      const nodo = x && x.t === 'id' ? inputsDeVar.get(x.nombre) : x;
      const p = nodo && meta.inputPorNodo[nodo.id];
      return p && p.tipo === 'num' ? { k: p.k, def: p.def } : undefined;
    }
    function registrarSalida(n) {
      const f = n.f;
      if (!SALIDAS.has(f)) return;
      const a = argsDe(n, FIRMAS[f === 'study' ? 'indicator' : f] || []);
      if (f === 'indicator' || f === 'study' || f === 'strategy') {
        tieneIndicador = true;
        const t = literal(a.title); if (typeof t === 'string' && t.trim()) meta.titulo = limpio(t, 60);
        const o = literal(a.overlay); if (o != null) meta.superpuesto = !!o;
      } else if (f === 'input' || f === 'input.bool' || f === 'input.source') {
        if (meta.params.length >= 20) falla('Máximo 20 parámetros por script.', n);
        const def = literal(a.defval);
        const titulo = limpio(literal(a.title) ?? `Parámetro ${meta.params.length + 1}`, 40);
        const k = 'p' + meta.params.length;
        if (f === 'input.bool' || typeof def === 'boolean') meta.params.push({ k, nombre: titulo, def: def ? 'Sí' : 'No', opciones: ['Sí', 'No'], tipo: 'bool' });
        else if (f === 'input.source' || FUENTES.includes(def)) meta.params.push({ k, nombre: titulo, def: FUENTES.includes(def) ? def : 'close', opciones: FUENTES, tipo: 'fuente' });
        else if (typeof def === 'number') meta.params.push({ k, nombre: titulo, def, tipo: 'num' });
        else falla('El valor por defecto de input tiene que ser un número fijo, true/false o una fuente (close, open…).', n);
        meta.inputPorNodo[n.id] = meta.params[meta.params.length - 1];
      } else if (f === 'plot') {
        if (meta.plots.length >= 12) falla('Máximo 12 líneas por script.', n);
        const colorFijo = a.color ? literal(a.color) : undefined;
        n.salida = meta.plots.length;
        meta.plots.push({
          titulo: limpio(literal(a.title) ?? `Línea ${meta.plots.length + 1}`, 40),
          color: colorFijo, colorDinamico: a.color != null && colorFijo === undefined,
          ancho: Math.max(1, Math.min(4, num(literal(a.linewidth)) ?? 1.5)),
          estilo: ['histograma', 'puntos', 'escalon'].includes(literal(a.style)) ? literal(a.style) : 'linea',
          nodoSerie: a.series, nodoColor: a.color,
        });
        if (!a.series) falla('plot necesita la serie a graficar.', n);
      } else if (f === 'plotshape' || f === 'plotchar') {
        n.salida = meta.formas.length;
        const ubic = literal(a.location);
        const forma = f === 'plotchar' ? null : literal(a.style);
        meta.formas.push({
          titulo: limpio(literal(a.title) ?? "Señal", 40), arriba: ubic === 'arriba',
          forma: forma || (ubic === 'arriba' ? 'arrowDown' : 'arrowUp'), color: a.color ? literal(a.color) : undefined,
          colorDinamico: a.color != null && literal(a.color) === undefined, texto: limpio(literal(a.text) ?? literal(a.char) ?? "", 12),
          nodoSerie: a.series, nodoColor: a.color,
        });
        if (!a.series) falla(`${n.nombre} necesita la condición.`, n);
      } else if (f === 'hline') {
        const v = numeroOInput(a.price);
        if (v === undefined) falla('nivel necesita un número fijo, por ejemplo nivel(70), o un input. Para una línea que cambia vela a vela usá plot.', n);
        meta.niveles.push(v);
      } else if (f === 'entrada' || f === 'salida') {
        if (meta.estrategia[f] != null) falla(`Ya hay un "${f}" en el script: combiná las condiciones con "and" / "or".`, n);
        if (!a.condition) falla(`${f} necesita una condición.`, n);
        meta.estrategia[f] = n.id;
      } else if (f === 'stop' || f === 'objetivo') {
        const v = numeroOInput(a.percent), num0 = typeof v === 'object' ? v.def : v;
        if (!(typeof num0 === 'number' && num0 > 0 && num0 < 100)) falla(`${f} va con un porcentaje fijo entre 0 y 100, por ejemplo ${f}(8).`, n);
        meta.estrategia[f] = v;
      }
    }
    const recorrer = (lista) => lista.forEach((s) => {
      if (s.t === 'fn') { visitar(s.cuerpo, s.params); return; }
      if (s.t === 'asig' || s.t === 'destr' || s.t === 'expr') visitar(s.expr);
      if (s.t === 'if') { visitar(s.cond); recorrer(s.entonces); if (s.sino) recorrer(s.sino); }
    });
    recorrer(prog);
    if (!tieneIndicador) meta.sinTitulo = true;
    if (!meta.plots.length && !meta.formas.length && meta.estrategia.entrada == null) falla('El script no muestra nada: agregá al menos un plot(...), plotshape(...) o entrada(...).');
    return { prog, meta, funciones, varDecl, variables };
  }

  // ======================= EJECUTAR =======================
  function ejecutar(comp, velas, valores = {}) {
    const { prog, meta, funciones, varDecl } = comp;
    const N = velas.length;
    const hist = new Map(), cur = new Map(), iniciadas = new Set(), estados = new Map();
    for (const v of comp.variables) hist.set(v, new Array(N).fill(null));
    const plots = meta.plots.map(() => ({ valores: new Array(N).fill(null), colores: new Array(N).fill(null) }));
    const marcas = [];
    const entrada = meta.estrategia.entrada != null ? new Array(N).fill(false) : null;
    const salida = meta.estrategia.salida != null ? new Array(N).fill(false) : null;
    const param = (p) => {
      const v = valores[p.k] ?? p.def;
      if (p.tipo === 'bool') return v === true || v === 'Sí';
      return v;
    };
    let i = 0;
    const estadoDe = (clave) => { let s = estados.get(clave); if (!s) { s = {}; estados.set(clave, s); } return s; };
    const leerVar = (nombre) => (cur.has(nombre) ? cur.get(nombre) : null);

    function ev(n, c) {
      switch (n.t) {
        case 'num': case 'str': case 'bool': return n.v;
        case 'na': return null;
        case 'id': {
          if (c.locales && n.nombre in c.locales) return c.locales[n.nombre];
          if (hist.has(n.nombre)) return leerVar(n.nombre);
          if (n.nombre in SERIES) return SERIES[n.nombre](velas, i);
          return CONSTANTES[n.nombre];
        }
        case 'idx': {
          const k = Math.round(num(ev(n.k, c)) ?? 0);
          if (k < 0) falla('El índice de historia [n] no puede ser negativo (no se puede mirar el futuro).', n);
          const local = n.obj.t === 'id' && c.locales && n.obj.nombre in c.locales;
          if (!local && n.obj.t === 'id' && hist.has(n.obj.nombre)) return k === 0 ? leerVar(n.obj.nombre) : i - k >= 0 ? hist.get(n.obj.nombre)[i - k] : null;
          if (!local && n.obj.t === 'id' && n.obj.nombre in SERIES) return i - k >= 0 ? SERIES[n.obj.nombre](velas, i - k) : null;
          const s = estadoDe(c.pref + 'h' + n.id);
          s.h ||= [];
          s.h[i] = ev(n.obj, c);
          return i - k >= 0 ? s.h[i - k] ?? null : null;
        }
        case 'un': {
          const a = ev(n.a, c);
          if (n.op === 'not') return !verdad(a);
          return num(a) == null ? null : -a;
        }
        case 'bin': {
          if (n.op === 'and') return verdad(ev(n.a, c)) && verdad(ev(n.b, c));
          if (n.op === 'or') return verdad(ev(n.a, c)) || verdad(ev(n.b, c));
          const a = ev(n.a, c), b = ev(n.b, c);
          if (n.op === '+' && (typeof a === 'string' || typeof b === 'string')) return `${a ?? ''}${b ?? ''}`;
          if (n.op === '==' ) return a == null || b == null ? false : a === b;
          if (n.op === '!=') return a == null || b == null ? false : a !== b;
          const x = num(a), y = num(b);
          if (x == null || y == null) return n.op.length <= 2 && '<><=>='.includes(n.op) ? false : null;
          switch (n.op) {
            case '+': return x + y; case '-': return x - y; case '*': return x * y;
            case '/': return y === 0 ? null : x / y; case '%': return y === 0 ? null : x % y;
            case '<': return x < y; case '>': return x > y; case '<=': return x <= y; case '>=': return x >= y;
            default: return null;
          }
        }
        case 'tern': return verdad(ev(n.c, c)) ? ev(n.a, c) : ev(n.b, c);
        case 'call': return llamar(n, c);
        default: return null;
      }
    }

    function llamar(n, c) {
      const f = n.f;
      const fp = funciones[n.nombre];
      if (fp) {
        const locales = {};
        fp.params.forEach((p, j) => { locales[p] = ev(n.args[j], c); });
        return ev(fp.cuerpo, { pref: c.pref + n.id + '/', locales });
      }
      if (f === 'input' || f === 'input.bool' || f === 'input.source') {
        const p = meta.inputPorNodo[n.id];
        const v = param(p);
        return p.tipo === 'fuente' ? SERIES[v](velas, i) : v;
      }
      if (f === 'plot') {
        const pl = meta.plots[n.salida], o = plots[n.salida];
        const v = ev(pl.nodoSerie, c);
        o.valores[i] = num(v);
        if (pl.colorDinamico) o.colores[i] = ev(pl.nodoColor, c) ?? null;
        return null;
      }
      if (f === 'plotshape' || f === 'plotchar') {
        const fo = meta.formas[n.salida];
        if (verdad(ev(fo.nodoSerie, c))) {
          const color = fo.colorDinamico ? ev(fo.nodoColor, c) : fo.color;
          marcas.push({ time: velas[i].time, position: fo.arriba ? 'aboveBar' : 'belowBar', shape: fo.forma, color: color || (fo.arriba ? '#f0566c' : '#2bc48a'), text: fo.texto || '' });
        }
        return null;
      }
      if (f === 'entrada' || f === 'salida') {
        const a = argsDe(n, FIRMAS[f]);
        (f === 'entrada' ? entrada : salida)[i] = verdad(ev(a.condition, c));
        return null;
      }
      if (SALIDAS.has(f)) return null; // indicator, hline, stop, objetivo: fijos
      const args = n.args.map((a) => ev(a, c));
      if (f === 'nz') return num(args[0]) == null && typeof args[0] !== 'boolean' && typeof args[0] !== 'string' ? (args[1] ?? 0) : args[0];
      if (f === 'na') return args[0] == null || Number.isNaN(args[0]);
      if (f === 'iff') return verdad(args[0]) ? args[1] : args[2];
      if (f === 'color.new') return colorNuevo(args[0], args[1]);
      if (f === 'color.rgb') { const [r, g, b, t = 0] = args.map((x) => num(x) ?? 0); return `rgba(${r | 0},${g | 0},${b | 0},${1 - t / 100})`; }
      if (f in MATE) {
        if (args.some((x) => num(x) == null)) return null;
        const r = MATE[f](...args.map(num));
        return Number.isFinite(r) ? r : null;
      }
      const def = TA[f];
      // nombrados -> posicion
      Object.entries(n.nombrados).forEach(([k, v]) => { const j = def.a.indexOf(ALIAS_ARG[k] || k); if (j >= 0) args[j] = ev(v, c); });
      return def.f(estadoDe(c.pref + n.id), args, { velas, i, nodo: n });
    }

    function correr(lista) {
      for (const s of lista) {
        if (s.t === 'fn') continue;
        if (s.t === 'asig') {
          if (s.esVar) {
            if (!iniciadas.has(s.nombre)) { cur.set(s.nombre, ev(s.expr, { pref: '' })); iniciadas.add(s.nombre); }
            continue;
          }
          let v = ev(s.expr, { pref: '' });
          if (s.op.length === 2 && s.op !== ':=') {
            const a = num(leerVar(s.nombre)), b = num(v);
            v = a == null || b == null ? null : s.op === '+=' ? a + b : s.op === '-=' ? a - b : s.op === '*=' ? a * b : b === 0 ? null : a / b;
          }
          cur.set(s.nombre, v);
        } else if (s.t === 'destr') {
          const v = ev(s.expr, { pref: '' });
          if (!Array.isArray(v)) falla('Del lado derecho tiene que haber una función que devuelva varios valores, como macd(...) o bb(...).', s);
          s.nombres.forEach((x, j) => cur.set(x, v[j] ?? null));
        } else if (s.t === 'if') {
          if (verdad(ev(s.cond, { pref: '' }))) correr(s.entonces);
          else if (s.sino) correr(s.sino);
        } else ev(s.expr, { pref: '' });
      }
    }

    const t0 = Date.now();
    for (i = 0; i < N; i++) {
      // las variables comunes arrancan vacias en cada vela; las "var" conservan su valor
      for (const k of [...cur.keys()]) if (!varDecl.has(k)) cur.delete(k);
      correr(prog);
      for (const [k, h] of hist) h[i] = cur.has(k) ? cur.get(k) : null;
      if ((i & 255) === 0 && Date.now() - t0 > 4000) falla('El script tarda demasiado: simplificalo o usá menos velas.');
    }
    return { plots, marcas, entrada, salida };
  }

  // ======================= SCRIPTS GUARDADOS =======================
  const CLAVE = 'obol-scripts';
  const leerTodos = () => { try { const x = JSON.parse(localStorage.getItem(CLAVE) || '[]'); return Array.isArray(x) ? x : []; } catch (_) { return []; } };
  const guardarTodos = (l) => { try { localStorage.setItem(CLAVE, JSON.stringify(l)); } catch (_) { /* sin almacenamiento */ } };
  const idCat = (s) => 'g_' + s.id;
  const PALETA = ['#f2b544', '#4fc3f7', '#e879f9', '#fb923c', '#67e8f9', '#f472b6', '#a3e635', '#c4b5fd'];

  // valor de un nivel o un stop: el numero, o el parametro como lo dejo el usuario
  const valorDe = (x, p) => (x && typeof x === 'object' ? Number(p?.[x.k] ?? x.def) : x);

  // arma la definicion de catalogo de un script compilado
  function definicion(s, comp) {
    const m = comp.meta;
    return {
      id: idCat(s), nombre: m.titulo, cat: 'Mis scripts', lugar: m.superpuesto ? 'grafico' : 'panel', guion: true, libre: true,
      params: m.params.map((p) => ({ k: p.k, nombre: p.nombre, def: p.def, ...(p.opciones ? { opciones: p.opciones } : {}) })),
      niveles: m.niveles.length ? m.niveles : undefined,
      corto: (p) => { const nums = m.params.filter((x) => x.tipo === 'num').map((x) => String(p[x.k] ?? x.def).replace('.', ',')); return m.titulo + (nums.length ? ' ' + nums.join(' ') : ''); },
      calc: (v, p, ctx) => {
        let r;
        try { r = ejecutar(comp, v, p); } catch (e) { console.warn('Obol Script:', e.message); return { series: [], marcas: [] }; }
        const series = m.plots.map((pl, j) => {
          const o = r.plots[j];
          const color = pl.color || (j === 0 && ctx.color) || PALETA[j % PALETA.length];
          const datos = [];
          o.valores.forEach((x, k) => { if (x != null) datos.push(pl.colorDinamico && o.colores[k] ? { time: v[k].time, value: x, color: o.colores[k] } : { time: v[k].time, value: x }); });
          if (pl.estilo === 'histograma') return { tipo: 'histograma', datos: datos.map((d) => ({ ...d, color: d.color || color })) };
          return { tipo: 'linea', datos, color, titulo: pl.titulo, ancho: pl.ancho, puntos: pl.estilo === 'puntos', escalon: pl.estilo === 'escalon' };
        });
        // en un script sobre el precio no hay panel propio: los niveles van como lineas
        if (m.superpuesto && v.length > 1) for (const nv of m.niveles) {
          const y = valorDe(nv, p);
          series.push({ tipo: 'linea', datos: [{ time: v[0].time, value: y }, { time: v[v.length - 1].time, value: y }], color: '#8f93bd', ancho: 1, punteada: true });
        }
        const marcas = [...r.marcas];
        if (r.entrada || r.salida) {
          const est = estrategia(comp, v, p, r);
          if (est) marcas.push(...est.marcas);
        }
        return { series, marcas };
      },
    };
  }
  // senales de compra y venta del script, pasadas por el motor del laboratorio
  function estrategia(comp, v, p, r = null) {
    if (comp.meta.estrategia.entrada == null || typeof Estrategias === 'undefined') return null;
    r ||= ejecutar(comp, v, p);
    const e = comp.meta.estrategia;
    return Estrategias.correr(v, { entrada: [{ serie: r.entrada }], salida: r.salida ? [{ serie: r.salida }] : [], stop: valorDe(e.stop, p), tp: valorDe(e.objetivo, p) },
      { comision: typeof App !== 'undefined' ? App.comision() : 0.005, desde: v[0]?.time ?? 0, porAnio: typeof App !== 'undefined' ? App.porAnio() : 252 });
  }

  function registrar(s) {
    try {
      const comp = compilar(s.codigo);
      const def = definicion(s, comp);
      const j = Indicadores.CAT.findIndex((d) => d.id === def.id);
      if (j >= 0) Indicadores.CAT[j] = def; else Indicadores.CAT.push(def);
      Indicadores.porId[def.id] = def;
      return { ok: true, comp, def };
    } catch (e) { return { ok: false, error: e }; }
  }
  function desregistrar(s) {
    const id = idCat(s);
    const j = Indicadores.CAT.findIndex((d) => d.id === id);
    if (j >= 0) Indicadores.CAT.splice(j, 1);
    delete Indicadores.porId[id];
  }
  // al cargar la pagina: registrar los guardados antes de que la terminal
  // restaure los indicadores activos
  leerTodos().forEach(registrar);

  return { valorDe, compilar, ejecutar, estrategia, registrar, desregistrar, leerTodos, guardarTodos, idCat, ErrorGuion, CLAVE };
})();
