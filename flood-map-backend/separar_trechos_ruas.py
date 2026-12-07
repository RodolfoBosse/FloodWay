#!/usr/bin/env python3
"""Separa trechos desconectados das ruas em ruas_calibradas.json.

A base original funde pelo nome todos os trechos de uma rua, mesmo os
desconectados (saltos de centenas de metros/km entre pontos consecutivos).
Isso torna busca/interpolacao ambiguas. Este script gera um registro por
trecho continuo (salto maximo de 150 m entre pontos consecutivos),
preservando os segmentos e cotas ANADEM originais de cada trecho e
recalculando latitude/longitude de inicio/fim e altitude_min/max/
cota_bloqueio a partir dos segmentos do trecho.

Uso: python3 separar_trechos_ruas.py [--check]
Sem --check, reescreve flood-map-frontend/public/ruas_calibradas.json.
Idempotente: registros ja separados (campo trechos_total) sao mantidos.
"""
import json
import math
import os
import sys

BASE = os.path.join(os.path.dirname(__file__), "..", "flood-map-frontend",
                    "public", "ruas_calibradas.json")
SALTO_MAX_M = 150.0


def distancia_m(a, b):
    return math.hypot((b[0] - a[0]) * 110540,
                      (b[1] - a[1]) * 111320 * math.cos(math.radians(a[0])))


def separar_rua(rua):
    """Retorna lista de trechos; cada trecho e lista de segmentos (dicts)."""
    segmentos = json.loads(rua["coordenadas_json"])
    trechos = []
    atual = []
    ultimo_ponto = None
    for seg in segmentos:
        coords = seg["coords"]
        # Quebra o proprio segmento em saltos internos > SALTO_MAX_M.
        pedacos = [[coords[0]]]
        for anterior, ponto in zip(coords, coords[1:]):
            if distancia_m(anterior, ponto) > SALTO_MAX_M:
                pedacos.append([])
            pedacos[-1].append(ponto)
        for pedaco in pedacos:
            if ultimo_ponto is not None and distancia_m(ultimo_ponto, pedaco[0]) > SALTO_MAX_M:
                if atual:
                    trechos.append(atual)
                atual = []
            novo = dict(seg)
            novo["coords"] = pedaco
            atual.append(novo)
            ultimo_ponto = pedaco[-1]
    if atual:
        trechos.append(atual)
    return trechos


def main():
    check = "--check" in sys.argv
    ruas = json.load(open(BASE))
    saida = []
    separadas = 0
    for rua in ruas:
        if rua.get("trechos_total"):
            saida.append(rua)
            continue
        trechos = separar_rua(rua)
        if len(trechos) > 1:
            separadas += 1
        for i, trecho in enumerate(trechos, 1):
            registro = dict(rua)
            cotas = [seg["cota"] for seg in trecho if seg.get("cota") is not None]
            primeiro = trecho[0]["coords"][0]
            ultimo = trecho[-1]["coords"][-1]
            registro["id"] = f"{rua['id']}-t{i}" if len(trechos) > 1 else rua["id"]
            registro["trecho"] = i
            registro["trechos_total"] = len(trechos)
            registro["latitude_inicio"] = str(primeiro[0])
            registro["longitude_inicio"] = str(primeiro[1])
            registro["latitude_fim"] = str(ultimo[0])
            registro["longitude_fim"] = str(ultimo[1])
            registro["coordenadas_json"] = json.dumps(trecho, ensure_ascii=False)
            # Trecho so de ponte/sem dado: sem cota, sem herdar a da rua.
            registro["altitude_min"] = min(cotas) if cotas else None
            registro["altitude_max"] = max(cotas) if cotas else None
            registro["cota_bloqueio"] = min(cotas) if cotas else None
            saida.append(registro)
    print(f"ruas originais: {len(ruas)} | com trechos desconectados: {separadas} "
          f"| registros apos separacao: {len(saida)}")
    if check:
        print("--check: nenhum arquivo alterado")
        return
    with open(BASE, "w", encoding="utf-8") as f:
        json.dump(saida, f, ensure_ascii=False)
    print(f"reescrito: {BASE}")


if __name__ == "__main__":
    main()
