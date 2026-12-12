"""Datos reales para los minijuegos de la app de Obol.

Los juegos tenian los precios escritos a mano ("asado $19.800, agosto 2026")
y con la inflacion argentina quedaban viejos en semanas. Este script junta
los numeros de fuentes publicas y escribe docs/juegos/datos.json, que la app
baja al abrir un juego (y guarda, por si despues no hay conexion).

    python automation/juegos/actualizar_datos.py [--app RUTA_A_obol-app]

Con --app escribe ademas content/games/datosJuegos.json en la app: es la
copia que viaja dentro de cada version, para el primer uso sin internet.

Fuentes:
  precios   INDEC, "Precios al consumidor de una seleccion de alimentos,
            bebidas y otros articulos", hoja GBA (sale con el IPC, una vez
            por mes). Son precios promedio oficiales, no estimaciones.
  tasas     BCRA, variable 12: tasa de depositos a 30 dias (TNA).
            Fondos money market (de ahi sale lo que pagan las billeteras):
            valor de cuotaparte de hoy contra el de hace ~30 dias, via
            ArgentinaDatos, que lo toma de la CAFCI.
  activos   data912: ultimo precio de YPFD, GGAL, TECO2, AL30 y el CEDEAR
            de MELI, para que el simulador de mercado arranque en precios
            reales.

Si una fuente falla, se conserva lo que ya habia en datos.json para esa
parte y el script sale con codigo 1 solo si no pudo armar nada nuevo de
precios (la parte que mas importa). Nunca inventa un valor.
"""
import argparse
import datetime as dt
import json
import os
import statistics
import subprocess
import sys
import tempfile
import urllib.request

import xlrd

