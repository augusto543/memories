# Armazenamento, mídias e desempenho — publicação

Esta etapa otimiza **apenas os envios novos**. Nenhuma foto antiga é apagada, sobrescrita ou convertida. Nada é apagado automaticamente. O limite de armazenamento dos planos passa a ser **calculado e exibido, mas não bloqueia envios**.

## 1. O que muda

| Área | Antes | Agora |
|---|---|---|
| Fotos de memórias | Enviadas como estavam; comprimidas só acima de 5 MB (2560 px, JPEG continuava JPEG) | Toda foto passa pelo navegador: WebP de até 1920 px, qualidade adaptativa (meta de 200–600 KB) e miniatura WebP de 400 px (meta de 15–50 KB) |
| Metadados EXIF/GPS | Mantidos em fotos abaixo de 5 MB | Removidos (a imagem é reencodada). Um arquivo só é mantido como está quando já é JPEG/WebP, tem até 1920 px, até 600 KB e **nenhum** EXIF |
| Validação | Tipo informado pelo navegador | Formato real pelos primeiros bytes (navegador e servidor), dimensões máximas (16.000 px por lado, 60 MP) e arquivo de entrada de até 40 MB |
| HEIC/HEIF/AVIF | Recusados | Aceitos quando o navegador consegue abrir (Safari no iPhone/Mac). Nos outros navegadores aparece uma mensagem explicando o que fazer |
| Transparência | — | PNG com transparência vira WebP com alfa. Sem suporte a WebP, vira PNG (nunca JPEG) |
| Fotos repetidas | Enviadas de novo | O SHA-256 do arquivo original é comparado **só dentro do mesmo espaço**. Se a foto já existe, o arquivo é reaproveitado e um novo registro aponta para ele |
| Listas | Imagem principal assinada, passando pelo otimizador do Next | Miniaturas nos cartões pequenos da Home e na edição de fotos. Imagens do Storage com `unoptimized` (já chegam em WebP, e a URL assinada muda a cada visita) |
| Vídeos de cápsulas | Envio simples (XHR) | Envio **retomável** (TUS) acima de 6 MB, pôster gerado no navegador e limite de duração conferido antes do envio |
| Fotos de cápsulas | Sem miniatura | Miniatura com as mesmas regras de acesso do arquivo |
| Exclusões | Lógicas, sem restauração | Lixeira por espaço (`/spaces/{id}/trash`) com restauração por 30 dias |
| Uso de armazenamento | Só cápsulas contavam | Tela "Armazenamento" em cada espaço: uso real por categoria, limite do plano, alertas em 75/90/100% e maiores fotos |

O texto sobre a otimização aparece perto dos seletores de foto: *"As fotos são otimizadas para a web (até 1920 px, sem dados de localização). O arquivo original não é guardado."*

### Parâmetros

Os números do app ficam em `src/lib/media/config.ts`. Os limites por plano ficam na tabela `public.plans`:

| Chave | Gratuito | Premium | Premium Plus |
|---|---|---|---|
| `storage_mb` | 2.048 (2 GB) | 20.480 (20 GB) | 102.400 (100 GB) |
| `storage_enforced` | 0 | 0 | 0 |
| `video_max_seconds` | 300 | 900 | 1.800 |
| `audio_max_seconds` | 600 | 1.800 | 3.600 |
| `trash_retention_days` | 30 | 30 | 30 |
| `keep_originals` | 0 | 1 (reservado; ainda **não** implementado) | 1 (reservado) |

O plano Premium Plus foi criado só como configuração. Não existe pagamento, e nenhum espaço muda de plano sozinho.

## 2. Aplicar a migration

No **SQL Editor** do Supabase, rode o arquivo inteiro:

```
supabase/migrations/20261206120000_media_storage.sql
```

O arquivo roda numa única transação. Ele para sem mudar nada se `time_capsules` não existir (a migration anterior ainda não rodou) ou se `photos.thumb_path` já existir (esta migration já rodou). Depois:

```sql
notify pgrst, 'reload schema';
```

Confira:

```sql
select
  exists (select 1 from information_schema.columns where table_name = 'photos' and column_name = 'thumb_path') as fotos_ok,
  exists (select 1 from information_schema.columns where table_name = 'time_capsule_items' and column_name = 'processing_status') as capsulas_ok,
  (select count(*) from public.plans) = 3 as planos_ok,
  (select bool_and(not public) from storage.buckets where id in ('memories-photos', 'capsule-media')) as buckets_privados,
  (select count(*) from public.photos where size_bytes is null) as fotos_sem_tamanho;
```

As quatro primeiras colunas devem ser `true`. `fotos_sem_tamanho` conta registros cujo arquivo não foi encontrado no Storage. Isso é só informativo: nada é apagado.

A migration **preenche o tamanho** das fotos antigas lendo os metadados do Storage. É somente leitura dos arquivos: nenhum deles é tocado.

