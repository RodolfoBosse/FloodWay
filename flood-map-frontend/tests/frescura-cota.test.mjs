/**
 * Testes da frescura da leitura (node tests/frescura-cota.test.mjs).
 *
 * Caso real que motivou: 2026-12-14 09:03, produção serviu leitura das
 * 07:45 (78 min, rio subindo) como atual, com tendência. Causa: a
 * revalidação aguardada só entrava acima de 120 min e o
 * stale-while-revalidate da CDN era de 7 dias.
 *
 * Arquitetura 2026-12-15 (Rodolfo): app é display do backend; o
 * motor no servidor mantém a leitura quente (aquecedor 15 min +
 * alertas 30 min, KV) e /api/cota responde na hora com a última do
 * servidor, idade declarada, sem esperar a ANA. Aparelho não guarda
 * número. Nenhum número inventado em nenhum cenário.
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
  deveRecarregarAoRetomar,
  atrasoNovaTentativaCotaMs,
  FETCH_COTA_TIMEOUT_MS,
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

await teste("display instantâneo: 78 min no servidor serve na hora, idade declarada, revalida atrás", async () => {
  __internosParaTeste.limpar();
  __internosParaTeste.definirCache(cota(78), Date.now() - 78 * 60000);
  const inicio = Date.now();
  const r = await buscarCotaOficialComCache({
    buscarFonte: async () => cota(6, { nivel: 12.94 }),
  });
  assert.ok(Date.now() - inicio < 1000, "não esperou a ANA");
  assert.equal(r.nivel, 12.9); // a do servidor, já
  assert.equal(r.minutos_atras, 78);
  assert.equal(r.leitura_desatualizada, true);
  assert.equal(r.cache.origem, "memoria_revalidando");
  await new Promise((res) => setTimeout(res, 20));
  const r2 = await buscarCotaOficialComCache({ buscarFonte: async () => cota(6, { nivel: 12.94 }) });
  assert.equal(r2.nivel, 12.94); // próxima abertura já pega a revalidada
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

await teste("78 min + fonte lenta: display instantâneo não trava na fonte", async () => {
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

await teste("instância fria com persistida (KV) de 78 min: display instantâneo do motor", async () => {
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
    assert.equal(r.nivel, 12.9); // a do KV, na hora
    assert.equal(r.minutos_atras, 78);
    assert.equal(r.leitura_desatualizada, true);
    assert.equal(r.cache.origem, "persistente_revalidando");
    await new Promise((res) => setTimeout(res, 20));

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

await teste("memória velha + KV novo: TTL vencido relê o KV e serve a leitura do motor", async () => {
  // Caso 2026-12-15: página presa em 15,05m das 10:45 por ~1h; o
  // aquecedor tinha persistido leitura nova no KV, mas a instância
  // quente servia a memória sem reler.
  const doMotor = { ...cota(15, { nivel: 15.12 }), _buscado_em: Date.now() };
  const servidor = http.createServer((req, res) => {
    res.setHeader("Content-Type", "application/json");
    if (req.method === "GET") res.end(JSON.stringify({ result: JSON.stringify(doMotor) }));
    else res.end(JSON.stringify({ result: "OK" }));
  });
  await new Promise((res) => servidor.listen(0, "127.0.0.1", res));
  process.env.KV_REST_API_URL = `http://127.0.0.1:${servidor.address().port}`;
  process.env.KV_REST_API_TOKEN = "token-de-teste";
  try {
    __internosParaTeste.limpar();
    __internosParaTeste.definirCache(cota(60, { nivel: 15.05 }), Date.now() - 60 * 60000);
    let chamouFonte = false;
    const r = await buscarCotaOficialComCache({
      buscarFonte: async () => { chamouFonte = true; return cota(5); },
    });
    assert.equal(r.nivel, 15.12); // a do KV, não a memória velha
    assert.equal(r.minutos_atras, 15);
    assert.equal(r.cache.origem, "persistente");
    assert.equal(chamouFonte, false); // KV fresco: nem revalida
  } finally {
    delete process.env.KV_REST_API_URL;
    delete process.env.KV_REST_API_TOKEN;
    servidor.close();
  }
});

await teste("servidor com 35 min: ritmo normal da ANA, atual com tendência (caso do print)", async () => {
  __internosParaTeste.limpar();
  __internosParaTeste.definirCache(cota(35), Date.now() - 5 * 60000);
  const r = await buscarCotaOficialComCache({
    buscarFonte: async () => cota(35),
  });
  assert.equal(r.minutos_atras, 35);
  assert.equal(r.leitura_desatualizada, false);
  assert.equal(r.velocidade_cm_h, 3.0);
});

await teste("preview sem motor: leitura de 2 dias aguarda a fonte e serve fresca", async () => {
  // Caso 2026-12-18: preview mostrou leitura de 2 dias; schedules da
  // Vercel só rodam em produção e o KV do preview é prefixo próprio.
  __internosParaTeste.limpar();
  __internosParaTeste.definirCache(cota(2 * 24 * 60, { nivel: 14.5 }), Date.now() - 2 * 24 * 60 * 60000);
  const r = await buscarCotaOficialComCache({
    ambiente: "preview",
    buscarFonte: async () => cota(10, { nivel: 13.16 }),
  });
  assert.equal(r.nivel, 13.16);
  assert.equal(r.minutos_atras, 10);
  assert.equal(r.leitura_desatualizada, false);
});

await teste("preview sem motor + fonte fora: guardada de 2 dias marcada, sem inventar", async () => {
  __internosParaTeste.limpar();
  __internosParaTeste.definirCache(cota(2 * 24 * 60, { nivel: 14.5 }), Date.now() - 2 * 24 * 60 * 60000);
  const r = await buscarCotaOficialComCache({
    ambiente: "preview",
    buscarFonte: async () => { throw new Error("ANA fora do ar"); },
  });
  assert.equal(r.nivel, 14.5);
  assert.equal(r.leitura_desatualizada, true);
  assert.equal(r.estacao_offline, true);
  assert.equal(r.velocidade_cm_h, null);
});

await teste("produção com motor: 78 min segue display instantâneo, não aguarda", async () => {
  __internosParaTeste.limpar();
  __internosParaTeste.definirCache(cota(78), Date.now() - 78 * 60000);
  const r = await buscarCotaOficialComCache({
    ambiente: "prod",
    buscarFonte: async () => cota(6, { nivel: 12.94 }),
  });
  assert.equal(r.nivel, 12.9);
  assert.equal(r.cache.origem, "memoria_revalidando");
  await new Promise((res) => setTimeout(res, 20));
});

await teste("CDN: display instantâneo, s-maxage 60s, SWR 30s, stale-if-error 7 dias", () => {
  assert.match(CACHE_CONTROL_COTA, /s-maxage=60(?!\d)/);
  assert.match(CACHE_CONTROL_COTA, /stale-while-revalidate=30(?!\d)/);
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

/* Display do backend no aparelho: sem número guardado protagonizando.
 * Casos reais 2026-12-15: 09:23 abriu com guardada das 07:00 e 10:34
 * retomou página congelada com leitura das 09:00, enquanto o
 * servidor já servia 14,99–15,01 m. */
