/**
 * Testes da frescura da leitura (node tests/frescura-cota.test.mjs).
 *
 * Caso real que motivou: 2026-12-14 09:03, produção serviu leitura das
 * 07:45 (78 min, rio subindo) como atual, com tendência. Causa: a
 * revalidação aguardada só entrava acima de 120 min e o
 * stale-while-revalidate da CDN era de 7 dias.
 *
 * Regra nova: leitura com >= 30 min exige revalidação aguardada; se não
 * atualizar, sai marcada desatualizada, com idade e sem tendência.
 * Nenhum número inventado em nenhum cenário.
 */
import assert from "node:assert";
import http from "node:http";
import {
  buscarCotaOficialComCache,
  DESATUALIZADA_APOS_MIN,
  __internosParaTeste,
} from "../api/_cota-oficial.js";
import { CACHE_CONTROL_COTA } from "../api/cota.js";
import {
  comIdadeRecalculada as comIdadeFrontend,
  textoFaixaCota,
  decidirLeituraGuardada,
  DESATUALIZADA_APOS_MIN as DESATUALIZADA_FRONTEND,
} from "../src/services/cotas.js";

let passaram = 0;
const teste = async (nome, fn) => {
  await fn();
  passaram++;
  console.log(`ok - ${nome}`);
};

/** data_leitura no formato ANA (horário local UTC-3), N minutos atrás. */
function dataLeituraAtras(min) {
  const d = new Date(Date.now() - min * 60000 - 3 * 60 * 60000);
  return d.toISOString().slice(0, 19).replace("T", " ");
}
const cota = (minAtras, extra = {}) => ({
  nivel: 12.9,
  tendencia: "Subindo",
  velocidade_cm_h: 3.0,
  velocidade_formatada: "Subindo a 3,0 cm/hora",
  data_leitura: dataLeituraAtras(minAtras),
  minutos_atras: minAtras,
  estacao_offline: false,
  fonte: "ANA/SGB — estação Porto de Estrela (86879300)",
  ...extra,
});

delete process.env.KV_REST_API_URL;
delete process.env.KV_REST_API_TOKEN;

await teste("limiares separados: antiga 45 na API e no frontend, revalidação 30", async () => {
  assert.equal(DESATUALIZADA_APOS_MIN, 45);
  assert.equal(DESATUALIZADA_FRONTEND, 45);
  const api = await import("../api/_cota-oficial.js");
  assert.equal(api.REVALIDACAO_AGUARDADA_APOS_MIN, 30);
  assert.equal(api.TENDENCIA_ATE_MIN, 120);
  // Incerteza: 40 cm/h x 30 min = 20 cm > 15 -> avisa; calmo não.
  assert.equal(api.avisoIncerteza(40, 30), "pode já estar mais alto");
  assert.equal(api.avisoIncerteza(3, 30), null);
  assert.equal(api.avisoIncerteza(-40, 30), null);
  // Alerta 3A: 35 min alerta declarando horário; >120 não.
  const cron = await import("../api/_alerta-leitura.js");
  assert.deepEqual(cron.avaliarLeituraParaAlerta({ minutos_atras: 35 }), { alertar: true, declararHorario: true });
  assert.deepEqual(cron.avaliarLeituraParaAlerta({ minutos_atras: 130 }), { alertar: false, declararHorario: false });
  assert.equal(cron.sufixoHorarioLeitura({ data_leitura: "2026-12-14 09:15:00" }), " Leitura das 09:15.");
});

await teste("leitura fresca em cache (< TTL) serve sem tocar a fonte", async () => {
  __internosParaTeste.limpar();
  __internosParaTeste.definirCache(cota(10), Date.now());
  let chamouFonte = false;
  const r = await buscarCotaOficialComCache({
    buscarFonte: async () => { chamouFonte = true; return cota(2); },
  });
  assert.equal(chamouFonte, false);
  assert.equal(r.leitura_desatualizada, false);
  assert.equal(r.velocidade_cm_h, 3.0);
});

