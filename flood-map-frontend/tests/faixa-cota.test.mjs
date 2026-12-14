/**
 * Testes do texto da faixa recolhida da cota (node tests/faixa-cota.test.mjs).
 * Estados: Normal, Atenção, Alerta, Inundação, simulação, sem leitura e
 * leitura velha — nenhum número inventado, distância por extenso, fonte
 * e idade sempre declaradas.
 */
import assert from "node:assert";
import { textoFaixaCota, textoIdadeLeitura, normalizarTendencia } from "../src/services/cotas.js";

let passaram = 0;
const teste = (nome, fn) => {
	fn();
	passaram++;
	console.log(`ok - ${nome}`);
};

// Agora fixo: 13/12/2026 15:10 (America/Sao_Paulo, UTC-3).
const AGORA = new Date("2026-12-13T15:10:00-03:00").getTime();
const leitura = (hhmm, extra = {}) => ({
	data_leitura: `2026-12-13 ${hhmm}:00`,
	fonte: "ana.gov.br 86879300",
	...extra,
});

teste("1. Normal: rótulo, número, situação e distância por extenso", () => {
	const f = textoFaixaCota({ cotaReal: 12.91, cotaAtual: leitura("14:58"), agora: AGORA });
	assert.equal(f.estado, "normal");
	assert.equal(f.rotulo, "Nível do Rio Taquari");
	assert.equal(f.numero, "12,91");
	assert.equal(f.unidade, "m");
	assert.equal(f.situacao, "Normal");
	assert.equal(f.situacaoChave, "normal");
	assert.equal(f.distancia, "Faltam 2,09 m para Atenção (15 m)");
	assert.equal(f.fonte, "ANA/SGB · Porto de Estrela · leitura às 14:58 (há 12 min)");
	assert.equal(f.velha, false);
	assert.match(f.ariaLabel, /^Ver detalhes do nível do rio\. Nível do Rio Taquari: 12,91 metros, Normal\./);
});

teste("idade menor que 20 min também é exibida (consistência)", () => {
	const f = textoFaixaCota({ cotaReal: 12.91, cotaAtual: leitura("15:07"), agora: AGORA });
	assert.equal(f.fonte, "ANA/SGB · Porto de Estrela · leitura às 15:07 (há 3 min)");
	const agoraMesmo = textoFaixaCota({ cotaReal: 12.91, cotaAtual: leitura("15:10"), agora: AGORA });
	assert.match(agoraMesmo.fonte, /\(agora\)$/);
});

teste("atualizando acrescenta o sufixo sem esconder o horário", () => {
	const f = textoFaixaCota({ cotaReal: 12.91, cotaAtual: leitura("14:58", { atualizando: true }), agora: AGORA });
	assert.equal(f.fonte, "ANA/SGB · Porto de Estrela · leitura às 14:58 (há 12 min) · atualizando…");
});

teste("2. Atenção: distância para Alerta (17 m)", () => {
	const f = textoFaixaCota({ cotaReal: 15.4, cotaAtual: leitura("15:00"), agora: AGORA });
	assert.equal(f.estado, "atencao");
	assert.equal(f.situacao, "Atenção");
	assert.equal(f.distancia, "Faltam 1,60 m para Alerta (17 m)");
});

teste("3. Alerta: distância para Inundação (19 m)", () => {
	const f = textoFaixaCota({ cotaReal: 17.25, cotaAtual: leitura("15:00"), agora: AGORA });
	assert.equal(f.estado, "alerta");
	assert.equal(f.situacao, "Alerta");
	assert.equal(f.distancia, "Faltam 1,75 m para Inundação (19 m)");
});

teste("4. Inundação: metros acima da cota de inundação", () => {
	const f = textoFaixaCota({ cotaReal: 21.3, cotaAtual: leitura("15:00"), agora: AGORA });
	assert.equal(f.estado, "inundacao");
	assert.equal(f.situacao, "Inundação");
	assert.equal(f.distancia, "2,30 m acima da cota de inundação (19 m)");
	const naCota = textoFaixaCota({ cotaReal: 19, cotaAtual: leitura("15:00"), agora: AGORA });
	assert.equal(naCota.distancia, "Na cota de inundação (19 m)");
});

teste("limiares exatos: 15 é Atenção, 17 é Alerta, 19 é Inundação", () => {
	assert.equal(textoFaixaCota({ cotaReal: 15, cotaAtual: leitura("15:00"), agora: AGORA }).situacao, "Atenção");
	assert.equal(textoFaixaCota({ cotaReal: 17, cotaAtual: leitura("15:00"), agora: AGORA }).situacao, "Alerta");
	assert.equal(textoFaixaCota({ cotaReal: 19, cotaAtual: leitura("15:00"), agora: AGORA }).situacao, "Inundação");
});

