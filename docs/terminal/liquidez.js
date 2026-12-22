// Liquidez: cuanta plata hay dando vueltas, afuera y en Argentina.
//
// Mundo (en dolares): balance de la Reserva Federal menos la cuenta del
// Tesoro (TGA) y los pases pasivos (RRP) = "liquidez neta de la Fed", y el
// M2 de EE.UU. mas el de la zona euro pasado a dolares. Fuentes oficiales:
// la Fed via FRED y el Banco Central Europeo. No incluye China ni Japon (no
// publican series abiertas que se puedan leer de forma automatica).
//
// Argentina (BCRA): base monetaria, M2 privado, depositos totales (pesos y
// dolares pasados a pesos), prestamos al
// sector privado y reservas, en pesos de hoy (ajustados por CER) y en
// dolares (al tipo de cambio mayorista A3500).
//
// Todo pasa por el servidor local (/api/...): ni FRED ni el BCRA habilitan
// CORS para leerlos directo desde el navegador.
'use strict';

const Liquidez = (() => {
  const traer = async (url) => {
    const r = await pedirConTope(url, {}, 30000);
    if (!r.ok) throw new Error(`${url}: ${r.status}`);
    return r.json();
  };
  const aTiempo = (f) => Date.UTC(+f.slice(0, 4), +f.slice(5, 7) - 1, +f.slice(8, 10)) / 1000;
  const conTiempo = (l) => l.map((x) => ({ time: aTiempo(x.fecha), valor: x.valor }));
  // ultimo valor publicado en o antes de t (series ordenadas por fecha)
  function valorEn(s, t) {
    let lo = 0, hi = s.length - 1, r = null;
    while (lo <= hi) { const m = (lo + hi) >> 1; if (s[m].time <= t) { r = s[m].valor; lo = m + 1; } else hi = m - 1; }
    return r;
  }
  // variacion contra el dato de hace "dias" (el ultimo publicado a esa fecha)
  function variacion(s, dias) {
    if (s.length < 2) return null;
    const u = s[s.length - 1], antes = valorEn(s.map((x) => ({ time: x.time, valor: x.value })), u.time - dias * 86400);
    return antes ? u.value / antes - 1 : null;
  }
  const anual = (s, porAnio) => s.map((x, i) => (i >= porAnio && s[i - porAnio].value ? { time: x.time, value: (x.value / s[i - porAnio].value - 1) * 100 } : null)).filter(Boolean);

  async function mundo() {
    const [walcl, tga, rrp, m2us, m2ez, eur] = (await Promise.all([
      traer(rutaDatos('/fred?id=WALCL')), traer(rutaDatos('/fred?id=WTREGEN')), traer(rutaDatos('/fred?id=RRPONTSYD')),
      traer(rutaDatos('/fred?id=M2SL')), traer(rutaDatos('/bce?serie=m2')), traer(rutaDatos('/bce?serie=eurusd')),
    ])).map(conTiempo);
    // en billones de dolares (millones de millones)
    const balance = walcl.map((x) => ({ time: x.time, value: x.valor / 1e6 }));
    const neta = walcl.map((x) => {
      const g = valorEn(tga, x.time), r = valorEn(rrp, x.time);
      return g == null || r == null ? null : { time: x.time, value: (x.valor - g - r * 1000) / 1e6 };
    }).filter(Boolean);
    const usa = m2us.map((x) => ({ time: x.time, value: x.valor / 1000 }));
    const euro = m2ez.map((x) => { const e = valorEn(eur, x.time); return e == null ? null : { time: x.time, value: (x.valor * e) / 1e6 }; }).filter(Boolean);
    const euroLocal = m2ez.map((x) => ({ time: x.time, value: x.valor / 1e6 })); // billones de euros
    const porMes = new Map(euro.map((x) => [x.time, x.value]));
    const suma = usa.filter((x) => porMes.has(x.time)).map((x) => ({ time: x.time, value: x.value + porMes.get(x.time) }));
    const ult = (s) => s[s.length - 1];
    return {
      balance, neta, usa, euro, suma,
      tga: ult(tga) && { time: ult(tga).time, value: ult(tga).valor / 1e6 },
      rrp: ult(rrp) && { time: ult(rrp).time, value: ult(rrp).valor / 1e3 },
      anualUsa: anual(usa, 12), anualEuro: anual(euroLocal, 12), anualSuma: anual(suma, 12),
      var: {
        neta3m: variacion(neta, 91), neta12m: variacion(neta, 365),
        usa12m: variacion(usa, 365), euro12m: variacion(euroLocal, 365), suma12m: variacion(suma, 365),
      },
    };
  }

  const SERIES_AR = { base: 15, m2: 1239, depositos: 21, prestamos: 26, reservas: 1, cer: 30, a3500: 5 };
  async function pesos() {
    const claves = Object.keys(SERIES_AR);
    const datos = await Promise.all(claves.map((k) => traer(rutaDatos(`/bcra/serie?id=${SERIES_AR[k]}&anios=5`))));
    const s = Object.fromEntries(claves.map((k, i) => [k, conTiempo(datos[i])]));
    const hoy = Date.now() / 1000;
    // el CER se publica por adelantado: se usa el vigente hoy
    const cerHoy = valorEn(s.cer, hoy);
    const agregado = (k) => {
      const nominal = s[k].map((x) => ({ time: x.time, value: x.valor }));
      const real = s[k].map((x) => { const c = valorEn(s.cer, x.time); return c ? { time: x.time, value: (x.valor * cerHoy) / c } : null; }).filter(Boolean);
      const usd = s[k].map((x) => { const d = valorEn(s.a3500, x.time); return d ? { time: x.time, value: x.valor / d } : null; }).filter(Boolean);
      return {
        nominal, real, usd, ultimo: nominal[nominal.length - 1], usdHoy: usd[usd.length - 1],
        real30: variacion(real, 30), real12m: variacion(real, 365), usd12m: variacion(usd, 365),
      };
    };
    const out = { base: agregado('base'), m2: agregado('m2'), depositos: agregado('depositos'), prestamos: agregado('prestamos') };
    out.reservas = s.reservas.map((x) => ({ time: x.time, value: x.valor }));
    const resHoy = out.reservas[out.reservas.length - 1];
    out.cobertura = resHoy && out.m2.usdHoy ? resHoy.value / out.m2.usdHoy.value : null;
    // reservas / M2 privado en dolares a lo largo del tiempo
    const m2usd = out.m2.usd.map((x) => ({ time: x.time, valor: x.value }));
    out.coberturaSerie = out.reservas.map((x) => { const m = valorEn(m2usd, x.time); return m ? { time: x.time, value: (x.value / m) * 100 } : null; }).filter(Boolean);
    out.reservas12m = variacion(out.reservas, 365);
    out.cerHoy = cerHoy;
    return out;
  }

  return { mundo, pesos, valorEn };
})();
