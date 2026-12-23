#!/usr/bin/env python3
"""Auditoria das cotas de rua de Lajeado contra a mancha oficial HEC-RAS
IPH/UFRGS (Parma 2025) publicada pelo SGB (19-36 m, degraus de 1 m).

Só análise: lê ruas_calibradas.json e os GeoJSON baixados do MapServer do
SGB (geoportal.sgb.gov.br LAJEADO, camadas COTA_1900cm..COTA_3600cm,
maxAllowableOffset=0.00005). Não altera produção.

Método: densifica cada segmento a ~10 m; para cada cota de mancha, fração
do comprimento dentro da mancha. "Menor mancha que cobre" = primeira cota
com >=50% do segmento dentro. Também registra primeira cota com >=10%
(ponto baixo molha) e >=90%.
Cota atual na régua = cota gravada (elevação DEM) + 0,541.
Erro = cota_atual_regua - mancha_50. Positivo = falso-seguro potencial
(app diz que bloqueia mais alto do que a mancha molha).
"""
import csv, json, math, os, statistics, sys
sys.path.insert(0, "/tmp/auditoria-mancha/pylibs")
from shapely.geometry import shape, Point
from shapely.strtree import STRtree
from shapely.ops import unary_union

BASE = os.path.expanduser("~/workspace/projects/FloodWay")
OUT = os.path.join(BASE, "docs/auditoria-mancha-2026-12-23")
LEVELS = [19,20,21,22,23,24,25,26,27,28,29,30,31,32,33,33.67,34,35,36]

def load_mancha(level):
    p = f"/tmp/auditoria-mancha/mancha_{level}.geojson"
    d = json.load(open(p))
    from shapely import make_valid
    polys = []
    for f in d["features"]:
        if not f.get("geometry"):
            continue
        g = make_valid(shape(f["geometry"]))
        stack = [g]
        while stack:
            x = stack.pop()
            if x.geom_type == "Polygon":
                polys.append(x)
            elif hasattr(x, "geoms"):
                stack += list(x.geoms)
    return polys

manchas = {}
for lv in LEVELS:
    polys = load_mancha(lv)
    manchas[lv] = (polys, STRtree(polys))
    print(lv, "poligonos", len(polys))

def frac_inside(points, lv):
    polys, tree = manchas[lv]
    inside = 0
    for pt in points:
        for idx in tree.query(pt):
            if polys[idx].covers(pt):
                inside += 1
                break
    return inside / len(points) if points else 0.0

