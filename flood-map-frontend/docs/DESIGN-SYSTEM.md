# Na Cota — design system (Vitrino, 13/12/2026)

Direção: **régua do rio com sotaque jovem**. O principal é o mapa com a
cota: `/` abre direto no mapa, com selo da cota e legenda sobre ele; o
guia editorial vive em `/portal`.

## Tokens (`src/styles/nacota.css`)

Papel quente `#f6f1e3`, branco `#fffdf4`, tinta de rio `#04303f`,
verde-rio `#0b7a6b`, lima de destaque `#d8f651`, filete em latão
`#b98a2f`. Situação é cor semântica fixa: Normal `#177245`, Atenção
`#a85b06`, Alerta `#bc4309`, Inundação `#b42318`.

## Tipografia

Plus Jakarta Sans embutida (licença OFL em `public/fonts/`), hierarquia
por peso, números tabulares. IBM Plex Mono só em código/identificador.
Sem fonte de sistema, sem pedido a serviço externo.

## Regras

- Sem gradiente, vidro fosco, emoji-ícone, grade de cards idênticos com
  sombra, badge em pílula ou azul de template.
- Régua de limiares segmentada sólida (15/17/19), pin da cota em lima.
- Situação em texto com canto quase reto e marcador lateral.
- Um botão primário por tela; sombra curta e seca quando houver.
- Mapa e cota sempre juntos: selo sobre o mapa reflete leitura oficial
  ou simulação declarada; sem leitura, nenhum número inventado.
- Legenda do mapa: sem bloqueio conhecido, trecho incerto (±1,0 m),
  bloqueado neste nível, sem dado de cota. Nunca "100% segura".
- Convite de instalação e cookies nunca cobrem mapa e cota na abertura;
  instalação não promete alerta.
- Não muda: limiares 15/17/19, pico 33,67 m, incerteza ±1,0 m, fonte
  ANA/SGB 86879300 e idade sempre visíveis, busca/rotas livres, anúncio
  fora de Alerta/Inundação, alerta ativo na troca de situação
  (15/17/19 m e saída), sem promessa de instantaneidade.

## Telas completadas (13/12/2026, segunda rodada)
Clima, login/cadastro, perfil, Sobre, Privacidade, Termos, banners e admin
no mesmo sistema: folha `.nc-folha` (branco quente, borda tinta, filete em
latão no topo, sombra curta seca), aba ativa em bloco lima com borda tinta,
ação primária lima, campos com borda tinta e foco lima, temperatura em
número grande extrabold. Tokens `nc-*` no Tailwind espelham as variáveis
CSS. Sem dado de clima, mostra-se "—", nunca número inventado; cópia de
alerta declara troca de situação e saída das cotas, depende da
leitura oficial e da permissão do aparelho, e sem promessa de WhatsApp.

## Arquitetura da tela do mapa (13/12/2026, Vitrino + Letreiro)
Regra: um número, uma situação, um mapa, uma ação. Mapa é o
protagonista (tela cheia); topo só com busca fina ("Buscar rua, bairro
ou destino") e GPS/legenda flutuantes à direita. A cota aparece uma
única vez, na faixa inferior recolhida (nível, situação/distância ao
limiar, fonte e idade); toque ou arrasto abre Detalhes com régua,
tendência, clima e referência histórica. Rotas e Simular são gavetas
de tarefa sobre o mapa, menores que meia tela quando possível.
Cookies compactos acima da faixa, nunca cobrindo mapa nem cota.
