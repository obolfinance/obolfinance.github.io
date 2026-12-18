// Clasificacion de las acciones argentinas por sector e industria, para el
// mapa de calor. Los nombres dudosos se confirmaron con la ficha de IOL.
// Un ticker que no este aca aparece en "Otras" hasta que se lo agregue.
'use strict';

const CLASIF_AR = {
  // ticker: [sector, industria, empresa]
  GGAL: ['Finanzas', 'Bancos', 'Grupo Financiero Galicia'],
  BMA: ['Finanzas', 'Bancos', 'Banco Macro'],
  BBAR: ['Finanzas', 'Bancos', 'BBVA Argentina'],
  SUPV: ['Finanzas', 'Bancos', 'Grupo Supervielle'],
  BHIP: ['Finanzas', 'Bancos', 'Banco Hipotecario'],
  BPAT: ['Finanzas', 'Bancos', 'Banco Patagonia'],
  VALO: ['Finanzas', 'Mercados y servicios financieros', 'Grupo Financiero Valores'],
  BYMA: ['Finanzas', 'Mercados y servicios financieros', 'Bolsas y Mercados Argentinos'],
  A3: ['Finanzas', 'Mercados y servicios financieros', 'A3 Mercados (Matba Rofex)'],

  YPFD: ['Energía', 'Petróleo y gas integrado', 'YPF'],
  PAMP: ['Energía', 'Petróleo y gas integrado', 'Pampa Energía'],
  CAPX: ['Energía', 'Exploración y producción', 'Capex'],
  TGSU2: ['Energía', 'Transporte de gas', 'Transportadora de Gas del Sur'],
  TGNO4: ['Energía', 'Transporte de gas', 'Transportadora de Gas del Norte'],
  METR: ['Energía', 'Distribución de gas', 'MetroGAS'],
  DGCU2: ['Energía', 'Distribución de gas', 'Distribuidora de Gas Cuyana'],
  ECOG: ['Energía', 'Distribución de gas', 'Ecogas Inversiones'],
  GBAN: ['Energía', 'Distribución de gas', 'Naturgy BAN'],
  CGPA2: ['Energía', 'Distribución de gas', 'Camuzzi Gas Pampeana'],

  CEPU: ['Electricidad', 'Generación', 'Central Puerto'],
  CECO2: ['Electricidad', 'Generación', 'Central Costanera'],
  TRAN: ['Electricidad', 'Transmisión', 'Transener'],
  EDN: ['Electricidad', 'Distribución', 'Edenor'],
  EDSH: ['Electricidad', 'Distribución', 'Edesa Holding'],

  TXAR: ['Materiales', 'Acero y aluminio', 'Ternium Argentina'],
  ALUA: ['Materiales', 'Acero y aluminio', 'Aluar'],
  LOMA: ['Materiales', 'Cemento', 'Loma Negra'],
  HARG: ['Materiales', 'Cemento', 'Holcim Argentina'],
  CELU: ['Materiales', 'Papel y celulosa', 'Celulosa Argentina'],
  CARC: ['Materiales', 'Química', 'Carboclor'],
  INAG: ['Materiales', 'Química', 'Insumos Agroquímicos'],
  RIGO: ['Materiales', 'Vidrio y materiales de construcción', 'Rigolleau'],
  FERR: ['Materiales', 'Vidrio y materiales de construcción', 'Ferrum'],
  FIPL: ['Materiales', 'Vidrio y materiales de construcción', 'Fiplasto'],

  CRES: ['Agro y alimentos', 'Agro', 'Cresud'],
  LEDE: ['Agro y alimentos', 'Agro', 'Ledesma'],
  SAMI: ['Agro y alimentos', 'Agro', 'San Miguel'],
  INVJ: ['Agro y alimentos', 'Agro', 'Inversora Juramento'],
  CADO: ['Agro y alimentos', 'Agro', 'Carlos Casado'],
  MOLA: ['Agro y alimentos', 'Agro', 'Molinos Agro'],
  AGRO: ['Agro y alimentos', 'Maquinaria agrícola', 'Agrometal'],
  MOLI: ['Agro y alimentos', 'Alimentos', 'Molinos Río de la Plata'],
  MORI: ['Agro y alimentos', 'Alimentos', 'Morixe'],
  SEMI: ['Agro y alimentos', 'Alimentos', 'Molinos Juan Semino'],
  INTR: ['Agro y alimentos', 'Alimentos', 'Compañía Introductora'],
  HAVA: ['Agro y alimentos', 'Alimentos', 'Havanna'],

  MIRG: ['Consumo', 'Electrónica y electrodomésticos', 'Mirgor'],
  LONG: ['Consumo', 'Electrónica y electrodomésticos', 'Longvie'],
  DOME: ['Consumo', 'Electrónica y electrodomésticos', 'Domec'],
  PATA: ['Consumo', 'Comercio', 'La Anónima'],
  REGE: ['Consumo', 'Comercio', 'García Reguera'],
  GRIM: ['Consumo', 'Comercio', 'Grimoldi'],
  BOLT: ['Consumo', 'Juego y entretenimiento', 'Boldt'],
  GAMI: ['Consumo', 'Juego y entretenimiento', 'B-Gaming'],

  TECO2: ['Comunicaciones', 'Telecomunicaciones', 'Telecom Argentina'],
  CVH: ['Comunicaciones', 'Telecomunicaciones', 'Cablevisión Holding'],
  HSAT: ['Comunicaciones', 'Telecomunicaciones', 'Holdsat'],
  GCLA: ['Comunicaciones', 'Medios', 'Grupo Clarín'],

  IRSA: ['Inmobiliario y construcción', 'Inmobiliario', 'IRSA'],
  CTIO: ['Inmobiliario y construcción', 'Inmobiliario', 'Consultatio'],
  RAGH: ['Inmobiliario y construcción', 'Inmobiliario', 'Raghsa'],
  REIT: ['Inmobiliario y construcción', 'Inmobiliario', 'FCI cerrado REIT Ciclo Nova'],
  POLL: ['Inmobiliario y construcción', 'Construcción', 'Polledo'],
  GCDI: ['Inmobiliario y construcción', 'Construcción', 'GCDI'],
  IEB: ['Inmobiliario y construcción', 'Construcción', 'Dycasa'],

  AUSO: ['Infraestructura', 'Autopistas', 'Autopistas del Sol'],
  OEST: ['Infraestructura', 'Autopistas', 'Grupo Concesionario del Oeste'],
  COME: ['Infraestructura', 'Holdings diversificados', 'Sociedad Comercial del Plata'],
  GARO: ['Infraestructura', 'Holdings diversificados', 'Garovaglio y Zorraquín'],

  RICH: ['Salud', 'Laboratorios', 'Laboratorios Richmond'],
  ROSE: ['Salud', 'Laboratorios', 'Instituto Rosenbusch'],
};

