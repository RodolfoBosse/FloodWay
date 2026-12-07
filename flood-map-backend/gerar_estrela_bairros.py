#!/usr/bin/env python3
"""Gera as ruas de Estrela e atribui bairro (Lajeado + Estrela) na base.

Fontes (todas oficiais/abertas, sem dado inventado):
- Geometria/nomes: OpenStreetMap via Overpass (`out geom`), vias nomeadas
  dentro do limite municipal de Estrela (relation 242395, IBGE 4307807).
  Cache bruto em flood-map-backend/cache/ (uso justo: 1 consulta, reusada).
- Cota: ANADEM v1 (IPH/UFRGS + ANA, MDT 30 m, CC BY 4.0), mediana das
  amostras densificadas a cada ~15 m por segmento — mesmo metodo de
  recalibrar_anadem.py. Gravamos elevacao absoluta do DEM; a conversao
  para a regua ANA 86879300 (+0,541 m, datum SGB -0,541 m) e a incerteza
  de +-1,0 m sao aplicadas no frontend (src/services/cotas.js).
  Segmento sem amostra ANADEM fica com cota null ("sem dado").
  Segmento de ponte/viaduto (tag bridge do OSM) nasce sem cota: sobre o
  tabuleiro o DEM le o terreno/agua debaixo (ex.: BR-386 sobre o Taquari
  ~14-15 m), nao a pista. A cota estimada do tabuleiro (+-3 m, pelas
  cabeceiras) e aplicada depois por gerar_rodovias_tabuleiros.py.
  Ver marcar_pontes.py (Lajeado).
- Bairro: Malha de Bairros do Censo Demografico 2022 (IBGE), servida pelo
  I-EDE/SEPLAG-RS (FeatureServer, GeoJSON), filtrada por cd_mun
  4311403 (Lajeado) e 4307807 (Estrela). Point-in-polygon no ponto medio
  de cada segmento; o registro recebe o bairro majoritario (por
  comprimento). Ressalva: a malha e de 2022 — bairros criados/alterados
  depois (ex.: Jardim Botanico, Lajeado, 2023) podem nao constar ou
  constar com limite antigo; nesses casos o bairro exibido e o da malha
  2022, nao uma afirmacao sobre o bairro atual.

Segmentacao igual a Lajeado: registro por trecho continuo (vias ligadas
por no compartilhado, ordenadas em cadeia; salto maximo de 150 m entre
pontos consecutivos dentro do trecho).

Uso: python3 gerar_estrela_bairros.py [--check] [--fetch-overpass]
     [--fetch-bairros] [--fetch-anadem]
Etapas separadas (rodar uma por vez quando a aprovacao externa tiver
janela curta): cada --fetch-* baixa e cacheia so a sua fonte; a geracao
padrao le dos caches e nao refaz download do que ja foi baixado.
Requer rasterio. Idempotente: registros cidade=estrela sao regenerados;
bairro e recalculado para todos.
"""
import json
import math
import os
import statistics
import sys
import urllib.parse
import urllib.request
from collections import Counter, defaultdict

AQUI = os.path.dirname(os.path.abspath(__file__))
BASE = os.path.join(AQUI, "..", "flood-map-frontend", "public", "ruas_calibradas.json")
CACHE = os.path.join(AQUI, "cache")
TILE_URL = "https://metadados.snirh.gov.br/files/anadem_v1_tiles/anadem_v1_22J.tif"
BBOX = (-52.05, -29.60, -51.80, -29.35)
OVERPASS_ENDPOINTS = [
    "https://overpass-api.de/api/interpreter",
    "https://z.overpass-api.de/api/interpreter",
    "https://overpass.kumi.systems/api/interpreter",
    "https://overpass.private.coffee/api/interpreter",
    "https://overpass.nchc.org.tw/api/interpreter",
]
BAIRROS_URL = (
    "https://iede.rs.gov.br/server/rest/services/SEPLAG/"
    "Malha_de_Bairros___Censo_Demogr%C3%A1fico_2022/FeatureServer/0/query"
)
CD_MUN = {"lajeado": "4311403", "estrela": "4307807"}
TIPOS_VIA = (
    "motorway|trunk|primary|secondary|tertiary|unclassified|residential|"
    "living_street|motorway_link|trunk_link|primary_link|secondary_link|tertiary_link"
)
UA = {"User-Agent": "FloodWay/1.0 (github.com/RodolfoBosse/FloodWay)"}
SALTO_MAX_M = 150.0


