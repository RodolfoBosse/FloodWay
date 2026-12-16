# Operação do Na Cota (P0/P1 da auditoria production-ready)

## Backup do KV
- Cron diário 03:17 (`/api/cron/aquecer-cota?tarefa=backup`, só CRON_SECRET;
  consolidado no cron do aquecedor pelo teto de funções do Hobby) grava snapshot
  das chaves do ambiente no próprio KV, retenção de 7 dias, checksum SHA-256.
  Sessões e rate-limit fora do snapshot.
- Restaurar: `POST /api/cron/aquecer-cota?tarefa=backup&id=AAAA-MM-DD` (dry-run) e, conferido,
  `&confirmar=1`. Nunca restaura chave de outro ambiente.
- Limite honesto: snapshot no mesmo KV não protege contra perda da conta/
  banco. Exportar um snapshot para fora (baixar e guardar) é passo manual
  periódico do Rodolfo até existir destino externo automatizado.

## Monitor externo
- Apontar um monitor gratuito (ex.: UptimeRobot, 5 min) para
  `GET https://flood-way.vercel.app/api/saude` com alerta por e-mail/app.
  200 = KV ok + leitura até 120 min; 503 = degradado (monitor avisa).
- Cadastro do monitor é manual (conta do Rodolfo); o endpoint já está pronto.

## Consentimento
- Analytics/AdSense só carregam após aceitar no banner. Recusa ou nenhuma
  escolha = nenhum script do Google.

## Teto de abuso
- Rate limit persistente por IP (hash, sem guardar IP) + teto global diário
  nas rotas caras (montante/histórico/telemetria). 429 com Retry-After.

## Rollback
- Deploy ruim: Vercel → Deployments → promover o anterior (1 min).
  Dado gravado no KV não volta com rollback de código: usar o snapshot.
