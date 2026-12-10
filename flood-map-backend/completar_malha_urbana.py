#!/usr/bin/env python3
"""Completa a malha calibrada com as vias dirigiveis urbanas do OSM.

Defeito: a importacao original de Lajeado so pegava vias nomeadas
primary/secondary/tertiary/residential dentro de um bbox central
(-29.490,-51.990,-29.430,-51.925), e a de Estrela so vias nomeadas de
uma lista de tipos. Resultado: bairros inteiros (Conventos, Sao Bento,
Montanha/Jardim Botanico...) e vias sem nome/unclassified/service
urbanas ficaram sem linha/cota na malha.

Escopo desta complementacao (cache Overpass por limite municipal,
relacoes OSM 242487 Lajeado e 242395 Estrela):
- tipos publicos dirigiveis: motorway..living_street e links, mais
  service generico/alley (rua de loteamento muitas vezes e service);
  fora: track, road, parking_aisle, driveway, drive-through,
  emergency_access e access/motor_vehicle private|no|customers;
- dentro da malha de bairros IBGE 2022 da cidade (area urbana), ou
  via nomeada fora dela (conector rural nomeado, como Estrela ja tinha);
- adiciona apenas subtrechos descobertos (ponto medio da aresta a
  >12 m de qualquer segmento existente), como gerar_rodovias_tabuleiros.

Cota: ANADEM v1 mediana densificada ~15 m, trechos de ate ~100 m;
elevacao absoluta gravada, conversao +0,541 m e incerteza +-1,0 m no
frontend. Sem amostra ANADEM = cota null ("sem dado"), sem fallback.
Ponte/viaduto: cota estimada do tabuleiro pelas cabeceiras (amostras
ANADEM na mesma via ate 75 m alem das extremidades do trecho),
incerteza +-3 m, marcada cota_estimada_tabuleiro.

Uso: python3 completar_malha_urbana.py [--check]
Requer rasterio. Idempotente: registros malha-* sao regenerados.
"""
import json
import os
import statistics
import sys
import time
import urllib.parse
import urllib.request
from collections import Counter

AQUI = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, AQUI)
import gerar_estrela_bairros as _geb  # noqa: E402
from gerar_estrela_bairros import (  # noqa: E402
    AmostradorAnadem, bairro_do_ponto, buscar_bairros, comprimento,
    densify, distancia_m, poligonos_por_cidade,
)
from gerar_rodovias_tabuleiros import grade_cobertura, coberto  # noqa: E402

BASE = os.path.join(AQUI, "..", "flood-map-frontend", "public",
                    "ruas_calibradas.json")
CACHE = os.path.join(AQUI, "cache")
TIPOS_PUBLICOS = {
    "motorway", "trunk", "primary", "secondary", "tertiary",
    "unclassified", "residential", "living_street", "motorway_link",
    "trunk_link", "primary_link", "secondary_link", "tertiary_link",
}
SERVICE_OK = {None, "", "alley"}
ACESSO_FORA = {"private", "no", "customers"}
MIN_TRECHO_M = 15.0
MAX_SEGMENTO_M = 100.0
SALTO_MAX_M = 150.0


def elegivel(tags):
    tipo = tags.get("highway")
    if tipo == "service":
        if tags.get("service") not in SERVICE_OK:
            return False
    elif tipo not in TIPOS_PUBLICOS:
        return False
    if (tags.get("access") or "") in ACESSO_FORA:
        return False
    if (tags.get("motor_vehicle") or "") in ACESSO_FORA:
        return False
    return True


def subtrechos_descobertos(grade, coords, cidade, poligonos, nomeada):
    """Partes descobertas e dentro do escopo urbano/nomeado."""
    partes, atual = [], None
    for a, b in zip(coords, coords[1:]):
        meio = ((a[0] + b[0]) / 2, (a[1] + b[1]) / 2)
        no_escopo = nomeada or bairro_do_ponto(
            meio[0], meio[1], poligonos.get(cidade, [])) is not None
        if distancia_m(a, b) > SALTO_MAX_M or coberto(grade, meio) \
                or not no_escopo:
            if atual and len(atual) >= 2:
                partes.append(atual)
            atual = None
            if distancia_m(a, b) > SALTO_MAX_M:
                continue
            if coberto(grade, meio) or not no_escopo:
                continue
        if atual is None:
            atual = [list(a)]
        atual.append(list(b))
    if atual and len(atual) >= 2:
        partes.append(atual)
    return [p for p in partes if comprimento(p) >= MIN_TRECHO_M]