def densify(coords, step_m=10.0):
    # coords: [[lat, lon], ...]
    pts = []
    for (la1, lo1), (la2, lo2) in zip(coords, coords[1:]):
        dlat = (la2 - la1) * 111320.0
        dlon = (lo2 - lo1) * 111320.0 * math.cos(math.radians((la1 + la2) / 2))
        dist = math.hypot(dlat, dlon)
        n = max(1, int(dist // step_m))
        for i in range(n):
            t = i / n
            pts.append(Point(lo1 + (lo2 - lo1) * t, la1 + (la2 - la1) * t))
    la, lo = coords[-1]
    pts.append(Point(lo, la))
    return pts

def seg_len_m(coords):
    tot = 0.0
    for (la1, lo1), (la2, lo2) in zip(coords, coords[1:]):
        tot += math.hypot((la2-la1)*111320.0,
                          (lo2-lo1)*111320.0*math.cos(math.radians((la1+la2)/2)))
    return tot

ruas = json.load(open(os.path.join(BASE, "flood-map-frontend/public/ruas_calibradas.json")))
rows = []
for r in ruas:
    if r["cidade"] != "lajeado":
        continue
    for i, s in enumerate(json.loads(r["coordenadas_json"])):
        coords = s["coords"]
        pts = densify(coords)
        fracs = {lv: frac_inside(pts, lv) for lv in LEVELS}
        def first(thr):
            for lv in LEVELS:
                if fracs[lv] >= thr:
                    return lv
            return None
        m10, m50, m90 = first(0.10), first(0.50), first(0.90)
        cota = s.get("cota")
        cota_regua = round(cota + 0.541, 2) if cota is not None else None
        erro = round(cota_regua - m50, 2) if (cota_regua is not None and m50) else None
        mid = coords[len(coords)//2]
        rows.append({
            "rua_id": r["id"], "segmento": i, "nome": r["nome"],
            "bairro": s.get("bairro") or r.get("bairro") or "",
            "ponte": bool(s.get("ponte")), "fonte": s.get("fonte_dem") or s.get("fonte_cota") or "",
            "comprimento_m": round(seg_len_m(coords)),
            "lat": mid[0], "lon": mid[1],
            "cota_dem": cota, "cota_atual_regua": cota_regua,
            "mancha_10pct": m10, "mancha_50pct": m50, "mancha_90pct": m90,
            "frac_36m": round(fracs[36], 3),
            "erro_m": erro,
        })

with open(os.path.join(OUT, "auditoria_segmentos_lajeado.csv"), "w", newline="") as f:
    w = csv.DictWriter(f, fieldnames=list(rows[0].keys())); w.writeheader(); w.writerows(rows)

def pct(vals, p):
    vals = sorted(vals); k = (len(vals)-1)*p/100; lo = int(k)
    return vals[lo] if lo+1 >= len(vals) else vals[lo] + (vals[lo+1]-vals[lo])*(k-lo)

com_mancha = [r for r in rows if r["mancha_50pct"] and not r["ponte"]]
sem_mancha = [r for r in rows if not r["mancha_50pct"] and not r["ponte"]]
erros = [r["erro_m"] for r in com_mancha]
resumo = {
    "segmentos_lajeado": len(rows),
    "pontes": sum(r["ponte"] for r in rows),
    "cobertos_50pct_ate_36m": len(com_mancha),
    "nunca_cobertos_50pct": len(sem_mancha),
    "cobertos_ja_a_19m_censurado": sum(1 for r in com_mancha if r["mancha_50pct"] == 19),
    "erro_mediana": round(statistics.median(erros), 2),
    "erro_media": round(statistics.mean(erros), 2),
    "erro_p10": round(pct(erros, 10), 2), "erro_p90": round(pct(erros, 90), 2),
    "erro_p95": round(pct(erros, 95), 2), "erro_p99": round(pct(erros, 99), 2),
    "erro_min": min(erros), "erro_max": max(erros),
    "abs_erro_le_1m": sum(1 for e in erros if abs(e) <= 1),
    "abs_erro_le_2m": sum(1 for e in erros if abs(e) <= 2),
    "falso_seguro_erro_gt_1m": sum(1 for e in erros if e > 1),
    "falso_seguro_erro_gt_2m": sum(1 for e in erros if e > 2),
    "falso_seguro_erro_gt_3m": sum(1 for e in erros if e > 3),
    "falso_seguro_erro_gt_5m": sum(1 for e in erros if e > 5),
    "falso_bloqueio_erro_lt_menos1m": sum(1 for e in erros if e < -1),
    "falso_bloqueio_erro_lt_menos2m": sum(1 for e in erros if e < -2),
    "sem_mancha_mas_cota_le_36": sum(1 for r in sem_mancha if r["cota_atual_regua"] and r["cota_atual_regua"] <= 36),
    "sem_mancha_cota_le_33": sum(1 for r in sem_mancha if r["cota_atual_regua"] and r["cota_atual_regua"] <= 33),
    "sem_mancha_cota_le_28": sum(1 for r in sem_mancha if r["cota_atual_regua"] and r["cota_atual_regua"] <= 28),
    "sem_mancha_cota_gt_37": sum(1 for r in sem_mancha if r["cota_atual_regua"] and r["cota_atual_regua"] > 37),
}
# por bairro (só cobertos, n>=10)
from collections import defaultdict
por_bairro = defaultdict(list)
for r in com_mancha: por_bairro[r["bairro"] or "(sem bairro)"].append(r["erro_m"])
resumo["por_bairro"] = {b: {"n": len(v), "mediana": round(statistics.median(v),2),
                            "p90": round(pct(v,90),2), "max": max(v)}
                        for b, v in sorted(por_bairro.items()) if len(v) >= 10}
json.dump(resumo, open(os.path.join(OUT, "resumo.json"), "w"), indent=2, ensure_ascii=False)
print(json.dumps(resumo, indent=2, ensure_ascii=False))

piores = sorted(com_mancha, key=lambda r: -r["erro_m"])[:100]
with open(os.path.join(OUT, "piores_100_falso_seguro.csv"), "w", newline="") as f:
    w = csv.DictWriter(f, fieldnames=list(rows[0].keys())); w.writeheader(); w.writerows(piores)
piores_fb = sorted(com_mancha, key=lambda r: r["erro_m"])[:50]
with open(os.path.join(OUT, "piores_50_falso_bloqueio.csv"), "w", newline="") as f:
    w = csv.DictWriter(f, fieldnames=list(rows[0].keys())); w.writeheader(); w.writerows(piores_fb)
print("OK", len(rows))
