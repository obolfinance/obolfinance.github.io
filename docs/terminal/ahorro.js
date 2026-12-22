// "Donde rinde": compara todo lo que paga interes en Argentina para un monto y
// un plazo. Plazo fijo por banco (tasas que informan al BCRA), fondos money
// market (cuotaparte diaria), billeteras y exchanges (pesos, dolares y
// stablecoins), LECAPs y soberanos en dolares. Datos de ArgentinaDatos, que
// tiene CORS abierto; LECAPs y bonos salen de pesos.js y renta-fija.js.
'use strict';

const Ahorro = (() => {
  const AD = 'https://api.argentinadatos.com/v1/finanzas';
  const pedir = (ruta) => pedirConTope(AD + ruta).then((r) => { if (!r.ok) throw new Error(ruta + ' ' + r.status); return r.json(); });

  let cache = null;
  function traer() {
    if (!cache) {
      cache = Promise.allSettled([
        pedir('/tasas/plazoFijo'), pedir('/rendimientos'),
        pedir('/fci/mercadoDinero/ultimo'), pedir('/fci/mercadoDinero/penultimo'),
      ]).then(([pf, rend, fu, fp]) => ({
        plazoFijo: pf.status === 'fulfilled' ? pf.value : [],
        rendimientos: rend.status === 'fulfilled' ? rend.value : [],
        fciUltimo: fu.status === 'fulfilled' ? fu.value : [],
        fciPenultimo: fp.status === 'fulfilled' ? fp.value : [],
        fallas: [pf, rend, fu].filter((x) => x.status !== 'fulfilled').length,
      }));
      setTimeout(() => { cache = null; }, 30 * 60e3);
    }
    return cache;
  }

  // ---- nombres legibles ----
  const BANCOS = {
    'BANCO DE LA NACION ARGENTINA': 'Banco Nación', 'BANCO DE GALICIA Y BUENOS AIRES S.A.': 'Galicia',
    'BANCO BBVA ARGENTINA S.A.': 'BBVA', 'BANCO SANTANDER ARGENTINA S.A.': 'Santander',
    'BANCO DE LA PROVINCIA DE BUENOS AIRES': 'Banco Provincia', 'BANCO MACRO S.A.': 'Macro',
    'INDUSTRIAL AND COMMERCIAL BANK OF CHINA': 'ICBC', 'CRÉDITO REGIONAL': 'Crédito Regional', 'REBA': 'Reba', 'BANCO DE LA CIUDAD DE BUENOS AIRES': 'Banco Ciudad',
    'BANCO PATAGONIA S.A.': 'Patagonia', 'BANCO CREDICOOP COOPERATIVO LIMITADO': 'Credicoop',
    'BANCO HIPOTECARIO S.A.': 'Hipotecario', 'BANCO DE LA PROVINCIA DE CORDOBA S.A.': 'Bancor',
    UALA: 'Ualá', 'BANCO CMF S.A.': 'Banco CMF', 'BANCO BICA S.A.': 'Banco BICA', 'Banco Piano': 'Banco Piano', Cocos: 'Cocos', Brubank: 'Brubank',
  };
  const MINUSCULA = new Set(['de', 'del', 'la', 'y', 'and', 'of']);
  function titulo(s) {
    let t = s.trim();
    for (let i = 0; i < 2; i++) t = t.replace(/[\s,]+(S\.?\s?A\.?(\s?U\.?)?|SOCIEDAD AN[OÓ]NIMA|COMPA[ÑN][IÍ]A FINANCIERA)$/i, '');
    return t.toLowerCase().split(/\s+/).map((w, i) => (i && MINUSCULA.has(w) ? w : w.charAt(0).toUpperCase() + w.slice(1))).join(' ');
  }
  const nombreBanco = (e) => { const k = Object.keys(BANCOS).find((b) => e.trim().toUpperCase().startsWith(b.toUpperCase())); return k ? BANCOS[k] : titulo(e); };
  const EXCHANGES = {
    nexo: 'Nexo', fiwind: 'Fiwind', letsbit: 'Letsbit', belo: 'Belo', lemoncash: 'Lemon Cash', ripio: 'Ripio',
    satoshitango: 'SatoshiTango', lucamoney: 'Luca Money', decrypto: 'Decrypto', vesseo: 'Vesseo',
    lunefi: 'Lunefi', berry: 'Berry', prex: 'Prex', youhodler: 'YouHodler',
  };
  // fondos que son la cuenta remunerada de una billetera conocida
  const BILLETERA_FCI = [[/^Mercado Fondo/, 'Mercado Pago']];

  // ---- cuentas ----
  // rendimiento del periodo de cada tipo de producto
  const simple = (tna, d) => tna * d / 365; // plazo fijo a ese plazo
  const renovando = (tna, d) => (1 + tna * 30 / 365) ** (d / 30) - 1; // plazo fijo a 30 dias renovado
  const diario = (tna, d) => (1 + tna / 365) ** d - 1; // fondos y cuentas que acreditan todos los dias
  const efectiva = (tea, d) => (1 + tea) ** (d / 365) - 1;

  function tasaPlazoFijo(banco, dias, monto) {
    const ok = (banco.tasas || []).filter((t) => dias >= (t.plazoMinDias ?? 0) && dias <= (t.plazoMaxDias ?? 1e9) &&
      monto >= (t.montoMinimo ?? 0) && monto <= (t.montoMaximo ?? Infinity) && t.tna > 0);
    if (ok.length) {
      const mejor = ok.reduce((a, b) => (b.tna > a.tna ? b : a));
      return { tna: mejor.tna, plan: mejor.etiqueta || null, alPlazo: true };
    }
    const tna = banco.tnaClientes || banco.tnaNoClientes;
    return tna > 0 ? { tna, plan: null, alPlazo: dias <= 35 } : null;
  }

  const esUSD = (n) => /d[oó]lar|usd|u\$s/i.test(n);
  // un fondo por familia (la clase mas grande), solo los que publicaron hace poco
  function fondos(d, enDolares) {
    const previo = new Map(d.fciPenultimo.map((x) => [x.fondo, x]));
    const ultima = d.fciUltimo.reduce((m, x) => (x.fecha > m ? x.fecha : m), '');
    const limite = new Date(new Date(ultima) - 6 * 864e5).toISOString().slice(0, 10);
    const familias = new Map();
    for (const f of d.fciUltimo) {
      const p = previo.get(f.fondo);
      if (!p || !(f.vcp > 0) || !(p.vcp > 0) || f.fecha < limite || esUSD(f.fondo) !== enDolares) continue;
      const dias = (new Date(f.fecha) - new Date(p.fecha)) / 864e5;
      if (dias < 1 || dias > 7) continue;
      const tna = (f.vcp / p.vcp - 1) * 365 / dias;
      if (!(tna > -0.05 && tna < (enDolares ? 0.15 : 0.8))) continue; // cuotapartes partidas
      const base = f.fondo.replace(/\s*-\s*Clase.*$/i, '').trim();
      const prev = familias.get(base);
      if (!prev || f.patrimonio > prev.patrimonio) familias.set(base, { ...f, base, tna, dias });
    }
    return [...familias.values()].sort((a, b) => b.patrimonio - a.patrimonio);
  }

  // rendimientos de billeteras y exchanges de una moneda, descartando los viejos
  function cuentas(d, monedas) {
    const hoy = Date.now();
    const out = [];
    for (const e of d.rendimientos) {
      for (const r of e.rendimientos || []) {
        if (!monedas.includes(r.moneda) || !(r.apy > 0)) continue;
        if (hoy - new Date(r.fecha) > 20 * 864e5) continue;
        out.push({ entidad: EXCHANGES[e.entidad] || titulo(e.entidad), moneda: r.moneda, apy: r.apy / 100, fecha: r.fecha, retiroBancario: e.retiroUsdBancario });
      }
    }
    return out;
  }

  const mediana = (a) => { const s = [...a].sort((x, y) => x - y); return s.length ? s[Math.floor(s.length / 2)] : null; };

  // Arma las opciones para un monto, plazo y moneda.
  // extra: { pesos: analisis de pesos.js, mep, bonosUSD: [{ ticker, tir, vence }] }
  function opciones(d, { monto, dias, moneda }, extra = {}) {
    const out = [];
    if (moneda === 'ARS') {
      for (const b of d.plazoFijo) {
        const t = tasaPlazoFijo(b, dias, monto);
        if (!t) continue;
        const r = t.alPlazo ? simple(t.tna, dias) : renovando(t.tna, dias);
        out.push({
          tipo: 'pf', nombre: nombreBanco(b.entidad), detalle: t.plan ? (/^plan/i.test(t.plan) ? t.plan : `plan ${t.plan}`) : t.alPlazo ? '' : 'a 30 días, renovando',
          tasa: t.tna, tasaTipo: 'TNA', r, liquidez: 'al vencimiento', riesgo: 'garantía de depósitos',
        });
      }
      for (const f of fondos(d, false).filter((x) => x.patrimonio > 5e10).slice(0, 14)) {
        const billetera = BILLETERA_FCI.find(([re]) => re.test(f.fondo));
        out.push({
          tipo: 'fci', nombre: billetera ? billetera[1] : f.base, detalle: billetera ? f.fondo : (f.fondo.match(/Clase\s+\S+/i) || [''])[0],
          tasa: f.tna, tasaTipo: 'TNA', r: diario(f.tna, dias), liquidez: 'inmediata', riesgo: 'sin garantía, cartera de bajo riesgo',
          nota: 'último dato de la cuotaparte, anualizado',
        });
      }
      for (const c of cuentas(d, ['ARS', 'WARS', 'ARGT'])) {
        const token = c.moneda !== 'ARS';
        out.push({
          tipo: 'app', nombre: c.entidad, detalle: token ? `${c.moneda} (peso tokenizado)` : 'cuenta en pesos',
          tasa: c.apy, tasaTipo: 'TEA', r: efectiva(c.apy, dias), liquidez: 'inmediata', riesgo: token ? 'riesgo de la plataforma y del token' : 'riesgo de la plataforma',
        });
      }
      const fija = (extra.pesos?.fija || []).filter((x) => x.r && x.dias > 5);
      if (fija.length) {
        const l = fija.reduce((a, b) => (Math.abs(b.dias - dias) < Math.abs(a.dias - dias) ? b : a));
        out.push({
          tipo: 'lecap', nombre: `${l.clase} ${l.t}`, detalle: `vence ${l.vence.split('-').reverse().join('/')} (${l.dias} días)`, ir: l.p ? `${l.p.tipo}:${l.t}` : null,
          tasa: l.r.tirea, tasaTipo: 'TEA', r: efectiva(l.r.tirea, dias), liquidez: 'se vende en el mercado', riesgo: 'Tesoro; el precio puede moverse',
        });
      }
    } else {
      for (const c of cuentas(d, ['USD', 'USDT', 'USDC', 'DAI', 'USD_AR'])) {
        out.push({
          tipo: 'app', nombre: c.entidad, detalle: c.moneda === 'USD' ? 'dólares' : `${c.moneda} (stablecoin)`,
          tasa: c.apy, tasaTipo: 'TEA', r: efectiva(c.apy, dias), liquidez: 'inmediata',
          riesgo: c.moneda === 'USD' ? 'riesgo de la plataforma' : 'riesgo de la plataforma y del emisor',
        });
      }
      for (const f of fondos(d, true).slice(0, 6)) {
        out.push({
          tipo: 'fci', nombre: f.base, detalle: (f.fondo.match(/Clase\s+\S+/i) || [''])[0], tasa: f.tna, tasaTipo: 'TNA',
          r: diario(f.tna, dias), liquidez: 'inmediata (en dólares)', riesgo: 'sin garantía', nota: 'último dato de la cuotaparte, anualizado',
        });
      }
      for (const b of extra.bonosUSD || []) {
        out.push({
          tipo: 'bono', nombre: b.ticker, detalle: `soberano, vence ${b.vence.split('-').reverse().join('/')}`, ir: `bonds:${b.ticker}`,
          tasa: b.tir, tasaTipo: 'TIR', r: efectiva(b.tir, dias), liquidez: 'se vende en el mercado', riesgo: 'riesgo Argentina; el precio puede moverse',
        });
      }
    }
    // tasas muy por encima del resto: se marcan para mirar el riesgo
    const med = mediana(out.filter((o) => o.tipo === 'app').map((o) => o.tasa));
    for (const o of out) {
      o.ganancia = monto * o.r;
      o.sospechosa = o.tipo === 'app' && med != null && o.tasa > Math.max(med * 2, med + 0.1);
    }
    return out.sort((a, b) => b.r - a.r);
  }

  return { traer, opciones, tasaPlazoFijo, fondos };
})();
