# Espaços de memórias — publicação segura

O Memories deixa de ter um "casal" por usuário e passa a ter **espaços independentes**, individuais ou compartilhados. Todo conteúdo (encontros, fotos, tags, notas, calendário, sonhos e interações semanais) pertence a um espaço, e o acesso vem da participação ativa nele.

## O que muda para quem usa

| Antes | Agora |
|---|---|
| Memórias privadas por usuário; o casal compartilhava só calendário, sonhos e "Entre nós" | Tudo o que está num espaço é visto e editado por todas as pessoas dele |
| Opção "compartilhar histórico" no convite (nunca chegou a funcionar) | Removida: entrar no espaço dá acesso às memórias existentes e futuras, e a tela de convite diz isso claramente |
| Um casal por pessoa | Vários espaços por pessoa, com seletor no topo |
| — | Lembranças individuais dentro de cada encontro (cada pessoa edita só a sua) |
| — | Arquivar espaço (somente leitura, histórico preservado) e criar outro, que começa vazio |

## Regras de permissão

- **Ler**: membro ativo do espaço, inclusive quando ele está arquivado.
- **Criar e editar**: membro ativo de espaço não arquivado. Qualquer membro edita as informações compartilhadas de qualquer encontro, e cada edição guarda a versão anterior em `memory_revisions`.
- **Ocultar**: só quem criou o encontro, a nota, a data especial ou o sonho. Uma foto pode ser ocultada por quem a enviou ou por quem criou o encontro. Ninguém apaga sozinho o que o outro registrou, e nada é removido fisicamente.
- **Lembranças individuais**: todos leem; cada pessoa escreve, edita e remove só a própria.
- **Convidar, remover pessoas e arquivar**: só o responsável pelo espaço (quem o criou).
- **Limite**: duas pessoas ativas por espaço (constante nas funções `create_space_invite` e `accept_space_invite`).
- **Sair**: o conteúdo de quem sai fica no espaço. Se o responsável sai, a responsabilidade passa para quem fica. Quem está sozinho no espaço precisa arquivá-lo em vez de sair.
- **Nova relação, novo espaço**: um espaço que guarda a história de alguém que saiu ou foi removido não aceita uma pessoa *nova*. Só quem saiu pode voltar por convite. Assim, um novo parceiro nunca cai num espaço com o histórico de outra pessoa.
- **Arquivar** é definitivo pelo app: somente leitura, sem convites, histórico preservado.

## Storage

- Arquivos novos: `spaces/{space_id}/{date_id}/{uuid}.ext`. Membros leem; quem pode escrever no espaço envia.
- Rascunhos (antes de o encontro existir): `drafts/{user_id}/...`, legíveis só pelo dono.
- Arquivos antigos (`{user_id}/...`) **não são movidos**. A leitura é liberada para membros do espaço do encontro ao qual a foto pertence. Uma foto só aceita um caminho da pasta do próprio espaço ou dos rascunhos de quem a envia, o que impede alguém de "adotar" o caminho de um arquivo alheio para ganhar acesso.
- Não há UPDATE nem DELETE em arquivos pelo app.
- URLs assinadas já emitidas continuam válidas até expirar (1 hora). Depois disso, quem perdeu acesso não gera novas.

## Migração dos dados existentes

Migration: `supabase/migrations/20261203120000_spaces.sql`, executada **numa única transação** (se algo falhar, nada muda) e recusada se já tiver sido aplicada.

