/**
 * Testes do Céu de instrumento (node tests/clima-ceu.test.mjs).
 * Honestidade: is_day dia/noite, códigos WMO completos (nevoeiro não vira
 * chuva), desconhecido -> neutro (nunca "Chuvoso"), sem dado explícito,
 * carimbo real, veredito por estado, chuva anima só com precipitação
 * real > 0, congelamento em Atenção+/INMET, barra de mm, agulha de
 * vento e reduced-motion no CSS. Sem canvas, sem flash.
 */
import assert from "node:assert";
import { readFileSync } from "node:fs";
import {
	descreverCodigoClima,
	carimboAtualizado,
	vereditoClima,
	cenaCeu,
	linhasDeChuva,
	larguraBarraMm,
	direcaoVento,
	rotulosChuvaCard,
	legendaSatelite,
	textoAtualizacaoSatelite,
} from "../src/services/climaCeu.js";
import { urlClimaBacia, horarioDadoBacia, analisarClimaBacia } from "../src/services/climaBacia.js";

let passaram = 0;
const teste = (nome, fn) => {
	fn();
	passaram++;
	console.log(`ok - ${nome}`);
};

teste("is_day: pedido na mesma chamada (current e hourly)", () => {
	const url = urlClimaBacia();
	assert.match(url, /current=[^&]*\bis_day\b/);
	assert.match(url, /hourly=[^&]*\bis_day\b/);
});

teste("is_day: céu limpo de dia é sol, à noite é lua (nunca sol à noite)", () => {
	assert.equal(descreverCodigoClima(0, 1).icone, "sol");
	assert.equal(descreverCodigoClima(0, 0).icone, "lua");
	assert.match(descreverCodigoClima(0, 0).rotulo, /noite/);
	assert.equal(descreverCodigoClima(2, 1).icone, "nuvem-sol");
	assert.equal(descreverCodigoClima(2, 0).icone, "nuvem-lua");
	// Sem is_day conhecido não chuta dia: ícone neutro.
	assert.equal(descreverCodigoClima(0, undefined).icone, "neutro");
	assert.equal(descreverCodigoClima(0, null).icone, "neutro");
	// Resumo diário é diurno por definição.
	assert.equal(descreverCodigoClima(0, "dia").icone, "sol");
});

teste("códigos: nevoeiro é nevoeiro, nunca chuva", () => {
	for (const code of [45, 48]) {
		const d = descreverCodigoClima(code, 1);
		assert.equal(d.chave, "nevoeiro");
		assert.equal(d.icone, "nevoeiro");
		assert.equal(d.precipitante, false);
	}
});

teste("códigos: tabela WMO completa mapeada", () => {
	const esperado = {
		1: "quase-limpo", 3: "nublado", 51: "garoa", 56: "garoa-gelada",
		61: "chuva", 65: "chuva-forte", 66: "chuva-gelada", 71: "neve",
		77: "neve", 80: "pancadas", 82: "pancadas-fortes", 85: "pancadas-neve",
		95: "tempestade", 96: "tempestade-granizo", 99: "tempestade-granizo",
	};
	for (const [code, chave] of Object.entries(esperado)) {
		assert.equal(descreverCodigoClima(Number(code), 1).chave, chave, `código ${code}`);
	}
});

teste("código desconhecido/ausente: fallback neutro, nunca Chuvoso", () => {
	for (const code of [4, 42, 100, -1, null, undefined, "chuva", NaN]) {
		const d = descreverCodigoClima(code, 1);
		assert.equal(d.icone, "neutro", `código ${code}`);
		assert.notEqual(d.rotulo, "Chuvoso");
		assert.equal(d.precipitante, false);
	}
});

teste("sem dado: cena sem-dado, sem animação e sem chuva fingida", () => {
	const cena = cenaCeu({ codigo: null, isDay: null, precipitacaoMm: null, ventoKmh: null });
	assert.equal(cena.tema, "sem-dado");
	assert.equal(cena.animacao, null);
	assert.equal(cena.intensidadeChuva, 0);
	assert.equal(linhasDeChuva(0), 0);
});

