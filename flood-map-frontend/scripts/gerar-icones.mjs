import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const raiz = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const origem = join(raiz, 'assets-src');

// APK de teste do widget publicado em /widget: o build só materializa o
// arquivo se o SHA-256 decodificado for exatamente o anunciado na página.
// Se o APK mudar, a página (versão + hash) e esta constante mudam juntas.
export const APK_WIDGET = {
  nome: 'nacota-widget-prototipo.apk',
  versao: '0.1.4-prototipo',
  versionCode: 5,
  bytes: 1078801,
  sha256: 'ba75cb990a34588e48c5c7b3de0b416322a6a56a8803fa75d189ce8a88398165',
};

function validarImagem(nome, dados) {
  const png = dados.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]));
  const jpeg = dados[0] === 0xff && dados[1] === 0xd8 && dados[2] === 0xff;

  if ((nome.endsWith('.png') && !png) || (nome.endsWith('.jpg') && !jpeg)) {
    throw new Error(`Asset de marca inválido após decodificar: ${nome}`);
  }
}

function validarWidget(nome, dados) {
  if (nome.endsWith('.png')) {
    validarImagem(nome, dados);
    return;
  }
  if (nome === APK_WIDGET.nome) {
    // APK é um ZIP: assinatura local PK\x03\x04.
    const zip = dados.subarray(0, 4).equals(Buffer.from([0x50, 0x4b, 0x03, 0x04]));
    const sha256 = createHash('sha256').update(dados).digest('hex');
    if (!zip || dados.length !== APK_WIDGET.bytes || sha256 !== APK_WIDGET.sha256) {
      throw new Error(
        `APK do widget não confere com o anunciado em /widget ` +
        `(bytes ${dados.length}/${APK_WIDGET.bytes}, sha256 ${sha256})`
      );
    }
    return;
  }
  throw new Error(`Asset de widget inesperado: ${nome}`);
}

function decodificar(caminho) {
  const base64 = readFileSync(caminho, 'utf8').replace(/\s/g, '');
  return Buffer.from(base64, 'base64');
}

export function escreverIcones(destino = join(raiz, 'dist')) {
  mkdirSync(destino, { recursive: true });

  for (const arquivo of readdirSync(origem).filter((nome) => nome.endsWith('.b64')).sort()) {
    const nome = arquivo.slice(0, -4);
    const dados = decodificar(join(origem, arquivo));
    validarImagem(nome, dados);
    writeFileSync(join(destino, nome), dados);
  }

  // Página /widget: mockups do desenho + APK de teste, servidos em
  // /widget/<arquivo>. Mesmo transporte textual dos assets de marca.
  const origemWidget = join(origem, 'widget');
  if (existsSync(origemWidget)) {
    const destinoWidget = join(destino, 'widget');
    mkdirSync(destinoWidget, { recursive: true });
    for (const arquivo of readdirSync(origemWidget).filter((nome) => nome.endsWith('.b64')).sort()) {
      const nome = arquivo.slice(0, -4);
      const dados = decodificar(join(origemWidget, arquivo));
      validarWidget(nome, dados);
      writeFileSync(join(destinoWidget, nome), dados);
    }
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