### Configurações do Supabase

- **Storage → Settings → Upload file size limit**: pelo menos 50 MB, que é o limite do bucket `capsule-media`.
- **Envio retomável (TUS)**: vem ativo por padrão no endpoint `/storage/v1/upload/resumable`. Os blocos têm 6 MB, como o Supabase exige. Não é preciso configurar nada.
- Os buckets continuam **privados**. As policies foram recriadas com as mesmas regras, mais duas novidades:
  - a miniatura segue a leitura do arquivo principal;
  - quem enviou pode apagar o próprio envio que **não virou** memória ou conteúdo de cápsula (rascunho removido do formulário, envio cancelado).

## 3. Ordem de publicação

1. Rode a migration (seção 2).
2. Publique o app.

O código novo depende da migration: ele usa `thumb_path`, `find_space_photo_by_hash` e o novo retorno de `remove_capsule_item`.

O código **antigo** com o banco novo continua quase todo funcionando. A exceção é remover um item de cápsula: o arquivo deixaria de ser apagado do Storage, porque a função agora devolve uma lista. Por isso, publique o app logo depois da migration.

## 4. Lixeira e exclusão definitiva

- Memórias e fotos excluídas vão para a lixeira do espaço. Isso já era uma exclusão lógica e continua sendo; agora também se registra quem excluiu.
- **Restaurar**:
  - memória: só quem a criou;
  - foto: quem a enviou ou quem criou a memória.
  - O prazo é de 30 dias (`trash_retention_days`). O limite de 30 fotos por memória continua valendo.
- **Exclusão definitiva não foi implementada.** Depois do prazo, o item continua guardado e só deixa de poder ser restaurado pelo app. Apagar arquivos de vez depende da sua aprovação: veja a seção 6.

## 5. Limite por plano (quando quiser ativar)

Hoje o limite é calculado, aparece na tela e gera notificações em 75/90/100% (no máximo uma vez por mês por faixa), mas **não bloqueia**. Para ativá-lo em um plano (decisão sua):

```sql
update public.plans set limits = limits || '{"storage_enforced": 1}' where id = 'free';
```

Com o limite ativo, o servidor recusa:
- envio de foto pela policy do Storage e pelo trigger `enforce_photo_quota`;
- conteúdo de cápsula pelo trigger;
- reservas de envio grande pela função `reserve_storage`.

Para voltar atrás, troque `1` por `0`.

## 6. Auditoria de arquivos (somente leitura)

```powershell
$env:SUPABASE_URL="https://SEU-PROJETO.supabase.co"; $env:SUPABASE_SERVICE_ROLE_KEY="(cole aqui, só nesta janela)"; node scripts/storage-audit.mjs
```

- `--hours 48 --retention 30` ajusta os prazos.
- `--csv auditoria.csv` grava a lista. Ela contém caminhos privados: apague o arquivo depois de usar.
- `--inventory` mostra o inventário por tipo e tamanho.

A chave `service_role` **nunca** vai para `.env.local` com prefixo `NEXT_PUBLIC_`, para o código ou para a Vercel. A auditoria classifica cada arquivo:

| Classificação | Significado | Candidato a limpeza |
|---|---|---|
| `referenced` | Usado por memória, capa ou cápsula | Não |
| `trash_in_retention` | Na lixeira, ainda restaurável | Não |
| `trash_retention_expired` | Na lixeira além do prazo | Não (exige decisão explícita) |
| `draft_recent`, `upload_in_progress`, `capsule_upload_in_progress` | Envio recente sem registro | Não |
| `abandoned_upload`, `capsule_orphan` | Sem nenhuma referência há mais de 48 h | Sim (`eligible = true`) |

Nada é apagado pelo script nem pelo banco. Se decidir limpar os candidatos, faça isso pelo painel do Supabase **depois de um backup** (seção 7), começando por uma amostra pequena.

## 7. Backup

- **Banco**: no plano Free o Supabase não oferece backup diário restaurável pelo painel. Antes de qualquer limpeza, faça um dump:
  ```powershell
  supabase db dump --linked -f backup-$(Get-Date -Format yyyyMMdd).sql
  ```
  Nos planos pagos existem backups diários e restauração para um momento específico (PITR, add-on pago). Nada foi contratado.
- **Arquivos do Storage**: o backup do banco **não inclui os arquivos**. Para copiar os buckets, use a CLI:
  ```powershell
  supabase storage cp -r ss:///memories-photos ./backup-fotos --experimental
  ```
  Ou baixe pelo painel. Guarde a cópia fora do Supabase, por exemplo num disco externo ou num armazenamento seu.
- Frequência sugerida: mensal, e sempre antes de uma migration ou limpeza.

## 8. Fotos antigas (plano, sem migração destrutiva)

Rode o inventário:

```powershell
node scripts/storage-audit.mjs --inventory
```

