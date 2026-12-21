// Regressão 21/12/2026: residência em Teutônia (Rua Guilherme
// Trennepohl, 766, CEP 95890-000) puxou cota de 41 m. Causa: CEP
// genérico virava busca "Teutônia", casava com a Rua Teutonia de
// Estrela e a coordenada errada herdava a cota dela. Fora da malha
// calibrada (Lajeado/Estrela) o resultado é "sem dado", nunca número.
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import {
  buscarDestinosCalibrados,
  estimarCotaTerreno,
} from "../src/services/locaisLajeado.js";

let passaram = 0;
const teste = async (nome, fn) => {
  await fn();
  passaram++;
  console.log(`ok - ${nome}`);
};

// Rua Teutonia (Estrela) e uma rua de Lajeado, com segmentos calibrados.
const ruasFixture = [
  {
    nome: "Rua Teutonia", cidade: "estrela", bairro: "Boa União",
    latitude_inicio: -29.4817, longitude_inicio: -51.9506,
    coordenadas_json: JSON.stringify([
      { coords: [[-29.4817, -51.9506], [-29.4803, -51.9501]], cota: 39.32 },
    ]),
  },
  {
    nome: "Rua Teutonia", cidade: "lajeado",
    latitude_inicio: -29.4803, longitude_inicio: -51.9501,
    coordenadas_json: JSON.stringify([
      { coords: [[-29.4803, -51.9501], [-29.4795, -51.9495]], cota: 39.07 },
    ]),
  },
  {
    nome: "Rua Guilherme Kreutz", cidade: "lajeado", bairro: "Florestal",
    latitude_inicio: -29.4547, longitude_inicio: -51.9723,
    coordenadas_json: JSON.stringify([
      { coords: [[-29.4547, -51.9723], [-29.4537, -51.9713]], cota: 41.54 },
    ]),
  },
];

// Photon simulado: endereço real em Teutônia; estabelecimentos vazios.
const fetchOriginal = globalThis.fetch;
globalThis.fetch = async (url) => {
  const u = String(url);
  if (u.includes("photon.komoot.io")) {
    const q = decodeURIComponent(u);
    const features = /Trennepohl/i.test(q)
      ? [{
          type: "Feature",
          properties: {
            name: "", street: "Rua Guilherme Trennepohl", housenumber: "766",
            city: "Teutônia", state: "Rio Grande do Sul", countrycode: "BR",
            type: "house", osm_value: "house",
          },
          geometry: { type: "Point", coordinates: [-51.805, -29.448] },
        }]
      : [];
    return { ok: true, json: async () => ({ type: "FeatureCollection", features }) };
  }
  return { ok: true, json: async () => [] };
};

try {
  await teste("cidade declarada fora da cobertura nunca recebe cota", () => {
    // Ponto sobre a Rua Teutonia de Estrela, mas endereço declarado em Teutônia.
    assert.equal(
      estimarCotaTerreno(-29.4817, -51.9506, "Rua Guilherme Trennepohl, 766", ruasFixture, "Teutônia"),
      null
    );
    assert.equal(
      estimarCotaTerreno(-29.448, -51.805, "Rua Guilherme Trennepohl, 766", ruasFixture, "Teutônia"),
      null
    );
  });

  await teste("dentro da cobertura segue funcionando", () => {
    const cota = estimarCotaTerreno(-29.4817, -51.9506, "Rua Teutonia", ruasFixture, "Estrela");
    assert.ok(cota !== null && cota > 38 && cota < 40, `cota inesperada: ${cota}`);
  });

  await teste("busca com cidade de Teutônia não casa com Rua Teutonia local", async () => {
    const res = await buscarDestinosCalibrados(
      "Rua Guilherme Trennepohl, 766, Teutônia", ruasFixture
    );
    assert.ok(res.length > 0, "endereço real de Teutônia deve ser encontrado");
    for (const r of res) {
      assert.equal(r.cota, null, `cota herdada indevida: ${JSON.stringify(r)}`);
      assert.notEqual(r.fonte, "local-rua", "rua local não é endereço de Teutônia");
    }
    assert.equal(res[0].cidade, "teutonia");
    assert.ok(Math.abs(res[0].coords[0] - -29.448) < 0.01, "coordenada é a de Teutônia");
  });

  await teste("homônima dentro da cobertura continua achando a rua certa", async () => {
    const res = await buscarDestinosCalibrados("Rua Teutonia, Estrela", ruasFixture);
    assert.ok(res.some((r) => r.cidade === "estrela"), JSON.stringify(res));
  });

  await teste("CEP genérico não busca pelo nome da cidade (formulário da casa)", async () => {
    const fonte = await readFile(new URL("../src/components/MapaInterativo.jsx", import.meta.url), "utf8");
    assert.ok(fonte.includes("CEP genérico (sem logradouro"), "trava do CEP genérico presente");
    assert.ok(fonte.includes("if (data.logradouro)"), "só busca coordenada com logradouro");
    assert.ok(fonte.includes("casaCidade || null"), "cota calculada com a cidade declarada");
  });
} finally {
  globalThis.fetch = fetchOriginal;
}

console.log(`\n${passaram} testes de cobertura de cota passando`);
