#!/usr/bin/env python3
"""Marca segmentos de ponte/viaduto em ruas_calibradas.json (sem cota DEM).

Problema: sobre uma ponte, o ANADEM (MDT 30 m) le o terreno/agua SOB o
tabuleiro — ex.: ponte da BR-386 sobre o Taquari com cota de ~14-15 m,
bloqueando na simulacao a 15 m, embora o tabuleiro esteja muito acima.
Segmento de ponte nao tem cota de DEM defensavel: nasce com cota null e
ponte=true; a cota estimada do tabuleiro (+-3 m, pelas cabeceiras) e
aplicada depois por gerar_rodovias_tabuleiros.py — sem ela a ponte nunca
bloquearia, nem submersa como a BR-386 em maio/2024.

Fonte: OpenStreetMap via Overpass, vias com tag bridge != "no" nos tipos
de via da base, na bbox Lajeado/Estrela e entorno. Cache bruto em
flood-map-backend/cache/overpass_pontes.json (uso justo: 1 consulta).

Casamento com a base: os registros de Estrela ja nascem marcados pelo
gerar_estrela_bairros.py (tag bridge da propria via); os de Lajeado nao
tem osm_way, entao casamos geometricamente — uma aresta do segmento e
ponte se os pontos densificados dela estao a <=8 m da polilinha de uma
via bridge, com direcao paralela (|cos| >= 0,7, para nao marcar a rua
que passa POR BAIXO do viaduto) e projecao dentro da via (para nao
marcar a continuacao colinear alem da cabeceira). Segmento parcialmente
ponte e dividido nas arestas: parte ponte sem cota, resto com a cota
original. Idempotente: rodar de novo nao muda o resultado.

Uso: python3 marcar_pontes.py [--check] [--fetch]
"""
import json
import math
import os
import sys
import urllib.parse
import urllib.request
from collections import defaultdict

AQUI = os.path.dirname(os.path.abspath(__file__))
BASE = os.path.join(AQUI, "..", "flood-map-frontend", "public", "ruas_calibradas.json")
CACHE = os.path.join(AQUI, "cache", "overpass_pontes.json")
BBOX = "-29.60,-52.05,-29.35,-51.80"  # Lajeado/Estrela e entorno
TIPOS_VIA = {
    "motorway", "trunk", "primary", "secondary", "tertiary", "unclassified",
    "residential", "living_street", "motorway_link", "trunk_link",
    "primary_link", "secondary_link", "tertiary_link",
}
UA = {"User-Agent": "FloodWay/1.0 (github.com/RodolfoBosse/FloodWay)"}
TOLERANCIA_M = 8.0
COS_MIN = 0.7


def distancia_m(a, b):
    return math.hypot((b[0] - a[0]) * 110540,
                      (b[1] - a[1]) * 111320 * math.cos(math.radians(a[0])))