Ele mostra quantas fotos estão acima de 600 KB e quanto espaço isso representa. A tela "Fotos que mais ocupam espaço" mostra o mesmo por espaço. Opções para depois, todas dependendo da sua aprovação:

1. **Só miniaturas** (recomendado primeiro). Gerar miniaturas de 400 px para as fotos antigas e gravar em `thumb_path`, sem tocar no arquivo original. Acelera as listas e não perde nada. Precisa de um processo com acesso de administração (script local com Node + sharp).
2. **Reotimizar as principais**. Criar uma **nova** versão WebP ao lado, apontar o registro para ela e manter o arquivo antigo até a conferência. Só depois, e com outra aprovação, remover os antigos.
3. Não fazer nada. As fotos antigas continuam funcionando; apenas carregam mais devagar nas listas (sem miniatura, a tela usa a principal).

## 9. Vídeos: conversão para H.264/AAC 720p

**Situação atual**: os vídeos são guardados **como enviados**, com `processing_status = 'ready'` e `transcoded = false`. O banco já tem os estados `pending_processing`, `processing`, `ready` e `failed`. Só a administração pode alterá-los, então um processador futuro se encaixa sem nova migration. Nenhum processamento falso foi simulado.

A infraestrutura atual não consegue converter vídeo: Vercel e Supabase Edge Functions têm limites de CPU e tempo, e o ffmpeg não roda lá. Opções, para sua decisão:

| Opção | Como funciona | Custo | Prós | Contras |
|---|---|---|---|---|
| **A. Manter como está** | Limite de 50 MB e de duração por plano | Nenhum | Zero risco | Vídeos 4K de celular ocupam mais |
| **B. Conversão no navegador** (ffmpeg.wasm / WebCodecs) | Converte antes de enviar | Nenhum em dinheiro | Sem servidor | Lento e pesado no celular (download de ~30 MB do ffmpeg.wasm), pode travar no iOS |
| **C. Processador próprio** (VPS pequena com ffmpeg) | Busca itens `pending_processing`, converte e atualiza | Mensalidade de uma VPS pequena (consulte o preço atual do provedor) | Controle total, custo fixo | Manutenção; guarda a chave de administração |
| **D. Serviço gerenciado** (Mux, Cloudflare Stream, AWS MediaConvert) | Envia o vídeo para o serviço | Cobrança por minuto armazenado/assistido (consulte as tabelas atuais) | Streaming adaptativo pronto | Custo variável; o vídeo sai do Supabase |

Recomendação: **A agora**. Reavalie com C quando os vídeos passarem a pesar na tela de armazenamento.

**Áudio**: as gravações pelo microfone já saem em Opus/AAC a 64 kbps, dentro da faixa de 48–96 kbps. Áudios enviados da galeria são guardados como estão.

## 10. Métricas (sem conteúdo)

Os eventos novos em `usage_events` guardam só números e rótulos técnicos, nunca nomes, textos, caminhos ou URLs:
- `upload_completed`
- `upload_failed` (com `reason`)
- `upload_resumed`
- `upload_deduplicated`
- `storage_viewed`
- `trash_restored`

Visões para a administração (sem acesso pelo app):

```sql
select * from public.storage_monthly_metrics order by month desc;   -- arquivos e bytes por mês e tipo
select * from public.photo_compression_metrics order by month desc; -- economia da otimização
select props->>'reason' motivo, count(*) from public.usage_events
where event = 'upload_failed' group by 1 order by 2 desc;             -- falhas de envio
```

## 11. Testes

```powershell
npm run test:media
```

Roda 22 testes do formato pelos bytes, das dimensões, da decisão de manter ou reencodar e dos passos de compressão.

```powershell
npm run test:db
```

Roda os testes de banco: espaços, cápsulas e mídia. A parte de mídia cobre metadados, deduplicação entre espaços, lixeira, policies de limpeza, cotas, alertas, privacidade das miniaturas de cápsulas, auditoria e métricas.

**Não automatizado** (conferir à mão depois de publicar):
- iPhone (Safari): foto HEIC da câmera, foto vertical (orientação), PNG com transparência, 10 fotos seguidas, vídeo de 1 minuto com Wi-Fi desligado no meio do envio e depois "tentar de novo".
- Android (Chrome): as mesmas fotos e um vídeo grande.
- Desktop: HEIC no Chrome deve mostrar a mensagem de formato.

## 12. Como desfazer

- **App**: publique a versão anterior. As colunas novas aceitam nulo, e o app antigo as ignora (veja a ressalva da seção 3).
- **Limite**: confira se `storage_enforced` está em 0 em todos os planos.
- **Banco**: a migration só acrescenta coisas. Para desfazer de vez seria preciso remover colunas, funções e policies. Não recomendamos fazer isso com dados novos já gravados (miniaturas e hashes se perderiam do registro, embora os arquivos continuassem no Storage).
