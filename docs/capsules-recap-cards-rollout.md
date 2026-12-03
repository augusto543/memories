# Home emocional, cápsulas do tempo, retrospectivas e cards — publicação

Esta etapa acrescenta quatro frentes sem apagar nem migrar dados existentes:

1. **Home emocional**: identidade do espaço (nome, capa, participantes, início da história e tempo juntos), resumo discreto, "Reviva", registro rápido, próximas datas, cápsulas e marcos recentes.
2. **Cápsulas do tempo**: "Para mim", "Para meu parceiro" e "Para nós", com contribuições secretas, mídia privada e abertura liberada pelo relógio do servidor.
3. **Retrospectivas e cards**: semana, mês, ano, período, aniversário de namoro, toda a história, viagem/lugar, memória especial, sonhos realizados, lugares e marcos, com um editor de cards de 10 modelos.
4. **Planos, limites e métricas**: estrutura de plano gratuito/premium e eventos de uso sem conteúdo íntimo. Ainda não há pagamento nem restrição nova.

## 1. Aplicar a migration

No **SQL Editor** do Supabase, rode o arquivo inteiro:

```
supabase/migrations/20261204120000_capsules_recap_home.sql
```

Ela roda numa única transação. Se `time_capsules` já existir, ela para sem mudar nada. Depois:

```sql
notify pgrst, 'reload schema';
```

Confira:

```sql
select
  to_regclass('public.time_capsules') is not null as capsulas,
  to_regclass('public.card_presets') is not null as presets,
  exists (select 1 from storage.buckets where id = 'capsule-media' and not public) as bucket_privado,
  (select count(*) from public.plans) = 2 as planos;
```

Tudo deve ser `true`.

**Limite de upload**: o bucket `capsule-media` aceita até 50 MB por arquivo (vídeos). Em *Storage → Settings*, o limite global do projeto precisa ser de pelo menos 50 MB. Se for menor, vídeos acima dele serão recusados.

## 2. Regras das cápsulas

| Estado | Quem vê o quê |
|---|---|
| `draft` (rascunho) | Só quem criou. Itens visíveis só para o autor. |
| `collecting` (aguardando contribuições, "Para nós") | Os participantes veem a cápsula. Com contribuições secretas, cada um vê só os próprios itens; sem segredo, todos veem tudo. |
| `sealed` (selada) | Ninguém lê itens nem arquivos, nem quem criou. Em "Para meu parceiro", o destinatário vê só que há uma surpresa e a data. |
| disponível (`sealed` com `opens_at` vencido) | Leitores podem abrir. |
| `opened` / `archived` | Leitores veem tudo, com a autoria de cada item. |
| `cancelled` | Nenhum conteúdo dos outros é revelado. Cada autor ainda vê e pode retirar os próprios itens. |

- **Relógio do servidor**: a liberação usa `now()` do Postgres nas policies de RLS e no RPC `open_capsule`. Mudar o relógio do aparelho não abre nada. As URLs de arquivos são assinadas por 5 minutos e o Storage revalida a permissão a cada nova assinatura, então links antigos não funcionam.
- **Mudança de estado só por RPC** (`seal_capsule`, `open_capsule`, `cancel_capsule`, `archive_capsule`). Um `UPDATE` direto no status é recusado pelo trigger de guarda.
- **Selar** exige confirmação explícita na interface. Depois de selada, a cápsula é imutável.
- **Cancelar ou apagar por privacidade**: quem criou cancela antes da abertura, e cada autor pode retirar as próprias contribuições (`withdraw_my_capsule_items`). Os arquivos retirados são apagados do Storage.
- **Saída de um participante** (trigger `capsules_on_member_left`):
  - cápsulas não abertas criadas por quem saiu ou destinadas a essa pessoa são canceladas (exceto as "Para mim");
  - as contribuições dela em cápsulas "Para nós" ainda não abertas são retiradas.
- **Espaço arquivado**: tudo fica somente leitura. Cápsulas nunca são transferidas para outro espaço ou relacionamento.
- **Notificações** nunca levam conteúdo. Exemplos: "X preparou uma surpresa para você" e "Uma cápsula pode ser aberta". Em "Para meu parceiro", o título também fica oculto.
- **Transformar em memória**: só entram itens do próprio usuário e itens que o autor liberou com `allow_memory_use` depois da abertura.

## 3. Privacidade dos cards