teste("carimbo: horário real do dado; inválido não inventa", () => {
	assert.equal(carimboAtualizado("2026-12-22T09:15"), "atualizado às 09:15");
	assert.equal(carimboAtualizado("2026-12-22T23:45:00"), "atualizado às 23:45");
	for (const t of [null, undefined, "", "ontem", "2026-12-22T25:99"]) {
		assert.equal(carimboAtualizado(t), null, String(t));
	}
});

teste("veredito: seco aqui, chuva nas cabeceiras", () => {
	const v = vereditoClima({ chuvaLocalMm: 1.2, chuvaCabeceirasMm: 48 });
	assert.equal(v.chave, "seco-aqui-chuva-cabeceiras");
	assert.match(v.texto, /cabeceiras/);
	assert.match(v.texto, /pode virar rio aqui/);
	assert.match(v.texto, /48,0 mm/);
});

teste("veredito: seco nos dois, sem dizer 'sem risco'", () => {
	const v = vereditoClima({ chuvaLocalMm: 0, chuvaCabeceirasMm: 3 });
	assert.equal(v.chave, "seco-seco");
	assert.doesNotMatch(v.texto.toLowerCase(), /sem risco/);
	assert.match(v.texto, /quem diz a cota/i);
});

teste("veredito: chuva aqui e chuva nos dois", () => {
	assert.equal(vereditoClima({ chuvaLocalMm: 30, chuvaCabeceirasMm: 2 }).chave, "chuva-aqui");
	const ambos = vereditoClima({ chuvaLocalMm: 30, chuvaCabeceirasMm: 60 });
	assert.equal(ambos.chave, "chuva-nos-dois");
	assert.doesNotMatch(ambos.texto.toLowerCase(), /sem risco|chega às|chegará/);
});

teste("veredito: sem dado declara, não chuta", () => {
	for (const entrada of [{}, { chuvaLocalMm: null, chuvaCabeceirasMm: 50 }, { chuvaLocalMm: 0, chuvaCabeceirasMm: null }]) {
		const v = vereditoClima(entrada);
		assert.equal(v.chave, "sem-dado");
		assert.match(v.texto, /Sem dado/);
	}
});

teste("chuva anima só com precipitação real > 0, nunca por probabilidade", () => {
	// Código de chuva mas 0 mm medidos: tema chuva estático, sem linhas.
	const seco = cenaCeu({ codigo: 63, isDay: 1, precipitacaoMm: 0, ventoKmh: 5 });
	assert.equal(seco.tema, "chuva");
	assert.equal(seco.animacao, null);
	assert.equal(seco.intensidadeChuva, 0);
	// Precipitação real: anima, intensidade proporcional aos mm.
	const fraco = cenaCeu({ codigo: 61, isDay: 1, precipitacaoMm: 0.5, ventoKmh: 5 });
	const forte = cenaCeu({ codigo: 65, isDay: 1, precipitacaoMm: 5, ventoKmh: 5 });
	assert.equal(fraco.animacao, "chuva");
	assert.ok(forte.intensidadeChuva > fraco.intensidadeChuva);
	assert.ok(linhasDeChuva(forte.intensidadeChuva) > linhasDeChuva(fraco.intensidadeChuva));
	// Probabilidade não é entrada da cena: céu limpo com prob alta não anima.
	assert.equal(cenaCeu({ codigo: 0, isDay: 1, precipitacaoMm: 0, ventoKmh: 5 }).animacao, null);
});

teste("congelamento: Atenção/Alerta/Inundação e INMET voltam ao sóbrio", () => {
	for (const nivelRioM of [15, 17.2, 19, 24]) {
		const cena = cenaCeu({ codigo: 65, isDay: 1, precipitacaoMm: 4, ventoKmh: 40, nivelRioM });
		assert.equal(cena.tema, "sobrio", `nível ${nivelRioM}`);
		assert.equal(cena.animacao, null);
		assert.equal(cena.congelada, true);
	}
	const inmet = cenaCeu({ codigo: 0, isDay: 1, precipitacaoMm: 0, ventoKmh: 5, nivelRioM: 12, alertaInmetAtivo: true });
	assert.equal(inmet.tema, "sobrio");
	assert.equal(inmet.congelada, true);
	// Abaixo de Atenção e sem INMET, a cena vive.
	assert.equal(cenaCeu({ codigo: 3, isDay: 1, precipitacaoMm: 0, ventoKmh: 5, nivelRioM: 14.99 }).tema, "nublado");
});

