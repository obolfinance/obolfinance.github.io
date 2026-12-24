// Asistente. En el prototipo entiende pedidos por palabras clave; en la
// version real el texto (o la voz transcripta) va a Claude, que elige las
// mismas herramientas y redacta la explicacion. Lo que se dibuja sale
// siempre de los motores (analisis.js, patrones.js, indicadores.js,
// estrategias.js), nunca de la imaginacion del modelo.
'use strict';

(() => {
  const $ = (id) => document.getElementById(id);
  const { dibujo, fmt, pct, fechaCorta, decimales, COLORES } = App;
  const precio = (p) => App.moneda() + fmt(p, decimales(p));
  const distancia = (p, ref) => pct((p / ref - 1) * 100);
  const normalizar = (s) => s.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[¿?¡!.,;:]/g, ' ');
  const AVISO = '<p class="nota">Es una lectura técnica, no una recomendación de inversión.</p>';
  const periodo = () => App.esIntradiario() ? 'velas' : 'ruedas';
  const plural = (n, uno, varios) => `${n} ${n === 1 ? uno : varios}`;
  const I = Indicadores.calc;
  const ultimoValor = (a) => { for (let i = a.length - 1; i >= 0; i--) if (a[i] != null) return a[i]; return null; };

  // ---------------- Chat ----------------
  function decir(html, quien = 'ia') {
    const d = document.createElement('div');
    d.className = 'msj msj-' + quien;
    d.innerHTML = html;
    $('chat').appendChild(d);
    $('chat').scrollTop = $('chat').scrollHeight;
  }
  const esc = (s) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

  // ---------------- Herramientas de analisis ----------------
  const H = {};

  H.soportes = () => {
    const v = App.visibles();
    const r = Analisis.soportesResistencias(v);
    const etiqueta = (n, t, extremo) => n.extremo ? extremo : `${t} · ${plural(n.toques, 'toque', 'toques')}`;
    r.resistencias.forEach((n, i) => dibujo.nivel(n.precio, COLORES.baja, etiqueta(n, 'R' + (i + 1), 'Máximo del tramo')));
    r.soportes.forEach((n, i) => dibujo.nivel(n.precio, COLORES.sube, etiqueta(n, 'S' + (i + 1), 'Mínimo del tramo')));
    dibujo.nota(COLORES.sube, 'Soportes'); dibujo.nota(COLORES.baja, 'Resistencias');
    const fila = (n, t) => `<span>${n.extremo ? (t[0] === 'R' ? 'Máx.' : 'Mín.') : t} ${precio(n.precio)}</span><span>${distancia(n.precio, r.ultimo)}${n.extremo ? '' : ` · ${n.toques}×`}</span>`;
    const filas = [...r.resistencias.map((n, i) => fila(n, 'R' + (i + 1))), ...r.soportes.map((n, i) => fila(n, 'S' + (i + 1)))];
    const rc = r.resistencias[0], sc = r.soportes[0];
    const cuenta = (l, uno, varios) => { const n = l.filter((x) => !x.extremo).length; return n === 0 ? `ningún ${uno}` : plural(n, uno, varios); };
    return `<p>Marqué <b>${cuenta(r.soportes, 'soporte', 'soportes')}</b> y <b>${cuenta(r.resistencias, 'resistencia', 'resistencias')}</b> en lo que estás viendo (${v.length} ${periodo()}).</p>
      <div class="datos">${filas.join('')}</div>
      <p>${rc.extremo ? `El precio está arriba de todos los niveles del tramo; la referencia es el máximo, ${precio(rc.precio)}. ` : `El techo más cercano está en ${precio(rc.precio)}, ${distancia(rc.precio, r.ultimo)} arriba. `}${sc.extremo ? `Abajo no quedan soportes probados: el precio está cerca del mínimo del tramo (${precio(sc.precio)}).` : `El piso más cercano, en ${precio(sc.precio)}.`}</p>
      <p class="nota">Cada nivel junta máximos y mínimos que cayeron a la misma altura; más toques, más gente mirando ese precio.</p>${AVISO}`;
  };

  H.tendencia = () => {
    const v = App.visibles();
    const t = Analisis.tendencia(v);
    const color = t.direccion === 'bajista' ? COLORES.baja : t.direccion === 'alcista' ? COLORES.sube : COLORES.aviso;
    dibujo.linea(t.linea, color, { ancho: 2 });
    const ult = v[v.length - 1].close;
    let txt = `<p>La tendencia del tramo es <b>${t.direccion}</b> (la regresión de los cierres da ${pct(t.cambio)} en ${v.length} ${periodo()}).</p>`;
    if (t.linea.regresion) {
      dibujo.nota(color, 'Recta de regresión');
      txt += '<p>No encontré dos pivotes limpios para una directriz, así que tracé la recta de regresión: el "promedio" del camino.</p>';
    } else {
      dibujo.nota(color, 'Directriz');
      dibujo.agregarMarcas([t.p1, t.p2].map((p) => ({ time: p.time, position: t.direccion === 'bajista' ? 'aboveBar' : 'belowBar', color, shape: 'circle', text: '' })));
      const que = t.direccion === 'bajista' ? 'máximos' : 'mínimos';
      txt += `<p>Tracé la directriz uniendo los ${que} del ${fechaCorta(t.p1.time)} y del ${fechaCorta(t.p2.time)}. Hoy pasa por ${precio(t.linea.valorHoy)}.</p>`;
      txt += t.linea.rota
        ? `<p>⚠️ El precio (${precio(ult)}) ya está del otro lado de la línea: la tendencia podría estar quebrándose.</p>`
        : `<p>El precio está a ${distancia(ult, t.linea.valorHoy)} de la línea; mientras la respete, la tendencia sigue en pie.</p>`;
    }
    return txt + AVISO;
  };

  H.fibonacci = () => {
    const v = App.visibles();
    const f = Analisis.fibonacci(v);
    f.niveles.forEach((n) => dibujo.nivel(n.precio, n.ratio === 0.618 || n.ratio === 0.5 ? COLORES.aviso : COLORES.acento, fmt(n.ratio * 100, 1) + '%', n.ratio !== 0 && n.ratio !== 1));
    dibujo.nota(COLORES.acento, 'Retrocesos de Fibonacci');
    const entre = f.niveles.findIndex((n, i) => i < f.niveles.length - 1 &&
      Math.min(n.precio, f.niveles[i + 1].precio) <= f.ultimo && f.ultimo <= Math.max(n.precio, f.niveles[i + 1].precio));
    const tramo = f.subida ? 'suba' : 'baja';
    let txt = `<p>Tomé el último gran tramo de <b>${tramo}</b>: de ${precio(f.subida ? f.bajo : f.alto)} (${fechaCorta(f.desde)}) a ${precio(f.subida ? f.alto : f.bajo)} (${fechaCorta(f.hasta)}), y marqué los retrocesos.</p>`;
    txt += `<div class="datos">${f.niveles.map((n) => `<span>${fmt(n.ratio * 100, 1)}%</span><span>${precio(n.precio)}</span>`).join('')}</div>`;
    if (entre >= 0) {
      const a = f.niveles[entre], b = f.niveles[entre + 1];
      txt += `<p>El precio está entre el ${fmt(a.ratio * 100, 1)}% (${precio(a.precio)}) y el ${fmt(b.ratio * 100, 1)}% (${precio(b.precio)}).</p>`;
    }
    return txt + `<p class="nota">Los retrocesos del 50% y 61,8% (en amarillo) son donde más analistas esperan que una ${tramo} haga una pausa o rebote.</p>` + AVISO;
  };

  H.hch = (soloInvertido) => {
    const v = App.visibles();
    const normal = soloInvertido ? null : Analisis.hombroCabezaHombro(v, false);
    const inv = Analisis.hombroCabezaHombro(v, true);
    const p = normal && inv ? (normal.hd.i > inv.hd.i ? normal : inv) : normal || inv;
    if (!p) return `<p>No encontré un hombro-cabeza-hombro${soloInvertido ? ' invertido' : ''} claro en lo que estás viendo. Probá con un rango más largo o con otro instrumento.</p><p class="nota">Que no aparezca también es información: la mayoría de los gráficos no tienen la figura, y forzarla es el error más común.</p>`;
    const color = p.invertido ? COLORES.sube : COLORES.baja;
    dibujo.linea([p.hi, p.v1, p.ca, p.v2, p.hd].map((x) => ({ time: x.time, value: x.precio })), color, { ancho: 2 });
    dibujo.linea(p.cuello, COLORES.aviso, { punteada: true, ancho: 2 });
    const pos = p.invertido ? 'belowBar' : 'aboveBar';
    dibujo.agregarMarcas([
      { time: p.hi.time, position: pos, color, shape: 'circle', text: 'Hombro' },
      { time: p.ca.time, position: pos, color, shape: 'circle', text: 'Cabeza' },
      { time: p.hd.time, position: pos, color, shape: 'circle', text: 'Hombro' },
      ...(p.ruptura ? [{ time: p.ruptura.time, position: p.invertido ? 'aboveBar' : 'belowBar', color: COLORES.aviso, shape: p.invertido ? 'arrowUp' : 'arrowDown', text: 'Ruptura' }] : []),
    ]);
    dibujo.nota(color, p.invertido ? 'HCH invertido' : 'Hombro-cabeza-hombro');
    dibujo.nota(COLORES.aviso, 'Línea de cuello');
    const nombre = p.invertido ? 'hombro-cabeza-hombro invertido' : 'hombro-cabeza-hombro';
    let txt = `<p>Encontré un <b>${nombre}</b> (figura de giro ${p.invertido ? 'alcista' : 'bajista'}): hombros el ${fechaCorta(p.hi.time)} y el ${fechaCorta(p.hd.time)}, cabeza el ${fechaCorta(p.ca.time)}.</p>`;
    txt += p.ruptura
      ? `<p>El precio <b>rompió la línea de cuello</b> el ${fechaCorta(p.ruptura.time)}, que es lo que confirma la figura. La medida clásica proyecta ${precio(p.objetivo)} (${distancia(p.objetivo, p.ultimo)} desde acá).</p>`
      : `<p>Todavía <b>no rompió la línea de cuello</b>: la figura está en formación y puede no completarse. Si la rompe, la medida clásica apunta a ${precio(p.objetivo)}.</p>`;
    return txt + AVISO;
  };

  H.doble = () => {
    const v = App.visibles();
    const d = Analisis.dobleTechoPiso(v);
    if (!d) return '<p>No veo un doble techo ni un doble piso claro en este tramo.</p>';
    const color = d.techo ? COLORES.baja : COLORES.sube, n = d.techo ? 'Techo' : 'Piso';
    dibujo.agregarMarcas([d.p1, d.p2].map((p, i) => ({ time: p.time, position: d.techo ? 'aboveBar' : 'belowBar', color, shape: 'circle', text: `${n} ${i + 1}` })));
    dibujo.nivel(d.valle, COLORES.aviso, 'Confirmación');
    dibujo.nivel(d.objetivo, color, 'Objetivo');
    dibujo.nota(color, d.techo ? 'Doble techo' : 'Doble piso');
    const nombre = d.techo ? 'doble techo' : 'doble piso';
    return `<p>Encontré un <b>${nombre}</b>: el precio llegó dos veces a ${precio(d.p1.precio)} (${fechaCorta(d.p1.time)} y ${fechaCorta(d.p2.time)}) y ${d.techo ? 'no pudo superarlo' : 'no lo perforó'}.</p>` +
      (d.ruptura ? `<p>Ya cruzó la confirmación (${precio(d.valle)}) el ${fechaCorta(d.ruptura)}. Objetivo clásico: ${precio(d.objetivo)}.</p>`
        : `<p>Falta que cruce ${precio(d.valle)} para confirmarse. Objetivo si lo hace: ${precio(d.objetivo)}.</p>`) + AVISO;
  };

  H.triple = () => {
    const t = Patrones.triple(App.visibles());
    if (!t) return '<p>No hay triple techo ni triple piso en este tramo.</p>';
    const color = t.techo ? COLORES.baja : COLORES.sube, n = t.techo ? 'Techo' : 'Piso';
    dibujo.agregarMarcas(t.picos.map((p, i) => ({ time: p.time, position: t.techo ? 'aboveBar' : 'belowBar', color, shape: 'circle', text: `${n} ${i + 1}` })));
    dibujo.nivel(t.cuello, COLORES.aviso, 'Confirmación');
    dibujo.nivel(t.objetivo, color, 'Objetivo');
    dibujo.nota(color, t.techo ? 'Triple techo' : 'Triple piso');
    return `<p>Encontré un <b>${t.techo ? 'triple techo' : 'triple piso'}</b>: tres intentos en la zona de ${precio(t.picos[0].precio)} (${t.picos.map((p) => fechaCorta(p.time)).join(', ')}).</p>` +
      (t.ruptura ? `<p>Ya rompió la confirmación (${precio(t.cuello)}) el ${fechaCorta(t.ruptura)}. Objetivo clásico: ${precio(t.objetivo)}.</p>` : `<p>Se confirma si cruza ${precio(t.cuello)}. Objetivo clásico: ${precio(t.objetivo)}.</p>`) + AVISO;
  };

  H.geometricos = () => {
    const v = App.visibles();
    const g = Patrones.geometricos(v);
    if (!g) return '<p>No encontré un triángulo, cuña, canal ni rectángulo limpio al final del gráfico (los máximos y mínimos no se alinean bien).</p>';
    const info = Patrones.INFO_GEOM[g.tipo];
    const color = info.sesgo === 'alcista' ? COLORES.sube : info.sesgo === 'bajista' ? COLORES.baja : COLORES.aviso;
    dibujo.linea(g.lineaTecho, color, { ancho: 2 });
    dibujo.linea(g.lineaPiso, color, { ancho: 2 });
    dibujo.agregarMarcas([...g.H.map((p) => ({ time: p.time, position: 'aboveBar', color, shape: 'circle', text: '' })), ...g.L.map((p) => ({ time: p.time, position: 'belowBar', color, shape: 'circle', text: '' }))]);
    dibujo.nota(color, info.nombre[0].toUpperCase() + info.nombre.slice(1));
    const ult = v[v.length - 1].close;
    let txt = `<p>Encontré un <b>${info.nombre}</b> en las últimas ${g.hasta - g.desde + 1} ${periodo()}, con ${g.toques} toques en sus líneas. ${info.que}</p>`;
    txt += g.ruptura ? `<p>⚠️ El precio <b>ya salió por ${g.ruptura}</b> (${precio(ult)}). Las rupturas con volumen alto son más confiables.</p>`
      : `<p>El precio sigue adentro: techo en ${precio(g.techo.en(g.hasta))} y piso en ${precio(g.piso.en(g.hasta))} hoy.</p>`;
    return txt + `<p class="nota">La medida clásica proyecta el ancho inicial de la figura (${precio(g.altura)}) desde el punto de ruptura.</p>` + AVISO;
  };

  H.bandera = () => {
    const b = Patrones.bandera(App.visibles());
    if (!b) return '<p>No hay una bandera ni un banderín reciente: hace falta un movimiento fuerte (el mástil) seguido de una pausa corta.</p>';
    const color = b.alza ? COLORES.sube : COLORES.baja;
    dibujo.linea(b.mastil, color, { ancho: 3 });
    dibujo.linea(b.techo, COLORES.aviso, { ancho: 1.5 });
    dibujo.linea(b.piso, COLORES.aviso, { ancho: 1.5 });
    dibujo.nota(color, b.tipo === 'banderin' ? 'Banderín' : 'Bandera');
    return `<p>Encontré un <b>${b.tipo === 'banderin' ? 'banderín' : 'bandera'} ${b.alza ? 'alcista' : 'bajista'}</b>: un ${b.alza ? 'subidón' : 'derrumbe'} de ${pct((b.mastil[1].value / b.mastil[0].value - 1) * 100)} (el mástil) y después una pausa ordenada.</p>` +
      `<p>${b.ruptura ? 'El precio ya rompió la pausa en la dirección del mástil.' : 'Todavía está en la pausa.'} Es una figura de continuación: la medida clásica repite el mástil y apunta a ${precio(b.objetivo)}.</p>` + AVISO;
  };

  H.taza = () => {
    const t = Patrones.tazaConAsa(App.visibles());
    if (!t) return '<p>No veo una taza con asa: hace falta un fondo redondeado entre dos máximos parecidos y una pequeña pausa al final.</p>';
    dibujo.agregarMarcas([
      { time: t.L.time, position: 'aboveBar', color: COLORES.sube, shape: 'circle', text: 'Borde' },
      { time: t.fondo.time, position: 'belowBar', color: COLORES.sube, shape: 'circle', text: 'Fondo' },
      { time: t.R.time, position: 'aboveBar', color: COLORES.sube, shape: 'circle', text: 'Borde' },
    ]);
    dibujo.nivel(t.R.precio, COLORES.aviso, 'Borde de la taza');
    dibujo.nivel(t.objetivo, COLORES.sube, 'Objetivo');
    dibujo.nota(COLORES.sube, 'Taza con asa');
    return `<p>Encontré una <b>taza con asa</b> (figura alcista de William O'Neil): taza de ${fmt(t.prof * 100, 0)}% de profundidad entre el ${fechaCorta(t.L.time)} y el ${fechaCorta(t.R.time)}, y el asa al final.</p>` +
      `<p>${t.ruptura ? 'El precio ya superó el borde: la figura está confirmada.' : `Se confirma si supera ${precio(t.R.precio)}.`} Objetivo clásico: ${precio(t.objetivo)}.</p>` + AVISO;
  };

  H.armonicos = () => {
    const a = Patrones.armonicos(App.visibles());
    if (!a) return '<p>No hay patrones armónicos (Gartley, Murciélago, Mariposa, Cangrejo) que cumplan las proporciones de Fibonacci en este tramo.</p><p class="nota">Son patrones exigentes: sus cinco puntos tienen que respetar proporciones exactas, así que aparecen poco.</p>';
    const { X, A, B, C, D } = a.puntos;
    const color = a.alcista ? COLORES.sube : COLORES.baja;
    dibujo.linea([X, A, B, C, D].map((p) => ({ time: p.time, value: p.precio })), color, { ancho: 2 });
    dibujo.linea([X, B].map((p) => ({ time: p.time, value: p.precio })), color, { ancho: 1, punteada: true });
    dibujo.linea([B, D].map((p) => ({ time: p.time, value: p.precio })), color, { ancho: 1, punteada: true });
    dibujo.agregarMarcas(Object.entries(a.puntos).map(([n, p]) => ({ time: p.time, position: p.tipo === 'H' ? 'aboveBar' : 'belowBar', color, shape: 'circle', text: n })));
    dibujo.nota(color, `${a.patron} ${a.alcista ? 'alcista' : 'bajista'}`);
    const r = a.ratios;
    return `<p>Encontré un <b>${a.patron} ${a.alcista ? 'alcista' : 'bajista'}</b>, terminado en D (${fechaCorta(D.time)}, ${precio(D.precio)}).</p>
      <div class="datos"><span>AB / XA</span><span>${fmt(r.AB, 3)}</span><span>BC / AB</span><span>${fmt(r.BC, 3)}</span><span>CD / BC</span><span>${fmt(r.CD, 3)}</span><span>AD / XA</span><span>${fmt(r.AD, 3)}</span></div>
      <p>La zona de D es donde el patrón anticipa un giro ${a.alcista ? 'hacia arriba' : 'hacia abajo'}${a.reciente > 10 ? ` (D quedó hace ${a.reciente} ${periodo()}: mirá si el giro ya ocurrió)` : ''}.</p>` + AVISO;
  };

  H.velas = () => {
    const v = App.estado.velas, vis = App.visibles();
    const desde = v.length - vis.length;
    const lista = Patrones.velas(v, desde);
    if (!lista.length) return '<p>No hay patrones de velas japonesas relevantes en lo que estás viendo.</p>';
    const recientes = lista.slice(-25);
    dibujo.agregarMarcas(recientes.map((p) => ({
      time: p.time, position: p.sesgo === 'bajista' ? 'aboveBar' : 'belowBar',
      color: p.sesgo === 'alcista' ? COLORES.sube : p.sesgo === 'bajista' ? COLORES.baja : COLORES.aviso,
      shape: p.sesgo === 'alcista' ? 'arrowUp' : p.sesgo === 'bajista' ? 'arrowDown' : 'circle', text: p.nombre,
    })));
    dibujo.nota(COLORES.aviso, 'Velas japonesas');
    const cuenta = {};
    lista.forEach((p) => { cuenta[p.nombre] = (cuenta[p.nombre] || 0) + 1; });
    const ult = lista.slice(-5).reverse();
    return `<p>Marqué ${plural(recientes.length, 'patrón', 'patrones')} de velas${lista.length > recientes.length ? ` (los ${recientes.length} más recientes de ${lista.length})` : ''}.</p>
      <div class="datos">${ult.map((p) => `<span>${fechaCorta(p.time)}</span><span class="${p.sesgo === 'alcista' ? 'sube' : p.sesgo === 'bajista' ? 'baja' : ''}">${p.nombre}</span>`).join('')}</div>
      <p class="nota">Los más frecuentes en el tramo: ${Object.entries(cuenta).sort((a, b) => b[1] - a[1]).slice(0, 3).map(([n, c]) => `${n} (${c})`).join(', ')}. Una vela sola es una pista débil: pesa más cuando aparece sobre un soporte o resistencia.</p>` + AVISO;
  };

  H.divergencias = () => {
    const v = App.estado.velas, vis = App.visibles();
    const lista = Patrones.divergencias(v, v.length - vis.length).slice(-4);
    if (!App.tieneIndicador('rsi')) App.agregarIndicador('rsi');
    if (!lista.length) return '<p>No hay divergencias entre el precio y el RSI en este tramo: el indicador acompaña al precio. Abrí el RSI abajo para que lo veas.</p>';
    for (const d of lista) {
      const color = d.sesgo === 'alcista' ? COLORES.sube : COLORES.baja;
      dibujo.linea([{ time: d.p1.time, value: d.p1.precio }, { time: d.p2.time, value: d.p2.precio }], color, { ancho: 2, punteada: d.oculta });
      dibujo.linea([{ time: d.p1.time, value: d.p1.rsi }, { time: d.p2.time, value: d.p2.rsi }], color, { ancho: 2, punteada: d.oculta, panel: 'rsi' });
    }
    dibujo.nota(COLORES.sube, 'Divergencia alcista'); dibujo.nota(COLORES.baja, 'Divergencia bajista');
    return `<p>Encontré ${plural(lista.length, 'divergencia', 'divergencias')} con el RSI (las dibujé en el precio y en el panel del RSI):</p>
      <div class="datos">${lista.slice().reverse().map((d) => `<span>${fechaCorta(d.p2.time)}</span><span class="${d.sesgo === 'alcista' ? 'sube' : 'baja'}">${d.nombre}</span>`).join('')}</div>
      <p class="nota">Divergencia: el precio hace un nuevo extremo pero el RSI no lo acompaña, señal de que el impulso se debilita. Las "ocultas" (punteadas) sugieren que la tendencia continúa.</p>` + AVISO;
  };

  H.gaps = () => {
    const v = App.estado.velas, vis = App.visibles();
    const lista = Patrones.gaps(v, v.length - vis.length);
    if (!lista.length) return '<p>No hay gaps (huecos entre una vela y la siguiente) en este tramo.</p>';
    const abiertos = lista.filter((g) => !g.cerrado);
    const fin = v[v.length - 1].time;
    for (const g of abiertos.slice(-5)) {
      const color = g.alcista ? COLORES.sube : COLORES.baja;
      if (g.time < fin) {
        dibujo.linea([{ time: g.time, value: g.arriba }, { time: fin, value: g.arriba }], color, { ancho: 1, punteada: true });
        dibujo.linea([{ time: g.time, value: g.abajo }, { time: fin, value: g.abajo }], color, { ancho: 1, punteada: true });
      }
    }
    dibujo.agregarMarcas(lista.slice(-20).map((g) => ({ time: g.time, position: g.alcista ? 'belowBar' : 'aboveBar', color: g.cerrado ? COLORES.texto : g.alcista ? COLORES.sube : COLORES.baja, shape: 'square', text: g.cerrado ? 'gap cerrado' : 'gap' })));
    dibujo.nota(COLORES.sube, 'Gaps abiertos');
    return `<p>Hay ${plural(lista.length, 'gap', 'gaps')} en el tramo; <b>${plural(abiertos.length, 'sigue abierto', 'siguen abiertos')}</b>.</p>
      ${abiertos.length ? `<div class="datos">${abiertos.slice(-5).reverse().map((g) => `<span>${fechaCorta(g.time)} ${g.alcista ? '↑' : '↓'}</span><span>${precio(g.abajo)} – ${precio(g.arriba)}</span>`).join('')}</div>` : ''}
      <p class="nota">Muchos analistas esperan que los gaps "se cierren": el precio tiende a volver a esa zona, que funciona como imán o como soporte/resistencia.</p>` + AVISO;
  };

  H.cruces = (rapida, lenta) => {
    const v = App.estado.velas;
    const c = Analisis.cruces(v, rapida, lenta);
    if (!c.lenta.length) return `<p>No hay suficientes ${periodo()} para una media de ${lenta}.</p>`;
    dibujo.linea(c.rapida, COLORES.ma50, { ancho: 1.5 });
    dibujo.linea(c.lenta, COLORES.ma200, { ancho: 1.5 });
    dibujo.nota(COLORES.ma50, `Media ${rapida}`); dibujo.nota(COLORES.ma200, `Media ${lenta}`);
    dibujo.agregarMarcas(c.cruces.map((x) => ({
      time: x.time, position: x.tipo === 'dorado' ? 'belowBar' : 'aboveBar', color: x.tipo === 'dorado' ? COLORES.sube : COLORES.baja,
      shape: x.tipo === 'dorado' ? 'arrowUp' : 'arrowDown', text: x.tipo === 'dorado' ? 'Cruce dorado' : 'Cruce de la muerte',
    })));
    const ult = c.cruces.slice(-3).reverse();
    const ahora = c.rapida[c.rapida.length - 1].value > c.lenta[c.lenta.length - 1].value;
    return `<p>Marqué las medias de ${rapida} y ${lenta} ${periodo()} y sus <b>${plural(c.cruces.length, 'cruce', 'cruces')}</b>.</p>
      ${ult.length ? `<div class="datos">${ult.map((x) => `<span>${fechaCorta(x.time)}</span><span class="${x.tipo === 'dorado' ? 'sube' : 'baja'}">${x.tipo === 'dorado' ? 'dorado ↑' : 'de la muerte ↓'}</span>`).join('')}</div>` : ''}
      <p>Hoy la media rápida está <b>${ahora ? 'arriba' : 'abajo'}</b> de la lenta.</p>${AVISO}`;
  };

  H.perfil = () => {
    App.agregarIndicador('perfil');
    const p = App.perfil();
    if (!p) return '<p>Activé el perfil de volumen sobre el gráfico.</p>';
    const ult = App.estado.velas[App.estado.velas.length - 1].close;
    return `<p>Activé el <b>perfil de volumen</b> del tramo visible: las barras horizontales muestran cuánto se operó en cada precio.</p>
      <div class="datos"><span>POC (más operado)</span><span>${precio(p.poc)}</span><span>Área de valor (70%)</span><span>${precio(p.vaBajo)} – ${precio(p.vaAlto)}</span></div>
      <p>El precio está ${ult > p.vaAlto ? 'arriba del área de valor: el mercado aceptó precios más altos' : ult < p.vaBajo ? 'abajo del área de valor: el mercado está rechazando la zona de más operaciones' : 'dentro del área de valor: zona de equilibrio'}.</p>
      <p class="nota">El POC funciona como imán: donde más se operó, más gente tiene posiciones que defender. Se recalcula cuando movés el gráfico.</p>`;
  };

  H.ichimoku = () => {
    const v = App.estado.velas;
    if (!App.tieneIndicador('ichimoku')) App.agregarIndicador('ichimoku');
    const ich = I.ichimoku(v), d = ich.desplazamiento, n = v.length - 1;
    const a = ich.spanA[n - d], b = ich.spanB[n - d], c = v[n].close;
    if (a == null || b == null) return '<p>Activé Ichimoku; faltan datos para leer la nube.</p>';
    const arriba = Math.max(a, b), abajo = Math.min(a, b);
    const pos = c > arriba ? 'arriba de la nube (alcista)' : c < abajo ? 'debajo de la nube (bajista)' : 'dentro de la nube (indefinido)';
    const tk = ich.tenkan[n] > ich.kijun[n];
    const futA = ich.spanA[n], futB = ich.spanB[n];
    return `<p>Activé la <b>nube de Ichimoku</b>. Lectura actual:</p>
      <div class="datos"><span>Precio</span><span>${pos}</span><span>Tenkan vs Kijun</span><span class="${tk ? 'sube' : 'baja'}">${tk ? 'Tenkan arriba ↑' : 'Tenkan abajo ↓'}</span><span>Nube futura</span><span class="${futA > futB ? 'sube' : 'baja'}">${futA > futB ? 'verde (alcista)' : 'roja (bajista)'}</span></div>
      <p class="nota">Ichimoku resume tendencia, soporte y momento en un solo indicador. La señal "fuerte" es cuando las tres lecturas coinciden.</p>` + AVISO;
  };

  // Resumen tecnico: junta todas las lecturas como hace TradingView.
  H.resumen = () => {
    const v = App.estado.velas, n = v.length - 1, c = v[n].close;
    if (v.length < 60) return '<p>Hacen falta al menos 60 velas para el resumen técnico.</p>';
    const senales = [];
    const add = (nombre, valor, sesgo) => senales.push({ nombre, valor, sesgo });
    for (const p of [20, 50, 200]) {
      const m = ultimoValor(I.sma(I.cierres(v), p));
      if (m != null) add(`Media ${p}`, `${precio(m)}`, c > m ? 1 : -1);
    }
    const e21 = ultimoValor(I.ema(I.cierres(v), 21));
    if (e21 != null) add('Media exponencial 21', precio(e21), c > e21 ? 1 : -1);
    const r = ultimoValor(I.rsi(v));
    add('RSI 14', fmt(r, 1), r < 30 ? 1 : r > 70 ? -1 : 0);
    const m = I.macd(v), ml = ultimoValor(m.linea), ms = ultimoValor(m.senal);
    add('MACD', `${fmt(ml, 2)} / ${fmt(ms, 2)}`, ml > ms ? 1 : -1);
    const est = I.estocastico(v), k = ultimoValor(est.k);
    add('Estocástico %K', fmt(k, 1), k < 20 ? 1 : k > 80 ? -1 : 0);
    const ax = I.adx(v), adxv = ultimoValor(ax.adx), pdi = ultimoValor(ax.pdi), mdi = ultimoValor(ax.mdi);
    add('ADX', `${fmt(adxv, 1)}${adxv > 25 ? ' (con tendencia)' : ' (sin tendencia)'}`, adxv > 25 ? (pdi > mdi ? 1 : -1) : 0);
    const cc = ultimoValor(I.cci(v));
    add('CCI 20', fmt(cc, 0), cc < -100 ? 1 : cc > 100 ? -1 : 0);
    const w = ultimoValor(I.williams(v));
    add('Williams %R', fmt(w, 1), w < -80 ? 1 : w > -20 ? -1 : 0);
    const st = I.supertrend(v);
    add('Supertrend', st.dir[n] > 0 ? 'alcista' : 'bajista', st.dir[n]);
    const s = I.sar(v);
    add('SAR parabólico', s.dir[n] > 0 ? 'debajo del precio' : 'arriba del precio', s.dir[n]);
    const bb = I.bollinger(v), bs = ultimoValor(bb.arriba), bi = ultimoValor(bb.abajo);
    add('Bollinger', c > bs ? 'arriba de la banda' : c < bi ? 'abajo de la banda' : 'dentro de las bandas', c > bs ? -1 : c < bi ? 1 : 0);
    const ich = I.ichimoku(v), d = ich.desplazamiento, a = ich.spanA[n - d], b = ich.spanB[n - d];
    if (a != null && b != null) add('Ichimoku', c > Math.max(a, b) ? 'arriba de la nube' : c < Math.min(a, b) ? 'debajo de la nube' : 'dentro de la nube', c > Math.max(a, b) ? 1 : c < Math.min(a, b) ? -1 : 0);
    if (v.some((x) => x.volume > 0)) {
      const mf = ultimoValor(I.mfi(v));
      if (mf != null) add('MFI 14', fmt(mf, 1), mf < 20 ? 1 : mf > 80 ? -1 : 0);
    }
    const alc = senales.filter((x) => x.sesgo > 0).length, baj = senales.filter((x) => x.sesgo < 0).length, neu = senales.length - alc - baj;
    const puntaje = (alc - baj) / senales.length;
    const veredicto = puntaje > 0.5 ? 'Fuertemente alcista' : puntaje > 0.15 ? 'Alcista' : puntaje < -0.5 ? 'Fuertemente bajista' : puntaje < -0.15 ? 'Bajista' : 'Neutral';
    const clase = puntaje > 0.15 ? 'sube' : puntaje < -0.15 ? 'baja' : '';
    const sr = Analisis.soportesResistencias(App.visibles());
    const velas = Patrones.velas(v, Math.max(0, v.length - 5));
    const pos = Math.round((puntaje + 1) * 50);
    return `<p>Resumen técnico de <b>${App.nombreSym(App.estado.tipo, App.estado.sym)}</b> con ${senales.length} indicadores:</p>
      <div class="medidor"><div class="medidor-barra"><i style="left:${pos}%"></i></div><div class="medidor-ejes"><span>Bajista</span><span>Neutral</span><span>Alcista</span></div></div>
      <p class="veredicto ${clase}">${veredicto}</p>
      <p class="nota">${alc} alcistas · ${neu} neutrales · ${baj} bajistas</p>
      <div class="datos tres">${senales.map((x) => `<span>${x.nombre}</span><span>${x.valor}</span><span class="${x.sesgo > 0 ? 'sube' : x.sesgo < 0 ? 'baja' : ''}">${x.sesgo > 0 ? '↑' : x.sesgo < 0 ? '↓' : '·'}</span>`).join('')}</div>
      <p>${sr.resistencias[0] ? `Resistencia más cercana: ${precio(sr.resistencias[0].precio)}. ` : ''}${sr.soportes[0] ? `Soporte más cercano: ${precio(sr.soportes[0].precio)}.` : ''}${velas.length ? ` Última vela con patrón: <b>${velas[velas.length - 1].nombre}</b> (${fechaCorta(velas[velas.length - 1].time)}).` : ''}</p>
      <p class="nota">El medidor suma señales de tendencia (medias, Supertrend, Ichimoku) y de osciladores (RSI, estocástico, CCI). Cuando se contradicen, el mercado está en transición.</p>` + AVISO;
  };

  // ---------------- Estrategias ----------------
  function estrategia(id, ajustes) {
    Lab.cargarPreset(id);
    const e = Lab.estrategia;
    if (ajustes.medias) for (const c of [...e.entrada, ...e.salida]) if (c.p.a != null) { c.p.a = ajustes.medias[0]; c.p.b = ajustes.medias[1]; }
    if (ajustes.rsi) { for (const c of e.entrada) if (c.id.startsWith('rsi')) c.p.x = ajustes.rsi[0]; for (const c of e.salida) if (c.id.startsWith('rsi')) c.p.x = ajustes.rsi[1]; }
    if (ajustes.stop != null) document.getElementById('lab-stop').value = ajustes.stop;
    else document.getElementById('lab-stop').value = e.stop ?? '';
    if (ajustes.tp != null) document.getElementById('lab-tp').value = ajustes.tp;
    else document.getElementById('lab-tp').value = e.tp ?? '';
    if (ajustes.medias || ajustes.rsi) { document.getElementById('lab-preset').value = 'propia'; }
    const r = Lab.probar();
    if (!r) return '<p>Elegí un instrumento con histórico.</p>';
    const m = r.res.m;
    const reglas = `<p><b>Compra</b> cuando ${e.entrada.map(Estrategias.textoCond).join(' y ').toLowerCase()}. <b>Vende</b> cuando ${e.salida.map(Estrategias.textoCond).join(' o ').toLowerCase()}${e.stop ? `, o con stop loss de ${fmt(e.stop, 1)}%` : ''}${e.tp ? `, o take profit de ${fmt(e.tp, 1)}%` : ''}.</p>`;
    return `<p>Probé <b>${r.nombre}</b> en el período que estás viendo.</p>${reglas}
      <div class="datos"><span>Resultado</span><span class="${m.retorno >= 0 ? 'sube' : 'baja'}">${pct(m.retorno * 100)}</span><span>Comprar y mantener</span><span class="${m.bh >= 0 ? 'sube' : 'baja'}">${pct(m.bh * 100)}</span><span>Operaciones</span><span>${m.operaciones}</span><span>Aciertos</span><span>${m.aciertos == null ? '—' : fmt(m.aciertos * 100, 0) + '%'}</span><span>Peor caída</span><span class="baja">${pct(m.caida * 100)}</span></div>
      <p>Abajo del gráfico está la curva de capital, y en la pestaña <b>Laboratorio</b> el detalle completo: Sharpe, factor de beneficio y cada operación. Ahí podés cambiar las reglas.</p>`;
  }

  // ---------------- Glosario ----------------
  const GLOSARIO = [
    [/soporte/, 'Un <b>soporte</b> es un precio donde la caída se frenó varias veces: aparecen compradores. Una <b>resistencia</b> es lo mismo para arriba.'],
    [/resistencia/, 'Una <b>resistencia</b> es un precio donde la suba se frenó varias veces. Si se rompe con fuerza, muchas veces pasa a ser soporte.'],
    [/fibo/, 'Los <b>retrocesos de Fibonacci</b> dividen un tramo en 23,6%, 38,2%, 50%, 61,8% y 78,6% para estimar hasta dónde puede corregir el precio.'],
    [/estocastico/, 'El <b>estocástico</b> compara el cierre con el rango de las últimas 14 velas (0 a 100). Arriba de 80 está "sobrecomprado"; abajo de 20, "sobrevendido". Las señales son los cruces de %K con %D.'],
    [/rsi/, 'El <b>RSI</b> mide de 0 a 100 cuánto subió contra cuánto bajó en las últimas 14 velas. Arriba de 70, sobrecompra; abajo de 30, sobreventa.'],
    [/macd/, 'El <b>MACD</b> es la diferencia entre una media exponencial de 12 y otra de 26. Su "señal" es una media de 9 del propio MACD. Cuando lo cruza hacia arriba, el impulso gira al alza; el histograma muestra esa distancia.'],
    [/bollinger/, 'Las <b>bandas de Bollinger</b> son una media de 20 con bandas a 2 desvíos estándar. Cuando se angostan, se viene un movimiento fuerte; tocarlas indica precio estirado.'],
    [/ichimoku|nube/, '<b>Ichimoku</b> es un sistema japonés: la nube (Senkou A y B) marca soporte y resistencia futuros; Tenkan y Kijun son medias de máximos y mínimos; precio arriba de la nube = tendencia alcista.'],
    [/adx|dmi/, 'El <b>ADX</b> mide la FUERZA de la tendencia, no su dirección: arriba de 25 hay tendencia; abajo, mercado lateral. La dirección la dan +DI y −DI.'],
    [/supertrend/, '<b>Supertrend</b> es una línea que va debajo del precio en tendencia alcista y arriba en bajista, separada según la volatilidad (ATR). Cuando el precio la cruza, cambia de lado.'],
    [/sar|parabolico/, 'El <b>SAR parabólico</b> son puntos que persiguen al precio y se aceleran con la tendencia. Cuando el precio los toca, se dan vuelta: se usa como stop móvil.'],
    [/atr/, 'El <b>ATR</b> (rango verdadero promedio) mide cuánto se mueve el precio por vela. Sirve para poner stops a una distancia lógica.'],
    [/vwap/, 'El <b>VWAP</b> es el precio promedio ponderado por volumen. Los institucionales lo usan de referencia: arriba, los compradores dominan.'],
    [/obv/, 'El <b>OBV</b> suma el volumen de los días que sube y resta el de los que baja. Si el OBV sube y el precio no, hay acumulación.'],
    [/mfi|flujo de dinero/, 'El <b>MFI</b> es un RSI que pondera por volumen: mide si entra o sale dinero. 80 y 20 son los extremos.'],
    [/cci/, 'El <b>CCI</b> mide cuánto se aleja el precio de su promedio. Más allá de ±100 el movimiento es inusualmente fuerte.'],
    [/williams/, 'El <b>Williams %R</b> es un estocástico invertido (0 a −100): cerca de 0 está sobrecomprado; cerca de −100, sobrevendido.'],
    [/heikin/, '<b>Heikin Ashi</b> son velas "promediadas": filtran el ruido y hacen más fácil ver la tendencia. No muestran el precio exacto de cada vela.'],
    [/perfil|poc/, 'El <b>perfil de volumen</b> muestra cuánto se operó en cada PRECIO (no en cada fecha). El POC es el precio más operado y el área de valor concentra el 70% del volumen.'],
    [/pivot/, 'Los <b>puntos pivote</b> se calculan con el máximo, mínimo y cierre del período anterior. P es el equilibrio; R1–R3 resistencias y S1–S3 soportes.'],
    [/armonico|gartley|murcielago|mariposa|cangrejo/, 'Los <b>patrones armónicos</b> son figuras de 5 puntos (X, A, B, C, D) cuyos tramos respetan proporciones de Fibonacci. Anticipan un giro en D.'],
    [/divergencia/, 'Hay <b>divergencia</b> cuando el precio marca un nuevo máximo o mínimo y el oscilador (RSI, MACD) no lo acompaña: el impulso se debilita.'],
    [/hombro|cabeza/, 'El <b>hombro-cabeza-hombro</b> son tres máximos con el del medio más alto. Se confirma al romper la línea de cuello. Invertido anticipa una suba.'],
    [/triangulo/, 'Un <b>triángulo</b> se forma cuando máximos y mínimos convergen. Ascendente (techo plano) suele romper arriba; descendente (piso plano), abajo; simétrico, cualquiera.'],
    [/cuna/, 'Una <b>cuña</b> es como un triángulo inclinado. La ascendente suele terminar en baja; la descendente, en suba.'],
    [/bandera|banderin/, 'Una <b>bandera</b> es una pausa corta después de un movimiento fuerte (el mástil). Suele continuar en la misma dirección.'],
    [/taza/, 'La <b>taza con asa</b> es un fondo redondeado seguido de una pequeña pausa. Al superar el borde, es una figura alcista.'],
    [/doble/, 'Un <b>doble techo</b> son dos intentos fallidos de superar un máximo; un <b>doble piso</b>, dos rebotes en el mismo mínimo. Anticipan un giro.'],
    [/gap|hueco/, 'Un <b>gap</b> es un hueco entre el cierre de una vela y la apertura de la siguiente. Muchos analistas esperan que se "cierre".'],
    [/media/, 'Una <b>media móvil</b> promedia los últimos N cierres. La simple pesa todo igual; la exponencial (EMA) da más peso a lo reciente.'],
    [/cruce|dorado|muerte/, 'El <b>cruce dorado</b> es cuando la media corta (50) pasa arriba de la larga (200). El <b>de la muerte</b>, al revés.'],
    [/tendencia|directriz/, 'Una <b>directriz</b> une mínimos crecientes (tendencia alcista) o máximos decrecientes (bajista).'],
    [/sharpe/, 'El <b>ratio de Sharpe</b> mide cuánto rindió una estrategia por cada unidad de riesgo (volatilidad). Arriba de 1 es bueno; arriba de 2, muy bueno.'],
    [/factor de beneficio/, 'El <b>factor de beneficio</b> divide las ganancias totales por las pérdidas totales. Más de 1 significa que la estrategia gana plata.'],
    [/backtest|estrategia/, 'Un <b>backtest</b> prueba una regla de compra y venta con precios pasados. Sirve para descartar ideas malas, no para asegurar ganancias.'],
  ];

  // ---------------- Interprete ----------------
  const AYUDA = `<p>Este es un <b>prototipo</b>: entiendo pedidos como los de abajo. En la versión final los interpreta una IA, así que vas a poder pedirlo como te salga, también hablando 🎙️.</p>
    <p>Puedo marcar soportes, tendencias, Fibonacci, figuras (triángulos, cuñas, canales, banderas, hombro-cabeza-hombro, dobles y triples techos, taza con asa, armónicos), velas japonesas, divergencias y gaps. También agregar indicadores, probar estrategias y darte un resumen técnico.</p>`;

  const NO_TICKER = new Set(('de del la las el los lo en y o a al con sin por para que me mi un una uno unos ' +
    'es son mas menos muy todo toda todos hoy ya se su sus tu te le les ni si no como cuando donde ' +
    'ccl mep usd ars dolares dolar pesos peso rsi macd adx dmi sar atr cci roc obv mfi cmf vwap hull poc gap gaps ' +
    'media medias velas vela linea lineas grafico graficos precio precios ' +
    'ema sma wma hma tp stop').split(' '));

  // nombre hablado -> indicador del catalogo
  const IND_POR_PALABRA = [
    [/rsi estocastico|stoch ?rsi/, 'stochrsi'], [/estocastico/, 'estoc'], [/\bmacd\b/, 'macd'], [/\bcci\b/, 'cci'],
    [/williams/, 'williams'], [/\broc\b|tasa de cambio/, 'roc'], [/awesome/, 'ao'], [/\badx\b|\bdmi\b/, 'adx'],
    [/aroon/, 'aroon'], [/\batr\b/, 'atr'], [/volatilidad historica|volatilidad/, 'hv'], [/ancho de bollinger/, 'bbw'],
    [/\bobv\b|on balance/, 'obv'], [/acumulacion|distribucion/, 'ad'], [/chaikin|\bcmf\b/, 'cmf'], [/\bmfi\b|flujo de dinero/, 'mfi'],
    [/vwap/, 'vwap'], [/\bsar\b|parabolico/, 'sar'], [/supertrend|super trend/, 'supertrend'], [/keltner/, 'keltner'],
    [/donchian/, 'donchian'], [/envolventes de media|envolventes de la media/, 'envolventes'], [/canal de regresion|regresion lineal/, 'regresion'],
    [/\bhull\b/, 'hma'], [/bollinger/, 'bb'], [/volumen(?! de)/, 'vol'], [/\brsi\b/, 'rsi'],
  ];

  async function interpretar(textoOriginal) {
    const t = ' ' + normalizar(textoOriginal) + ' ';
    const partes = [];
    let hizoAlgo = false;

    if (/ que (es|son|significa)| explica| como funciona| para que sirve/.test(t)) {
      const g = GLOSARIO.find(([re]) => re.test(t));
      if (g) return `<p>${g[1]}</p>`;
    }
    if (/ayuda|que (podes|sabes|haces)/.test(t)) return AYUDA;
    if (/limpi|borra|saca(r|lo)? todo|reset/.test(t)) { dibujo.limpiar(true); partes.push('<p>Listo, limpié los dibujos del gráfico.</p>'); hizoAlgo = true; }

    // instrumento. Hay tickers que son palabras comunes o siglas de la propia
    // terminal (DE, A, CCL, SAR...): esas no cuentan como pedido de cambiar
    // de instrumento.
    const pideVer = /(mostra|abri|pone |carga|cambia a|pasa a|anda a|ver |grafico de|quiero ver)/.test(t);
    const palabras = t.trim().split(/\s+/);
    const enMayusculas = new Set(textoOriginal.split(/[^A-Za-z0-9]+/).filter((w) => w.length > 1 && w === w.toUpperCase()).map((w) => w.toLowerCase()));
    const unaSola = palabras.length === 1;
    if (/merval/.test(t) && !unaSola) palabras.unshift('merval');
    if (pideVer || unaSola) {
      for (const p of palabras) {
        if (p.length < 2 || NO_TICKER.has(p)) continue;
        const enc = App.buscarSimbolo(p, { amplia: enMayusculas.has(p) || /\d/.test(p) });
        if (enc) {
          let intervalo;
          if (enc.tipo === 'cripto') intervalo = /15 ?min/.test(t) ? '15m' : /4 ?h|4 horas/.test(t) ? '4h' : /\b1 ?h\b|una hora|1 hora|horario/.test(t) ? '1h' : /semanal/.test(t) ? '1w' : '1d';
          else intervalo = /semanal/.test(t) ? 'w' : 'd';
          await App.cargar(enc.tipo, enc.sym, intervalo);
          partes.push(`<p>Te muestro <b>${App.nombreSym(enc.tipo, enc.sym)}</b> (${App.NOMBRE_TIPO[enc.tipo]}).</p>`);
          hizoAlgo = true;
          break;
        }
      }
    }

    // moneda, escala, tipo de grafico, rango
    if (/en dolares|en usd|\bccl\b|dolarizado/.test(t)) {
      if (await App.setMoneda('USD')) partes.push('<p>Pasé el gráfico a <b>dólares CCL</b>: cada precio se divide por el contado con liquidación de ese día. Así se ve si el activo ganó o perdió valor real.</p>');
      else partes.push('<p>La cripto ya cotiza en dólares (USDT).</p>');
      hizoAlgo = true;
    } else if (/(en|a) pesos\b|\bars\b/.test(t)) { await App.setMoneda('ARS'); partes.push('<p>Volví a pesos.</p>'); hizoAlgo = true; }
    if (/logaritmic/.test(t)) { App.setLog(true); partes.push('<p>Activé la escala logarítmica: las distancias muestran cambios porcentuales, ideal para períodos largos.</p>'); hizoAlgo = true; }
    else if (/escala (normal|lineal|aritmetica)/.test(t)) { App.setLog(false); partes.push('<p>Volví a la escala normal.</p>'); hizoAlgo = true; }
    const tipos = [[/heikin/, 'heikin', 'Heikin Ashi'], [/grafico de linea|en linea\b|solo la linea/, 'linea', 'línea'], [/grafico de barras|en barras|barras ohlc/, 'barras', 'barras'], [/grafico de area|en area/, 'area', 'área'], [/grafico de velas|volve a velas|velas normales/, 'velas', 'velas']];
    for (const [re, tipo, nombre] of tipos) if (re.test(t)) { App.setTipoGrafico(tipo); partes.push(`<p>Cambié a gráfico de ${nombre}.</p>`); hizoAlgo = true; break; }
    const rango = t.match(/(?:ultim[oa]s?|del|de)?\s*(\d+|un|una|medio)\s*(ano|anos|mes|meses)\b/);
    if (rango && !/media|estrategia|proba/.test(t)) {
      const nro = rango[1] === 'un' || rango[1] === 'una' ? 1 : rango[1] === 'medio' ? 0.5 : +rango[1];
      const dias = Math.round(rango[2].startsWith('ano') ? nro * 365 : nro * 30);
      App.setRango(dias);
      await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
      partes.push(`<p>Muestro ${rango[1] === 'medio' ? 'medio año' : `${rango[1]} ${rango[2]}`}.</p>`);
      hizoAlgo = true;
    }

    const esEstrategia = /(estrategia|backtest|proba|probar|simula|testea|regla|sistema)/.test(t);
    const apagar = /(saca|quita|oculta|apaga|elimina)/.test(t);
    const nums = (t.match(/\b\d{1,3}(?:[.]\d+)?\b/g) || []).map(Number);

    // indicadores pedidos por nombre (si no es una estrategia ni un analisis)
    if (!esEstrategia && !/divergencia/.test(t)) {
      const medias = [...t.matchAll(/media(?:s)?(?: movil(?:es)?)?(?: (simple|exponencial|ponderada))?(?: de)? (\d{1,3})\b/g)];
      for (const mm of medias) {
        const id = mm[1] === 'exponencial' ? 'ema' : mm[1] === 'ponderada' ? 'wma' : 'sma';
        const n = +mm[2];
        if (apagar) {
          const inst = App.estado.ind.find((i) => i.id === id && i.p.n === n);
          if (inst) App.quitarIndicador(inst.uid);
        } else App.agregarIndicador(id, { n });
        partes.push(`<p>${apagar ? 'Saqué' : 'Agregué'} la media ${mm[1] || ''} de ${n}.</p>`);
        hizoAlgo = true;
      }
      const ya = new Set();
      for (const [re, id] of IND_POR_PALABRA) {
        if (!re.test(t) || ya.has(id)) continue;
        if (id === 'rsi' && ya.has('stochrsi')) continue;
        if (id === 'bb' && ya.has('bbw')) continue;
        if (id === 'vol' && /perfil de volumen/.test(t)) continue;
        ya.add(id);
        const def = Indicadores.porId[id];
        if (apagar) { App.quitarIndicador(id); partes.push(`<p>Saqué ${def.nombre}.</p>`); }
        else if (!App.tieneIndicador(id)) { App.agregarIndicador(id); partes.push(`<p>Agregué <b>${def.nombre}</b>${def.lugar === 'panel' ? ' en un panel abajo del gráfico' : ''}.</p>`); }
        else partes.push(`<p>${def.nombre} ya está activo.</p>`);
        hizoAlgo = true;
      }
      if (/pivot/.test(t)) {
        const tipo = /camarilla/.test(t) ? 'Camarilla' : /fibo/.test(t) ? 'Fibonacci' : 'Clásicos';
        App.quitarIndicador('pivotes');
        if (!apagar) App.agregarIndicador('pivotes', { tipo });
        partes.push(apagar ? '<p>Saqué los puntos pivote.</p>' : `<p>Agregué los <b>puntos pivote ${tipo.toLowerCase()}</b> (${App.esIntradiario() ? 'del día anterior' : 'del mes anterior'}): P en amarillo, resistencias en rojo y soportes en verde.</p>`);
        hizoAlgo = true;
      }
    }

    if (!App.estado.velas.length && !hizoAlgo) return '<p>Primero elegí un instrumento con histórico.</p>';

    const tareas = [];
    if (/resumen|analiza(lo)? todo|analisis (completo|tecnico)|que ves|como lo ves|diagnostico|veredicto/.test(t)) tareas.push(() => H.resumen());
    if (/soporte|resistencia|niveles/.test(t)) tareas.push(() => H.soportes());
    if (/tendencia(?! \+)|directriz/.test(t) && !esEstrategia) tareas.push(() => H.tendencia());
    if (/fibo/.test(t) && !/pivot/.test(t)) tareas.push(() => H.fibonacci());
    if (/hombro|cabeza|hch/.test(t)) tareas.push(() => H.hch(/invertid/.test(t)));
    if (/triple/.test(t)) tareas.push(() => H.triple());
    else if (/doble/.test(t)) tareas.push(() => H.doble());
    if (/triangulo|cuna|canal(?! de (regresion|keltner|donchian))|rectangulo|lateral|figura|chartista|megafono/.test(t)) tareas.push(() => H.geometricos());
    if (/bandera|banderin/.test(t)) tareas.push(() => H.bandera());
    if (/taza/.test(t)) tareas.push(() => H.taza());
    if (/armonico|gartley|murcielago|mariposa|cangrejo|xabcd/.test(t)) tareas.push(() => H.armonicos());
    if (/velas japonesas|patron(es)? de velas|martillo|envolvente(?!s de)|doji|estrella|harami|marubozu/.test(t)) tareas.push(() => H.velas());
    if (/divergencia/.test(t)) tareas.push(() => H.divergencias());
    if (/\bgaps?\b|hueco/.test(t)) tareas.push(() => H.gaps());
    if (/perfil de volumen|\bpoc\b|volume profile/.test(t) && !apagar) tareas.push(() => H.perfil());
    else if (/perfil de volumen/.test(t) && apagar) { App.quitarIndicador('perfil'); partes.push('<p>Saqué el perfil de volumen.</p>'); hizoAlgo = true; }
    if (/ichimoku|nube/.test(t) && !esEstrategia && !apagar) tareas.push(() => H.ichimoku());

    if (esEstrategia) {
      const stop = t.match(/stop(?: loss)?(?: de| del| en)? (\d+(?:\.\d+)?)/);
      const tp = t.match(/(?:take profit|objetivo|ganancia)(?: de| del| en)? (\d+(?:\.\d+)?)/);
      const aj = { stop: stop ? +stop[1] : null, tp: tp ? +tp[1] : null };
      let id = null;
      if (/tortuga|donchian/.test(t)) id = 'tortugas';
      else if (/supertrend/.test(t)) id = 'supertrend';
      else if (/ichimoku|nube/.test(t)) id = 'ichimoku';
      else if (/macd/.test(t)) id = 'macd';
      else if (/bollinger/.test(t)) id = 'bollinger';
      else if (/estocastico/.test(t)) id = 'estocastico';
      else if (/\bsar\b|parabolico/.test(t)) id = 'sar';
      else if (/tendencia y rsi|tendencia \+ rsi|combinada/.test(t)) id = 'tendencia_rsi';
      else if (/rsi/.test(t)) {
        id = 'rsi';
        const bajo = nums.find((n) => n < 50), alto = nums.find((n) => n > 50 && n < 100);
        if (bajo != null || alto != null) aj.rsi = [bajo ?? 30, alto ?? 70];
      } else if (/dorado|golden|50 y 200|50\/200/.test(t)) id = 'golden';
      else if (/media|cruce/.test(t)) {
        id = 'medias';
        const ns = nums.filter((n) => n >= 3 && n <= 400 && (!stop || n !== +stop[1]) && (!tp || n !== +tp[1]));
        if (ns.length >= 2) aj.medias = [Math.min(ns[0], ns[1]), Math.max(ns[0], ns[1])];
      }
      if (id) tareas.push(() => estrategia(id, aj));
      else if (!tareas.length) return `<p>Tengo estas estrategias armadas: ${Estrategias.PRESETS.map((p) => p.nombre).join(', ')}. Pedime "probá la estrategia de ___", o armá la tuya en la pestaña <b>Laboratorio</b>.</p>`;
    } else if (/cruce|dorado|muerte|golden/.test(t)) {
      const ns = nums.filter((n) => n >= 3);
      const [r, l] = ns.length >= 2 ? [Math.min(ns[0], ns[1]), Math.max(ns[0], ns[1])] : [50, 200];
      tareas.push(() => H.cruces(r, l));
    }

    for (const tarea of tareas) partes.push(tarea());
    if (!hizoAlgo && !tareas.length) {
      return '<p>Ese pedido todavía no lo entiendo (en la versión con IA sí). Probá con los ejemplos de abajo, pedime "ayuda", o preguntame "¿qué es el MACD?".</p>';
    }
    return partes.join('');
  }

  async function pedir(texto) {
    if (!texto.trim()) return;
    Lab.verPestana('asistente');
    // con la IA conectada responde Obol (Claude); si no, el interprete local
    if (window.ObolIA) return window.ObolIA.pedir(texto);
    decir(`<p>${esc(texto)}</p>`, 'yo');
    try { decir(await interpretar(texto)); }
    catch (e) { decir('<p>Algo falló al analizar. Probá de nuevo.</p>'); console.error(e); }
  }

  $('form-asis').addEventListener('submit', (e) => {
    e.preventDefault();
    const t = $('pedido').value;
    $('pedido').value = '';
    pedir(t);
  });

  // ---------------- Sugerencias ----------------
  const SUGERENCIAS = [
    'Resumen técnico', 'Marcá soportes y resistencias', 'Buscá triángulos, cuñas o canales', 'Buscá patrones de velas',
    'Buscá divergencias', 'Buscá armónicos', 'Agregá Ichimoku', 'Perfil de volumen', 'Pivotes Fibonacci',
    'Mostralo en dólares CCL', 'Probá la estrategia de las tortugas con stop 8', '¿Qué es el MACD?', 'Limpiá el gráfico',
  ];
  $('sugerencias').innerHTML = SUGERENCIAS.map((s) => `<button class="chip" type="button">${s}</button>`).join('');
  $('sugerencias').addEventListener('click', (e) => {
    const b = e.target.closest('.chip');
    if (b) pedir(b.textContent);
  });

  // ---------------- Voz ----------------
  const Rec = window.SpeechRecognition || window.webkitSpeechRecognition;
  const mic = $('mic');
  if (!Rec) {
    mic.disabled = true;
    mic.title = 'Tu navegador no reconoce voz. Probá con Chrome, Edge o Safari.';
  } else {
    let rec = null;
    mic.addEventListener('click', () => {
      if (rec) { rec.stop(); return; }
      rec = new Rec();
      rec.lang = 'es-AR';
      rec.interimResults = true;
      let final = '';
      rec.onresult = (e) => {
        let parcial = '';
        for (let i = e.resultIndex; i < e.results.length; i++) {
          if (e.results[i].isFinal) final += e.results[i][0].transcript;
          else parcial += e.results[i][0].transcript;
        }
        $('pedido').value = final + parcial;
      };
      rec.onerror = (e) => { if (e.error === 'not-allowed') decir('<p>No tengo permiso para usar el micrófono. Habilitalo en el navegador.</p>'); };
      rec.onend = () => {
        mic.classList.remove('escuchando'); mic.setAttribute('aria-label', 'Hablar');
        rec = null;
        if (final.trim()) { $('pedido').value = ''; pedir(final); }
      };
      rec.start();
      mic.classList.add('escuchando'); mic.setAttribute('aria-label', 'Dejar de escuchar');
    });
  }

  decir(`<p>¡Hola! Soy el asistente de la terminal. Pedime que marque cosas en el gráfico y te explico qué significan.</p>${AYUDA}`);

  // para pruebas automaticas
  window.Asistente = { pedir, interpretar, H, decir, esc, AYUDA };
})();