def fatiar(coords, max_m=MAX_SEGMENTO_M):
    """Fatias de ate ~max_m respeitando vertices (cota por fatia)."""
    fatias, atual, acc = [], [coords[0]], 0.0
    for a, b in zip(coords, coords[1:]):
        atual.append(b)
        acc += distancia_m(a, b)
        if acc >= max_m:
            fatias.append(atual)
            atual, acc = [b], 0.0
    if len(atual) >= 2:
        fatias.append(atual)
    return fatias or [coords]


def cota_tabuleiro(coords_via, parte, amostrador, limite_m=75.0):
    """Mediana ANADEM nas cabeceiras: mesma via ate limite_m alem das
    extremidades do trecho de ponte (fora dele)."""
    ini, fim = parte[0], parte[-1]
    amostras = []
    for ponto in densify(coords_via, 15):
        d_ini = distancia_m(ponto, ini)
        d_fim = distancia_m(ponto, fim)
        dentro = comprimento([ini, ponto]) + comprimento([ponto, fim]) \
            <= comprimento(parte) + 30 and d_ini <= comprimento(parte) \
            and d_fim <= comprimento(parte)
        if dentro:
            continue
        if min(d_ini, d_fim) <= limite_m:
            v = amostrador.sample(ponto[0], ponto[1])
            if v is not None:
                amostras.append(v)
    if not amostras:
        for ponto in (ini, fim):
            v = amostrador.sample(ponto[0], ponto[1])
            if v is not None:
                amostras.append(v)
    return round(statistics.median(amostras), 2) if amostras else None


