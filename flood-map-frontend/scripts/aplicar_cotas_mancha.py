#!/usr/bin/env python3
"""Aplica a auditoria da mancha oficial às cotas dos segmentos de Lajeado.

Entrada: public/ruas_calibradas.json + CSV da auditoria de 23/12/2026
(docs/auditoria-mancha-2026-12-23/auditoria_segmentos_lajeado.csv).
Saída: o mesmo JSON, com campos por segmento:
  cota_bloqueio_regua, fonte_cota, incerteza_cota_m, classe_confianca
  (+ mancha_cota/erro_auditoria_m/revisao_manual quando auditado).

Regras (desenho aprovado por Rodolfo em 23/12/2026):
- Mancha HEC-RAS 19–36 m cobre o trecho: cota derivada da mancha
  (degraus de 1 m, incerteza declarada ±0,5 m, sem décimo inventado).
- Extremo (|erro| > 10 m ou segmento de comprimento ~0): inspecionado,
  classe C, revisão manual, incerteza ±2 m e cota pelo lado seguro
  (min(mancha, DEM na régua)) — nunca correção cega para o lado perigoso.
- Sem mancha: DEM como preenchimento; alto e fora da mancha = B (±1 m),
  cota baixa sem mancha = C (±2 m, penalidade no roteador).
- Ponte: classe D, ±3 m (tabuleiro).
- Estrela e malha complementar não auditada: DEM rotulado, classe C, ±1 m
  (modelo atual, sem mancha oficial).
Classes: A auditado consistente (|erro|<=1), B divergente moderado ou
fora da mancha e alto, C divergente grave/sem mancha baixa/sem auditoria,
D ponte.
"""
import csv
import json
import sys
from collections import Counter
from pathlib import Path

ZERO_REGUA = -0.541


def num(v):
    try:
        return float(v)
    except (TypeError, ValueError):
        return None


def classificar(row, cota_dem):
    """Retorna dict de campos novos para um segmento auditado."""
    dem_regua = None if cota_dem is None else round(cota_dem - ZERO_REGUA, 2)
    if row["ponte"] == "True":
        return dict(cota_bloqueio_regua=dem_regua, fonte_cota="ponte-tabuleiro",
                    incerteza_cota_m=3.0, classe_confianca="D")
    mancha = num(row["mancha_50pct"])
    erro = num(row["erro_m"])
    comprimento = num(row["comprimento_m"]) or 0
    if mancha is not None:
        extremo = (erro is not None and abs(erro) > 10) or comprimento < 1
        censurado = mancha <= 19
        if extremo:
            cota = min(x for x in [mancha, dem_regua] if x is not None)
            return dict(cota_bloqueio_regua=cota, fonte_cota="mancha-oficial-revisao",
                        incerteza_cota_m=2.0, classe_confianca="C",
                        mancha_cota=mancha, erro_auditoria_m=erro,
                        revisao_manual=True)
        classe = "A" if erro is not None and abs(erro) <= 1 else \
            "B" if erro is not None and abs(erro) <= 5 else "C"
        # Coberto já a 19 m: limiar censurado (pode ser abaixo de 19);
        # classe C e incerteza maior, sem inventar limiar abaixo da mancha.
        if censurado:
            classe = "C"
        return dict(cota_bloqueio_regua=mancha, fonte_cota="mancha-oficial",
                    incerteza_cota_m=2.0 if censurado else 0.5,
                    classe_confianca=classe,
                    mancha_cota=mancha, erro_auditoria_m=erro)
    # Sem mancha até 36 m: DEM preenche.
    if dem_regua is not None and dem_regua > 36:
        return dict(cota_bloqueio_regua=dem_regua, fonte_cota="dem-fora-da-mancha",
                    incerteza_cota_m=1.0, classe_confianca="B")
    return dict(cota_bloqueio_regua=dem_regua, fonte_cota="dem-sem-mancha",
                incerteza_cota_m=2.0, classe_confianca="C")


def main():
    base = Path(__file__).resolve().parent.parent
    ruas_path = base / "public" / "ruas_calibradas.json"
    csv_path = Path(sys.argv[1]) if len(sys.argv) > 1 else \
        base.parent / "docs" / "auditoria-mancha-2026-12-23" / "auditoria_segmentos_lajeado.csv"
    auditoria = {}
    with open(csv_path, newline="", encoding="utf-8") as f:
        for row in csv.DictReader(f):
            auditoria[(row["rua_id"], int(row["segmento"]))] = row

    ruas = json.loads(ruas_path.read_text(encoding="utf-8"))
    contagem = Counter()
    sem_match = 0
    for rua in ruas:
        try:
            segs = json.loads(rua["coordenadas_json"])
        except (TypeError, ValueError):
            continue
        if not isinstance(segs, list):
            continue
        for i, seg in enumerate(segs):
            if not isinstance(seg, dict) or "coords" not in seg:
                continue
            cota_dem = num(seg.get("cota"))
            row = auditoria.get((str(rua.get("id")), i)) if rua.get("cidade") == "lajeado" else None
            if row is not None:
                novos = classificar(row, cota_dem)
            elif seg.get("ponte"):
                novos = dict(
                    cota_bloqueio_regua=None if cota_dem is None else round(cota_dem - ZERO_REGUA, 2),
                    fonte_cota="ponte-tabuleiro", incerteza_cota_m=3.0, classe_confianca="D")
            else:
                # Estrela / não auditado: modelo DEM atual, rotulado.
                sem_match += 1
                novos = dict(
                    cota_bloqueio_regua=None if cota_dem is None else round(cota_dem - ZERO_REGUA, 2),
                    fonte_cota="dem-estrela" if rua.get("cidade") == "estrela" else "dem-sem-auditoria",
                    incerteza_cota_m=1.0, classe_confianca="C")
            seg.update(novos)
            contagem[(novos["fonte_cota"], novos["classe_confianca"])] += 1
        rua["coordenadas_json"] = json.dumps(segs, ensure_ascii=False)
    ruas_path.write_text(json.dumps(ruas, ensure_ascii=False), encoding="utf-8")
    for k in sorted(contagem):
        print(k, contagem[k])
    print("sem auditoria (DEM rotulado):", sem_match)


if __name__ == "__main__":
    main()