def distancia_m(a, b):
    return math.hypot((b[0] - a[0]) * 110540,
                      (b[1] - a[1]) * 111320 * math.cos(math.radians(a[0])))


def comprimento(coords):
    return sum(distancia_m(a, b) for a, b in zip(coords, coords[1:]))


def baixar_cache(nome, produtor):
    os.makedirs(CACHE, exist_ok=True)
    caminho = os.path.join(CACHE, nome)
    if os.path.exists(caminho):
        with open(caminho, encoding="utf-8") as f:
            return json.load(f)
    dados = produtor()
    with open(caminho, "w", encoding="utf-8") as f:
        json.dump(dados, f, ensure_ascii=False)
    return dados


def buscar_vias_estrela():
    query = f"""[out:json][timeout:120];
area(3600242395)->.estrela;
way(area.estrela)["highway"~"^({TIPOS_VIA})$"]["name"];
out geom;"""
    def produtor():
        import time
        import urllib.error
        ultimo_erro = None
        for i, endpoint in enumerate(OVERPASS_ENDPOINTS):
            if i:
                time.sleep(5)  # uso justo entre mirrors
            try:
                req = urllib.request.Request(
                    endpoint,
                    data=urllib.parse.urlencode({"data": query}).encode(),
                    headers=UA)
                with urllib.request.urlopen(req, timeout=180) as resp:
                    dados = json.loads(resp.read().decode("utf-8"))
                if dados.get("elements"):
                    print(f"Overpass OK via {endpoint}: "
                          f"{len(dados['elements'])} elementos", flush=True)
                    return dados
                ultimo_erro = RuntimeError(f"{endpoint}: resposta sem elementos")
            except (urllib.error.URLError, TimeoutError, json.JSONDecodeError) as e:
                ultimo_erro = e
                print(f"Overpass falhou em {endpoint}: {e}", flush=True)
        raise ultimo_erro
    return baixar_cache("overpass_estrela_vias.json", produtor)


def buscar_bairros():
    params = {
        "where": "cd_mun IN ('4311403','4307807')",
        "outFields": "cd_mun,nm_mun,cd_bairro,nm_bairro",
        "returnGeometry": "true",
        "f": "geojson",
    }
    def produtor():
        url = BAIRROS_URL + "?" + urllib.parse.urlencode(params)
        req = urllib.request.Request(url, headers=UA)
        with urllib.request.urlopen(req, timeout=120) as resp:
            return json.loads(resp.read().decode("utf-8"))
    return baixar_cache("ibge_bairros_2022_lajeado_estrela.geojson", produtor)


def ponto_no_anel(lat, lon, anel):
    dentro = False
    for (x1, y1), (x2, y2) in zip(anel, anel[1:] + anel[:1]):
        if (y1 > lat) != (y2 > lat):
            x_corte = x1 + (lat - y1) * (x2 - x1) / (y2 - y1)
            if lon < x_corte:
                dentro = not dentro
    return dentro