def densify(coords, step_m=10):
    pts = []
    for a, b in zip(coords, coords[1:]):
        n = max(1, int(distancia_m(a, b) // step_m))
        for i in range(n):
            pts.append([a[0] + (b[0] - a[0]) * i / n,
                        a[1] + (b[1] - a[1]) * i / n])
    pts.append(list(coords[-1]))
    return pts


def buscar_pontes():
    if os.path.exists(CACHE):
        with open(CACHE, encoding="utf-8") as f:
            return json.load(f)
    query = (f'[out:json][timeout:120];'
             f'way["highway"]["bridge"]["bridge"!="no"]({BBOX});out geom;')
    req = urllib.request.Request(
        "https://overpass-api.de/api/interpreter",
        data=urllib.parse.urlencode({"data": query}).encode(), headers=UA)
    with urllib.request.urlopen(req, timeout=180) as resp:
        dados = json.loads(resp.read().decode("utf-8"))
    os.makedirs(os.path.dirname(CACHE), exist_ok=True)
    with open(CACHE, "w", encoding="utf-8") as f:
        json.dump(dados, f, ensure_ascii=False)
    return dados


def pontes_do_osm(osm):
    pontes = []
    for el in osm.get("elements", []):
        tags = el.get("tags") or {}
        if tags.get("highway") not in TIPOS_VIA:
            continue
        if tags.get("bridge") in (None, "no"):
            continue
        geom = el.get("geometry") or []
        if len(geom) < 2:
            continue
        pontes.append({
            "osm_id": el["id"],
            "nome": tags.get("name"),
            "bridge": tags["bridge"],
            "coords": [[p["lat"], p["lon"]] for p in geom],
        })
    return pontes


def indice_grade(pontes):
    grade = defaultdict(set)
    for i, ponte in enumerate(pontes):
        for p in densify(ponte["coords"], 20):
            grade[(round(p[0], 2), round(p[1], 2))].add(i)
    return grade


def candidatos(grade, coords):
    achados = set()
    for p in densify(coords):
        for dla in (-0.01, 0, 0.01):
            for dlo in (-0.01, 0, 0.01):
                achados.update(grade.get((round(p[0] + dla, 2),
                                          round(p[1] + dlo, 2)), ()))
    return achados


def ponto_sobre_ponte(p, direcao, ponte):
    """p esta sobre a polilinha da ponte, andando na mesma direcao dela?"""
    kx = 111320 * math.cos(math.radians(p[0]))
    sx, sy = direcao
    sn = math.hypot(sx, sy) or 1.0
    for a, b in zip(ponte["coords"], ponte["coords"][1:]):
        ax, ay = (a[1] - p[1]) * kx, (a[0] - p[0]) * 110540
        bx, by = (b[1] - p[1]) * kx, (b[0] - p[0]) * 110540
        dx, dy = bx - ax, by - ay
        den = dx * dx + dy * dy
        if den == 0:
            continue
        t = -(ax * dx + ay * dy) / den
        if t < -0.02 or t > 1.02:  # projecao fora da via: alem da cabeceira
            continue
        tc = max(0.0, min(1.0, t))
        if math.hypot(ax + tc * dx, ay + tc * dy) > TOLERANCIA_M:
            continue
        if abs((sx * dx + sy * dy) / (sn * math.hypot(dx, dy))) >= COS_MIN:
            return True
    return False


def aresta_e_ponte(a, b, pontes_candidatas):
    """Maioria dos pontos densificados da aresta sobre alguma via bridge."""
    kx = 111320 * math.cos(math.radians(a[0]))
    direcao = ((b[1] - a[1]) * kx, (b[0] - a[0]) * 110540)
    pts = densify([a, b])
    for ponte in pontes_candidatas:
        acertos = sum(1 for p in pts if ponto_sobre_ponte(p, direcao, ponte))
        if acertos > len(pts) / 2:
            return ponte
    return None


def dividir_segmento(seg, pontes_candidatas):
    """Divide o segmento em partes ponte / nao-ponte pelas suas arestas.

    Retorna (segmentos, n_partes_ponte). Parte ponte: cota null,
    ponte=true, osm_bridge com o valor da tag; resto inalterado.
    """
    coords = seg["coords"]
    if len(coords) < 2 or seg.get("ponte"):
        return [seg], 1 if seg.get("ponte") else 0
    classificacao = [aresta_e_ponte(a, b, pontes_candidatas)
                     for a, b in zip(coords, coords[1:])]
    if not any(classificacao):
        return [seg], 0
    partes = []
    inicio = 0
    for i in range(1, len(classificacao) + 1):
        if i == len(classificacao) or \
                (classificacao[i] is None) != (classificacao[inicio] is None):
            novo = dict(seg)
            novo["coords"] = coords[inicio:i + 1]
            ponte = classificacao[inicio]
            if ponte is not None:
                novo["cota"] = None
                novo["ponte"] = True
                novo["osm_bridge"] = ponte["bridge"]
                novo["osm_way_ponte"] = ponte["osm_id"]
                novo["calibrado_asfalto"] = False
                novo.pop("fonte_dem", None)
            partes.append(novo)
            inicio = i
    return partes, sum(1 for p in partes if p.get("ponte"))


def main():
    check = "--check" in sys.argv
    osm = buscar_pontes()
    pontes = pontes_do_osm(osm)
    grade = indice_grade(pontes)
    print(f"vias bridge no OSM (tipos da base): {len(pontes)}")

    with open(BASE, encoding="utf-8") as f:
        ruas = json.load(f)
    total_ponte = total_novas = 0
    detalhes = []
    for rua in ruas:
        segmentos = json.loads(rua["coordenadas_json"])
        novos = []
        for seg in segmentos:
            cand = [pontes[i] for i in candidatos(grade, seg["coords"])]
            partes, n_ponte = dividir_segmento(seg, cand)
            if n_ponte and not seg.get("ponte"):
                total_novas += n_ponte
                detalhes.append((rua.get("cidade") or "lajeado", rua["id"],
                                 rua["nome"], seg.get("cota")))
            total_ponte += n_ponte
            novos.extend(partes)
        rua["coordenadas_json"] = json.dumps(novos, ensure_ascii=False)
        cotas = [s["cota"] for s in novos if s.get("cota") is not None]
        rua["altitude_min"] = min(cotas) if cotas else None
        rua["altitude_max"] = max(cotas) if cotas else None
        rua["cota_bloqueio"] = min(cotas) if cotas else None
    for cidade, rid, nome, cota_antiga in detalhes:
        print(f"  ponte marcada: {cidade} {rid} {nome} (cota DEM antiga: {cota_antiga})")
    print(f"segmentos de ponte na base: {total_ponte} "
          f"({total_novas} marcados nesta rodada)")
    if check:
        print("--check: nenhum arquivo alterado")
        return
    with open(BASE, "w", encoding="utf-8") as f:
        json.dump(ruas, f, ensure_ascii=False)
    print(f"reescrito: {BASE} ({len(ruas)} registros)")


if __name__ == "__main__":
    main()