teste("temas: nublado grafite deriva, noite lua, vento fluxo, limpo dia", () => {
	assert.deepEqual(
		(({ tema, animacao }) => ({ tema, animacao }))(cenaCeu({ codigo: 3, isDay: 1, precipitacaoMm: 0, ventoKmh: 5 })),
		{ tema: "nublado", animacao: "nuvens" }
	);
	assert.equal(cenaCeu({ codigo: 0, isDay: 0, precipitacaoMm: 0, ventoKmh: 5 }).tema, "noite");
	assert.equal(cenaCeu({ codigo: 0, isDay: 1, precipitacaoMm: 0, ventoKmh: 5 }).tema, "limpo-dia");
	const vento = cenaCeu({ codigo: 2, isDay: 1, precipitacaoMm: 0, ventoKmh: 38 });
	assert.equal(vento.tema, "vento");
	assert.equal(vento.animacao, "fluxo");
	// Tempestade não tem flash: mesma animação de chuva, tema próprio.
	assert.equal(cenaCeu({ codigo: 95, isDay: 1, precipitacaoMm: 2, ventoKmh: 20 }).tema, "tempestade");
});

teste("barra de mm: proporcional, sem dado sem barra, zero é zero", () => {
	assert.equal(larguraBarraMm(20, 40), 50);
	assert.equal(larguraBarraMm(40, 40), 100);
	assert.equal(larguraBarraMm(0, 40), 0);
	assert.equal(larguraBarraMm(null, 40), null);
	assert.ok(larguraBarraMm(0.4, 40) >= 4); // visível sem exagerar
});

teste("agulha de vento: aponta de onde vem, rótulo confere", () => {
	assert.deepEqual(direcaoVento(0), { rotulo: "N", grausAgulha: 0 });
	assert.deepEqual(direcaoVento(45), { rotulo: "NE", grausAgulha: 45 });
	assert.deepEqual(direcaoVento(180), { rotulo: "S", grausAgulha: 180 });
	assert.deepEqual(direcaoVento(270), { rotulo: "O", grausAgulha: 270 });
	assert.equal(direcaoVento(360).rotulo, "N");
	assert.equal(direcaoVento(null), null);
});

