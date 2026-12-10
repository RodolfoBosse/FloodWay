#!/usr/bin/env python3
"""Rotula a cidade de cada estabelecimento da base com fonte IBGE.

A base (estabelecimentos_lajeado.json) e um recorte de bbox rotulado como
Lajeado, mas contem pontos de Estrela, Arroio do Meio e Cruzeiro do Sul
(validacao de 2026-12-10 em nacota-validacao-enderecos.md). Rodolfo decidiu
manter os de fora na base (expansao futura p/ Arroio do Meio); aqui so o
rotulo fica honesto, sem expandir malha/cotas.

Classificacao, nesta ordem:
1. Malha de bairros IBGE 2022 (cache local, Lajeado/Estrela) — mais detalhada
   na divisa; um ponto no bairro Campestre (Lajeado) cai em Arroio do Meio na
   malha municipal simplificada, e o bairro manda.
2. Fora da malha de bairros: malha municipal IBGE (API de malhas, RS por
   municipio) + nomes da API de localidades. E assim que os 22 rurais ao
   sul/leste viram Estrela (municipio), os 59 ao norte Arroio do Meio e 1
   Cruzeiro do Sul. Nada de cidade inventada: ponto sem municipio na malha
   fica sem campo cidade e sem prefixo de cidade no detalhe.

Tambem: nome-codigo ES### puro nao e nome legivel -> oculto_busca=True
(mantido na base); "ES015 Igreja Catolica Linha Novo Paraiso" vira o nome
legivel que a propria base sustenta.

Idempotente: rodar de novo nao muda o arquivo.
"""
import json
import re
import urllib.request
from collections import Counter
from pathlib import Path

BASE = Path(__file__).resolve().parent
ESTABELECIMENTOS = BASE.parent / "flood-map-frontend" / "public" / "estabelecimentos_lajeado.json"
BAIRROS = BASE / "cache" / "ibge_bairros_2022_lajeado_estrela.geojson"
CACHE_MUNICIPIOS = BASE / "cache" / "ibge_municipios_rs.geojson"
CACHE_NOMES = BASE / "cache" / "ibge_municipios_rs_nomes.json"

URL_MALHA = (
    "https://servicodados.ibge.gov.br/api/v3/malhas/estados/43"
    "?formato=application/vnd.geo+json&intrarregiao=municipio&qualidade=intermediaria"
)
URL_NOMES = "https://servicodados.ibge.gov.br/api/v1/localidades/estados/43/municipios"


def baixar(url, destino):
    if destino.exists():
        return json.loads(destino.read_text(encoding="utf-8"))
    with urllib.request.urlopen(url, timeout=120) as resp:
        dados = json.loads(resp.read().decode("utf-8"))
    destino.write_text(json.dumps(dados, ensure_ascii=False), encoding="utf-8")
    return dados


def dentro_anel(pt, anel):
    x, y = pt
    dentro = False
    j = len(anel) - 1
    for i in range(len(anel)):
        xi, yi = anel[i]
        xj, yj = anel[j]
        if (yi > y) != (yj > y) and x < (xj - xi) * (y - yi) / (yj - yi) + xi:
            dentro = not dentro
        j = i
    return dentro


def dentro_geometria(pt, geom):
    poligonos = [geom["coordinates"]] if geom["type"] == "Polygon" else geom["coordinates"]
    return any(
        dentro_anel(pt, poly[0]) and not any(dentro_anel(pt, buraco) for buraco in poly[1:])
        for poly in poligonos
    )


def bbox(geom):
    xs, ys = [], []

    def andar(c):
        if isinstance(c[0], (int, float)):
            xs.append(c[0])
            ys.append(c[1])
        else:
            for parte in c:
                andar(parte)

    andar(geom["coordinates"])
    return min(xs), min(ys), max(xs), max(ys)


def main():
    bairros = json.loads(BAIRROS.read_text(encoding="utf-8"))["features"]
    malha = baixar(URL_MALHA, CACHE_MUNICIPIOS)["features"]
    nomes = {str(m["id"]): m["nome"] for m in baixar(URL_NOMES, CACHE_NOMES)}
    municipios = [(f, bbox(f["geometry"])) for f in malha]

    estabelecimentos = json.loads(ESTABELECIMENTOS.read_text(encoding="utf-8"))
    contagem = Counter()
    for est in estabelecimentos:
        lat, lon = est["coords"]
        pt = (lon, lat)
        cidade = None
        for f in bairros:
            if dentro_geometria(pt, f["geometry"]):
                cidade = f["properties"]["nm_mun"]
                break
        if cidade is None:
            for f, (x0, y0, x1, y1) in municipios:
                if x0 <= lon <= x1 and y0 <= lat <= y1 and dentro_geometria(pt, f["geometry"]):
                    cidade = nomes.get(str(f["properties"].get("codarea")))
                    break
        contagem[cidade] += 1

        if cidade:
            est["cidade"] = cidade
        else:
            est.pop("cidade", None)

        detalhe = est.get("detalhe") or ""
        # Prefixo generico "Cidade/RS (Categoria)": troca pela cidade real
        # (ou remove o prefixo se a malha nao sustentar cidade nenhuma).
        m = re.match(r"^[^/]+/RS\s*(\(.*\))$", detalhe)
        if m:
            detalhe = f"{cidade}/RS {m.group(1)}" if cidade else m.group(1).strip("()")
        elif cidade and f"{cidade}/RS" not in detalhe and cidade != "Lajeado":
            # Endereco de rua fora de Lajeado: cidade explicita p/ nao
            # parecer Lajeado por padrao. Lajeado fica como estava.
            detalhe = f"{detalhe} - {cidade}/RS"
        est["detalhe"] = detalhe

        nome = est.get("nome") or ""
        m_codigo = re.match(r"^ES\d+\s+(.+)$", nome)
        if m_codigo:
            est["nome"] = m_codigo.group(1)
            est.pop("oculto_busca", None)
        elif re.match(r"^ES\d+$", nome):
            est["oculto_busca"] = True

    ESTABELECIMENTOS.write_text(
        json.dumps(estabelecimentos, ensure_ascii=False, indent=2) + "\n", encoding="utf-8"
    )
    print("cidades:", dict(contagem))
    print("ocultos da busca:", sum(1 for e in estabelecimentos if e.get("oculto_busca")))


if __name__ == "__main__":
    main()