// Panel lider de BYMA (base del S&P Merval). La composicion se revisa cada
// trimestre: actualizar esta lista cuando cambie.
const PANEL_LIDER = new Set([
  'ALUA', 'BBAR', 'BMA', 'BYMA', 'CEPU', 'COME', 'CRES', 'CVH', 'EDN', 'GGAL', 'HARG', 'IRSA', 'LOMA', 'METR',
  'MIRG', 'PAMP', 'SUPV', 'TECO2', 'TGNO4', 'TGSU2', 'TRAN', 'TXAR', 'VALO', 'YPFD',
]);

// CEDEARs que no estan en el S&P 500 (los que si estan toman su sector e
// industria GICS de sp500.js). Misma nomenclatura GICS en ingles.
const CLASIF_CEDEAR = {
  MELI: ['Consumer Discretionary', 'Broadline Retail', 'MercadoLibre'],
  BABA: ['Consumer Discretionary', 'Broadline Retail', 'Alibaba'],
  JD: ['Consumer Discretionary', 'Broadline Retail', 'JD.com'],
  PDD: ['Consumer Discretionary', 'Broadline Retail', 'PDD Holdings'],
  SE: ['Consumer Discretionary', 'Broadline Retail', 'Sea Limited'],
  ARCO: ['Consumer Discretionary', 'Restaurants', 'Arcos Dorados'],
  TSM: ['Information Technology', 'Semiconductors', 'Taiwan Semiconductor'],
  ASML: ['Information Technology', 'Semiconductor Materials & Equipment', 'ASML'],
  SAP: ['Information Technology', 'Application Software', 'SAP'],
  SHOP: ['Information Technology', 'Internet Services & Infrastructure', 'Shopify'],
  GLOB: ['Information Technology', 'IT Consulting & Other Services', 'Globant'],
  BIDU: ['Communication Services', 'Interactive Media & Services', 'Baidu'],
  SPOT: ['Communication Services', 'Movies & Entertainment', 'Spotify'],
  NU: ['Financials', 'Diversified Banks', 'Nu Holdings'],
  ITUB: ['Financials', 'Diversified Banks', 'Itaú Unibanco'],
  BBD: ['Financials', 'Diversified Banks', 'Banco Bradesco'],
  VALE: ['Materials', 'Steel', 'Vale'],
  GGB: ['Materials', 'Steel', 'Gerdau'],
  GOLD: ['Materials', 'Gold', 'Barrick'],
  PBR: ['Energy', 'Integrated Oil & Gas', 'Petrobras'],
  VIST: ['Energy', 'Oil & Gas Exploration & Production', 'Vista Energy'],
  NVO: ['Health Care', 'Pharmaceuticals', 'Novo Nordisk'],
  AZN: ['Health Care', 'Pharmaceuticals', 'AstraZeneca'],
  ERJ: ['Industrials', 'Aerospace & Defense', 'Embraer'],
  BRKB: ['Financials', 'Multi-Sector Holdings', 'Berkshire Hathaway'],
};
// ETFs que cotizan como CEDEAR: van en su propio grupo
const ETF_CEDEAR = new Set([
  'SPY', 'QQQ', 'DIA', 'IWM', 'EEM', 'EWZ', 'EFA', 'VEA', 'VWO', 'FXI', 'XLE', 'XLF', 'XLK', 'XLV', 'XLI', 'XLP',
  'XLY', 'XLU', 'GLD', 'SLV', 'ARKK', 'SMH', 'IBIT', 'ETHA', 'URA', 'GDX', 'TLT', 'IEUR', 'ACWI',
]);
