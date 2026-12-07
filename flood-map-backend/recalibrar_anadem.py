#!/usr/bin/env python3
"""Recalibra as cotas de ruas_calibradas.json com o ANADEM v1 (30 m).

Fonte: ANADEM - Modelo Digital de Terreno para a America do Sul
(IPH/UFRGS + ANA), MDT derivado do Copernicus GLO-30 com remocao do vies
de vegetacao, resolucao 30 m, licenca CC BY 4.0.
Tile MGRS 22J: https://metadados.snirh.gov.br/files/anadem_v1_tiles/anadem_v1_22J.tif
Metodo: densifica cada segmento a cada ~15 m, amostra o ANADEM e usa a
MEDIANA das elevacoes como cota (elevacao absoluta) do segmento.
A conversao para a regua ANA 86879300 (+0,541 m, datum SGB) e feita no
frontend (src/services/cotas.js); aqui gravamos elevacao absoluta.
Sem correcao empirica adicional: o vies residual medido contra o ponto de
controle conhecido (Av. Decio Martins Costa, limiar 19,8 m) e documentado
em cotas.js e coberto pela faixa de incerteza exibida ao usuario.
Segmentos de ponte/viaduto (ponte=true, ver marcar_pontes.py) sao
pulados: sobre o tabuleiro o DEM le o terreno/agua debaixo, nao a pista.
A cota estimada do tabuleiro (gerar_rodovias_tabuleiros.py, +-3 m) e
preservada; ponte ainda sem estimativa fica sem cota.

Uso: python3 recalibrar_anadem.py [caminho_tile_ou_url]
Requer rasterio (pip install rasterio). Sem argumento, le o tile remoto
por janela (range request), sem baixar os ~1,6 GB inteiros.
"""
import json
import math
import os
import statistics
import sys

TILE_URL = "https://metadados.snirh.gov.br/files/anadem_v1_tiles/anadem_v1_22J.tif"
BASE = os.path.join(os.path.dirname(__file__), "..", "flood-map-frontend",
                    "public", "ruas_calibradas.json")
BBOX = (-52.05, -29.60, -51.80, -29.35)  # Lajeado/Estrela e entorno


def densify(coords, step_m=15):
    pts = []
    for (la1, lo1), (la2, lo2) in zip(coords, coords[1:]):
        d = math.hypot((la2 - la1) * 111320,
                       (lo2 - lo1) * 111320 * math.cos(math.radians(la1)))
        n = max(1, int(d // step_m))
        for i in range(n):
            pts.append((la1 + (la2 - la1) * i / n, lo1 + (lo2 - lo1) * i / n))
    pts.append(tuple(coords[-1]))
    return pts


def main():
    import rasterio
    from rasterio.windows import from_bounds

    fonte = sys.argv[1] if len(sys.argv) > 1 else TILE_URL
    os.environ.setdefault("GDAL_HTTP_UNSAFESSL", "YES")  # cert. do SNIRH
    with rasterio.open(fonte) as ds:
        win = from_bounds(*BBOX, ds.transform)
        arr = ds.read(1, window=win)
        transform = ds.window_transform(win)
    nodata = -9999.0

    def sample(lat, lon):
        col = int((lon - transform.c) / transform.a)
        row = int((lat - transform.f) / transform.e)
        if 0 <= row < arr.shape[0] and 0 <= col < arr.shape[1]:
            v = float(arr[row, col])
            return v if v > nodata + 1 else None
        return None

    ruas = json.load(open(BASE))
    alterados = sem_dado = pontes = 0
    for rua in ruas:
        segmentos = json.loads(rua["coordenadas_json"])
        cotas = []
        for seg in segmentos:
            if seg.get("ponte"):
                # tabuleiro: DEM nao mede a pista; preserva a estimativa
                if not seg.get("cota_estimada_tabuleiro"):
                    seg["cota"] = None
                if seg.get("cota") is not None:
                    cotas.append(seg["cota"])
                pontes += 1
                continue
            vals = [sample(la, lo) for la, lo in densify(seg["coords"])]
            vals = [v for v in vals if v is not None]
            if vals:
                seg["cota"] = round(statistics.median(vals), 2)
                seg["fonte_dem"] = "ANADEM v1 (30 m)"
                alterados += 1
            else:
                sem_dado += 1  # mantem valor anterior, sem fabricar
            if seg.get("cota") is not None:
                cotas.append(seg["cota"])
        rua["coordenadas_json"] = json.dumps(segmentos, ensure_ascii=False)
        rua["altitude_min"] = min(cotas) if cotas else None
        rua["altitude_max"] = max(cotas) if cotas else None
        rua["cota_bloqueio"] = min(cotas) if cotas else None
    json.dump(ruas, open(BASE, "w"), ensure_ascii=False)
    print(f"segmentos recalibrados: {alterados}; sem dado ANADEM: {sem_dado}; "
          f"pontes (cota estimada preservada): {pontes}")


if __name__ == "__main__":
    main()
