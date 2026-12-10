import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const raiz = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const origem = join(raiz, 'assets-src');

function validarImagem(nome, dados) {
  const png = dados.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]));
  const jpeg = dados[0] === 0xff && dados[1] === 0xd8 && dados[2] === 0xff;

  if ((nome.endsWith('.png') && !png) || (nome.endsWith('.jpg') && !jpeg)) {
    throw new Error(`Asset de marca inválido após decodificar: ${nome}`);
  }
}

export function escreverIcones(destino = join(raiz, 'dist')) {
  mkdirSync(destino, { recursive: true });

  for (const arquivo of readdirSync(origem).filter((nome) => nome.endsWith('.b64')).sort()) {
    const nome = arquivo.slice(0, -4);
    const base64 = readFileSync(join(origem, arquivo), 'utf8').replace(/\s/g, '');
    const dados = Buffer.from(base64, 'base64');
    validarImagem(nome, dados);
    writeFileSync(join(destino, nome), dados);
  }
}

// Os binários de marca são versionados como texto base64 em assets-src e
// materializados no dist durante o build. Isso evita que o transporte de
// arquivos textuais grave o base64 literal dentro de arquivos .png/.jpg.
export function gerarIcones() {
  return {
    name: 'gerar-icones-nacota',
    apply: 'build',
    closeBundle() {
      escreverIcones();
    },
  };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  escreverIcones(process.argv[2] ? resolve(process.argv[2]) : undefined);
}
