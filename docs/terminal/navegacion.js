// Navegación de la terminal: une las tres secciones (Gráfico, Mercado,
// Monitor) en la barra de arriba, deja enlazar cada una (#mercado/mapa,
// #monitor), pliega el resumen del día, pone ayudas al pasar el mouse y
// muestra un tour la primera vez. No toca datos: solo coordina lo que ya
// hacen app.js, mercado.js y monitor.js.
'use strict';

(() => {
  const $ = (id) => document.getElementById(id);
  const esp = $('esp');
  const tabMercado = $('abrir-mercado');
  const tabsEspacio = () => document.querySelectorAll('#espacios [data-espacio]');
  const enMonitor = () => !$('monitor').hidden;

  // ---------- Qué sección está marcada ----------
  function marcar() {
    const mercado = !esp.hidden;
    tabMercado.setAttribute('aria-selected', String(mercado));
    const actual = enMonitor() ? 'monitor' : 'terminal';
    tabsEspacio().forEach((b) => b.setAttribute('aria-selected', String(!mercado && b.dataset.espacio === actual)));
  }
  function enlazar(hash) {
    const url = location.pathname + location.search + (hash ? '#' + hash : '');
    if (location.hash.slice(1) !== hash) history.replaceState(null, '', url);
  }
  document.addEventListener('mercado-abierto', (e) => { marcar(); enlazar('mercado/' + e.detail); });
  document.addEventListener('mercado-cerrado', () => { marcar(); enlazar(enMonitor() ? 'monitor' : ''); });
  // Gráfico o Monitor con Mercado abierto: se cierra Mercado (monitor.js ya cambió de espacio).
  $('espacios').addEventListener('click', (e) => {
    const b = e.target.closest('[data-espacio]');
    if (!b) return;
    if (!esp.hidden) Mercado.cerrar();
    marcar();
    enlazar(b.dataset.espacio === 'monitor' ? 'monitor' : '');
  });

  // Entrar por un enlace: #mercado, #mercado/bonos, #monitor, #grafico
  function seguirEnlace() {
    const [seccion, pestana] = location.hash.slice(1).toLowerCase().split('/');
    if (seccion === 'mercado') {
      const ok = Mercado.PESTANAS.some(([id]) => id === pestana);
      Mercado.abrir(ok ? pestana : undefined);
    } else if (seccion === 'monitor') {
      if (!esp.hidden) Mercado.cerrar();
      Monitor.mostrar('monitor');
    } else if (seccion === 'grafico' || seccion === 'terminal') {
      if (!esp.hidden) Mercado.cerrar();
      Monitor.mostrar('terminal');
    }
    marcar();
  }
  window.addEventListener('hashchange', seguirEnlace);
  // monitor.js restaura el último espacio con un setTimeout(0): ir después.
  setTimeout(() => { if (location.hash) seguirEnlace(); else marcar(); }, 30);
  // Si se entró directo a Mercado, la pestaña se dibujó antes de que llegaran
  // las cotizaciones: cuando llegan la primera vez, se vuelve a dibujar.
  document.addEventListener('paneles', () => {
    if (esp.hidden) return;
    const sel = document.querySelector('#esp-tabs [data-esp][aria-selected="true"]');
    if (sel) Mercado.abrir(sel.dataset.esp);
  }, { once: true });

  // ---------- Alto del encabezado y del pie (Mercado se acomoda entre los dos) ----------
  const barra = document.querySelector('.barra');
  const cinta = $('cinta');
  const pie = document.querySelector('.pie');
  function medir() {
    const r = document.documentElement.style;
    r.setProperty('--alto-cab', Math.round(cinta.offsetTop + cinta.offsetHeight) + 'px');
    r.setProperty('--alto-pie', Math.round(pie.offsetHeight) + 'px');
  }
  new ResizeObserver(medir).observe(barra);
  new ResizeObserver(medir).observe(cinta);
  new ResizeObserver(medir).observe(pie);
  medir();

  // ---------- Ayudas al pasar el mouse ----------
  // El title del navegador tarda y no se ve en los íconos; se pasa a data-tip.
  function ayuda(el, lado) {
    const t = el.getAttribute('title');
    if (!t) return;
    el.dataset.tip = t;
    if (lado) el.dataset.tipLado = lado;
    el.removeAttribute('title');
    // con texto propio (que puede ocultarse si falta lugar) se nombra por ese texto
    const txt = el.querySelector('.txt');
    if (!el.getAttribute('aria-label')) el.setAttribute('aria-label', txt ? txt.textContent.trim() : t);
  }
  document.querySelectorAll('#dibujo button').forEach((b) => ayuda(b, 'der'));
  document.querySelectorAll('.barra-herr .boton-herr').forEach((b) => ayuda(b));
  document.querySelectorAll('.pie-grafico .grupo button').forEach((b) => ayuda(b, 'arriba'));
  // Las secciones conservan el nombre visible como nombre accesible.
  document.querySelectorAll('#espacios [role="tab"]').forEach((b) => {
    const t = b.getAttribute('title');
    if (!t) return;
    b.dataset.tip = t; b.removeAttribute('title');
  });

  // ---------- Categorías de la lista: una fila que se desliza ----------
  const cats = $('pestanas'), izq = $('cats-izq'), der = $('cats-der');
  function flechas() {
    izq.hidden = cats.scrollLeft < 4;
    der.hidden = cats.scrollLeft + cats.clientWidth >= cats.scrollWidth - 4;
  }
  izq.addEventListener('click', () => { cats.scrollLeft -= 140; });
  der.addEventListener('click', () => { cats.scrollLeft += 140; });
  cats.addEventListener('scroll', flechas, { passive: true });
  // la rueda del mouse también la desliza
  cats.addEventListener('wheel', (e) => {
    if (Math.abs(e.deltaY) <= Math.abs(e.deltaX)) return;
    e.preventDefault(); cats.scrollLeft += e.deltaY;
  }, { passive: false });
  cats.addEventListener('click', (e) => {
    const b = e.target.closest('button');
    if (b) b.scrollIntoView({ inline: 'nearest', block: 'nearest' });
  });
  new ResizeObserver(flechas).observe(cats);
  flechas();

  // ---------- Resumen del día plegable ----------
  const CLAVE_RESUMEN = 'obol-resumen';
  const resumen = $('resumen');
  const toggle = $('resumen-toggle');
  function plegar(si) {
    resumen.classList.toggle('plegado', si);
    toggle.setAttribute('aria-expanded', String(!si));
  }
  const guardado = localStorage.getItem(CLAVE_RESUMEN);
  plegar(guardado ? guardado === 'plegado' : window.innerHeight < 1000);
  $('resumen-mini').textContent = 'Dólares, inflación, riesgo país y las acciones que más se movieron';
  toggle.addEventListener('click', () => {
    const si = !resumen.classList.contains('plegado');
    plegar(si);
    localStorage.setItem(CLAVE_RESUMEN, si ? 'plegado' : 'abierto');
  });

  // ---------- Tour de bienvenida ----------
  const CLAVE_TOUR = 'obol-tour-visto';
  const PASOS = [
    { titulo: 'Bienvenido a la Terminal de Obol',
      texto: 'Datos del mercado argentino, cripto y el mundo, con una IA que te explica todo. Te muestro en medio minuto dónde está cada cosa.',
      boton: 'Empezar' },
    { el: '#abrir-paleta', titulo: 'Buscá lo que quieras',
      texto: 'Escribí un ticker (GGAL, AL30), el nombre de una empresa o una herramienta, como “bonos” o “mapa”.',
      nota: 'Atajo: Ctrl + K desde cualquier parte.' },
    { el: '.panel.lista', titulo: 'Elegí un instrumento',
      texto: 'Arriba elegís la categoría: acciones, bonos, CEDEARs, cripto… Tocá una fila para verla en el gráfico.',
      nota: 'Con la ★ del gráfico la guardás en favoritos.' },
    { el: '.panel.grafico', titulo: 'El gráfico',
      texto: 'En la barra de arriba cambiás el período, sumás indicadores o lo comparás con otro activo. A la izquierda están las herramientas para dibujar: líneas, Fibonacci o medir una subida.' },
    { el: '.panel.lateral', titulo: 'Preguntale a Obol',
      texto: 'La IA te explica el gráfico, marca soportes y resistencias, prueba estrategias y te dice dónde rinde más tu plata.',
      nota: 'Elegí si querés que te hable como a un principiante o como a un profesional.' },
    { el: '.nav-secciones', titulo: 'Más herramientas',
      texto: '<b>Mercado</b>: mapa de calor, bonos, curva en pesos, dólar implícito, calendario y más. <b>Monitor</b>: varios paneles conectados para seguir todo de un vistazo.',
      nota: 'Si te perdés, tocá el botón ? de arriba.', boton: 'Listo' },
  ];
  let tour = null, paso = 0, volverA = null;

  function armarTour() {
    tour = document.createElement('div');
    tour.className = 'tour'; tour.hidden = true;
    tour.innerHTML = '<div class="tour-foco" aria-hidden="true"></div>'
      + '<div class="tour-caja" role="dialog" aria-modal="true" aria-labelledby="tour-titulo">'
      + '<div class="tour-paso" id="tour-paso"></div><h2 id="tour-titulo"></h2><div id="tour-texto"></div>'
      + '<div class="tour-puntos" id="tour-puntos" aria-hidden="true"></div>'
      + '<div class="tour-botones"><button type="button" class="tour-saltar" data-tour="fin">Saltar</button>'
      + '<button type="button" class="sec" data-tour="atras">Atrás</button>'
      + '<button type="button" class="pri" data-tour="sig">Siguiente</button></div></div>';
    document.body.appendChild(tour);
    tour.addEventListener('click', (e) => {
      const b = e.target.closest('[data-tour]');
      if (!b) return;
      if (b.dataset.tour === 'fin') cerrarTour();
      else if (b.dataset.tour === 'atras') mostrarPaso(paso - 1);
      else if (paso >= PASOS.length - 1) cerrarTour();
      else mostrarPaso(paso + 1);
    });
    tour.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') { e.stopPropagation(); cerrarTour(); }
      else if (e.key === 'ArrowRight') mostrarPaso(Math.min(paso + 1, PASOS.length - 1));
      else if (e.key === 'ArrowLeft') mostrarPaso(Math.max(paso - 1, 0));
      else if (e.key === 'Tab') {   // el foco no sale de la caja
        const bs = [...tour.querySelectorAll('button:not([hidden])')];
        const i = bs.indexOf(document.activeElement);
        if (e.shiftKey && i <= 0) { e.preventDefault(); bs[bs.length - 1].focus(); }
        else if (!e.shiftKey && i === bs.length - 1) { e.preventDefault(); bs[0].focus(); }
      }
    });
    window.addEventListener('resize', () => { if (tour && !tour.hidden) mostrarPaso(paso); });
  }

  function mostrarPaso(n) {
    paso = Math.max(0, Math.min(n, PASOS.length - 1));
    const p = PASOS[paso];
    const caja = tour.querySelector('.tour-caja');
    const foco = tour.querySelector('.tour-foco');
    $('tour-paso').textContent = paso ? `Paso ${paso} de ${PASOS.length - 1}` : 'Primera vez';
    $('tour-titulo').textContent = p.titulo;
    $('tour-texto').innerHTML = `<p>${p.texto}</p>` + (p.nota ? `<p><small>${p.nota}</small></p>` : '');
    $('tour-puntos').innerHTML = PASOS.slice(1).map((_, i) => `<i class="${i < paso ? 'ya' : ''}"></i>`).join('');
    tour.querySelector('[data-tour="atras"]').hidden = paso === 0;
    tour.querySelector('[data-tour="sig"]').textContent = p.boton || 'Siguiente';
    tour.querySelector('[data-tour="fin"]').hidden = paso === PASOS.length - 1;

    const el = p.el && document.querySelector(p.el);
    const vw = window.innerWidth, vh = window.innerHeight;
    const r = el && el.getBoundingClientRect();
    if (!el || r.width === 0) {
      foco.style.cssText = `top:${vh / 2}px;left:${vw / 2}px;width:0;height:0`;
      caja.style.cssText = 'top:50%;left:50%;transform:translate(-50%,-50%)';
    } else {
      if (r.top < 0 || r.bottom > vh) el.scrollIntoView({ block: 'nearest' });
      const q = el.getBoundingClientRect();
      const m = 6;
      foco.style.cssText = `top:${q.top - m}px;left:${q.left - m}px;width:${q.width + 2 * m}px;height:${q.height + 2 * m}px`;
      // a la derecha, a la izquierda, abajo o arriba del elemento, donde entre
      const w = caja.offsetWidth, h = caja.offsetHeight, sep = 18;
      let top, left;
      if (q.right + sep + w < vw - 8) { left = q.right + sep; top = q.top; }
      else if (q.left - sep - w > 8) { left = q.left - sep - w; top = q.top; }
      else if (q.bottom + sep + h < vh - 8) { top = q.bottom + sep; left = q.left; }
      else { top = Math.max(8, q.top - sep - h); left = q.left; }
      top = Math.max(8, Math.min(top, vh - h - 8));
      left = Math.max(8, Math.min(left, vw - w - 8));
      caja.style.cssText = `top:${top}px;left:${left}px`;
    }
    tour.querySelector('[data-tour="sig"]').focus();
  }

  function abrirTour() {
    if (!tour) armarTour();
    volverA = document.activeElement;
    if (!esp.hidden) Mercado.cerrar();
    if (enMonitor()) { Monitor.mostrar('terminal'); marcar(); enlazar(''); }
    tour.hidden = false;
    mostrarPaso(0);
  }
  function cerrarTour() {
    tour.hidden = true;
    localStorage.setItem(CLAVE_TOUR, '1');
    if (volverA && volverA.focus) volverA.focus();
  }
  $('abrir-ayuda').addEventListener('click', abrirTour);
  if (!localStorage.getItem(CLAVE_TOUR) && !location.hash) setTimeout(abrirTour, 1200);

  window.Navegacion = { abrirTour, marcar };
})();