await teste("cache vencido mas leitura recente (20 min) serve na hora e revalida em 2º plano", async () => {
  __internosParaTeste.limpar();
  __internosParaTeste.definirCache(cota(20), Date.now() - 10 * 60000);
  let chamouFonte = false;
  const r = await buscarCotaOficialComCache({
    buscarFonte: async () => { chamouFonte = true; return cota(5); },
  });
  assert.equal(r.minutos_atras, 20);
  assert.equal(r.leitura_desatualizada, false);
  await new Promise((res) => setTimeout(res, 20));
  assert.equal(chamouFonte, true);
});

await teste("caso real 78 min: aguarda a fonte e serve a leitura fresca", async () => {
  __internosParaTeste.limpar();
  __internosParaTeste.definirCache(cota(78), Date.now() - 78 * 60000);
  const r = await buscarCotaOficialComCache({
    buscarFonte: async () => cota(6, { nivel: 12.94 }),
  });
  assert.equal(r.nivel, 12.94);
  assert.ok(r.minutos_atras <= 7, `idade ${r.minutos_atras}`);
  assert.equal(r.leitura_desatualizada, false);
  assert.equal(r.cache.origem, "fonte");
});

await teste("78 min + fonte fora do ar: antiga graduada, tendência rotulada até 120", async () => {
  __internosParaTeste.limpar();
  __internosParaTeste.definirCache(cota(78), Date.now() - 78 * 60000);
  const r = await buscarCotaOficialComCache({
    buscarFonte: async () => { throw new Error("ANA fora do ar"); },
  });
  assert.equal(r.nivel, 12.9);
  assert.equal(r.minutos_atras, 78);
  assert.equal(r.leitura_desatualizada, true);
  assert.equal(r.estacao_offline, false); // offline continua > 2h
  assert.equal(r.velocidade_cm_h, 3.0); // tendência rotulada até 120 min
});

await teste("78 min + fonte lenta além do timeout: fallback marcado, sem travar", async () => {
  __internosParaTeste.limpar();
  __internosParaTeste.definirCache(cota(78), Date.now() - 78 * 60000);
  const inicio = Date.now();
  const r = await buscarCotaOficialComCache({
    buscarFonte: () => new Promise((res) => setTimeout(() => res(cota(5)), 5000)),
    timeoutMs: 150,
  });
  assert.ok(Date.now() - inicio < 2000, "não esperou a fonte lenta");
  assert.equal(r.leitura_desatualizada, true);
  assert.equal(r.velocidade_cm_h, 3.0);
  __internosParaTeste.limpar(); // descarta a revalidação pendente do teste
});

await teste("primeira visita, instância fria sem cache: aguarda a fonte", async () => {
  __internosParaTeste.limpar();
  const r = await buscarCotaOficialComCache({
    buscarFonte: async () => cota(4),
  });
  assert.equal(r.minutos_atras, 4);
  assert.equal(r.leitura_desatualizada, false);
});

await teste("primeira visita fria + fonte fora: erro explícito, nenhum número inventado", async () => {
  __internosParaTeste.limpar();
  await assert.rejects(
    buscarCotaOficialComCache({
      buscarFonte: async () => { throw new Error("ANA fora do ar"); },
    }),
    /ANA fora do ar/
  );
});