def gerar(cidade, osm, grade, amostrador, poligonos, inicio_id):
    registros = []
    km = Counter()
    sem_cota = pontes = 0
    for el in osm.get("elements", []):
        tags = el.get("tags") or {}
        if not elegivel(tags):
            continue
        geom = el.get("geometry") or []
        if len(geom) < 2:
            continue
        coords = [[round(p["lat"], 7), round(p["lon"], 7)] for p in geom]
        nome = (tags.get("name") or "").strip()
        ref = (tags.get("ref") or "").split(";")[0].strip() or None
        bridge = tags.get("bridge")
        bridge = bridge if bridge not in (None, "no") else None
        # vias rurais tem vertices esparsos (>150 m): densificar para
        # nao descartar arestas legitimas nem furar a deteccao
        coords_densos = [list(p) for p in densify(coords, 50)]
        for parte in subtrechos_descobertos(
                grade, coords_densos, cidade, poligonos,
                bool(nome or ref)):
            meio = parte[len(parte) // 2]
            bairro = bairro_do_ponto(meio[0], meio[1],
                                     poligonos.get(cidade, []))
            segmentos = []
            for fatia in fatiar(parte):
                if bridge:
                    cota = cota_tabuleiro(coords, fatia, amostrador)
                    pontes += 1
                    seg = {"cota": cota, "coords": fatia,
                           "calibrado_asfalto": False, "ponte": True,
                           "osm_bridge": bridge, "osm_way": el["id"],
                           "highway": tags.get("highway"),
                           "bairro": bairro}
                    if cota is not None:
                        seg["cota_estimada_tabuleiro"] = True
                        seg["incerteza_m"] = 3.0
                        seg["fonte_cota"] = (
                            "estimativa do tabuleiro pelas cabeceiras "
                            "(ANADEM na mesma via), incerteza +-3 m")
                    else:
                        sem_cota += 1
                else:
                    cota = amostrador.cota_mediana(fatia)
                    if cota is None:
                        sem_cota += 1
                    seg = {"cota": cota, "coords": fatia,
                           "calibrado_asfalto": True,
                           "fonte_dem": "ANADEM v1 (30 m)",
                           "osm_way": el["id"],
                           "highway": tags.get("highway"),
                           "bairro": bairro}
                segmentos.append(seg)
            cotas = [s["cota"] for s in segmentos if s["cota"] is not None]
            km[(cidade, tags.get("highway"))] += comprimento(parte) / 1000
            registros.append({
                "id": f"malha-{inicio_id + len(registros) + 1}",
                "cidade": cidade,
                "nome": nome or ref or "Via sem nome",
                "ref": ref,
                "bairro": bairro,
                "latitude_inicio": str(parte[0][0]),
                "longitude_inicio": str(parte[0][1]),
                "latitude_fim": str(parte[-1][0]),
                "longitude_fim": str(parte[-1][1]),
                "coordenadas_json": json.dumps(segmentos,
                                               ensure_ascii=False),
                "altitude_min": min(cotas) if cotas else None,
                "altitude_max": max(cotas) if cotas else None,
                "cota_bloqueio": min(cotas) if cotas else None,
                "ativa": 1,
                "trecho": 1,
                "trechos_total": 1,
                "fonte_geometria": ("OpenStreetMap (Overpass, limite "
                                    "municipal; complementacao da malha "
                                    "urbana)"),
            })
    return registros, km, sem_cota, pontes


RELACOES_OSM = {"lajeado": 242487, "estrela": 242395}
TIPOS_BUSCA = ("motorway|trunk|primary|secondary|tertiary|unclassified|"
               "residential|living_street|service|track|road|"
               "motorway_link|trunk_link|primary_link|secondary_link|"
               "tertiary_link")
OVERPASS_ENDPOINTS = [
    "https://overpass-api.de/api/interpreter",
    "https://z.overpass-api.de/api/interpreter",
    "https://overpass.kumi.systems/api/interpreter",
    "https://overpass.private.coffee/api/interpreter",
]
UA = {"User-Agent": "FloodWay/1.0 (github.com/RodolfoBosse/FloodWay)"}


def buscar_vias(cidade):
    caminho = os.path.join(CACHE, f"overpass_{cidade}_dirigiveis.json")
    if os.path.exists(caminho):
        with open(caminho, encoding="utf-8") as f:
            return json.load(f)
    query = (f"[out:json][timeout:180];"
             f"area({3600000000 + RELACOES_OSM[cidade]})->.a;"
             f'way(area.a)["highway"~"^({TIPOS_BUSCA})$"];out geom;')
    ultimo = None
    for i, endpoint in enumerate(OVERPASS_ENDPOINTS):
        if i:
            time.sleep(5)
        try:
            req = urllib.request.Request(
                endpoint,
                data=urllib.parse.urlencode({"data": query}).encode(),
                headers=UA)
            with urllib.request.urlopen(req, timeout=300) as resp:
                dados = json.loads(resp.read().decode("utf-8"))
            if dados.get("elements"):
                os.makedirs(CACHE, exist_ok=True)
                with open(caminho, "w", encoding="utf-8") as f:
                    json.dump(dados, f, ensure_ascii=False)
                return dados
        except Exception as e:  # mirror fora do ar: tenta o proximo
            ultimo = e
            print(f"Overpass falhou em {endpoint}: {e}", flush=True)
    raise ultimo


def main():
    check = "--check" in sys.argv
    poligonos = poligonos_por_cidade(buscar_bairros())
    # Conventos/oeste de Lajeado passa de -52.05: janela ANADEM maior
    _geb.BBOX = (-52.12, -29.62, -51.78, -29.33)
    amostrador = AmostradorAnadem()
    with open(BASE, encoding="utf-8") as f:
        base = json.load(f)
    base = [r for r in base if not str(r["id"]).startswith("malha-")]
    grade = grade_cobertura(base)
    novos, km_total = [], Counter()
    for cidade in ("lajeado", "estrela"):
        osm = buscar_vias(cidade)
        regs, km, sem_cota, pontes = gerar(
            cidade, osm, grade, amostrador, poligonos, len(novos))
        novos += regs
        km_total.update(km)
        print(f"{cidade}: {len(regs)} registros novos, "
              f"{sum(v for (c, _), v in km.items()):.1f} km, "
              f"segmentos sem cota {sem_cota}, pontes {pontes}")
        for (c, tipo), v in sorted(km.items(), key=lambda x: -x[1]):
            print(f"  {tipo}: +{v:.1f} km")
    print(f"total novos: {len(novos)} registros, "
          f"{sum(km_total.values()):.1f} km")
    if check:
        print("--check: nenhum arquivo alterado")
        return
    # Complementacao em partes <=700 KB (ruas_malha_N.json + indice):
    # o arquivo combinado passaria de 4,9 MB e o push via conector
    # GitHub rejeita corpo grande (413). A base nao e reescrita.
    publico = os.path.dirname(BASE)
    partes, atual, tam = [], [], 2
    for r in novos:
        t = len(json.dumps(r, ensure_ascii=False)) + 1
        if tam + t > 700_000 and atual:
            partes.append(atual)
            atual, tam = [], 2
        atual.append(r)
        tam += t
    if atual:
        partes.append(atual)
    nomes = []
    for i, parte in enumerate(partes, 1):
        nome = f"ruas_malha_{i}.json"
        nomes.append(nome)
        with open(os.path.join(publico, nome), "w", encoding="utf-8") as f:
            json.dump(parte, f, ensure_ascii=False)
    with open(os.path.join(publico, "ruas_malha_indice.json"), "w",
              encoding="utf-8") as f:
        json.dump(nomes, f)
    print(f"partes: {nomes} ({len(novos)} registros novos)")


if __name__ == "__main__":
    main()
