// Calendario del inversor: junta lo que publica el INDEC y la Fed (foto de
// armar_agenda.py), los feriados (ArgentinaDatos, en vivo) y lo que se calcula
// solo: vencimientos de letras y bonos en pesos (pesos.js), pagos de los
// soberanos en dolares (renta-fija.js) y vencimientos de opciones de BYMA.
// Tambien arma un archivo .ics para sumarlo al calendario del telefono.
'use strict';

const Agenda = (() => {
  const TIPOS = {
    indec: 'Datos del INDEC', fed: 'Reserva Federal', pesos: 'Vencimientos en pesos',
    bonos: 'Pagos de bonos en dólares', opciones: 'Vencimiento de opciones', feriado: 'Feriados',
  };
  const iso = (d) => d.toISOString().slice(0, 10);
  const hoyISO = () => { const h = new Date(); return iso(new Date(Date.UTC(h.getFullYear(), h.getMonth(), h.getDate()))); };
  const fechaLarga = (s) => s.split('-').reverse().join('/');

  let ferCache = null;
  function feriados() {
    if (!ferCache) {
      const a = new Date().getFullYear();
      ferCache = Promise.allSettled([a, a + 1].map((y) => pedirConTope(`https://api.argentinadatos.com/v1/feriados/${y}`).then((r) => (r.ok ? r.json() : []))))
        .then((rs) => rs.flatMap((r) => (r.status === 'fulfilled' && Array.isArray(r.value) ? r.value : [])));
    }
    return ferCache;
  }

  function fijos() {
    if (typeof AGENDA_FIJA === 'undefined') return [];
    return AGENDA_FIJA.eventos.map((e) => ({ ...e, tipo: e.clave === 'fomc' ? 'fed' : 'indec' }));
  }

  function vencimientosPesos() {
    const out = [];
    const tipoPanel = (t) => ((App.estado.paneles.letras || []).some((f) => f.sym === t) ? 'letras' : 'bonds');
    for (const b of Pesos.FIJA) {
      out.push({ fecha: b.vence, tipo: 'pesos', clave: 'fija', titulo: `Vence ${b.clase} ${b.t}`, detalle: `paga $ ${App.fmt(b.final, 2)} por cada 100 nominales`, imp: 2, ir: `${tipoPanel(b.t)}:${b.t}` });
    }
    for (const b of Pesos.CER) {
      out.push({ fecha: b.vence, tipo: 'pesos', clave: 'cer', titulo: `Vence la BONCER ${b.t}`, detalle: 'paga el capital ajustado por inflación (CER)', imp: 2, ir: `bonds:${b.t}` });
    }
    for (const b of Pesos.DL) {
      out.push({ fecha: b.vence, tipo: 'pesos', clave: 'dl', titulo: `Vence el dollar linked ${b.t}`, detalle: 'paga US$ 100 por cada 100 nominales, en pesos al dólar oficial', imp: 2, ir: `${tipoPanel(b.t)}:${b.t}` });
    }
    return out;
  }

  // un evento por fecha de pago, con lo que paga cada serie (GD y AL pagan igual)
  function pagosBonos(desde) {
    const porFecha = new Map();
    for (const [serie] of Object.entries(RentaFija.SERIES)) {
      const tickers = RentaFija.BONOS.filter((b) => String(b.serie) === serie).map((b) => b.ticker);
      for (const f of RentaFija.flujos(serie)) {
        if (f.fecha < desde) continue;
        const l = porFecha.get(f.fecha) || [];
        l.push({ tickers, ...f });
        porFecha.set(f.fecha, l);
      }
    }
    return [...porFecha].map(([fecha, l]) => ({
      fecha, tipo: 'bonos', clave: 'cupon', imp: 3,
      titulo: 'Pagan los bonos soberanos en dólares',
      detalle: 'por cada 100 nominales: ' + l.map((x) => `${x.tickers.join('/')} US$ ${App.fmt(x.total, 2)}${x.amort ? ` (renta ${App.fmt(x.interes, 2)} + amortización ${App.fmt(x.amort, 2)})` : ''}`).join(' · '),
      ir: `bonds:${l[0].tickers.find((t) => t.startsWith('AL')) || l[0].tickers[0]}D`,
    }));
  }

  // opciones de BYMA: vencen el tercer viernes de los meses pares
  function opciones(desde, hasta) {
    const out = [];
    const d0 = new Date(desde + 'T00:00:00Z');
    for (let k = 0; k < 14; k++) {
      const a = d0.getUTCFullYear() + Math.floor((d0.getUTCMonth() + k) / 12), m = (d0.getUTCMonth() + k) % 12;
      if (m % 2 === 0) continue; // getUTCMonth: 1 = febrero
      const primero = new Date(Date.UTC(a, m, 1));
      const viernes = 1 + (5 - primero.getUTCDay() + 7) % 7 + 14;
      const f = iso(new Date(Date.UTC(a, m, viernes)));
      if (f >= desde && f <= hasta) out.push({ fecha: f, hora: '17:00', tipo: 'opciones', clave: 'opciones', titulo: 'Vencen las opciones de BYMA', detalle: 'GGAL, YPFD, PAMP, ALUA y el resto de las series del mes', imp: 1 });
    }
    return out;
  }

  async function eventos(dias = 90) {
    const desde = hoyISO();
    const hasta = iso(new Date(Date.parse(desde) + dias * 864e5));
    const fer = await feriados();
    const todos = [
      ...fijos(), ...vencimientosPesos(), ...pagosBonos(desde), ...opciones(desde, hasta),
      ...fer.map((f) => ({ fecha: f.fecha, tipo: 'feriado', clave: 'feriado', titulo: `Feriado: ${f.nombre}`, detalle: 'no opera el mercado argentino', imp: 1 })),
    ];
    const feriadoSet = new Set(fer.map((f) => f.fecha));
    return {
      desde, hasta, feriados: feriadoSet,
      lista: todos.filter((e) => e.fecha >= desde && e.fecha <= hasta)
        .sort((a, b) => a.fecha.localeCompare(b.fecha) || (a.hora || '99').localeCompare(b.hora || '99') || b.imp - a.imp),
    };
  }

  // ---- archivo .ics ----
  const escICS = (s) => String(s).replace(/\\/g, '\\\\').replace(/[,;]/g, (c) => '\\' + c).replace(/\n/g, '\\n');
  const plegar = (l) => { const out = []; while (l.length > 74) { out.push(l.slice(0, 74)); l = ' ' + l.slice(74); } out.push(l); return out.join('\r\n'); };
  function ics(lista) {
    const sello = new Date().toISOString().replace(/[-:]/g, '').slice(0, 15) + 'Z';
    const lineas = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Obol//Terminal//ES', 'CALSCALE:GREGORIAN', 'X-WR-CALNAME:Obol · Calendario del inversor'];
    lista.forEach((e, i) => {
      lineas.push('BEGIN:VEVENT', `UID:${e.fecha.replace(/-/g, '')}-${e.clave}-${i}@obol-terminal`, `DTSTAMP:${sello}`);
      if (e.hora) { // hora argentina (UTC-3) pasada a UTC
        const [h, m] = e.hora.split(':').map(Number);
        const t = new Date(Date.parse(e.fecha + 'T00:00:00Z') + ((h + 3) * 60 + m) * 60e3);
        const u = t.toISOString().replace(/[-:]/g, '').slice(0, 15) + 'Z';
        lineas.push(`DTSTART:${u}`, `DTEND:${u}`);
      } else {
        const d = e.fecha.replace(/-/g, '');
        const sig = new Date(Date.parse(e.fecha + 'T00:00:00Z') + 864e5).toISOString().slice(0, 10).replace(/-/g, '');
        lineas.push(`DTSTART;VALUE=DATE:${d}`, `DTEND;VALUE=DATE:${sig}`);
      }
      lineas.push(plegar(`SUMMARY:${escICS(e.titulo)}`), plegar(`DESCRIPTION:${escICS(`${e.detalle || ''}\n${TIPOS[e.tipo]}. Obol Terminal.`)}`), 'END:VEVENT');
    });
    lineas.push('END:VCALENDAR');
    return lineas.join('\r\n') + '\r\n';
  }

  return { TIPOS, eventos, ics, fechaLarga };
})();