await teste("primeira visita fria com persistida (KV) de 78 min: aguarda a fonte", async () => {
  const persistida = cota(78);
  const servidor = http.createServer((req, res) => {
    res.setHeader("Content-Type", "application/json");
    if (req.method === "GET") res.end(JSON.stringify({ result: JSON.stringify(persistida) }));
    else res.end(JSON.stringify({ result: "OK" }));
  });
  await new Promise((res) => servidor.listen(0, "127.0.0.1", res));
  process.env.KV_REST_API_URL = `http://127.0.0.1:${servidor.address().port}`;
  process.env.KV_REST_API_TOKEN = "token-de-teste";
  try {
    __internosParaTeste.limpar();
    const r = await buscarCotaOficialComCache({
      buscarFonte: async () => cota(6, { nivel: 12.94 }),
    });
    assert.equal(r.nivel, 12.94);
    assert.equal(r.leitura_desatualizada, false);

    // E se a fonte falhar, a persistida velha sai marcada, não como atual.
    __internosParaTeste.limpar();
    const r2 = await buscarCotaOficialComCache({
      buscarFonte: async () => { throw new Error("ANA fora do ar"); },
    });
    assert.equal(r2.minutos_atras, 78);
    assert.equal(r2.leitura_desatualizada, true);
    assert.equal(r2.velocidade_cm_h, 3.0);
  } finally {
    delete process.env.KV_REST_API_URL;
    delete process.env.KV_REST_API_TOKEN;
    servidor.close();
  }
});

await teste("fonte confirma 35 min: ritmo normal da ANA, atual com tendência (caso do print)", async () => {
  __internosParaTeste.limpar();
  __internosParaTeste.definirCache(cota(78), Date.now() - 78 * 60000);
  const r = await buscarCotaOficialComCache({
    buscarFonte: async () => cota(35),
  });
  assert.equal(r.minutos_atras, 35);
  assert.equal(r.leitura_desatualizada, false);
  assert.equal(r.velocidade_cm_h, 3.0);
});

await teste("CDN: SWR curto (60s) e stale-if-error de 7 dias preservado", () => {
  assert.match(CACHE_CONTROL_COTA, /s-maxage=180/);
  assert.match(CACHE_CONTROL_COTA, /stale-while-revalidate=60(?!\d)/);
  assert.match(CACHE_CONTROL_COTA, /stale-if-error=604800/);
});

await teste("frontend: 78 min vira antiga graduada, tendência rotulada", () => {
  const agora = new Date("2026-12-14T09:03:00-03:00").getTime();
  const dados = {
    nivel: 12.9, velocidade_cm_h: 3.0,
    velocidade_formatada: "Subindo a 3,0 cm/hora",
    data_leitura: "2026-12-14 07:45:00",
  };
  const recalculada = comIdadeFrontend(dados, agora);
  assert.equal(recalculada.minutos_atras, 78);
  assert.equal(recalculada.leitura_desatualizada, true);
  assert.equal(recalculada.estacao_offline, false);
  assert.equal(recalculada.velocidade_cm_h, 3.0);

  const faixa = textoFaixaCota({ cotaReal: 12.9, cotaAtual: dados, agora });
  assert.equal(faixa.estado, "velha");
  assert.equal(faixa.tendencia, "Subindo 3,0 cm/h (na última leitura)");
  assert.match(faixa.fonte, /Última leitura/);
  assert.match(faixa.distancia, /Na última leitura, faltavam/);
});

await teste("frontend: leitura de 29 min continua atual com tendência", () => {
  const agora = new Date("2026-12-14T09:03:00-03:00").getTime();
  const dados = {
    nivel: 12.9, velocidade_cm_h: 3.0,
    velocidade_formatada: "Subindo a 3,0 cm/hora",
    data_leitura: "2026-12-14 08:34:00",
  };
  const faixa = textoFaixaCota({ cotaReal: 12.9, cotaAtual: dados, agora });
  assert.equal(faixa.estado, "normal");
  assert.equal(faixa.tendencia, "Subindo 3,0 cm/h");
});

await teste("frontend: incerteza velocidade x idade avisa na faixa", () => {
  const agora = new Date("2026-12-14T09:03:00-03:00").getTime();
  const dados = { nivel: 18.5, velocidade_cm_h: 40, velocidade_formatada: "Subindo a 40,0 cm/hora", data_leitura: "2026-12-14 08:33:00" };
  const faixa = textoFaixaCota({ cotaReal: 18.5, cotaAtual: dados, agora });
  assert.match(faixa.tendencia, /pode já estar mais alto/);
});

