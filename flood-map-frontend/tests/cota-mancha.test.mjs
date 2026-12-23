// Cota derivada da mancha oficial (23/12/2026): auditoria mostrou viés
// mediano de +3,02 m do modelo DEM/plano horizontal contra a mancha
// HEC-RAS 19–36 m. Onde a mancha cobre, ela manda (±0,5 m); DEM só
// preenche fora dela e em Estrela, rotulado e com classe de confiança.
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { resolverCotaSegmento, formatarMargemFaixa } from "../src/services/cotas.js";
import { estimarCotaTerreno } from "../src/services/locaisLajeado.js";
import { estadoAresta, incertezaDe } from "../src/services/roteador.js";

let passaram = 0;
const teste = (nome, fn) => { fn(); passaram++; console.log(`ok - ${nome}`); };

teste("segmento com mancha resolve pela mancha, ±0,5 m", () => {
  const r = resolverCotaSegmento({
    cota: 34.31, cota_bloqueio_regua: 31, fonte_cota: "mancha-oficial",
    incerteza_cota_m: 0.5, classe_confianca: "B",
  }, "lajeado");
  assert.equal(r.cota, 31);
  assert.equal(r.incerteza, 0.5);
  assert.equal(r.classe, "B");
});

teste("segmento antigo sem auditoria cai no DEM rotulado classe C", () => {
  const r = resolverCotaSegmento({ cota: 30 }, "estrela");
  assert.ok(Math.abs(r.cota - 30.541) < 1e-9);
  assert.equal(r.fonte, "dem-estrela");
  assert.equal(r.classe, "C");
  assert.equal(resolverCotaSegmento({ cota: null }).cota, null);
});

teste("margem usa a incerteza do trecho", () => {
  assert.equal(formatarMargemFaixa(31, 29, 0.5), "+1,5 a +2,5 m (estimativa)");
  assert.equal(formatarMargemFaixa(31, 29), "+1,0 a +3,0 m (estimativa)");
});

teste("roteador: incerteza por aresta manda no estado", () => {
  assert.equal(incertezaDe({ incerteza: 0.5 }), 0.5);
  assert.equal(estadoAresta({ cota: 31, incerteza: 0.5 }, 30.4), "livre");
  assert.equal(estadoAresta({ cota: 31, incerteza: 2 }, 30.4), "incerta");
  assert.equal(estadoAresta({ cota: 31, ponte: true }, 30.4), "incerta");
});

teste("estimarCotaTerreno herda a cota da mancha, não a do DEM", () => {
  const ruas = [{
    nome: "Avenida Amazonas", cidade: "lajeado",
    coordenadas_json: JSON.stringify([{
      coords: [[-29.4400631, -51.9465986], [-29.4399155, -51.9481331]],
      cota: 48.92, cota_bloqueio_regua: 29, fonte_cota: "mancha-oficial-revisao",
      incerteza_cota_m: 2, classe_confianca: "C", revisao_manual: true,
    }]),
  }];
  assert.equal(estimarCotaTerreno(-29.4400631, -51.9465986, "Avenida Amazonas", ruas, "Lajeado"), 29);
});

const ruas = JSON.parse(await readFile(new URL("../public/ruas_calibradas.json", import.meta.url), "utf8"));
const segmentos = [];
for (const rua of ruas) {
  for (const seg of JSON.parse(rua.coordenadas_json)) segmentos.push({ rua, seg });
}

teste("base real: 1.291 trechos de Lajeado com mancha, classes presentes", () => {
  const lajeado = segmentos.filter(({ rua }) => rua.cidade === "lajeado");
  const comMancha = lajeado.filter(({ seg }) => String(seg.fonte_cota || "").startsWith("mancha-oficial"));
  assert.equal(comMancha.length, 1291);
  for (const { seg } of comMancha) {
    assert.ok(seg.mancha_cota >= 19 && seg.mancha_cota <= 36, JSON.stringify(seg));
    // Extremo de falso-bloqueio fica pelo lado seguro: cota <= mancha.
    assert.ok(seg.cota_bloqueio_regua <= seg.mancha_cota, JSON.stringify(seg));
    assert.ok(["A", "B", "C"].includes(seg.classe_confianca));
  }
  const estrela = segmentos.filter(({ rua, seg }) => rua.cidade === "estrela" && !seg.ponte);
  assert.ok(estrela.every(({ seg }) => seg.fonte_cota === "dem-estrela" && seg.classe_confianca === "C"));
});

teste("extremos inspecionados: Amazonas e Mossoró em revisão classe C", () => {
  const amazonas = segmentos.find(({ rua, seg }) => rua.nome === "Avenida Amazonas" && seg.revisao_manual);
  assert.ok(amazonas, "Amazonas extremo marcado");
  assert.equal(amazonas.seg.classe_confianca, "C");
  assert.equal(amazonas.seg.cota_bloqueio_regua, 29); // lado seguro, não os 49,46 do DEM
  const mossoro = segmentos.find(({ rua, seg }) => rua.nome === "Rua Mossoró" && seg.revisao_manual);
  assert.ok(mossoro, "Mossoró extremo marcado");
  assert.equal(mossoro.seg.cota_bloqueio_regua, 33.67);
});

teste("impacto: mais trechos bloqueados no nível certo, não menos", () => {
  for (const nivel of [21, 25, 29, 33.67]) {
    const antigo = segmentos.filter(({ seg }) => seg.cota != null && seg.cota + 0.541 <= nivel).length;
    const novo = segmentos.filter(({ seg }) => seg.cota_bloqueio_regua != null && seg.cota_bloqueio_regua <= nivel).length;
    assert.ok(novo > antigo, `nível ${nivel}: ${antigo} -> ${novo}`);
  }
});

console.log(`\n${passaram} testes de cota derivada da mancha passando`);