def bairro_do_ponto(lat, lon, poligonos):
    """poligonos: lista de (nome, [aneis externos], [buracos], bbox|None).

    bbox = (lat_min, lat_max, lon_min, lon_max) dos aneis externos; o
    pre-filtro descarta a maioria dos poligonos sem varrer vertices.
    """
    for entrada in poligonos:
        nome, externos, buracos = entrada[0], entrada[1], entrada[2]
        bbox = entrada[3] if len(entrada) > 3 else None
        if bbox is not None:
            lat_min, lat_max, lon_min, lon_max = bbox
            if not (lat_min <= lat <= lat_max and lon_min <= lon <= lon_max):
                continue
        if any(ponto_no_anel(lat, lon, anel) for anel in externos) and \
                not any(ponto_no_anel(lat, lon, anel) for anel in buracos):
            return nome
    return None


def poligonos_por_cidade(geojson):
    por_cidade = defaultdict(list)
    cod_para_cidade = {v: k for k, v in CD_MUN.items()}
    for feat in geojson.get("features", []):
        props = feat.get("properties", {})
        cidade = cod_para_cidade.get(str(props.get("cd_mun")))
        nome = (props.get("nm_bairro") or "").strip()
        geom = feat.get("geometry") or {}
        if not cidade or not nome:
            continue
        if geom.get("type") == "Polygon":
            partes = [geom["coordinates"]]
        elif geom.get("type") == "MultiPolygon":
            partes = geom["coordinates"]
        else:
            continue
        externos = [parte[0] for parte in partes if parte]
        buracos = [anel for parte in partes for anel in parte[1:]]
        lats = [p[1] for anel in externos for p in anel]
        lons = [p[0] for anel in externos for p in anel]
        bbox = (min(lats), max(lats), min(lons), max(lons)) if lats else None
        por_cidade[cidade].append(
            (nome.title() if nome.isupper() else nome, externos, buracos, bbox))
    return por_cidade