const ABERTURA = new Date("2026-12-15T10:34:00-03:00").getTime();

await teste("abertura sem resposta ainda: sem número, atualizando, nada do aparelho", () => {
  const faixa = textoFaixaCota({ cotaReal: null, cotaAtual: { atualizando: true }, agora: ABERTURA });
  assert.equal(faixa.estado, "sem-leitura");
  assert.equal(faixa.numero, "—");
  assert.match(faixa.fonte, /atualizando…/);
});

await teste("retomada: página congelada com leitura antiga recarrega na hora", () => {
  // Caso 10:34: exibida das 09:00 (94 min), última busca há 1h.
  assert.equal(deveRecarregarAoRetomar({ idadeLeituraMin: 94, msDesdeUltimaBusca: 3600000 }), true);
  assert.equal(deveRecarregarAoRetomar({ idadeLeituraMin: 30, msDesdeUltimaBusca: 5000 }), true);
  assert.equal(deveRecarregarAoRetomar({ idadeLeituraMin: null, msDesdeUltimaBusca: 5000 }), true);
  assert.equal(deveRecarregarAoRetomar({ idadeLeituraMin: 12, msDesdeUltimaBusca: null }), true);
  // Retomada rápida com leitura fresca não bate no servidor à toa.
  assert.equal(deveRecarregarAoRetomar({ idadeLeituraMin: 12, msDesdeUltimaBusca: 20000 }), false);
  assert.equal(deveRecarregarAoRetomar({ idadeLeituraMin: 12, msDesdeUltimaBusca: 61000 }), true);
});

await teste("falha de rede: nova tentativa em 4s/10s/20s/30s, teto de espera no fetch", () => {
  assert.equal(atrasoNovaTentativaCotaMs(0), 4000);
  assert.equal(atrasoNovaTentativaCotaMs(1), 10000);
  assert.equal(atrasoNovaTentativaCotaMs(2), 20000);
  assert.equal(atrasoNovaTentativaCotaMs(3), 30000);
  assert.equal(atrasoNovaTentativaCotaMs(9), 30000);
  assert.equal(FETCH_COTA_TIMEOUT_MS, 25000);
});

console.log(`\n${passaram} testes de frescura passaram`);
