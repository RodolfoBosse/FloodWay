#!/usr/bin/env python3
"""Gera os polígonos simplificados da mancha oficial para o mapa.

Fonte: serviço do SGB (geoportal.sgb.gov.br, LAJEADO/MapServer), camadas
COTA_1900cm..COTA_3600cm — manchas HEC-RAS 2D do IPH/UFRGS (Parma, 2025),
degraus de 1 m na régua de Porto de Estrela (ANA 86879300). A camada de
33,67 m (pico de maio/2024) não entra: o desenho aprovado usa degraus
inteiros, com interpolação visual entre eles.

Saída: public/mancha/mancha-<degrau>.json, um arquivo por degrau (19..36),
para o app carregar só o degrau atual + o próximo. Simplificação
Douglas-Peucker (~6 m) e coordenadas com 5 casas: a borda continua sendo a
do degrau oficial dentro da tolerância declarada, sem peso de MB por camada.

Uso: python3 scripts/gerar_mancha_mapa.py [--cache /tmp/manchas]
Sem --cache, baixa do SGB. Com --cache, usa camada-<id>.geojson já baixados.
"""
import json
import math
import os
import sys
import urllib.request

BASE = "https://geoportal.sgb.gov.br/server/rest/services/LAJEADO/MapServer"
ID2COTA = {3: 19, 4: 20, 5: 21, 6: 22, 7: 23, 8: 24, 9: 25, 10: 26,
           11: 27, 12: 28, 13: 29, 14: 30, 15: 31, 16: 32, 17: 33,
           19: 34, 20: 35, 21: 36}  # 18 = 33,67 m, fora dos degraus
TOL = 0.00006  # graus, ~6 m
OUT = os.path.join(os.path.dirname(__file__), "..", "public", "mancha")


def baixar(lid):
    url = (f"{BASE}/{lid}/query?where=1%3D1&outFields=*&f=geojson"
           "&resultRecordCount=2000")
    req = urllib.request.Request(url, headers={"User-Agent": "NaCota/1.0"})
    with urllib.request.urlopen(req, timeout=120) as r:
        return json.load(r)


def dist_seg(p, a, b):
    if a == b:
        return math.hypot(p[0] - a[0], p[1] - a[1])
    t = max(0.0, min(1.0, ((p[0] - a[0]) * (b[0] - a[0]) +
                            (p[1] - a[1]) * (b[1] - a[1])) /
                     ((b[0] - a[0]) ** 2 + (b[1] - a[1]) ** 2)))
    return math.hypot(p[0] - (a[0] + t * (b[0] - a[0])),
                      p[1] - (a[1] + t * (b[1] - a[1])))


def simplificar(pts, tol=TOL):
    if len(pts) <= 2:
        return pts
    # Douglas-Peucker iterativo (anéis grandes estouram recursão)
    manter = [False] * len(pts)
    manter[0] = manter[-1] = True
    pilha = [(0, len(pts) - 1)]
    while pilha:
        i, j = pilha.pop()
        if j <= i + 1:
            continue
        dmax, kmax = 0.0, -1
        for k in range(i + 1, j):
            d = dist_seg(pts[k], pts[i], pts[j])
            if d > dmax:
                dmax, kmax = d, k
        if dmax > tol and kmax > 0:
            manter[kmax] = True
            pilha.append((i, kmax))
            pilha.append((kmax, j))
    return [p for p, m in zip(pts, manter) if m]


def area_aprox(ring):
    s = 0.0
    for (x1, y1), (x2, y2) in zip(ring, ring[1:] + ring[:1]):
        s += x1 * y2 - x2 * y1
    return abs(s) / 2


def main():
    cache = None
    if "--cache" in sys.argv:
        cache = sys.argv[sys.argv.index("--cache") + 1]
    os.makedirs(OUT, exist_ok=True)
    for lid, cota in sorted(ID2COTA.items(), key=lambda kv: kv[1]):
        if cache:
            with open(os.path.join(cache, f"camada-{lid}.geojson")) as f:
                d = json.load(f)
        else:
            d = baixar(lid)
        polys = []
        for ft in d.get("features", []):
            g = ft.get("geometry") or {}
            mp = g["coordinates"] if g.get("type") == "MultiPolygon" else \
                [g["coordinates"]] if g.get("type") == "Polygon" else []
            for poly in mp:
                rings = []
                for ring in poly:
                    pts = [(round(c[0], 5), round(c[1], 5)) for c in ring]
                    # remove duplicados consecutivos do arredondamento
                    pts = [p for i, p in enumerate(pts)
                           if i == 0 or p != pts[i - 1]]
                    pts = simplificar(pts)
                    if len(pts) >= 4:
                        rings.append([[x, y] for x, y in pts])
                # descarta ilhota menor que ~50 m² (ruído na simplificação)
                if rings and area_aprox(rings[0]) > 5e-9:
                    polys.append(rings)
        saida = {"type": "Feature", "properties": {"cota_m": cota},
                 "geometry": {"type": "MultiPolygon", "coordinates": polys}}
        caminho = os.path.join(OUT, f"mancha-{cota}.json")
        with open(caminho, "w") as f:
            json.dump(saida, f, separators=(",", ":"))
        print(cota, "poligonos", len(polys),
              "KB", round(os.path.getsize(caminho) / 1024))


if __name__ == "__main__":
    main()
