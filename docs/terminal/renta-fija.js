// Renta fija: flujos de los bonos soberanos en dolares (canje 2020) y sus
// cuentas: TIR, duration, paridad, valor tecnico.
//
// Las reglas de amortizacion y cupon son las de los prospectos (Globales ley
// NY "GD" y Bonares ley local "AL"/"AE", que pagan igual). Se verificaron
// contra el flujo y la TIR que publica IOL para cada GD el 07/12/2026.
'use strict';

const RentaFija = (() => {
  const PAGO_ENE = '-01-09', PAGO_JUL = '-07-09';
  // n pagos semestrales de `pct` desde `desde` (fecha de pago 9/1 o 9/7)
  function semestres(desde, n, pct) {
    const out = [];
    let [a, m] = [+desde.slice(0, 4), desde.slice(4)];
    for (let i = 0; i < n; i++) {
      out.push([a + m, pct]);
      if (m === PAGO_ENE) m = PAGO_JUL; else { m = PAGO_ENE; a++; }
    }
    return out;
  }
  // tasa anual de cupon segun la fecha de INICIO del periodo de interes
  const escalones = (tramos, final) => (d) => { for (const [hasta, t] of tramos) if (d < hasta) return t; return final; };

  const SERIES = {
    29: { vence: '2029-07-09', amort: semestres('2025-01-09', 10, 10), cupon: () => 0.01 },
    30: {
      vence: '2030-07-09', amort: [['2024-07-09', 4], ...semestres('2025-01-09', 12, 8)],
      cupon: escalones([['2021-07-09', 0.00125], ['2023-07-09', 0.005], ['2027-07-09', 0.0075]], 0.0175),
    },
    35: {
      vence: '2035-07-09', amort: semestres('2031-01-09', 10, 10),
      cupon: escalones([['2021-07-09', 0.00125], ['2022-07-09', 0.01125], ['2023-07-09', 0.015], ['2024-07-09', 0.03625],
        ['2027-07-09', 0.04125], ['2028-07-09', 0.0475]], 0.05),
    },
    38: {
      vence: '2038-01-09', amort: [...semestres('2027-07-09', 21, 4.54), ['2038-01-09', 4.66]],
      cupon: escalones([['2021-07-09', 0.00125], ['2022-07-09', 0.02], ['2023-07-09', 0.03875], ['2024-07-09', 0.0425]], 0.05),
    },
    41: {
      vence: '2041-07-09', amort: [...semestres('2028-01-09', 27, 3.57), ['2041-07-09', 3.61]],
      cupon: escalones([['2021-07-09', 0.00125], ['2022-07-09', 0.025], ['2029-07-09', 0.035]], 0.04875),
    },
    46: {
      vence: '2046-07-09', amort: [...semestres('2025-01-09', 43, 2.27), ['2046-07-09', 2.39]],
      cupon: escalones([['2021-07-09', 0.00125], ['2022-07-09', 0.01125], ['2023-07-09', 0.015], ['2024-07-09', 0.03625],
        ['2027-07-09', 0.04125], ['2028-07-09', 0.04375]], 0.05),
    },
  };
  // especie -> serie. Los Bonares de 2038 se llaman AE38.
  const BONOS = [
    ['GD29', 29, 'NY'], ['GD30', 30, 'NY'], ['GD35', 35, 'NY'], ['GD38', 38, 'NY'], ['GD41', 41, 'NY'], ['GD46', 46, 'NY'],
    ['AL29', 29, 'local'], ['AL30', 30, 'local'], ['AL35', 35, 'local'], ['AE38', 38, 'local'], ['AL41', 41, 'local'],
  ].map(([ticker, serie, ley]) => ({ ticker, serie, ley }));

  const aFecha = (s) => new Date(s + 'T00:00:00Z');
  const dias = (a, b) => (aFecha(b) - aFecha(a)) / 86400000;
  const iso = (d) => d.toISOString().slice(0, 10);
  // 30/360 (convencion de los soberanos para el interes corrido)
  function dias360(a, b) {
    let [y1, m1, d1] = a.split('-').map(Number), [y2, m2, d2] = b.split('-').map(Number);
    d1 = Math.min(d1, 30); if (d1 === 30) d2 = Math.min(d2, 30);
    return (y2 - y1) * 360 + (m2 - m1) * 30 + (d2 - d1);
  }

  // Liquidacion T+1: el proximo dia habil (no contempla feriados).
  function liquidacion(hoy = new Date()) {
    const d = new Date(Date.UTC(hoy.getFullYear(), hoy.getMonth(), hoy.getDate()));
    do d.setUTCDate(d.getUTCDate() + 1); while ([0, 6].includes(d.getUTCDay()));
    return iso(d);
  }

  // Todos los pagos de la serie (desde el primero de 2021) con su flujo por
  // cada 100 de valor nominal original.
  function flujos(serie) {
    const s = SERIES[serie];
    const amort = new Map(s.amort);
    const out = [];
    let saldo = 100, inicio = '2020-09-04';
    for (let a = 2021; ; a++) {
      for (const m of [PAGO_ENE, PAGO_JUL]) {
        const fecha = a + m;
        if (fecha > s.vence) return out;
        const tasa = s.cupon(inicio);
        const interes = saldo * tasa / 2;
        const am = amort.get(fecha) || 0;
        out.push({ fecha, inicio, saldo, tasa, interes, amort: am, total: interes + am });
        saldo = Math.round((saldo - am) * 1e6) / 1e6;
        inicio = fecha;
      }
    }
  }

  // Cuentas a un precio (sucio, por 100 VN original, en dolares).
  function analizar(serie, precio, liq = liquidacion()) {
    const todos = flujos(serie);
    const futuros = todos.filter((f) => f.fecha > liq);
    if (!futuros.length || !(precio > 0)) return null;
    const prox = futuros[0];
    const residual = prox.saldo;
    const corrido = residual * prox.tasa / 2 * dias360(prox.inicio, liq) / 180;
    const vt = residual + corrido;
    const t = futuros.map((f) => dias(liq, f.fecha) / 365);
    const vp = (y) => futuros.reduce((s, f, i) => s + f.total / (1 + y) ** t[i], 0);
    // TIR por biseccion: vp es decreciente en y
    let lo = -0.5, hi = 2;
    for (let k = 0; k < 200; k++) {
      const mid = (lo + hi) / 2;
      if (vp(mid) > precio) lo = mid; else hi = mid;
    }
    const tir = (lo + hi) / 2;
    const pesos = futuros.map((f, i) => f.total / (1 + tir) ** t[i]);
    const macaulay = pesos.reduce((s, p, i) => s + p * t[i], 0) / precio;
    return {
      tir, macaulay, modificada: macaulay / (1 + tir), paridad: precio / vt, valorTecnico: vt, corrido, residual,
      cuponActual: prox.tasa, rendCorriente: residual * prox.tasa / precio,
      proximo: prox, vence: SERIES[serie].vence, flujos: futuros, liquidacion: liq,
    };
  }

  return { BONOS, SERIES, flujos, analizar, liquidacion };
})();

if (typeof module !== 'undefined') module.exports = RentaFija;