1. Cada casal vira um espaço **com o mesmo id**, chamado "Nosso espaço", com os mesmos membros (o criador é o responsável) e os convites pendentes. Links de convite antigos continuam funcionando (`/couple/invite/...` redireciona).
2. Calendário compartilhado, sonhos, respostas semanais e comentários do casal ficam nesse espaço.
3. **Registros privados antigos não são compartilhados automaticamente.** O banco não tem como saber quais memórias antigas pertencem ao relacionamento atual (podem ser de antes dele). Cada pessoa com registros antigos recebe um espaço pessoal, "Memórias anteriores", visível só para ela, onde ficam os encontros, fotos, tags, notas e datas especiais privadas.
4. Exceção: quem aceitou o convite marcando "autorizar compartilhamento do histórico" (`share_previous = true`) já tinha consentido. Os registros dessa pessoa vão direto para o espaço do casal.
5. Nenhuma linha é apagada ou duplicada. As tabelas `couples`/`couple_*` e as colunas `couple_id` ficam como histórico, e as RPCs antigas de casal deixam de ser executáveis.

### Mecanismo seguro para definir o espaço dos registros antigos

Em **Espaços → Memórias anteriores**, o autor marca item a item (encontros, notas, datas especiais) o que pertence a um espaço compartilhado e escolhe o destino. A RPC `move_legacy_records` só aceita:

- origem = espaço "Memórias anteriores" do próprio usuário;
- registros dos quais ele é o autor;
- destino = espaço ativo em que ele participa.

Fotos, tags (recriadas por nome no destino) e lembranças individuais acompanham o encontro.

### No caso atual (Augusto + namorada)

Depois de aplicar a migration, vocês dois já estão em "Nosso espaço", sem novo convite. Para ela ver as memórias antigas:

1. Abra **Espaços → Memórias anteriores**.
2. Marque as memórias do relacionamento ("Marcar todos" se forem todas).
3. Escolha **Nosso espaço** e clique em **Mover**.

O que ela tiver registrado de forma privada fica no espaço "Memórias anteriores" dela, e ela decide da mesma forma.

## Ordem de publicação

1. **Backup** do banco (Supabase → Database → Backups, ou `pg_dump`).
2. Validar localmente: `npm run test:db`. O teste aplica todas as migrations num Postgres embutido, com dados no formato antigo, e verifica os 10 cenários de aceitação.
3. Aplicar `20261203120000_spaces.sql` no **SQL Editor** do Supabase (de preferência primeiro num projeto de teste). Rodar o arquivo inteiro de uma vez.
4. Recarregar o cache do PostgREST, se as novas tabelas não aparecerem: `notify pgrst, 'reload schema';`
5. Publicar o app (merge/deploy). O app antigo não funciona com o banco novo nem o app novo com o banco antigo, então faça os dois passos em sequência.

## Consultas de auditoria (somente leitura)

```sql
-- Espaços e membros
select s.name, s.is_legacy, s.archived_at, m.user_id, m.role, m.left_at
from spaces s join space_members m on m.space_id = s.id
order by s.created_at;

-- Nenhum conteúdo sem espaço
select 'dates' t, count(*) from dates where space_id is null
union all select 'notes', count(*) from notes where space_id is null
union all select 'special_events', count(*) from special_events where space_id is null;

-- Policies (não deve existir nenhuma DELETE)
select tablename, policyname, cmd from pg_policies
where schemaname in ('public', 'storage') order by tablename, cmd;
```

## Cenários validados (`npm run test:db`)

1. Usuário cria espaço e registra memórias.
2. Outra pessoa aceita o convite e vê as memórias anteriores (e só as que o autor moveu para o espaço).
3. Ambos criam e editam memórias compartilhadas; edições são versionadas.
4. Cada um registra sua lembrança individual na mesma memória.
5. Ninguém edita, apaga ou forja a lembrança do outro.
6. Um segundo espaço começa vazio.
7. Um novo parceiro não acessa nada de espaços anteriores, nem por consulta direta, nem pelo caminho do arquivo no Storage, nem associando um caminho alheio a uma foto sua.
8. Arquivar preserva o histórico e bloqueia escrita e convites.
9. Os dados existentes migram sem perda nem duplicação.
10. Usuários não autorizados e anônimos não veem nada de outros espaços; hashes de convite e versões anteriores não são expostos.