RAIZ = os.path.normpath(os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", ".."))
SALIDA = os.path.join(RAIZ, "docs", "juegos", "datos.json")

INDEC_PRECIOS = "https://www.indec.gob.ar/ftp/cuadros/economia/sh_ipc_precios_promedio.xls"
BCRA_SERIE = "https://api.bcra.gob.ar/estadisticas/v4.0/monetarias/{id}?desde={d}&hasta={h}"
FCI_MM = "https://api.argentinadatos.com/v1/finanzas/fci/mercadoDinero/{ruta}"
DATA912 = "https://data912.com/live/{panel}"

# id en la app -> (nombre exacto en la planilla del INDEC, unidad que publica).
# La unidad se controla: si el INDEC cambia "500 g" por "kg", el precio deja
# de corresponder a lo que dice la tarjeta del juego, y es mejor que el
# script falle a que el juego muestre un numero que no es.
PRODUCTOS = {
    "pan": ("Pan francés tipo flauta", "kg"),
    "panMesa": ("Pan de mesa", "390 g"),
    "galletitasAgua": ("Galletitas de agua envasadas", "250 g"),
    "harina": ("Harina de trigo común 000", "kg"),
    "arroz": ("Arroz blanco simple", "kg"),
    "fideos": ("Fideos secos tipo guisero", "500 g"),
    "asado": ("Asado", "kg"),
    "picada": ("Carne picada común", "kg"),
    "nalga": ("Nalga", "kg"),
    "hamburguesas": ("Hamburguesas congeladas", "Env. 4 u"),
    "pollo": ("Pollo entero", "kg"),
    "merluza": ("Filet de merluza fresco", "kg"),
    "salchichas": ("Salchicha tipo viena", "Env. 6 u"),
    "jamon": ("Jamón cocido", "kg"),
    "aceite": ("Aceite de girasol", "Bot. 1,5 litros"),
    "leche": ("Leche fresca entera en sachet", "Litro"),
    "quesoCremoso": ("Queso cremoso", "kg"),
    "manteca": ("Manteca", "200 g"),
    "dulceLeche": ("Dulce de leche", "400 g"),
    "huevos": ("Huevos de gallina", "Docena"),
    "manzana": ("Manzana deliciosa", "kg"),
    "banana": ("Banana", "kg"),
    "papa": ("Papa", "kg"),
    "cebolla": ("Cebolla", "kg"),
    "lechuga": ("Lechuga", "kg"),
    "tomate": ("Tomate redondo", "kg"),
    "azucar": ("Azúcar", "kg"),
    "gaseosa": ("Gaseosa base cola", "1,5 litros"),
    "agua": ("Agua sin gas", "1,5 litros"),
    "cerveza": ("Cerveza en botella", "Litro"),
    "vino": ("Vino común", "Litro"),
    "cafe": ("Café molido", "500 g"),
    "yerba": ("Yerba mate", "500 g"),
    "jabonRopa": ("Jabón en polvo para ropa", "800 g"),
    "detergente": ("Detergente líquido", "750 cc"),
    "lavandina": ("Lavandina", "1.000 cc"),
    "champu": ("Champú", "400 cc"),
    "panales": ("Pañales descartables", "10 u"),
    # Solo para "Hora del súper" (ancla de la ronda del jabón).
    "jabonTocador": ("Jabón de tocador", "125 g"),
}
MINIMO_PRODUCTOS = 25

MESES = {"enero": 1, "febrero": 2, "marzo": 3, "abril": 4, "mayo": 5, "junio": 6, "julio": 7,
         "agosto": 8, "septiembre": 9, "setiembre": 9, "octubre": 10, "noviembre": 11, "diciembre": 12}

# activo del juego -> (panel de data912, ticker)
ACTIVOS = {
    "ypf": ("arg_stocks", "YPFD"),
    "galb": ("arg_stocks", "GGAL"),
    "teco": ("arg_stocks", "TECO2"),
    "meli": ("arg_cedears", "MELI"),
    "al30": ("arg_bonds", "AL30"),
}


def bajar_json(url):
    req = urllib.request.Request(url, headers={"User-Agent": "obol-datos-juegos/1.0", "Accept": "application/json"})
    with urllib.request.urlopen(req, timeout=60) as r:
        return json.loads(r.read().decode("utf-8"))


def bajar_archivo(url, destino, minimo=50000):
    # curl y no urllib: el servidor del INDEC corta a veces la conexion a
    # mitad de la descarga y curl reintenta solo.
    r = subprocess.run(["curl", "-sL", "--retry", "3", "--max-time", "180", "-o", destino,
                        "-w", "%{http_code} %{size_download}", url], capture_output=True, text=True)
    code, size = (r.stdout.split() + ["000", "0"])[:2]
    if code != "200" or int(size) < minimo:
        raise RuntimeError(f"descarga fallida {url}: http {code}, {size} bytes")


# ── Precios del INDEC ─────────────────────────────────────────────────────────

def leer_precios(path):
    sh = xlrd.open_workbook(path).sheet_by_name("GBA")
    # Fila de años ("Año 2016", "Año 2026") y fila de meses debajo. Los años
    # solo aparecen en la primera columna de cada uno, asi que se arrastran.
    fila_meses = next(r for r in range(12)
                      if sum(1 for v in sh.row_values(r) if str(v).strip().lower() in MESES) > 6)
    anios = sh.row_values(fila_meses - 1)
    ultima_col, ultimo_mes, anio = None, None, None
    for c, v in enumerate(sh.row_values(fila_meses)):
        # Hasta 2022 el año viene como texto ("Año 2022"); desde 2023, como
        # numero (2023.0). Se aceptan las dos formas.
        a = anios[c]
        if isinstance(a, float) and 2000 < a < 2100:
            anio = int(a)
        elif str(a).strip().lower().startswith("año"):
            anio = int(str(a).split()[-1].replace(".0", ""))
        m = MESES.get(str(v).strip().lower())
        if m and anio:
            ultima_col, ultimo_mes = c, f"{anio}-{m:02d}"
    if ultima_col is None:
        raise RuntimeError("no encontre la fila de meses en la hoja GBA")
    # Control de cordura: el ultimo mes no puede ser futuro ni tener mas de
    # seis meses. Si pasa, cambio el formato de la planilla y hay que mirarla.
    hoy = dt.date.today()
    atraso = (hoy.year - int(ultimo_mes[:4])) * 12 + hoy.month - int(ultimo_mes[5:])
    if not 0 <= atraso <= 6:
        raise RuntimeError(f"el ultimo mes de la planilla da {ultimo_mes}: revisar el formato")

    filas = {str(sh.cell_value(r, 0)).strip(): r for r in range(sh.nrows)}
    items, faltan = {}, []
    for pid, (nombre, unidad) in PRODUCTOS.items():
        r = filas.get(nombre)
        if r is None:
            faltan.append(f"{pid}: no esta '{nombre}'")
            continue
        u = str(sh.cell_value(r, 1)).strip()
        if u != unidad:
            faltan.append(f"{pid}: la unidad cambio de '{unidad}' a '{u}'")
            continue
        precio = sh.cell_value(r, ultima_col)
        if not isinstance(precio, float) or precio <= 0:
            faltan.append(f"{pid}: sin precio en {ultimo_mes}")
            continue
        items[pid] = round(precio, 2)
    for f in faltan:
        print("  AVISO", f)
    if len(items) < MINIMO_PRODUCTOS:
        raise RuntimeError(f"solo {len(items)} productos con precio (minimo {MINIMO_PRODUCTOS})")
    print(f"  precios INDEC {ultimo_mes}: {len(items)} productos")
    return {"mes": ultimo_mes, "region": "GBA", "fuente": "INDEC", "items": items}


# ── Tasas ─────────────────────────────────────────────────────────────────────

def tasa_plazo_fijo(hoy):
    url = BCRA_SERIE.format(id=12, d=(hoy - dt.timedelta(days=20)).isoformat(), h=hoy.isoformat())
    obs = sorted(bajar_json(url)["results"][0]["detalle"], key=lambda x: x["fecha"])
    if not obs:
        raise RuntimeError("BCRA sin datos de la variable 12 en los ultimos 20 dias")
    # Promedio de las ultimas cinco ruedas: la serie diaria salta un punto
    # de un dia al otro y el juego no tiene por que mostrar ese ruido.
    ult = [x["valor"] for x in obs[-5:]]
    return obs[-1]["fecha"], round(sum(ult) / len(ult), 1)


def rendimiento_billetera(hoy):
    """Rendimiento mensual tipico de un fondo money market en pesos."""
    ahora = bajar_json(FCI_MM.format(ruta="ultimo"))
    fecha_ahora = dt.date.fromisoformat(max(f["fecha"] for f in ahora))
    antes_d = fecha_ahora - dt.timedelta(days=30)
    antes = []
    for i in range(6):  # si ese dia no hubo dato (feriado, fin de semana), uno antes
        d = antes_d - dt.timedelta(days=i)
        try:
            antes = bajar_json(FCI_MM.format(ruta=f"{d.year}/{d.month:02d}/{d.day:02d}"))
        except Exception:
            antes = []
        if antes:
            antes_d = d
            break
    if not antes:
        raise RuntimeError("no hay valores de cuotaparte de hace un mes")
    viejo = {f["fondo"]: f for f in antes}
    rends = []
    for f in ahora:
        nombre = f["fondo"]
        if any(x in nombre.lower() for x in ("dólar", "dolar", "usd")):
            continue  # fondos en dolares
        v = viejo.get(nombre)
        if not v or not f.get("vcp") or not v.get("vcp") or (f.get("patrimonio") or 0) < 5e10:
            continue  # solo fondos grandes: son los que usan las billeteras
        dias = (dt.date.fromisoformat(f["fecha"]) - dt.date.fromisoformat(v["fecha"])).days
        if dias < 20:
            continue
        r = (f["vcp"] / v["vcp"]) ** (30 / dias) - 1
        if -0.01 < r < 0.15:  # descarta cuotapartes partidas o datos rotos
            rends.append(r * 100)
    if len(rends) < 5:
        raise RuntimeError(f"pocos fondos para comparar ({len(rends)})")
    return fecha_ahora.isoformat(), round(statistics.median(rends), 1), len(rends)


# ── Activos del simulador ─────────────────────────────────────────────────────

def precios_activos():
    out, paneles = {}, {}
    for aid, (panel, sym) in ACTIVOS.items():
        if panel not in paneles:
            paneles[panel] = {f["symbol"]: f for f in bajar_json(DATA912.format(panel=panel))}
        f = paneles[panel].get(sym)
        if f and (f.get("c") or 0) > 0:
            out[aid] = round(float(f["c"]), 2)
        else:
            print(f"  AVISO activo {aid}: sin precio para {sym}")
    return out


# ── Armado ────────────────────────────────────────────────────────────────────

def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--app", help="carpeta de obol-app, para escribir tambien la copia de la app")
    args = ap.parse_args()

    hoy = dt.date.today()
    anterior = {}
    if os.path.exists(SALIDA):
        with open(SALIDA, encoding="utf-8") as f:
            anterior = json.load(f)
    datos = {"version": 1, "generado": hoy.isoformat()}
    errores = []

    print("precios del INDEC")
    try:
        with tempfile.TemporaryDirectory() as tmp:
            xls = os.path.join(tmp, "precios.xls")
            bajar_archivo(INDEC_PRECIOS, xls)
            datos["precios"] = leer_precios(xls)
    except Exception as e:
        errores.append(f"precios: {e}")
        if "precios" in anterior:
            datos["precios"] = anterior["precios"]

    print("tasas")
    tasas = dict(anterior.get("tasas", {}))
    try:
        fecha, tna = tasa_plazo_fijo(hoy)
        tasas.update({"fecha": fecha, "plazoFijoTNA": tna})
        print(f"  plazo fijo 30 dias {tna}% TNA ({fecha})")
    except Exception as e:
        errores.append(f"plazo fijo: {e}")
    try:
        fecha, mensual, n = rendimiento_billetera(hoy)
        tasas.update({"billeteraMensual": mensual, "billeteraFecha": fecha})
        print(f"  money market {mensual}% mensual (mediana de {n} fondos)")
    except Exception as e:
        errores.append(f"billetera: {e}")
    if tasas:
        datos["tasas"] = tasas

    print("activos")
    try:
        act = precios_activos()
        if act:
            datos["activos"] = {**anterior.get("activos", {}), **act, "fecha": hoy.isoformat()}
            print("  " + ", ".join(f"{k} {v}" for k, v in act.items()))
    except Exception as e:
        errores.append(f"activos: {e}")
        if "activos" in anterior:
            datos["activos"] = anterior["activos"]

    for e in errores:
        print("ERROR", e)
    if "precios" not in datos:
        sys.exit(1)

    # Si nada cambio salvo la fecha de generacion, no se reescribe: asi la
    # Action no hace un commit por semana sin datos nuevos.
    sin_fecha = lambda d: {k: v for k, v in d.items() if k != "generado"}
    if anterior and sin_fecha(anterior) == sin_fecha(datos):
        print("sin cambios")
    else:
        os.makedirs(os.path.dirname(SALIDA), exist_ok=True)
        with open(SALIDA, "w", encoding="utf-8") as f:
            json.dump(datos, f, ensure_ascii=False, indent=1)
            f.write("\n")
        print("escrito", os.path.relpath(SALIDA, RAIZ))

    if args.app:
        copia = os.path.join(args.app, "content", "games", "datosJuegos.json")
        with open(copia, "w", encoding="utf-8") as f:
            json.dump(datos, f, ensure_ascii=False, indent=1)
            f.write("\n")
        print("escrito", copia)


if __name__ == "__main__":
    main()
