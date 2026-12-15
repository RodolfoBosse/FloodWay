/**
 * Consumo da API ANA (node tests/ana-consumo.test.mjs): fallback por
 * velhice, v2 multi-estação, token compartilhado/validade, orçamento de
 * timeout e agrupamento por estação. Sem rede real: fetch é substituído.
 */
import assert from "node:assert";
import {
  agruparLeiturasPorEstacao,
  buscarSeriesMultiEstacao,
  interpretarValidadeTokenMs,
  __internosHidroParaTeste,
} from "../api/_ana-hidro.js";
import { escolherFonteMaisFresca, timeoutEtapaMs, estimarVazaoComCurvas, parseCurvasDescarga, CURVAS_OFICIAIS_RESERVA, __internosParaTeste } from "../api/_cota-oficial.js";

let passaram = 0;
const teste = async (nome, fn) => { await fn(); passaram++; console.log(`ok - ${nome}`); };
const leitura = (minAtras, extra = {}) => ({ epoch: Date.now() - minAtras * 60000, nivelCm: 1290, ...extra });

await teste("velhice: legada um ciclo à frente vence e declara divergência", () => {
  const e = escolherFonteMaisFresca({ leituras: [leitura(34)] }, [leitura(19)]);
  assert.equal(e.origem, "serviceana_legado");
  assert.equal(e.divergencia_min, 15);
});
await teste("empate de ciclo prefere a nova (chuva/QC/saúde)", () => {
  const t = leitura(15);
  assert.equal(escolherFonteMaisFresca({ leituras: [t] }, [{ ...t }]).origem, "hidrowebservice");
});
await teste("nova fresca vence; só legada serve; nenhuma = null", () => {
  assert.equal(escolherFonteMaisFresca({ leituras: [leitura(10)] }, [leitura(25)]).origem, "hidrowebservice");
  assert.equal(escolherFonteMaisFresca(null, [leitura(10)]).origem, "serviceana_legado");
  assert.equal(escolherFonteMaisFresca(null, null), null);
});
await teste("orçamento: etapa nunca come a reserva do fallback", () => {
  assert.equal(timeoutEtapaMs({ prazoRestanteMs: 17000, tetoMs: 6000, reservaMs: 5500 }), 6000);
  assert.equal(timeoutEtapaMs({ prazoRestanteMs: 9000, tetoMs: 6000, reservaMs: 5500 }), 3500);
  assert.equal(timeoutEtapaMs({ prazoRestanteMs: 4000, tetoMs: 5000 }), 4000);
});
await teste("validade do token: minutos, data, teto e padrão conservador", () => {
  assert.equal(interpretarValidadeTokenMs(60), 55 * 60000);
  assert.equal(interpretarValidadeTokenMs(30), 30 * 60000);
  assert.equal(interpretarValidadeTokenMs(null), 50 * 60000);
  const em40 = new Date(Date.now() + 40 * 60000).toISOString();
  assert.ok(Math.abs(interpretarValidadeTokenMs(em40) - 40 * 60000) < 5000);
});
await teste("agrupamento v2 por estação; sem código em multi é descartado", () => {
  const mapa = agruparLeiturasPorEstacao([
    leitura(15, { codigo_estacao: "86879300" }),
    leitura(30, { codigo_estacao: "86879300" }),
    leitura(15, { codigo_estacao: "86720000" }),
    leitura(15),
  ], ["86879300", "86720000"]);
  assert.equal(mapa.get("86879300").length, 2);
  assert.equal(mapa.get("86720000").length, 1);
});

// --- fetch falso: auth + v2 + KV ---
const chamadas = [];
let tokenKv = null;
process.env.ANA_HIDRO_IDENTIFICADOR = "teste";
process.env.ANA_HIDRO_SENHA = "teste";
process.env.KV_REST_API_URL = "https://kv.exemplo";
process.env.KV_REST_API_TOKEN = "kv-teste";
const item = (codigo, hora) => ({
  Codigo_Estacao: codigo, Data_Hora_Medicao: hora, Cota_Adotada: "1290",
  Chuva_Acumulada: "10.0", Cota_Adotada_Status: "0", Chuva_Acumulada_Status: "0",
  Data_Atualizacao: hora,
});
globalThis.fetch = async (url, opcoes = {}) => {
  chamadas.push(String(url));
  const json = (obj, status = 200) => ({ ok: status < 400, status, json: async () => obj, text: async () => JSON.stringify(obj) });
  if (String(url).includes("kv.exemplo/get/")) return json({ result: tokenKv ? JSON.stringify(tokenKv) : null });
  if (String(url).includes("kv.exemplo/set/")) { tokenKv = JSON.parse(opcoes.body); return json({ result: "OK" }); }
  if (String(url).includes("OAUth/v1")) return json({ items: [{ tokenautenticacao: "tok-1", validade: 60 }] });
  if (String(url).includes("Detalhada/v2")) {
    assert.ok(decodeURIComponent(String(url)).includes("Codigos_Estacoes=86879300"), "v2 usa Codigos_Estacoes");
    return json({ items: [item("86879300", "2026-12-14 10:00:00"), item("86720000", "2026-12-14 10:00:00")] });
  }
  throw new Error(`fetch inesperado: ${url}`);
};

