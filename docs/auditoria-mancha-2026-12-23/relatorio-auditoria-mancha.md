# Auditoria das cotas de rua de Lajeado contra a mancha oficial — 23/12/2026

Autorizada por Rodolfo em 23/12/2026 após a reunião com Prefeitura/Defesa
Civil. **Só análise: nada em produção foi alterado.** Script reprodutível:
`auditar.py` nesta pasta. Saídas: `auditoria_segmentos_lajeado.csv` (todos
os segmentos), `piores_100_falso_seguro.csv`, `piores_50_falso_bloqueio.csv`,
`resumo.json`.

## Método

- Segmentos atuais: `flood-map-frontend/public/ruas_calibradas.json`,
  5.091 segmentos de Lajeado (13 de ponte, excluídos das estatísticas).
  Cota atual na régua = elevação DEM gravada + 0,541 (conversão vigente).
- Mancha oficial: HEC-RAS IPH/UFRGS (Parma 2025), camadas
  COTA_1900cm–COTA_3600cm do MapServer do SGB
  (geoportal.sgb.gov.br/LAJEADO), baixadas em GeoJSON com
  `maxAllowableOffset=0.00005` (~5 m de simplificação). Áreas crescem
  monotonicamente de 4,2 km² (19 m) a 26,1 km² (36 m) — mapeamento de
  camadas conferido. O KML 29–36 m do My Maps tem as mesmas cotas,
  incluindo 33,67 m.
- Cada segmento densificado a ~10 m; para cada cota de mancha, fração do
  comprimento dentro dela. **Menor mancha que cobre** = primeira cota com
  ≥50% do segmento dentro. Também registrados ≥10% e ≥90%.
- **Erro = cota atual na régua − menor mancha que cobre.** Positivo =
  falso-seguro potencial (o app só marca bloqueio numa cota mais alta do
  que aquela em que a mancha oficial já molha o trecho). A mancha é em
  degraus de 1 m: o limiar real está entre a cota anterior e a que cobre,
  ou seja, ±0,5 m de resolução embutido em todos os números abaixo.

## Resultado principal: viés sistemático de falso-seguro

De 5.078 segmentos não-ponte, **1.291 (39,2 km) são cobertos pela mancha
até 36 m**. Nesses:

| Métrica | Valor |
|---|---|
| Erro mediano | **+3,02 m** |
| Erro médio | +2,96 m |
| p10 / p90 / p95 / p99 | −0,34 / +6,30 / +7,36 / +9,69 m |
| Mínimo / máximo | −13,46 / +20,46 m |
| \|erro\| ≤ 1 m | 214 segmentos (16,6%) |
| \|erro\| ≤ 2 m | 417 (32,3%) |
| **Falso-seguro erro > 1 m** | **991 (76,8%; 28,0 km)** |
| **Falso-seguro erro > 2 m** | **828 (64,1%; 22,8 km)** |
| **Falso-seguro erro > 3 m** | **648 (50,2%; 17,2 km)** |
| **Falso-seguro erro > 5 m** | **286 (22,2%; 8,0 km)** |
| Falso-bloqueio erro < −1 m | 86 (6,7%) |
| Falso-bloqueio erro < −2 m | 46 (3,6%) |

Ou seja: o ±1,0 m declarado hoje cobre só 1 em cada 6 segmentos dentro da
área inundável segundo a mancha oficial, e o erro dominante é para o lado
perigoso. Os "~7 m" da Defesa Civil são o p95 — não são exceção, são a
cauda normal desta distribuição.

**Causa provável dominante não é só o DEM:** é o plano horizontal. Lajeado
está a montante da régua de Porto de Estrela; a linha d'água tem
declividade, então um trecho com elevação equivalente a 30 m na régua
molha com a régua marcando ~27 m. A mancha HEC-RAS embute a declividade;
nosso modelo (elevação do segmento vs. leitura da régua) não. Evidência:
o erro mediano cresce com a cota da mancha (+1,0 m a 20–21 m; +4 a +5 m a
30–36 m) e o ponto de controle conhecido fecha: o segmento mais baixo da
Av. Décio Martins Costa tem cota atual 20,51 m, limiar conhecido 19,8 m e
é coberto pela mancha de 21 m (limiar real entre 20 e 21) — consistente.
Já trechos mais altos da mesma avenida têm erro de +5 a +11 m.

## Piores trechos (falso-seguro)

Lista completa em `piores_100_falso_seguro.csv`. Extremos acima de ~10 m
provavelmente misturam declividade com erro grosseiro de DEM/geometria
(segmento curto, cota de encosta/prédio) e devem ser inspecionados um a um
antes de qualquer correção automática:

- Av. Amazonas (Carneiros): erro +20,5 m (cota atual 49,46; mancha cobre a 29)
- Rua Alcides Pacheco dos Santos (Conservas): +18,8 m (47,84 vs. 29)
- Rua Mossoró (Universitário): +17,9 m (51,54 vs. 33,67)
- Rua dos Jasmins (Carneiros): +17,4 m (43,40 vs. 26)
- Rua Esperanto (Carneiros): +14,4 m
- Rua São João Bosco (Conservas): +11,9 m
- Rua José do Patrocínio (Hidráulica): +11,4 m
- Rua Alberto Torres (Hidráulica): máx. +11,1 m, 7 de 9 segmentos > 2 m
- Rua João Pessoa (Hidráulica): máx. +11,0 m, 6 de 8 > 2 m
- Av. Décio Martins Costa (Hidráulica): máx. +10,9 m, 29 de 48 > 2 m
- Rua Coronel João Batista de Mello (Centro): máx. +9,4 m, 38 de 42 > 2 m
- Rua Carlos von Koseritz (Centro): máx. +9,1 m, 20 de 21 > 2 m

Por bairro (segmentos cobertos, n≥10): mediana de erro Universitário
+5,56 (n=13), Campestre +5,45 (n=10), Americano +5,40 (n=17), Carneiros
+4,49 (n=79), Hidráulica +3,51 (n=225), Centro +3,19 (n=718), Moinhos
+2,15 (n=103), Conservas −0,49 (n=92), Jardim do Cedro −2,08 (n=21).
Conservas/Jardim do Cedro com viés oposto reforçam que não existe uma
correção única de viés: é geometria da linha d'água + contexto local.

## O outro lado: falso-bloqueio e segmentos sem mancha

- 86 segmentos têm erro < −1 m (app bloqueia antes da mancha molhar);
  extremos em `piores_50_falso_bloqueio.csv` (mínimo −13,46 m).
- 3.787 segmentos nunca são cobertos (≥50%) até 36 m. Desses, 3.497 têm
  cota atual > 37 m (consistente: alto e fora da mancha) e **265 têm cota
  atual ≤ 36 m sem serem cobertos** (143 com cota ≤ 28 m): ou a mancha não
  chega lá por conectividade/aterro, ou a cota do DEM está baixa demais —
  candidatos a falso-bloqueio que a auditoria por mancha não resolve
  sozinha.
- 7 segmentos já cobertos a 19 m (limiar censurado: pode ser abaixo de 19).

## Classes de confiança propostas (desenho, não implementado)

Substituir o ±1,0 m único por classe por segmento, medida nesta auditoria:

- **A — auditado consistente** (|erro| ≤ 1 m contra a mancha): 214
  segmentos. Incerteza declarada ±1 m, agora com prova.
- **B — divergente moderado ou fora da mancha e alto**: 203 + 3.497
  segmentos. Incerteza ±2 m onde auditado; fora da mancha, "sem bloqueio
  conhecido até 36 m".
- **C — divergente grave ou sem mancha com cota baixa**: 874 + 290
  segmentos. Não usar como rota segura sem penalidade forte; incerteza
  declarada ampla e texto honesto no app.
- **D — ponte/tabuleiro**: 13 segmentos, tratamento próprio (mancha molha
  o vão, não o tabuleiro).

Correção de fundo recomendada (próxima decisão, fora desta auditoria):
onde há mancha oficial, cota de bloqueio do segmento derivada da mancha
(primeira cota que cobre, ±0,5 m declarado), com DEM só como
preenchimento fora da cobertura e em Estrela — é a Opção 2 do relatório
de pesquisa de 23/12. Isso elimina o viés de declividade de uma vez, em
vez de corrigir bairro a bairro.

## Limitações honestas

- A mancha é estimativa preliminar do próprio autor/Prefeitura, degraus de
  1 m, com incerteza maior nos bairros do Forqueta (Planalto, Campestre,
  Igrejinha, Imigrante, Conventos). Auditar contra ela mede divergência
  entre dois modelos, não verdade de campo — mas é a referência que a
  Defesa Civil usa, e o viés sistemático é grande demais para ser ruído.
- GeoJSON baixado com simplificação de ~5 m; segmentos muito curtos
  (424 com comprimento ~0 m na base) têm fração dentro/fora instável.
- Critério ≥50% do comprimento: trecho em rampa pode fechar pelo ponto
  baixo antes (mancha de 10% registrada no CSV; erro mediano contra ela é
  +3,31 m, ainda pior).
- Estrela não auditada (mancha oficial é só de Lajeado); o mesmo viés de
  declividade pode existir lá em outra magnitude — não presumir.
- Licença de uso derivado da mancha no produto segue a confirmar com
  SGB/Prefeitura; esta auditoria é análise interna.