/* Abertura com leitura guardada no aparelho (localStorage).
 * Caso real 2026-12-15 09:23: abriu com 14,74 m das 07:00 (há 2h23,
 * "atualizando") enquanto produção já servia 14,89 m das 09:00.
 * Guardada com mais de 45 min não vira número principal na abertura;
 * recente continua instantânea; se o fetch falhar, a antiga aparece
 * rotulada. */
const guardada = (dataLeitura, extra = {}) => ({
  nivel: 14.74,
  tendencia: "Subindo",
  velocidade_cm_h: 6.0,
  velocidade_formatada: "Subindo a 6,0 cm/hora",
  data_leitura: dataLeitura,
  fonte: "ANA/SGB — estação Porto de Estrela (86879300)",
  ...extra,
});
const ABERTURA = new Date("2026-12-15T09:23:00-03:00").getTime();

await teste("abertura: guardada de 2h23 (caso do print) aguarda, não vira número principal", () => {
  const d = decidirLeituraGuardada(guardada("2026-12-15 07:00:00"), ABERTURA);
  assert.equal(d.acao, "aguardar");
  assert.equal(d.idadeMin, 143);
  // Estado exibido enquanto aguarda: sem número, atualizando declarado.
  const faixa = textoFaixaCota({ cotaReal: null, cotaAtual: { atualizando: true }, agora: ABERTURA });
  assert.equal(faixa.estado, "sem-leitura");
  assert.equal(faixa.numero, "—");
  assert.match(faixa.fonte, /atualizando…/);
  assert.doesNotMatch(faixa.ariaLabel, /14,74/);
});

await teste("abertura: guardada recente continua instantânea (44 e 45 min exibem, 46 aguarda)", () => {
  assert.equal(decidirLeituraGuardada(guardada("2026-12-15 08:39:00"), ABERTURA).acao, "exibir");
  assert.equal(decidirLeituraGuardada(guardada("2026-12-15 08:38:00"), ABERTURA).acao, "exibir");
  assert.equal(decidirLeituraGuardada(guardada("2026-12-15 08:37:00"), ABERTURA).acao, "aguardar");
});

await teste("abertura: fetch falhou, guardada antiga aparece rotulada antiga, sem tendência", () => {
  // É o que aplicarCota faz no fallback: idade recalculada sobre a guardada.
  const exibida = comIdadeFrontend({ ...guardada("2026-12-15 07:00:00"), atualizando: false }, ABERTURA);
  assert.equal(exibida.minutos_atras, 143);
  assert.equal(exibida.leitura_desatualizada, true);
  assert.equal(exibida.velocidade_cm_h, null); // > 120 min: sem tendência
  const faixa = textoFaixaCota({ cotaReal: exibida.nivel, cotaAtual: exibida, agora: ABERTURA });
  assert.equal(faixa.estado, "velha");
  assert.equal(faixa.numero, "14,74");
  assert.match(faixa.fonte, /Última leitura · ANA\/SGB · Porto de Estrela · às 07:00 \(há 2h23\)/);
  assert.doesNotMatch(faixa.fonte, /atualizando/);
  assert.equal(faixa.tendencia, "Sem tendência — leitura antiga");
});

await teste("abertura: guardada acima de 7 dias descarta; sem nível ou sem horário, nenhuma", () => {
  assert.equal(decidirLeituraGuardada(guardada("2026-12-07 09:22:00"), ABERTURA).acao, "descartar");
  assert.equal(decidirLeituraGuardada(guardada("2026-12-08 09:24:00"), ABERTURA).acao, "aguardar");
  assert.equal(decidirLeituraGuardada(null, ABERTURA).acao, "nenhuma");
  assert.equal(decidirLeituraGuardada({ data_leitura: "2026-12-15 09:00:00" }, ABERTURA).acao, "nenhuma");
  assert.equal(decidirLeituraGuardada(guardada(null), ABERTURA).acao, "nenhuma");
  assert.equal(decidirLeituraGuardada(guardada("não é data"), ABERTURA).acao, "nenhuma");
});

console.log(`\n${passaram} testes de frescura passaram`);