await teste("v2: 1 chamada para 2 estações, token gravado no KV", async () => {
  __internosHidroParaTeste.limpar();
  const mapa = await buscarSeriesMultiEstacao(["86879300", "86720000"], { intervalo: "HORA_3" });
  assert.equal(mapa.get("86879300")[0].nivelCm, 1290);
  assert.equal(chamadas.filter((u) => u.includes("Detalhada/v2")).length, 1);
  assert.equal(tokenKv.token, "tok-1");
});
await teste("instância fria reusa token do KV sem autenticar de novo", async () => {
  __internosHidroParaTeste.limpar(); // simula instância nova, KV mantém
  const authAntes = chamadas.filter((u) => u.includes("OAUth/v1")).length;
  await buscarSeriesMultiEstacao(["86879300"], { intervalo: "HORA_2" });
  assert.equal(chamadas.filter((u) => u.includes("OAUth/v1")).length, authAntes);
});
await teste("cache do intervalo curto evita repetir a chamada", async () => {
  const antes = chamadas.filter((u) => u.includes("Detalhada/v2")).length;
  await buscarSeriesMultiEstacao(["86879300"], { intervalo: "HORA_2" });
  assert.equal(chamadas.filter((u) => u.includes("Detalhada/v2")).length, antes);
});

// --- vazão estimada (curva de descarga) ---
const epoch1512 = new Date("2026-12-15T10:15:00-03:00").getTime();
await teste("vazão: 15,01 m na reserva oficial estima ~2.810 m³/s (caso do print)", () => {
  const r = estimarVazaoComCurvas(CURVAS_OFICIAIS_RESERVA, 15.01, epoch1512);
  assert.ok(Math.abs(r.vazao_estimada_m3s - 2809.9) < 1, String(r.vazao_estimada_m3s));
  assert.deepEqual(r.vazao_estimada_faixa_m, [14, 19]);
});
await teste("vazão: segmento alto 19-34 e continuidade em 19 m", () => {
  const em19 = estimarVazaoComCurvas(CURVAS_OFICIAIS_RESERVA, 19, epoch1512).vazao_estimada_m3s;
  assert.ok(em19 > 5700 && em19 < 5850, String(em19));
  assert.ok(estimarVazaoComCurvas(CURVAS_OFICIAIS_RESERVA, 25, epoch1512).vazao_estimada_m3s > em19);
});
await teste("vazão: fora da faixa/validade é null, sem extrapolar", () => {
  assert.equal(estimarVazaoComCurvas(CURVAS_OFICIAIS_RESERVA, 13.5, epoch1512).vazao_estimada_m3s, null);
  assert.equal(estimarVazaoComCurvas(CURVAS_OFICIAIS_RESERVA, 34.5, epoch1512).vazao_estimada_m3s, null);
  assert.equal(estimarVazaoComCurvas(CURVAS_OFICIAIS_RESERVA, 15.01, new Date("2027-06-01T00:00:00-03:00").getTime()).vazao_estimada_m3s, null);
});
await teste("vazão: parse do payload real da ANA (Coef_a/Cota_Minima)", () => {
  const curvas = parseCurvasDescarga({ items: [{ Coef_a: "149.465", Coef_h0: "8.29", Coef_n: "1.54", Cota_Minima: "1400.0", Cota_Maxima: "1900.0", Periodo_Validade_Inicio: "2024-01-01 00:00:00.0", Periodo_Validade_Fim: "2026-12-31 00:00:00.0" }] });
  assert.equal(curvas.length, 1);
  assert.ok(Math.abs(estimarVazaoComCurvas(curvas, 15.01, epoch1512).vazao_estimada_m3s - 2809.9) < 1);
});
await teste("vazão: leitura guardada sem vazão é completada ao servir", () => {
  const agora = new Date();
  const fmt = (d) => d.toLocaleString("sv-SE", { timeZone: "America/Sao_Paulo" });
  const servida = __internosParaTeste.comIdadeRecalculada(
    { nivel: 15.01, data_leitura: fmt(new Date(Date.now() - 20 * 60000)), velocidade_cm_h: 8, vazao_estimada_m3s: null, vazao_estimada_faixa_m: null },
    "persistente"
  );
  assert.ok(Math.abs(servida.vazao_estimada_m3s - 2809.9) < 1, String(servida.vazao_estimada_m3s));
});

console.log(`\n${passaram} testes de consumo ANA passando`);
