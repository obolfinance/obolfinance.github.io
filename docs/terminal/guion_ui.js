// Pestaña "Scripts": editor de Obol Script. Cada script aplicado queda
// guardado (localStorage 'obol-scripts') y aparece como indicador en
// "Mis scripts". Si el script define entrada/salida, se prueba como
// estrategia con el mismo motor del laboratorio.
'use strict';

const GuionUI = (() => {
  const $ = (id) => document.getElementById(id);
  const G = Guion;
  const BORRADOR = 'obol-script-borrador';

  const EJEMPLOS = [
    { id: 'cruce', nombre: 'Cruce de medias con señales', codigo:
`indicador("Cruce de medias", superpuesto = true)
rapida = input(20, "Media rápida")
lenta = input(50, "Media lenta")
a = ema(close, rapida)
b = sma(close, lenta)
plot(a, "Rápida", color = color.amarillo)
plot(b, "Lenta", color = color.azul, linewidth = 2)
plotshape(crossover(a, b), "Cruce alcista", location = location.belowbar, color = color.verde)
plotshape(crossunder(a, b), "Cruce bajista", location = location.abovebar, color = color.rojo)
` },
    { id: 'rsi', nombre: 'RSI con zonas', codigo:
`indicador("Mi RSI")
largo = input(14, "Largo")
r = rsi(close, largo)
plot(r, "RSI", color = r > 70 ? color.rojo : r < 30 ? color.verde : color.violeta, linewidth = 2)
nivel(70)
nivel(30)
` },
    { id: 'macd', nombre: 'Histograma MACD de colores', codigo:
`indicador("MACD de colores")
[linea, senal, hist] = macd(close, 12, 26, 9)
// verde fuerte si sube, apagado si baja
col = hist >= 0 ? (hist > hist[1] ? color.verde : color.new(color.verde, 60)) : (hist < hist[1] ? color.rojo : color.new(color.rojo, 60))
plot(hist, "Histograma", color = col, style = plot.style_histogram)
plot(linea, "MACD", color = color.azul)
plot(senal, "Señal", color = color.naranja)
nivel(0)
` },
    { id: 'atr', nombre: 'Canal de volatilidad (ATR)', codigo:
`indicador("Canal ATR", superpuesto = true)
largo = input(20, "Media")
mult = input(2, "Múltiplo de ATR")
centro = ema(close, largo)
ancho = atr(14) * mult
plot(centro + ancho, "Techo", color = color.gris)
plot(centro, "Centro", color = color.amarillo)
plot(centro - ancho, "Piso", color = color.gris)
plotshape(close > centro + ancho, "Ruptura", location = location.abovebar, color = color.naranja, style = shape.circle)
` },
    { id: 'dip', nombre: 'Estrategia: comprar caídas en tendencia', codigo:
`indicador("Comprar caídas", superpuesto = true)
tendencia = sma(close, 200)
r = rsi(close, 14)
plot(tendencia, "Media 200", color = color.azul)

// compra si el precio está sobre la media 200 y el RSI sale de sobreventa
entrada(close > tendencia and crossover(r, 35))
// vende cuando el RSI se recalienta o se pierde la tendencia
salida(r > 70 or crossunder(close, tendencia))
stop(8)
` },
    { id: 'racha', nombre: 'Rachas de velas (var e if)', codigo:
`indicador("Rachas de suba")
var racha = 0
if close > close[1]
    racha := racha + 1
else
    racha := 0
plot(racha, "Velas seguidas en suba", color = racha >= 5 ? color.verde : color.gris, style = plot.style_histogram)
nivel(5)
` },
    { id: 'funcion', nombre: 'Función propia: distancia a la media', codigo:
`indicador("Distancia a la media")
distancia(x, n) => (x / sma(x, n) - 1) * 100
n = input(50, "Media")
d = distancia(close, n)
plot(d, "% sobre la media", color = d > 0 ? color.verde : color.rojo, style = plot.style_histogram)
plot(sma(d, 10), "Promedio", color = color.amarillo)
nivel(0)
` },
  ];

  let actual = null; // id del script abierto (null = nuevo, sin guardar)

  // ---------- lista y editor ----------
  const nuevoId = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
  const tituloDe = (codigo) => { try { return G.compilar(codigo).meta.titulo; } catch (_) { const m = /(?:indicador|indicator|strategy)\(\s*["']([^"']+)/.exec(codigo); return m ? m[1].replace(/[<>&"'`]/g, '').slice(0, 60) : 'Script con errores'; } };
  function pintarLista() {
    const l = G.leerTodos();
    $('gs-lista').innerHTML = '<option value="">— nuevo script —</option>' + l.map((s) => {
      const o = document.createElement('option'); o.value = s.id; o.textContent = tituloDe(s.codigo);
      return o.outerHTML;
    }).join('');
    $('gs-lista').value = actual || '';
  }
  $('gs-ejemplo').innerHTML = '<option value="">Elegí uno…</option>' + EJEMPLOS.map((e) => `<option value="${e.id}">${e.nombre}</option>`).join('');

  const cod = $('gs-codigo');
  function lineas() {
    const n = cod.value.split('\n').length;
    $('gs-lineas').textContent = Array.from({ length: n }, (_, i) => i + 1).join('\n');
    $('gs-lineas').scrollTop = cod.scrollTop;
  }
  function abrir(texto, id) {
    actual = id;
    cod.value = texto;
    lineas(); pintarLista(); consola('');
    $('gs-res').innerHTML = '';
  }
  cod.addEventListener('input', () => { lineas(); try { localStorage.setItem(BORRADOR, JSON.stringify({ id: actual, codigo: cod.value })); } catch (_) { /* sin espacio */ } });
  cod.addEventListener('scroll', () => { $('gs-lineas').scrollTop = cod.scrollTop; });
  cod.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); aplicar(); return; }
    if (e.key === 'Tab') { // sangria con Tab en vez de saltar de campo
      e.preventDefault();
      const a = cod.selectionStart;
      cod.setRangeText('    ', a, cod.selectionEnd, 'end');
      lineas();
    }
  });

  function consola(html, tipo = '') {
    $('gs-consola').className = 'gs-consola' + (tipo ? ' ' + tipo : '');
    $('gs-consola').innerHTML = html;
  }
  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  function marcarError(e) {
    if (e.linea == null) return;
    const ls = cod.value.split('\n');
    let pos = 0;
    for (let i = 0; i < e.linea - 1 && i < ls.length; i++) pos += ls[i].length + 1;
    cod.focus();
    cod.setSelectionRange(pos + Math.max(0, (e.col || 1) - 1), pos + (ls[e.linea - 1]?.length ?? 0));
  }

  // ---------- aplicar ----------
  function aplicar() {
    const texto = cod.value;
    let comp;
    try { comp = G.compilar(texto); } catch (e) {
      if (!(e instanceof G.ErrorGuion)) throw e;
      consola(`<b>Error${e.linea ? ` en la línea ${e.linea}` : ''}:</b> ${esc(e.message)}`, 'error');
      marcarError(e);
      return null;
    }
    // probar una vez contra las velas cargadas para avisar errores de ejecucion
    const v = App.estado.velas;
    if (v.length) {
      try { G.ejecutar(comp, v); } catch (e) {
        if (!(e instanceof G.ErrorGuion)) throw e;
        consola(`<b>Error al calcular${e.linea ? ` (línea ${e.linea})` : ''}:</b> ${esc(e.message)}`, 'error');
        marcarError(e);
        return null;
      }
    }
    // guardar
    const lista = G.leerTodos();
    let s = lista.find((x) => x.id === actual);
    if (!s) { s = { id: nuevoId() }; lista.push(s); actual = s.id; }
    s.codigo = texto; s.actualizado = Date.now();
    G.guardarTodos(lista);
    try { localStorage.removeItem(BORRADOR); } catch (_) { /* nada */ }
    // reemplazar en el grafico (conserva los parametros que se puedan)
    const idCat = G.idCat(s);
    const previa = App.estado.ind.find((i) => i.id === idCat);
    const pPrevios = previa ? { ...previa.p } : {};
    App.quitarIndicador(idCat);
    const reg = G.registrar(s);
    const validos = Object.fromEntries(Object.entries(pPrevios).filter(([k]) => reg.def.params.some((p) => p.k === k)));
    App.agregarIndicador(idCat, validos);
    pintarLista();
    const m = comp.meta;
    const partes = [];
    if (m.plots.length) partes.push(`${m.plots.length} ${m.plots.length === 1 ? 'línea' : 'líneas'}`);
    if (m.formas.length) partes.push(`${m.formas.length} ${m.formas.length === 1 ? 'tipo de marca' : 'tipos de marca'}`);
    if (m.params.length) partes.push(`${m.params.length} ${m.params.length === 1 ? 'parámetro editable' : 'parámetros editables'} (tocá el nombre en la leyenda)`);
    consola(`<b>${esc(m.titulo)}</b> aplicado ${m.superpuesto ? 'sobre el gráfico' : 'en un panel abajo'}${partes.length ? ': ' + partes.join(', ') : ''}. Quedó guardado en <i>Mis scripts</i>.`, 'ok');
    probarEstrategia(comp, idCat);
    return comp;
  }

  let ultimoRes = null; // ultima prueba como estrategia (la lee la IA)
  function probarEstrategia(comp, idCat) {
    $('gs-res').innerHTML = '';
    ultimoRes = null;
    if (comp.meta.estrategia.entrada == null) return null;
    const v = App.estado.velas;
    if (!v.length) return null;
    const inst = App.estado.ind.find((i) => i.id === idCat);
    const e = comp.meta.estrategia;
    const r = G.ejecutar(comp, v, inst ? inst.p : {});
    const comision = App.comision();
    const res = Estrategias.correr(v, { entrada: [{ serie: r.entrada }], salida: r.salida ? [{ serie: r.salida }] : [], stop: Guion.valorDe(e.stop, inst?.p), tp: Guion.valorDe(e.objetivo, inst?.p) },
      { comision, desde: App.visibles()[0].time, porAnio: App.porAnio() });
    App.mostrarCurva(res, comp.meta.titulo);
    $('gs-res').innerHTML = '<h3 class="gs-sub">Prueba como estrategia (período visible)</h3>' + Lab.resumenHTML(res, comision);
    ultimoRes = res;
    return res;
  }

  // ---------- botones ----------
  $('gs-aplicar').addEventListener('click', aplicar);
  $('gs-quitar').addEventListener('click', () => {
    if (!actual) return;
    App.quitarIndicador(G.idCat({ id: actual }));
    $('gs-res').innerHTML = '';
    consola('Lo saqué del gráfico. Sigue guardado en <i>Mis scripts</i>.');
  });
  $('gs-borrar').addEventListener('click', () => {
    if (!actual) { abrir('', null); return; }
    const lista = G.leerTodos();
    const s = lista.find((x) => x.id === actual);
    if (!s || !confirm(`¿Borrar el script "${tituloDe(s.codigo)}"? No se puede deshacer.`)) return;
    App.quitarIndicador(G.idCat(s));
    G.desregistrar(s);
    G.guardarTodos(lista.filter((x) => x !== s));
    App.pintarModalInd();
    abrir('', null);
    consola('Script borrado.');
  });
  $('gs-lista').addEventListener('change', (e) => {
    const s = G.leerTodos().find((x) => x.id === e.target.value);
    abrir(s ? s.codigo : '', s ? s.id : null);
  });
  $('gs-ejemplo').addEventListener('change', (e) => {
    const ej = EJEMPLOS.find((x) => x.id === e.target.value);
    e.target.value = '';
    if (!ej) return;
    abrir(ej.codigo, null);
    aplicar();
  });
  $('gs-exportar').addEventListener('click', () => {
    if (!cod.value.trim()) return;
    const nombre = tituloDe(cod.value).toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'script';
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([cod.value], { type: 'text/plain;charset=utf-8' }));
    a.download = `${nombre}.obol.txt`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  });
  $('gs-importar').addEventListener('click', () => $('gs-archivo').click());
  $('gs-archivo').addEventListener('change', async (e) => {
    const f = e.target.files[0];
    e.target.value = '';
    if (!f) return;
    if (f.size > 50000) { consola('El archivo es demasiado grande para ser un script.', 'error'); return; }
    abrir(await f.text(), null);
    consola('Script importado: revisalo y tocá <b>Aplicar al gráfico</b> para guardarlo.');
  });

  // al cambiar de instrumento, recalcular la prueba de la estrategia abierta
  document.addEventListener('instrumento-cargado', () => {
    if (!actual || $('vista-scripts').hidden) return;
    try { const comp = G.compilar(cod.value); probarEstrategia(comp, G.idCat({ id: actual })); } catch (_) { /* se ve al aplicar */ }
  });

  // ---------- referencia ----------
  const REF = [
    ['Datos de cada vela', 'close / cierre, open / apertura, high / maximo, low / minimo, volume / volumen, hl2, hlc3, ohlc4, bar_index, year, month, dayofweek'],
    ['Historia', 'close[1] es el cierre anterior; sirve con cualquier variable o expresión: (high - low)[3]'],
    ['Variables', 'x = ... se recalcula en cada vela · var x = 0 conserva el valor entre velas · x := ..., x += 1'],
    ['Condiciones', 'if / si … else / sino con el bloque con sangría · a ? b : c · and, or, not · na, nz(x, 0)'],
    ['Funciones propias', 'nombre(a, b) => expresión, en una línea'],
    ['Medias y tendencia', 'sma, ema, rma, wma, hma, vwma, linreg(x, n), highest, lowest'],
    ['Osciladores', 'rsi(x, n), stoch(x, high, low, n), cci(x, n), roc(x, n), mom(x, n), change(x)'],
    ['Volatilidad', 'atr(n), tr, stdev(x, n), [medio, techo, piso] = bb(x, 20, 2)'],
    ['Varios valores', '[macd, señal, hist] = macd(close, 12, 26, 9)'],
    ['Señales', 'crossover / cruza_arriba, crossunder / cruza_abajo, cross, rising(x, n), falling(x, n), barssince(c), valuewhen(c, x, 0), cum(x), obv'],
    ['Matemática', 'abs, max, min, avg, sqrt, pow, log, exp, round(x, decimales), floor, ceil, sign (también math.abs, ta.sma…)'],
    ['Mostrar', 'indicador("Nombre", superpuesto = true) · plot(x, "Título", color = …, linewidth = 2, style = plot.style_histogram) · plotshape(cond, "Título", location = location.abovebar) · nivel(70)'],
    ['Parámetros', 'input(14, "Largo") aparece en la ventana de parámetros · input(true, "Mostrar") · input(close, "Fuente")'],
    ['Colores', 'color.verde, color.rojo, color.azul, color.amarillo, color.naranja, color.violeta, color.gris… · color.new(color.verde, 60) agrega transparencia'],
    ['Estrategia', 'entrada(condición) · salida(condición) · stop(8) · objetivo(15): se prueba con el motor del laboratorio y dibuja compras y ventas'],
  ];
  $('gs-ref').innerHTML = '<dl>' + REF.map(([t, d]) => `<dt>${t}</dt><dd>${esc(d)}</dd>`).join('') + '</dl>';

  // ---------- inicio ----------
  (() => {
    let b = null;
    try { b = JSON.parse(localStorage.getItem(BORRADOR) || 'null'); } catch (_) { /* nada */ }
    if (b && typeof b.codigo === 'string') { abrir(b.codigo, G.leerTodos().some((s) => s.id === b.id) ? b.id : null); return; }
    const l = G.leerTodos();
    if (l.length) abrir(l[l.length - 1].codigo, l[l.length - 1].id);
    else abrir(EJEMPLOS[0].codigo, null);
  })();

  return { aplicar, abrir, EJEMPLOS, get actual() { return actual; }, get ultimoRes() { return ultimoRes; }, verEjemplo: (id) => { const ej = EJEMPLOS.find((x) => x.id === id); if (ej) { abrir(ej.codigo, null); return aplicar(); } return null; } };
})();