- **Nada é publicado automaticamente.** O diálogo de exportação lista exatamente o que vai na imagem e pede confirmação.
- **Fotos**: entram só as que quem enviou não restringiu (`photos.share_externally`, padrão `true`). Cada pessoa muda isso nas próprias fotos, em *Editar encontro*.
- **Lembranças individuais** de outra pessoa só aparecem se a autora marcar *"Pode aparecer em cards"* (`memory_perspectives.allow_external_share`, padrão `false`). Das notinhas, entram só as do próprio usuário.
- **Contribuições de cápsulas** nunca entram nas retrospectivas.
- **Controles no editor**: nomes, números, frase, datas, tempo juntos, lugares e assinatura podem ser desligados.
- **Outros cuidados**:
  - Imagem de fundo enviada pelo usuário: fica no aparelho (URL `blob:`) e nunca vai ao servidor.
  - O card é recodificado pelo canvas, então EXIF/GPS das fotos originais não chega à imagem.
  - Não há páginas públicas nem IDs internos na imagem.
- **Proxy de fotos**: `/api/media/photo/[id]` entrega fotos pela mesma origem (necessário para o canvas), com RLS do usuário e cache privado.
- **Compartilhamento**:
  - Usa o menu nativo do aparelho (`navigator.share` com arquivos). Se não estiver disponível, a imagem é salva.
  - A interface explica que Instagram e WhatsApp não aceitam publicação direta a partir de sites.

## 4. Editor de cards

- **Formatos**:
  - Story 1080×1920 (área segura: 250 px no topo, 340 px na base);
  - Retrato 1080×1350;
  - Quadrado 1080×1080.
- **Modelos**: Editorial, Minimalista, Romântico sofisticado, Moderno, Polaroid, Álbum, Tipográfico, Colagem, Cinematográfico e Vintage. Os três últimos estão marcados como *premium*, mas estão liberados porque o plano gratuito tem `premium_templates = 1`.
- **Personalização**:
  - fundo do modelo, cor, degradê, foto ou imagem própria;
  - enquadramento (zoom e posição), desfoque e escurecimento;
  - fontes, cor do texto (automática por contraste) e cor de destaque;
  - textos editáveis;
  - sequência (carrossel).
- **Estilos salvos** (`card_presets`): guardam só aparência, nunca fotos nem textos. Limite de 30 por usuário.
- **Preview igual à exportação**: os dois usam o mesmo renderizador em resolução final; o preview é só reduzido por CSS.

### Arquitetura pronta para vídeo

```
RecapData (lib/queries/recap.ts)
  -> seleção (lib/recap/selection.ts)
  -> CardContent (lib/cards/content.ts, aplica privacidade)
  -> modelo (lib/cards/templates.ts) -> cena (CardNode[])
  -> renderizador (lib/cards/render-canvas.ts)
```

`buildDeck` já gera uma sequência de cenas com duração e transição sugeridas. Um renderizador de vídeo futuro só precisa percorrer essas cenas: dados, seleção e modelos continuam iguais.

## 5. Planos, limites e métricas

- **Planos** (`plans`, `spaces.plan_id`): `free` e `premium`. O banco aplica os limites de armazenamento, tamanho por tipo de mídia, itens por cápsula e cápsulas pendentes. Os valores do gratuito são generosos de propósito: a estrutura existe, mas não restringe ninguém hoje. Consulta: `space_plan_limit(space_id, chave)`.
- **Métricas** (`usage_events`): ninguém lê pelo app; só o service role. O RPC `track_event`:
  - aceita só eventos conhecidos e chaves técnicas (modelo, formato, tipo, contagem…);
  - descarta qualquer outra chave, então títulos e textos nunca são gravados;
  - registra `home_view` no máximo uma vez a cada 30 minutos.
- **Compartilhamento**: `share_triggered` registra a abertura do menu e `share_completed` registra que o sistema confirmou o envio para algum app. Isso não garante a publicação.

Exemplo de consulta (SQL Editor):

```sql
select event, count(*) from public.usage_events
where created_at > now() - interval '30 days' group by 1 order by 2 desc;
```

## 6. Limpeza de arquivos órfãos

Os arquivos são apagados pela interface quando um item é removido ou retirado, ou quando um upload é descartado. Para achar arquivos que ficaram para trás (por exemplo, upload interrompido), use a view `capsule_orphan_objects`, que só o service role acessa:

```sql
select name, created_at from public.capsule_orphan_objects where created_at < now() - interval '1 day';
```

Apague esses objetos pelo painel de Storage, ou com a API de Storage e a chave de serviço, numa rotina periódica.

## 7. Testes

```bash
npm run test:db
```

Os testes rodam o Postgres embutido (PGlite) com todas as migrations. Cobrem:

- isolamento entre espaços e bloqueio real de abertura antes da hora;
- segredo de contribuições e notificações sem conteúdo;
- saída de participante e espaço arquivado;
- consentimentos de fotos e lembranças;
- presets, métricas e limites de plano.