def densify(coords, step_m=15):
    pts = []
    for (la1, lo1), (la2, lo2) in zip(coords, coords[1:]):
        n = max(1, int(distancia_m((la1, lo1), (la2, lo2)) // step_m))
        for i in range(n):
            pts.append((la1 + (la2 - la1) * i / n, lo1 + (lo2 - lo1) * i / n))
    pts.append(tuple(coords[-1]))
    return pts


def caminho_tile_anadem():
    return os.path.join(CACHE, "anadem_v1_22J.tif")


def baixar_tile_anadem():
    """Baixa o tile ANADEM para o cache local (etapa externa isolada)."""
    os.makedirs(CACHE, exist_ok=True)
    caminho = caminho_tile_anadem()
    if os.path.exists(caminho) and os.path.getsize(caminho) > 0:
        print(f"cache ANADEM ja existe: {caminho} ({os.path.getsize(caminho)} bytes)", flush=True)
        return caminho
    req = urllib.request.Request(TILE_URL, headers=UA)
    with urllib.request.urlopen(req, timeout=300) as resp, open(caminho, "wb") as f:
        while True:
            bloco = resp.read(1 << 20)
            if not bloco:
                break
            f.write(bloco)
    print(f"ANADEM baixado: {caminho} ({os.path.getsize(caminho)} bytes)", flush=True)
    return caminho


class AmostradorAnadem:
    def __init__(self):
        import rasterio
        from rasterio.windows import from_bounds
        os.environ.setdefault("GDAL_HTTP_UNSAFESSL", "YES")
        fonte = caminho_tile_anadem()
        if not (os.path.exists(fonte) and os.path.getsize(fonte) > 0):
            fonte = TILE_URL
        with rasterio.open(fonte) as ds:
            win = from_bounds(*BBOX, ds.transform)
            self.arr = ds.read(1, window=win)
            self.transform = ds.window_transform(win)

    def sample(self, lat, lon):
        col = int((lon - self.transform.c) / self.transform.a)
        row = int((lat - self.transform.f) / self.transform.e)
        if 0 <= row < self.arr.shape[0] and 0 <= col < self.arr.shape[1]:
            v = float(self.arr[row, col])
            return v if v > -9998 else None
        return None

    def cota_mediana(self, coords):
        vals = [self.sample(la, lo) for la, lo in densify(coords)]
        vals = [v for v in vals if v is not None]
        return round(statistics.median(vals), 2) if vals else None


def ordenar_cadeias(vias):
    """Agrupa vias (dicts com coords/nos) em cadeias continuas ordenadas.

    Liga por no OSM compartilhado nas extremidades; via que nao liga a
    nenhuma cadeia existente inicia cadeia nova (trecho desconectado).
    """
    restantes = list(vias)
    cadeias = []
    while restantes:
        # comeca pela via mais longa restante
        restantes.sort(key=lambda v: comprimento(v["coords"]), reverse=True)
        cadeia = [restantes.pop(0)]
        mudou = True
        while mudou:
            mudou = False
            for via in list(restantes):
                ini, fim = cadeia[0], cadeia[-1]
                if via["nos"][0] == fim["nos"][-1]:
                    cadeia.append(via)
                elif via["nos"][-1] == fim["nos"][-1]:
                    via = {**via, "coords": via["coords"][::-1], "nos": via["nos"][::-1]}
                    cadeia.append(via)
                elif via["nos"][-1] == ini["nos"][0]:
                    cadeia.insert(0, via)
                elif via["nos"][0] == ini["nos"][0]:
                    via = {**via, "coords": via["coords"][::-1], "nos": via["nos"][::-1]}
                    cadeia.insert(0, via)
                else:
                    continue
                restantes.remove(next(v for v in restantes if v["osm_id"] == via["osm_id"]))
                mudou = True
        cadeias.append(cadeia)
    return cadeias


def gerar_registros_estrela(osm, amostrador):
    por_nome = defaultdict(list)
    for el in osm.get("elements", []):
        if el.get("type") != "way":
            continue
        tags = el.get("tags") or {}
        nome = tags.get("name", "").strip()
        geom = el.get("geometry") or []
        nos = el.get("nodes") or []
        if not nome or len(geom) < 2 or len(nos) != len(geom):
            continue
        coords = [[round(p["lat"], 7), round(p["lon"], 7)] for p in geom]
        bridge = tags.get("bridge")
        por_nome[nome].append({
            "osm_id": el["id"], "coords": coords, "nos": nos,
            "bridge": bridge if bridge not in (None, "no") else None,
        })

    registros = []
    sem_cota = 0
    for nome in sorted(por_nome):
        cadeias = ordenar_cadeias(por_nome[nome])
        for i, cadeia in enumerate(cadeias, 1):
            segmentos = []
            for via in cadeia:
                # quebra saltos internos > SALTO_MAX_M (geometria defeituosa)
                pedacos = [[via["coords"][0]]]
                for a, b in zip(via["coords"], via["coords"][1:]):
                    if distancia_m(a, b) > SALTO_MAX_M:
                        pedacos.append([])
                    pedacos[-1].append(b)
                for pedaco in pedacos:
                    if len(pedaco) < 2:
                        continue
                    if via.get("bridge"):
                        # Ponte/viaduto: o DEM le o que esta sob o
                        # tabuleiro, nao a pista — sem cota, transitavel.
                        segmentos.append({
                            "cota": None,
                            "coords": pedaco,
                            "calibrado_asfalto": False,
                            "ponte": True,
                            "osm_bridge": via["bridge"],
                            "osm_way": via["osm_id"],
                        })
                        continue
                    cota = amostrador.cota_mediana(pedaco)
                    if cota is None:
                        sem_cota += 1
                    segmentos.append({
                        "cota": cota,
                        "coords": pedaco,
                        "calibrado_asfalto": True,
                        "fonte_dem": "ANADEM v1 (30 m)",
                        "osm_way": via["osm_id"],
                    })
            if not segmentos:
                continue
            cotas = [s["cota"] for s in segmentos if s["cota"] is not None]
            primeiro = segmentos[0]["coords"][0]
            ultimo = segmentos[-1]["coords"][-1]
            registros.append({
                "id": f"estrela-{len(registros) + 1}" + (f"-t{i}" if len(cadeias) > 1 else ""),
                "cidade": "estrela",
                "nome": nome,
                "latitude_inicio": str(primeiro[0]),
                "longitude_inicio": str(primeiro[1]),
                "latitude_fim": str(ultimo[0]),
                "longitude_fim": str(ultimo[1]),
                "coordenadas_json": json.dumps(segmentos, ensure_ascii=False),
                "altitude_min": min(cotas) if cotas else None,
                "altitude_max": max(cotas) if cotas else None,
                "cota_bloqueio": min(cotas) if cotas else None,
                "ativa": 1,
                "trecho": i,
                "trechos_total": len(cadeias),
                "fonte_geometria": "OpenStreetMap (Overpass, limite municipal de Estrela)",
            })
    return registros, sem_cota


def atribuir_bairros(registros, poligonos):
    stats = Counter()
    for rua in registros:
        cidade = rua.get("cidade") or "lajeado"
        segmentos = json.loads(rua["coordenadas_json"])
        pesos = Counter()
        for seg in segmentos:
            coords = seg["coords"]
            meio = coords[len(coords) // 2]
            bairro = bairro_do_ponto(meio[0], meio[1], poligonos.get(cidade, []))
            seg["bairro"] = bairro
            if bairro:
                pesos[bairro] += max(comprimento(coords), 1.0)
            stats[f"{cidade}_segmentos"] += 1
            if bairro:
                stats[f"{cidade}_segmentos_com_bairro"] += 1
        rua["bairro"] = pesos.most_common(1)[0][0] if pesos else None
        rua["coordenadas_json"] = json.dumps(segmentos, ensure_ascii=False)
        stats[f"{cidade}_registros"] += 1
        if rua["bairro"]:
            stats[f"{cidade}_registros_com_bairro"] += 1
    return stats


def main():
    check = "--check" in sys.argv
    if "--fetch-overpass" in sys.argv:
        osm = buscar_vias_estrela()
        print(f"overpass_estrela_vias: {len(osm.get('elements', []))} elementos (cache)", flush=True)
        return
    if "--fetch-bairros" in sys.argv:
        geo = buscar_bairros()
        print(f"ibge_bairros_2022: {len(geo.get('features', []))} feicoes (cache)", flush=True)
        return
    if "--fetch-anadem" in sys.argv:
        baixar_tile_anadem()
        return
    osm = buscar_vias_estrela()
    bairros_geo = buscar_bairros()
    poligonos = poligonos_por_cidade(bairros_geo)
    print("poligonos de bairro:", {c: len(p) for c, p in poligonos.items()})

    amostrador = AmostradorAnadem()
    estrela, sem_cota = gerar_registros_estrela(osm, amostrador)
    nomes = {r["nome"] for r in estrela}
    print(f"Estrela: {len(nomes)} ruas, {len(estrela)} trechos, "
          f"segmentos sem cota ANADEM: {sem_cota}")

    with open(BASE, encoding="utf-8") as f:
        base = json.load(f)
    lajeado = [r for r in base if (r.get("cidade") or "lajeado") != "estrela"]
    todos = lajeado + estrela
    stats = atribuir_bairros(todos, poligonos)
    for cidade in ("lajeado", "estrela"):
        print(f"{cidade}: registros {stats[f'{cidade}_registros_com_bairro']}/"
              f"{stats[f'{cidade}_registros']} com bairro; segmentos "
              f"{stats[f'{cidade}_segmentos_com_bairro']}/{stats[f'{cidade}_segmentos']} com bairro")
    if check:
        print("--check: nenhum arquivo alterado")
        return
    with open(BASE, "w", encoding="utf-8") as f:
        json.dump(todos, f, ensure_ascii=False)
    print(f"reescrito: {BASE} ({len(todos)} registros)")


if __name__ == "__main__":
    main()