teste("5. Simulação: rotulada, com nível real agora na linha de fonte", () => {
	const f = textoFaixaCota({
		cotaReal: 12.91,
		cotaAtual: leitura("14:58"),
		simulacaoAtiva: true,
		cotaSimulada: 20.5,
		agora: AGORA,
	});
	assert.equal(f.estado, "simulacao");
	assert.equal(f.rotulo, "Simulação de nível");
	assert.equal(f.numero, "20,50");
	assert.equal(f.situacao, "Inundação");
	assert.equal(f.distancia, "1,50 m acima da cota de inundação (19 m)");
	assert.equal(
		f.fonte,
		"Nível real agora: 12,91 m · ANA/SGB · Porto de Estrela · leitura às 14:58 (há 12 min)",
	);
});

teste("5b. Simulação sem leitura real declara a falta, sem inventar", () => {
	const f = textoFaixaCota({ cotaReal: null, cotaAtual: null, simulacaoAtiva: true, cotaSimulada: 16, agora: AGORA });
	assert.equal(f.estado, "simulacao");
	assert.equal(f.numero, "16,00");
	assert.equal(f.situacao, "Atenção");
	assert.match(f.fonte, /^Sem leitura real agora · ANA\/SGB · Porto de Estrela · aguardando a medição/);
});

teste("6. Sem leitura: número é travessão, espera declarada", () => {
	const f = textoFaixaCota({ cotaReal: null, cotaAtual: null, agora: AGORA });
	assert.equal(f.estado, "sem-leitura");
	assert.equal(f.rotulo, "Nível do Rio Taquari");
	assert.equal(f.numero, "—");
	assert.equal(f.unidade, null);
	assert.equal(f.situacao, "Sem leitura oficial agora");
	assert.equal(f.distancia, "Aguardando a medição da ANA/SGB");
	assert.equal(f.fonte, "ANA/SGB · Porto de Estrela · horário da leitura indisponível");
});

teste("7. Leitura velha (>2h): última leitura, idade em destaque, passado", () => {
	const f = textoFaixaCota({ cotaReal: 12.91, cotaAtual: leitura("09:50"), agora: AGORA });
	assert.equal(f.estado, "velha");
	assert.equal(f.velha, true);
	assert.equal(f.numero, "12,91");
	assert.equal(f.situacao, "Normal");
	assert.equal(f.distancia, "Na última leitura, faltavam 2,09 m para Atenção (15 m)");
	assert.equal(f.fonte, "Última leitura · ANA/SGB · Porto de Estrela · às 09:50 (há 5h20)");
});

teste("7b. Leitura velha de outro dia mostra o dia", () => {
	const f = textoFaixaCota({
		cotaReal: 18.1,
		cotaAtual: { data_leitura: "2026-12-11 22:05:00" },
		agora: AGORA,
	});
	assert.equal(f.estado, "velha");
	assert.equal(f.situacao, "Alerta");
	assert.equal(f.distancia, "Na última leitura, faltavam 0,90 m para Inundação (19 m)");
	assert.equal(f.fonte, "Última leitura · ANA/SGB · Porto de Estrela · em 11/12 às 22:05 (há 2 dias)");
});

teste("7c. Flag de offline marca velha mesmo com idade curta", () => {
	const f = textoFaixaCota({
		cotaReal: 12.91,
		cotaAtual: leitura("14:58", { estacao_offline: true }),
		agora: AGORA,
	});
	assert.equal(f.estado, "velha");
	assert.match(f.fonte, /^Última leitura · /);
	assert.match(f.distancia, /^Na última leitura, faltavam /);
});

teste("sem horário conhecido: declara indisponível, não inventa", () => {
	const f = textoFaixaCota({ cotaReal: 12.91, cotaAtual: { fonte: "ana.gov.br" }, agora: AGORA });
	assert.equal(f.estado, "normal");
	assert.equal(f.fonte, "ANA/SGB · Porto de Estrela · horário da leitura indisponível");
});

teste("textoIdadeLeitura cobre min, horas e dias", () => {
	assert.equal(textoIdadeLeitura(0), "agora");
	assert.equal(textoIdadeLeitura(1), "há 1 min");
	assert.equal(textoIdadeLeitura(59), "há 59 min");
	assert.equal(textoIdadeLeitura(60), "há 1h");
	assert.equal(textoIdadeLeitura(125), "há 2h05");
	assert.equal(textoIdadeLeitura(24 * 60), "há 1 dia");
	assert.equal(textoIdadeLeitura(72 * 60), "há 3 dias");
});

teste("tendência subindo: cm/h com uma casa abaixo de 10", () => {
	const f = textoFaixaCota({ cotaReal: 12.91, cotaAtual: leitura("14:58", { velocidade_cm_h: 3.2 }), agora: AGORA });
	assert.equal(f.tendencia, "Subindo 3,2 cm/h");
	assert.equal(f.tendenciaChave, "subindo");
	assert.match(f.ariaLabel, /Subindo 3,2 cm\/h\. Faltam 2,09 m/);
});