teste("CSS: reduced-motion desliga a cena; sem canvas/flash no modal", () => {
	const css = readFileSync(new URL("../src/styles/nacota.css", import.meta.url), "utf8");
	const blocoReduzido = css.slice(css.lastIndexOf("@media (prefers-reduced-motion:reduce)")); assert.match(blocoReduzido, /\.nc-ceu--anim-chuva \.nc-ceu-gota/); assert.match(blocoReduzido, /animation:none!important/);
	assert.match(css, /\.nc-ceu--nublado\{background:#33413d\}/);
	assert.match(css, /\.nc-ceu--noite\{background:#03222e\}/);
	const modal = readFileSync(new URL("../src/components/mobile/PrevisaoClimaModal.jsx", import.meta.url), "utf8");
	assert.doesNotMatch(modal, /<canvas|Chuvoso/);
	assert.match(modal, /nc-ceu--\$\{cena\.tema\}/);
	assert.match(modal, /veredito\.texto/);
	assert.match(modal, /carimbo/);
	assert.match(modal, /Sem dado de clima agora/);
});

teste("rótulos de chuva do card: agora x hoje, sem confundir com 7 dias", () => {
	// Caso real de 22/12/2026: 0 mm no momento, 11,8 mm previstos no dia.
	assert.deepEqual(rotulosChuvaCard({ chuvaAgoraMm: 0, chuvaHojeMm: 11.8 }), {
		rotuloAgora: "Chuva agora",
		valorAgora: "0,0 mm",
		rotuloHoje: "Chuva hoje",
		valorHoje: "11,8 mm previstos",
	});
	// Sem dado nunca vira zero fingido, em nenhuma das duas medidas.
	const sem = rotulosChuvaCard({ chuvaAgoraMm: null, chuvaHojeMm: undefined });
	assert.equal(sem.valorAgora, "sem dado");
	assert.equal(sem.valorHoje, "sem dado");
	// Modal usa os rótulos separados e o total do dia (daily[0]).
	const modal = readFileSync(new URL("../src/components/mobile/PrevisaoClimaModal.jsx", import.meta.url), "utf8");
	assert.match(modal, /rotulosChuvaCard/);
	assert.match(modal, /chuvaCard\.rotuloAgora/);
	assert.match(modal, /chuvaCard\.rotuloHoje/);
	assert.match(modal, /daily\.precipitation_sum\[0\]/);
	assert.doesNotMatch(modal, /<span>Chuva<\/span>/);
});


teste("cabeceiras: barra de mm, maior ponto e carimbo do dado", () => {
	// Carimbo vem do horário real da chamada em lote; sem ponto, null.
	assert.equal(horarioDadoBacia({ lajeado: { current: { time: "2026-12-22T10:15" } } }), "2026-12-22T10:15");
	assert.equal(horarioDadoBacia(null), null);
	assert.equal(horarioDadoBacia({ lajeado: null }), null);
	// Maior ponto do selo é o das sub-bacias com mais mm hoje+amanhã.
	const dados = {};
	for (const id of ["santa-tereza", "guapore", "serafina-correa", "arvorezinha"]) {
		dados[id] = { daily: { precipitation_sum: [1, 1, 0, 0, 0, 0, 0] } };
	}
	dados["guapore"] = { daily: { precipitation_sum: [20, 25, 0, 0, 0, 0, 0] } };
	const analise = analisarClimaBacia(dados);
	assert.equal(analise.selo.maior.id, "guapore");
	assert.equal(analise.selo.maior.prox48h, 45);
	// Barra proporcional na mesma escala; sem dado, sem barra.
	assert.equal(larguraBarraMm(45, 45), 100);
	assert.equal(larguraBarraMm(null, 45), null);
	const modal = readFileSync(new URL("../src/components/mobile/PrevisaoClimaModal.jsx", import.meta.url), "utf8");
	assert.match(modal, /maiorMmCabeceiras/);
	assert.match(modal, /maior rio acima/);
	assert.match(modal, /carimboCabeceiras/);
	assert.match(modal, /horarioDadoBacia\(dadosClimaBacia\)/);
});

teste("satélite: legenda por camada, carimbo honesto e estado sem imagem", () => {
	assert.match(legendaSatelite("EXTENT3"), /raios detectados/);
	assert.match(legendaSatelite("EXTENT3"), /tempestade ativa/);
	assert.match(legendaSatelite("GEOCOLOR"), /Nuvens/);
	assert.notEqual(legendaSatelite("EXTENT3"), legendaSatelite("GEOCOLOR"));
	// Nunca finge imagem "de agora": cadência da fonte + hora do aparelho.
	const texto = textoAtualizacaoSatelite(new Date(2026, 11, 22, 10, 5));
	assert.match(texto, /mais recente da NOAA/);
	assert.match(texto, /carregada neste aparelho às 10:05/);
	assert.doesNotMatch(textoAtualizacaoSatelite(null), /carregada/);
	const modal = readFileSync(new URL("../src/components/mobile/PrevisaoClimaModal.jsx", import.meta.url), "utf8");
	assert.match(modal, /Sem imagem do satélite agora/);
	assert.match(modal, /Tentar de novo/);
	assert.match(modal, /onError=/);
	assert.match(modal, /legendaSatelite\(camadaSatelite\)/);
	assert.match(modal, /textoAtualizacaoSatelite\(sateliteEstado\.carregadaEm\)/);
});

console.log(`\n${passaram} testes do céu de instrumento passaram.`);
