/** Apresentação honesta da rota (batelada 23/12/2026, itens 2, 3, 6, 8):
 * verde só rota segura verificada; Google sempre avisa recálculo e some
 * quando a rota cruza bloqueio; waypoints até 8 distribuídos por distância. */
import {
	dependeSemAuditoria,
	nivelApresentacaoRota,
	rotuloApresentacaoRota,
	notasApresentacaoRota,
	navegacaoExterna,
	waypointsGoogle,
	urlGoogleMaps,
} from "../src/components/rotaApresentacao.js";

let passou = 0, falhou = 0;
const ok = (n, c) => { c ? passou++ : falhou++; console.log(`${c ? "ok" : "FALHOU"} - ${n}`); };

// Item 2/6: segura + foraCobertura ou classe C nunca é verde
ok("ok verificada é segura", nivelApresentacaoRota({ status: "ok", segura: true }) === "segura");
ok("ok fora de cobertura rebaixa", nivelApresentacaoRota({ status: "ok", segura: true, foraCobertura: true }) === "atencao");
ok("ok dependeClasseC rebaixa", nivelApresentacaoRota({ status: "ok", segura: true, dependeClasseC: true }) === "atencao");
ok("ok trechoSemAuditoria rebaixa", nivelApresentacaoRota({ status: "ok", segura: true, trechoSemAuditoria: true }) === "atencao");
ok("ok classePior C rebaixa", nivelApresentacaoRota({ status: "ok", segura: true, classePior: "C" }) === "atencao");
ok("campo ausente não inventa classe C", dependeSemAuditoria({ status: "ok", segura: true }) === false);
ok("incerta é atenção", nivelApresentacaoRota({ status: "incerta", segura: false }) === "atencao");
ok("externa cruzando bloqueio é bloqueio", nivelApresentacaoRota({ status: "externa", segura: false, cruzaBloqueio: true }) === "bloqueio");
ok("desatualizada não é verde", nivelApresentacaoRota({ status: "ok", segura: true, desatualizada: true }) === "atencao");
ok(
	"rótulo ok fora de cobertura declara acesso não verificado",
	rotuloApresentacaoRota({ status: "ok", foraCobertura: true }, "Sem bloqueio conhecido neste nível").includes("fora da área verificada"),
);
ok(
	"rótulo ok verificada mantém o do motor",
	rotuloApresentacaoRota({ status: "ok" }, "Sem bloqueio conhecido neste nível") === "Sem bloqueio conhecido neste nível",
);

// Item 8 + nota classe C
ok("rota da malha declara mão única/conectores", notasApresentacaoRota({ status: "ok" }).some((n) => n.includes("mão única")));
ok("externa não declara mão única (OSRM respeita)", !notasApresentacaoRota({ status: "externa" }).some((n) => n.includes("mão única")));
ok("classe C ganha nota própria", notasApresentacaoRota({ status: "ok", dependeClasseC: true }).some((n) => n.includes("sem auditoria")));

// Item 3: botão sempre avisa recálculo; externa cruzando bloqueio some
ok("segura também avisa recálculo", navegacaoExterna({ status: "ok", segura: true }).rotulo.includes("recalcula"));
ok("ilhada avisa ponto seco + recálculo", navegacaoExterna({ status: "destino-ilhado" }).rotulo.includes("ponto seco"));
ok("externa cruzando bloqueio não oferece navegação", navegacaoExterna({ status: "externa", cruzaBloqueio: true }).permitida === false);
ok("externa sem cruzar oferece com aviso", navegacaoExterna({ status: "externa", cruzaBloqueio: false }).permitida === true);
ok("mesmo-ponto sem botão", navegacaoExterna({ status: "mesmo-ponto" }).permitida === false);
ok("desatualizada sem navegação", navegacaoExterna({ status: "ok", segura: true, desatualizada: true }).permitida === false);

// Waypoints: rota longa (~5 km em L) ganha 8, distribuídos e ordenados
const longa = [];
for (let i = 0; i <= 25; i++) longa.push([-29.46 + i * 0.001, -51.96]); // ~2,8 km norte
for (let i = 1; i <= 25; i++) longa.push([-29.435, -51.96 + i * 0.001]); // ~2,4 km leste
const wps = waypointsGoogle(longa);
ok("rota longa tem 8 waypoints", wps.length === 8);
ok("waypoints dentro do trajeto", wps.every(([lat, lon]) => lat >= -29.46 && lat <= -29.435 && lon >= -51.96 && lon <= -51.935));
const curta = [[-29.46, -51.96], [-29.459, -51.959], [-29.458, -51.958]]; // ~300 m
ok("rota curta tem poucos waypoints", waypointsGoogle(curta).length <= 1);
ok("sem coords, sem waypoint", waypointsGoogle(null).length === 0 && waypointsGoogle([]).length === 0);
const url = urlGoogleMaps(longa[0], longa[longa.length - 1], longa);
ok("URL com origem+8+destino", url.split("/dir/")[1].split("/@")[0].split("/").length === 10);
ok("URL curta (< 2048)", url.length < 2048);

console.log(`\n${passou} passaram, ${falhou} falharam`);
process.exit(falhou ? 1 : 0);