teste("tendência descendo: valor absoluto, verbo diz a direção", () => {
	const f = textoFaixaCota({ cotaReal: 12.91, cotaAtual: leitura("14:58", { velocidade_cm_h: -7 }), agora: AGORA });
	assert.equal(f.tendencia, "Descendo 7,0 cm/h");
	assert.equal(f.tendenciaChave, "descendo");
});

teste("tendência rápida: inteiro a partir de 10 cm/h", () => {
	const f = textoFaixaCota({ cotaReal: 16.2, cotaAtual: leitura("14:58", { velocidade_cm_h: 18.4 }), agora: AGORA });
	assert.equal(f.tendencia, "Subindo 18 cm/h");
	const descendo = textoFaixaCota({ cotaReal: 16.2, cotaAtual: leitura("14:58", { velocidade_cm_h: -12.6 }), agora: AGORA });
	assert.equal(descendo.tendencia, "Descendo 13 cm/h");
});

teste("tendência estável dentro de ±0,5 cm/h, sem fingir precisão", () => {
	for (const vel of [0, 0.5, -0.5, 0.3]) {
		const f = textoFaixaCota({ cotaReal: 12.91, cotaAtual: leitura("14:58", { velocidade_cm_h: vel }), agora: AGORA });
		assert.equal(f.tendencia, "Nível estável");
		assert.equal(f.tendenciaChave, "estavel");
	}
});

teste("tendência aguardando: suspensa, ausente ou anômala não inventa número", () => {
	const suspensa = textoFaixaCota({
		cotaReal: 12.91,
		cotaAtual: leitura("14:58", { velocidade_cm_h: 0, velocidade_formatada: "Tendência aguardando próxima leitura" }),
		agora: AGORA,
	});
	assert.equal(suspensa.tendencia, "Tendência aguardando próxima leitura");
	assert.equal(suspensa.tendenciaChave, "aguardando");
	const ausente = textoFaixaCota({ cotaReal: 12.91, cotaAtual: leitura("14:58", { velocidade_cm_h: null }), agora: AGORA });
	assert.equal(ausente.tendencia, "Tendência aguardando próxima leitura");
	const semCampo = textoFaixaCota({ cotaReal: 12.91, cotaAtual: leitura("14:58"), agora: AGORA });
	assert.equal(semCampo.tendencia, "Tendência aguardando próxima leitura");
	// Anomalia fora de pico: não expõe número suspeito.
	const anomala = textoFaixaCota({ cotaReal: 12.91, cotaAtual: leitura("14:58", { velocidade_cm_h: 40 }), agora: AGORA });
	assert.equal(anomala.tendencia, "Tendência aguardando próxima leitura");
	// Em cheia (≥18 m) taxa alta é plausível e aparece.
	const cheia = textoFaixaCota({ cotaReal: 19.5, cotaAtual: leitura("14:58", { velocidade_cm_h: 40 }), agora: AGORA });
	assert.equal(cheia.tendencia, "Subindo 40 cm/h");
});

teste("leitura velha não afirma tendência, mesmo com velocidade no dado", () => {
	const f = textoFaixaCota({ cotaReal: 12.91, cotaAtual: leitura("09:50", { velocidade_cm_h: 5 }), agora: AGORA });
	assert.equal(f.estado, "velha");
	assert.equal(f.tendencia, "Sem tendência — leitura antiga");
	assert.equal(f.tendenciaChave, "velha");
});

teste("sem leitura: tendência nula, linha de movimento some", () => {
	const f = textoFaixaCota({ cotaReal: null, cotaAtual: null, agora: AGORA });
	assert.equal(f.tendencia, null);
	assert.equal(f.tendenciaChave, null);
});

teste("simulação: sem tendência, real nunca vira movimento do simulado", () => {
	const f = textoFaixaCota({
		cotaReal: 12.91,
		cotaAtual: leitura("14:58", { velocidade_cm_h: 3.2 }),
		simulacaoAtiva: true,
		cotaSimulada: 20.5,
		agora: AGORA,
	});
	assert.equal(f.tendencia, "Sem tendência na simulação");
	assert.equal(f.tendenciaChave, "simulacao");
	assert.doesNotMatch(f.tendencia, /3,2/);
});

teste("normalizarTendencia preserva velocidade ausente como aguardando", () => {
	const n = normalizarTendencia({ nivel: 12.91, velocidade_cm_h: null, velocidade_formatada: "Tendência aguardando próxima leitura" }, null);
	assert.equal(n.velocidade_cm_h, null);
	assert.equal(n.velocidade_formatada, "Tendência aguardando próxima leitura");
	assert.equal(n.tendencia, null);
});

console.log(`\n${passaram} testes da faixa da cota passaram.`);
