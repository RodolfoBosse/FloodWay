#!/usr/bin/env python3
"""Completa rodovias na base e estima a cota do tabuleiro das pontes.

Dois defeitos opostos corrigidos aqui:

1. Rodovia fora da base: a importacao original de Lajeado so pegava vias
   nomeadas primary/secondary/tertiary/residential, e a de Estrela so
   vias nomeadas — a BR-386 (trunk) em Lajeado e os acessos trunk_link /
   trechos so com ref (RSC-453, ERS-130...) ficaram sem segmento/cota.
   Este script busca no OSM (Overpass, cache) as vias trunk/motorway/
   primary e seus links, mais secondary com ref, na area urbana de
   Lajeado/Estrela, e adiciona apenas os subtrechos ainda nao cobertos
   pela base (ponto densificado a >12 m de qualquer segmento existente).
   Cota ANADEM mediana por segmento, bairro IBGE 2022 quando houver —
   mesmo metodo de gerar_estrela_bairros.py.

2. Ponte que nunca bloqueia: segmento de ponte estava sem cota (o DEM
   le o rio/terreno sob o tabuleiro), entao nem a 33,67 m (Mai/24, quando
   a ponte da BR-386 entre Lajeado e Estrela ficou submersa e bloqueada
   desde 01/05/2024) ela aparecia bloqueada. Agora cada ponte recebe uma
   cota ESTIMADA do tabuleiro: mediana das amostras ANADEM nas
   extremidades da ponte e na geometria das cabeceiras (ate 75 m dos
   segmentos vizinhos do mesmo registro), mais a cota dos segmentos
   vizinhos. E estimativa, nao medicao: gravada com
   cota_estimada_tabuleiro=true e incerteza_m=3, exibida como faixa.
   Para a BR-386 sobre o Taquari isso da ~29 m na regua: livre em
   15/17/19 m e submersa a 33,67 m, como em maio/2024.

Uso: python3 gerar_rodovias_tabuleiros.py [--check]
Requer rasterio. Idempotente: registros rodovia-* sao regenerados e a
estimativa de tabuleiro e recalculada do zero a cada rodada.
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
sys.path.insert(0, AQUI)
from gerar_estrela_bairros import (  # noqa: E402
    AmostradorAnadem, bairro_do_ponto, buscar_bairros, comprimento,
    densify, distancia_m, poligonos_por_cidade,
)

BASE = os.path.join(AQUI, "..", "flood-map-frontend", "public", "ruas_calibradas.json")
CACHE = os.path.join(AQUI, "cache", "overpass_rodovias_urbano.json")
BBOX = "-29.53,-52.01,-29.41,-51.88"  # area urbana Lajeado/Estrela
UA = {"User-Agent": "FloodWay/1.0 (github.com/RodolfoBosse/FloodWay)"}
OVERPASS_ENDPOINTS = [
    "https://z.overpass-api.de/api/interpreter",
    "https://overpass-api.de/api/interpreter",
    "https://overpass.kumi.systems/api/interpreter",
    "https://overpass.private.coffee/api/interpreter",
]
INCERTEZA_TABULEIRO_M = 3.0
FONTE_TABULEIRO = ("estimativa do tabuleiro pelas cabeceiras (ANADEM nas "
                   "extremidades e acessos), incerteza +-3 m")


def buscar_rodovias():
    if os.path.exists(CACHE):
        with open(CACHE, encoding="utf-8") as f:
            return json.load(f)
    query = (f'[out:json][timeout:60];'
             f'way["highway"~"^(trunk|primary|secondary|trunk_link|'
             f'primary_link|secondary_link|motorway|motorway_link)$"]'
             f'({BBOX});out geom;')
    ultimo = None
    for endpoint in OVERPASS_ENDPOINTS:
        try:
            req = urllib.request.Request(
                endpoint,
                data=urllib.parse.urlencode({"data": query}).encode(),
                headers=UA)
            with urllib.request.urlopen(req, timeout=120) as resp:
                dados = json.loads(resp.read().decode("utf-8"))
            if dados.get("elements"):
                os.makedirs(os.path.dirname(CACHE), exist_ok=True)
                with open(CACHE, "w", encoding="utf-8") as f:
                    json.dump(dados, f, ensure_ascii=False)
                return dados
        except Exception as e:  # mirror fora do ar: tenta o proximo
            ultimo = e
            print(f"Overpass falhou em {endpoint}: {e}", flush=True)
    raise ultimo


def grade_cobertura(registros):
    """Grade de pontos densificados dos segmentos existentes."""
    grade = defaultdict(list)
    for rua in registros:
        for seg in json.loads(rua["coordenadas_json"]):
            for la, lo in densify(seg["coords"], 10):
                grade[(round(la, 3), round(lo, 3))].append((la, lo))
    return grade


def coberto(grade, ponto, tolerancia_m=12.0):
    la, lo = ponto
    for dla in (-0.001, 0, 0.001):
        for dlo in (-0.001, 0, 0.001):
            for outro in grade.get((round(la + dla, 3), round(lo + dlo, 3)), ()):
                if distancia_m(ponto, outro) <= tolerancia_m:
                    return True
    return False


def subtrechos_descobertos(grade, coords):
    """Partes da polilinha cujas arestas nao estao na base."""
    partes, atual = [], None
    for a, b in zip(coords, coords[1:]):
        meio = ((a[0] + b[0]) / 2, (a[1] + b[1]) / 2)
        if coberto(grade, meio):
            if atual and len(atual) >= 2:
                partes.append(atual)
            atual = None
        else:
            if atual is None:
                atual = [list(a)]
            atual.append(list(b))
    if atual and len(atual) >= 2:
        partes.append(atual)
    return [p for p in partes if comprimento(p) >= 25]


def cidade_bairro(ponto, poligonos):
    for cidade, polis in poligonos.items():
        bairro = bairro_do_ponto(ponto[0], ponto[1], polis)
        if bairro:
            return cidade, bairro
    # Fora da malha de bairros (rural): cidade do poligono mais proximo.
    melhor = None
    for cidade, polis in poligonos.items():
        for entrada in polis:
            bbox = entrada[3]
            centro = ((bbox[0] + bbox[1]) / 2, (bbox[2] + bbox[3]) / 2)
            d = distancia_m(ponto, centro)
            if melhor is None or d < melhor[0]:
                melhor = (d, cidade)
    return (melhor[1] if melhor else "lajeado"), None


def gerar_rodovias(osm, base, amostrador, poligonos):
    grade = grade_cobertura(base)
    # ref herdado para links sem nome: via trunk/primary que compartilha no.
    ref_por_no = {}
    for el in osm["elements"]:
        tags = el.get("tags") or {}
        if tags.get("ref") and tags.get("highway") in ("trunk", "motorway", "primary"):
            for no in el.get("nodes") or []:
                ref_por_no.setdefault(no, tags["ref"].split(";")[0])

    registros = []
    km_adicionados = Counter()
    for el in osm["elements"]:
        tags = el.get("tags") or {}
        tipo = tags.get("highway")
        ref = (tags.get("ref") or "").split(";")[0].strip() or None
        if tipo == "secondary" and not ref:
            continue  # secundaria nomeada ja esta na base
        if tipo == "secondary_link" and not ref:
            continue
        geom = el.get("geometry") or []
        if len(geom) < 2:
            continue
        coords = [[round(p["lat"], 7), round(p["lon"], 7)] for p in geom]
        nome = (tags.get("name") or "").strip()
        if not nome:
            ref_link = ref or next(
                (ref_por_no[n] for n in el.get("nodes") or [] if n in ref_por_no),
                None)
            if tipo.endswith("_link"):
                nome = f"Acesso à {ref_link}" if ref_link else "Acesso à rodovia"
                ref = ref or ref_link
            elif ref:
                nome = ref
            else:
                continue
        bridge = tags.get("bridge")
        bridge = bridge if bridge not in (None, "no") else None
        for parte in subtrechos_descobertos(grade, coords):
            meio = parte[len(parte) // 2]
            cidade, bairro = cidade_bairro(meio, poligonos)
            if bridge:
                seg = {"cota": None, "coords": parte,
                       "calibrado_asfalto": False, "ponte": True,
                       "osm_bridge": bridge, "osm_way": el["id"],
                       "bairro": bairro}
            else:
                seg = {"cota": amostrador.cota_mediana(parte), "coords": parte,
                       "calibrado_asfalto": True,
                       "fonte_dem": "ANADEM v1 (30 m)", "osm_way": el["id"],
                       "bairro": bairro}
            km_adicionados[nome] += comprimento(parte) / 1000
            registros.append({
                "id": f"rodovia-{len(registros) + 1}",
                "cidade": cidade,
                "nome": nome,
                "ref": ref,
                "bairro": bairro,
                "latitude_inicio": str(parte[0][0]),
                "longitude_inicio": str(parte[0][1]),
                "latitude_fim": str(parte[-1][0]),
                "longitude_fim": str(parte[-1][1]),
                "coordenadas_json": json.dumps([seg], ensure_ascii=False),
                "altitude_min": seg["cota"],
                "altitude_max": seg["cota"],
                "cota_bloqueio": seg["cota"],
                "ativa": 1,
                "trecho": 1,
                "trechos_total": 1,
                "fonte_geometria": "OpenStreetMap (Overpass, rodovias e acessos)",
            })
    return registros, km_adicionados


def amostras_cabeceira(seg, vizinho, amostrador, limite_m=75.0):
    """Amostras ANADEM na geometria do vizinho a ate limite_m da ponte."""
    if not vizinho:
        return []
    extremidade = seg["coords"][0] if vizinho["coords"][-1] == seg["coords"][0] \
        else seg["coords"][-1]
    vals = []
    for ponto in densify(vizinho["coords"], 15):
        if distancia_m(ponto, extremidade) <= limite_m:
            v = amostrador.sample(ponto[0], ponto[1])
            if v is not None:
                vals.append(v)
    return vals


def estimar_tabuleiros(registros, amostrador):
    estimadas = []
    for rua in registros:
        segmentos = json.loads(rua["coordenadas_json"])
        mudou = False
        for i, seg in enumerate(segmentos):
            if not seg.get("ponte"):
                continue
            # Cabeceiras primeiro: as extremidades da ponte ja estao
            # sobre a agua/passagem inferior e o DEM le baixo ali.
            amostras = []
            for vizinho in (segmentos[i - 1] if i > 0 else None,
                            segmentos[i + 1] if i + 1 < len(segmentos) else None):
                if vizinho and not vizinho.get("ponte"):
                    amostras += amostras_cabeceira(seg, vizinho, amostrador)
                    if vizinho.get("cota") is not None:
                        amostras.append(vizinho["cota"])
            if not amostras:  # ponte isolada no registro: extremidades
                for ponto in (seg["coords"][0], seg["coords"][-1]):
                    v = amostrador.sample(ponto[0], ponto[1])
                    if v is not None:
                        amostras.append(v)
            if not amostras:
                continue
            estimativa = statistics.median(amostras)
            # O tabuleiro conecta as pistas de acesso: nao fica abaixo
            # da cota mediana dos segmentos vizinhos (o DEM ao lado da
            # pista le valeta/margem e puxa a mediana para baixo).
            cotas_vizinhas = [v["cota"] for v in
                              (segmentos[i - 1] if i > 0 else None,
                               segmentos[i + 1] if i + 1 < len(segmentos) else None)
                              if v and not v.get("ponte") and v.get("cota") is not None]
            if cotas_vizinhas:
                estimativa = max(estimativa, statistics.median(cotas_vizinhas) - 0.5)
            seg["cota"] = round(estimativa, 2)
            seg["cota_estimada_tabuleiro"] = True
            seg["incerteza_m"] = INCERTEZA_TABULEIRO_M
            seg["fonte_cota"] = FONTE_TABULEIRO
            seg.pop("fonte_dem", None)
            mudou = True
            estimadas.append((rua.get("cidade") or "lajeado", rua["nome"],
                              seg["cota"]))
        if mudou:
            rua["coordenadas_json"] = json.dumps(segmentos, ensure_ascii=False)
            cotas = [s["cota"] for s in segmentos if s.get("cota") is not None]
            rua["altitude_min"] = min(cotas) if cotas else None
            rua["altitude_max"] = max(cotas) if cotas else None
            rua["cota_bloqueio"] = min(cotas) if cotas else None
    return estimadas


def main():
    check = "--check" in sys.argv
    osm = buscar_rodovias()
    poligonos = poligonos_por_cidade(buscar_bairros())
    amostrador = AmostradorAnadem()

    with open(BASE, encoding="utf-8") as f:
        base = json.load(f)
    base = [r for r in base if not str(r["id"]).startswith("rodovia-")]
    rodovias, km = gerar_rodovias(osm, base, amostrador, poligonos)
    print(f"rodovias: {len(rodovias)} registros novos")
    for nome, total in km.most_common():
        print(f"  +{total:.1f} km {nome}")

    todos = base + rodovias
    estimadas = estimar_tabuleiros(todos, amostrador)
    print(f"tabuleiros estimados: {len(estimadas)}")
    for cidade, nome, cota in estimadas:
        print(f"  {cidade} {nome}: cota DEM estimada {cota} "
              f"(regua ~{cota + 0.541:.1f} m +-3)")

    if check:
        print("--check: nenhum arquivo alterado")
        return
    with open(BASE, "w", encoding="utf-8") as f:
        json.dump(todos, f, ensure_ascii=False)
    print(f"reescrito: {BASE} ({len(todos)} registros)")


if __name__ == "__main__":
    main()
