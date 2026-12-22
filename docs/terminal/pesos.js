// Renta fija en pesos: tasa fija (LECAP / BONCAP), CER (BONCER cero cupon) y
// dollar linked. De cada emision se guarda solo lo que no cambia (vencimiento,
// pago final, base CER); el precio sale en vivo de data912 y el CER y el A3500
// del BCRA. Con eso se arman las curvas, la inflacion que descuenta el mercado
// (tasa fija contra CER) y el dolar oficial de equilibrio (tasa fija contra
// dollar linked).
'use strict';

const Pesos = (() => {
  // Pago final por cada 100 VN (capital + interes capitalizado). Fuente: IOL,
  // 14/12/2026.
  const FIJA = [
    { t: 'S29E7', vence: '2027-01-29', final: 111.684903382708, clase: 'LECAP' },
    { t: 'T15E7', vence: '2027-01-15', final: 161.103773424662, clase: 'BONCAP' },
    { t: 'S16F7', vence: '2027-02-16', final: 105.667703609618, clase: 'LECAP' },
    { t: 'S26F7', vence: '2027-02-26', final: 108.367620173136, clase: 'LECAP' },
    { t: 'T30A7', vence: '2027-04-30', final: 157.341021239411, clase: 'BONCAP' },
    { t: 'T31Y7', vence: '2027-05-31', final: 151.562783656542, clase: 'BONCAP' },
    { t: 'T30J7', vence: '2027-06-30', final: 156.037290806884, clase: 'BONCAP' },
    { t: 'S16L7', vence: '2027-07-16', final: 120.444355657512, clase: 'LECAP' },
  ];

  // Valor tecnico por 100 VN con el CER de FOTO_CER. Ajustan por CER y pagan
  // todo al vencimiento.
  const FOTO_CER = { fecha: '2026-11-27', valor: 878.30544552947 };
  const CER = [
    { t: 'TZXM7', vence: '2027-03-31', vt: 243.0840346553835 },
    { t: 'TZXA7', vence: '2027-04-30', vt: 134.73047398051935 },
    { t: 'TZXY7', vence: '2027-05-31', vt: 133.14135104215097 },
    { t: 'TZX27', vence: '2027-06-30', vt: 438.30239335688765 },
    { t: 'TZXS7', vence: '2027-09-30', vt: 121.47061101430033 },
    { t: 'TZXO7', vence: '2027-10-29', vt: 110.96864558060578 },
    { t: 'TZXD7', vence: '2027-12-15', vt: 324.04101714975525 },
    { t: 'TZXM8', vence: '2028-03-31', vt: 121.11109333839305 },
    { t: 'TZX28', vence: '2028-06-30', vt: 438.30239335688765 },
    { t: 'TZXS8', vence: '2028-09-29', vt: 121.47061101430033 },
    { t: 'TZXD8', vence: '2028-12-15', vt: 110.96864558060578 },
    { t: 'TZXM9', vence: '2029-03-28', vt: 121.11109333839305 },
  ];

  // Pagan 100 dolares por cada 100 VN, convertidos al A3500 de pocos dias
  // antes del vencimiento.
  const DL = [
    { t: 'D15E7', vence: '2027-01-15' },
    { t: 'D29E7', vence: '2027-01-29' },
    { t: 'D12M7', vence: '2027-03-12' },
    { t: 'D31M7', vence: '2027-03-31' },
    { t: 'D10Y7', vence: '2027-05-10' },
    { t: 'TZV27', vence: '2027-06-30' },
    { t: 'TZV28', vence: '2028-06-30' },
  ];
  const FOTO_A3500 = { fecha: '2026-12-14', valor: 1629.4082 };

  // Feriados nacionales (los inamovibles y los de semana santa y carnaval).
  // Los trasladables pueden correrse un dia: el error en el CER es minimo.
  const FERIADOS = new Set([
    '2026-12-08', '2026-12-25',
    '2027-01-01', '2027-02-08', '2027-02-09', '2027-03-24', '2027-03-25', '2027-03-26', '2027-04-02',
    '2027-05-01', '2027-05-25', '2027-06-20', '2027-07-09', '2027-12-08', '2027-12-25',
  ]);

  const aFecha = (s) => new Date(s + 'T00:00:00Z');
  const iso = (d) => d.toISOString().slice(0, 10);
  const dias = (a, b) => Math.round((aFecha(b) - aFecha(a)) / 86400000);
  const habil = (d) => ![0, 6].includes(d.getUTCDay()) && !FERIADOS.has(iso(d));
  function moverHabiles(fecha, n) {
    const d = aFecha(fecha), paso = n < 0 ? -1 : 1;
    for (let k = Math.abs(n); k > 0;) { d.setUTCDate(d.getUTCDate() + paso); if (habil(d)) k--; }
    return iso(d);
  }
  const hoyISO = (h = new Date()) => iso(new Date(Date.UTC(h.getFullYear(), h.getMonth(), h.getDate())));
  const liquidacion = (h) => moverHabiles(hoyISO(h), 1); // T+1
  const refCER = (h) => moverHabiles(hoyISO(h), -10); // CER de 10 dias habiles antes

  // ultimo valor de una serie en o antes de una fecha
  const valorAl = (serie, fecha) => { let v = null; for (const x of serie) { if (x.fecha <= fecha) v = x; else break; } return v; };

  async function serieBCRA(id) {
    const r = await pedirConTope(rutaDatos(`/bcra/serie?id=${id}`), {}, 30000);
    if (!r.ok) throw new Error('BCRA ' + r.status);
    const filas = await r.json();
    if (!Array.isArray(filas) || !filas.length) throw new Error('BCRA vacio');
    return filas;
  }
  let ctxCache = null;
  // CER y A3500 del dia; si el servidor no esta, la foto guardada
  function contexto() {
    if (!ctxCache) {
      ctxCache = Promise.allSettled([serieBCRA(30), serieBCRA(5)]).then(([c, a]) => {
        const fRef = refCER();
        const cer = c.status === 'fulfilled' ? valorAl(c.value, fRef) : null;
        const a35 = a.status === 'fulfilled' ? valorAl(a.value, hoyISO()) : null;
        return {
          cer: cer || FOTO_CER, cerVivo: !!cer, refBuscada: fRef,
          a3500: a35 || FOTO_A3500, a3500Vivo: !!a35,
        };
      });
      setTimeout(() => { ctxCache = null; }, 3600e3);
    }
    return ctxCache;
  }

  // rendimientos de un cero cupon: cobra `final` en `d` dias pagando `precio`
  function cero(precio, final, d) {
    const r = final / precio;
    const tirea = r ** (365 / d) - 1;
    const anios = d / 365;
    return { tirea, tem: r ** (30 / d) - 1, tna: (r - 1) * 365 / d, directa: r - 1, duration: anios / (1 + tirea) };
  }

  // TIREA de la curva de tasa fija a `d` dias, interpolando entre emisiones.
  // Fuera del tramo que cubren las LECAPs y BONCAPs no se extrapola.
  function tasaFijaA(puntos, d) {
    const p = [...puntos].sort((a, b) => a.dias - b.dias);
    if (!p.length || d < p[0].dias || d > p[p.length - 1].dias) return null;
    for (let i = 1; i < p.length; i++) {
      if (d <= p[i].dias) {
        const a = p[i - 1], b = p[i], w = (d - a.dias) / ((b.dias - a.dias) || 1);
        return a.r.tirea + w * (b.r.tirea - a.r.tirea);
      }
    }
    return p[0].r.tirea;
  }

  // precios: funcion ticker -> { precio, var, vol, tipo } o null
  function analizar(precios, ctx, h = new Date()) {
    const liq = liquidacion(h);
    const fija = FIJA.map((b) => {
      const p = precios(b.t), d = dias(liq, b.vence);
      return { ...b, p, dias: d, r: p && d > 0 ? cero(p.precio, b.final, d) : null };
    });
    const factor = ctx.cer.valor / FOTO_CER.valor; // cuanto subio el CER desde la foto
    const cer = CER.map((b) => {
      const p = precios(b.t), d = dias(liq, b.vence), vt = b.vt * factor;
      return { ...b, p, dias: d, vtHoy: vt, r: p && d > 0 ? cero(p.precio, vt, d) : null };
    });
    const dl = DL.map((b) => {
      const p = precios(b.t), d = dias(liq, b.vence);
      const usd = p ? p.precio / ctx.a3500.valor : null; // precio en dolares por 100 VN
      return { ...b, p, dias: d, usd, r: usd && d > 0 ? cero(usd, 100, d) : null };
    });
    const conFija = fija.filter((f) => f.r);
    // inflacion de equilibrio: la que iguala una BONCER con la tasa fija al mismo plazo
    const breakeven = cer.filter((c) => c.r).map((c) => {
      const f = tasaFijaA(conFija, c.dias);
      if (f == null) return null;
      const anual = (1 + f) / (1 + c.r.tirea) - 1;
      return { t: c.t, vence: c.vence, dias: c.dias, fija: f, real: c.r.tirea, anual, mensual: (1 + anual) ** (30 / 365) - 1 };
    }).filter(Boolean);
    // dolar de equilibrio: el A3500 al vencimiento que deja igual tasa fija y dollar linked
    const devaluacion = dl.filter((x) => x.r).map((x) => {
      const f = tasaFijaA(conFija, x.dias);
      if (f == null) return null;
      const dolar = x.p.precio * (1 + f) ** (x.dias / 365) / 100;
      const total = dolar / ctx.a3500.valor - 1;
      return { t: x.t, vence: x.vence, dias: x.dias, fija: f, dolar, total, mensual: (1 + total) ** (30 / x.dias) - 1 };
    }).filter(Boolean);
    return { liq, fija, cer, dl, breakeven, devaluacion };
  }

  return { FIJA, CER, DL, FOTO_CER, FOTO_A3500, contexto, analizar, cero, tasaFijaA, liquidacion, refCER, moverHabiles };
})();
