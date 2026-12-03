-- =============================================================================
-- Migration: spaces
-- Purpose:   Transforma o Memories em espaços de memórias independentes
--            (individuais ou compartilhados), substituindo o modelo "casal".
--
-- O que faz:
--   1. Cria spaces, space_members e space_invites.
--   2. Converte cada casal existente em um espaço com o MESMO id, mantendo
--      membros, convites pendentes, calendário compartilhado, sonhos e
--      interações semanais.
--   3. Cria um espaço pessoal "Memórias anteriores" (is_legacy) para cada
--      usuário com registros antigos privados. Esses registros NÃO são
--      compartilhados automaticamente: o autor escolhe o que mover para um
--      espaço compartilhado (RPC move_legacy_records). Exceção: quem aceitou o
--      convite autorizando o compartilhamento do histórico (share_previous=true)
--      tem os registros movidos para o espaço do casal.
--   4. Associa encontros, fotos, tags, notas, datas especiais, sonhos e
--      interações a space_id; o autor continua identificado (user_id/created_by).
--   5. Adiciona relatos individuais (memory_perspectives) e histórico de
--      edições dos encontros (memory_revisions).
--   6. Reescreve todas as políticas RLS e do Storage com base na participação
--      ativa no espaço. Espaços arquivados ficam somente leitura.
--
-- Segurança dos dados:
--   * Nada é apagado. Colunas couple_id e tabelas couples/couple_* permanecem
--     como histórico (as RPCs antigas de casal deixam de ser executáveis).
--   * Tudo roda numa única transação: se qualquer passo falhar, nada muda.
--   * Não pode ser aplicada duas vezes (verificação no início).
--
-- Dependências: todas as migrations anteriores (até 20261106121100).
-- =============================================================================

begin;

do $$
begin
  if to_regclass('public.spaces') is not null then
    raise exception 'A migration de espaços já foi aplicada (public.spaces existe).';
  end if;
end $$;

-- =============================================================================
-- 1. Tabelas de espaços
-- =============================================================================

create table public.spaces (
  id          uuid        primary key default gen_random_uuid(),
  name        text        not null check (char_length(btrim(name)) between 1 and 80),
  cover_path  text        check (cover_path is null or char_length(cover_path) <= 500),
  created_by  uuid        not null references auth.users(id),
  is_legacy   boolean     not null default false,
  archived_at timestamptz,
  archived_by uuid        references auth.users(id),
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);
comment on table public.spaces is
  'Espaço de memórias independente (individual ou compartilhado). Todo conteúdo pertence a um espaço.';
comment on column public.spaces.is_legacy is
  'Espaço pessoal criado pela migração para registros antigos. O autor decide para qual espaço movê-los.';
comment on column public.spaces.archived_at is
  'Arquivado = somente leitura e sem novos convites. Irreversível pelo app.';

create trigger trg_spaces_updated_at
  before update on public.spaces
  for each row execute function public.set_updated_at();

create table public.space_members (
  space_id   uuid        not null references public.spaces(id),
  user_id    uuid        not null references auth.users(id),
  role       text        not null default 'member' check (role in ('owner', 'member')),
  joined_at  timestamptz not null default now(),
  left_at    timestamptz,
  removed_by uuid        references auth.users(id),
  primary key (space_id, user_id)
);
comment on table public.space_members is
  'Participação em espaços. left_at preenchido = acesso revogado (saiu ou foi removido); a linha é preservada.';
create index space_members_user_active_idx
  on public.space_members(user_id) where left_at is null;
create unique index space_members_one_owner_idx
  on public.space_members(space_id) where role = 'owner' and left_at is null;

create table public.space_invites (
  id          uuid        primary key default gen_random_uuid(),
  space_id    uuid        not null references public.spaces(id),
  created_by  uuid        not null references auth.users(id),
  token_hash  text        not null unique check (token_hash ~ '^[a-f0-9]{64}$'),
  expires_at  timestamptz not null,
  accepted_by uuid        references auth.users(id),
  accepted_at timestamptz,
  revoked_at  timestamptz,
  created_at  timestamptz not null default now()
);
comment on table public.space_invites is
  'Convites de uso único para um espaço específico. Apenas o hash SHA-256 do token é armazenado.';
create index space_invites_space_idx on public.space_invites(space_id);

-- =============================================================================
-- 2. Funções auxiliares de autorização (SECURITY DEFINER evita recursão de RLS)
-- =============================================================================

create function public.is_space_member(p_space_id uuid)
returns boolean language sql stable security definer set search_path = ''
as $$
  select exists (
    select 1 from public.space_members m
    where m.space_id = p_space_id and m.user_id = auth.uid() and m.left_at is null
  );
$$;
comment on function public.is_space_member(uuid) is
  'Participação ativa: pode ler o conteúdo do espaço (inclusive arquivado).';

create function public.can_write_space(p_space_id uuid)
returns boolean language sql stable security definer set search_path = ''
as $$
  select exists (
    select 1 from public.space_members m
    join public.spaces s on s.id = m.space_id
    where m.space_id = p_space_id and m.user_id = auth.uid()
      and m.left_at is null and s.archived_at is null
  );
$$;
comment on function public.can_write_space(uuid) is
  'Participação ativa em espaço não arquivado: pode criar e editar conteúdo.';

create function public.is_space_owner(p_space_id uuid)
returns boolean language sql stable security definer set search_path = ''
as $$
  select exists (
    select 1 from public.space_members m
    where m.space_id = p_space_id and m.user_id = auth.uid()
      and m.left_at is null and m.role = 'owner'
  );
$$;

-- Extrai o space_id de caminhos do Storage no formato spaces/{space_id}/...
create function public.space_id_from_path(p_name text)
returns uuid language sql immutable set search_path = ''
as $$
  select case
    when split_part(p_name, '/', 1) = 'spaces'
     and split_part(p_name, '/', 2) ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
    then split_part(p_name, '/', 2)::uuid
  end;
$$;

revoke all on function public.is_space_member(uuid) from public, anon;
revoke all on function public.can_write_space(uuid) from public, anon;
revoke all on function public.is_space_owner(uuid) from public, anon;
revoke all on function public.space_id_from_path(text) from public, anon;
grant execute on function public.is_space_member(uuid) to authenticated;
grant execute on function public.can_write_space(uuid) to authenticated;
grant execute on function public.is_space_owner(uuid) to authenticated;
grant execute on function public.space_id_from_path(text) to authenticated;

-- =============================================================================
-- 3. Casais existentes -> espaços (mesmo id)
-- =============================================================================

insert into public.spaces (id, name, created_by, created_at)
select c.id, 'Nosso espaço', c.created_by, c.created_at
from public.couples c;

insert into public.space_members (space_id, user_id, role, joined_at)
select m.couple_id, m.user_id,
       case when m.user_id = c.created_by then 'owner' else 'member' end,
       m.joined_at
from public.couple_members m
join public.couples c on c.id = m.couple_id;

-- Garante um dono por espaço mesmo se o criador não estiver entre os membros.
update public.space_members sm
set role = 'owner'
where (sm.space_id, sm.user_id) in (
  select distinct on (m.space_id) m.space_id, m.user_id
  from public.space_members m
  where not exists (
    select 1 from public.space_members o
    where o.space_id = m.space_id and o.role = 'owner'
  )
  order by m.space_id, m.joined_at
);

-- Convites (inclusive pendentes: links já enviados continuam funcionando).
insert into public.space_invites
  (id, space_id, created_by, token_hash, expires_at, accepted_by, accepted_at, revoked_at, created_at)
select id, couple_id, created_by, token_hash, expires_at, accepted_by, accepted_at, revoked_at, created_at
from public.couple_invites;

-- =============================================================================
-- 4. Espaços pessoais para registros antigos (privados até o autor decidir)
-- =============================================================================

-- Sem tabela temporária: o SQL Editor do Supabase pode executar cada comando
-- separadamente. Os espaços is_legacy criados aqui (um por usuário) servem
-- de mapa usuário -> espaço pessoal nos passos seguintes.
insert into public.spaces (name, created_by, is_legacy)
select 'Memórias anteriores', u.user_id, true
from (
  select user_id from public.dates
  union select user_id from public.notes
  union select user_id from public.tags
  union select user_id from public.special_events where couple_id is null
) u;

insert into public.space_members (space_id, user_id, role)
select s.id, s.created_by, 'owner'
from public.spaces s where s.is_legacy;

-- =============================================================================
-- 5. space_id em todo o conteúdo
-- =============================================================================

-- Encontros (user_id permanece como autor original)
alter table public.dates add column space_id uuid references public.spaces(id);
update public.dates d set space_id = l.space_id
from (select s.created_by as user_id, s.id as space_id from public.spaces s where s.is_legacy) l where l.user_id = d.user_id;
alter table public.dates alter column space_id set not null;
comment on column public.dates.user_id is 'Autor original do encontro.';
create index dates_space_active_idx
  on public.dates(space_id, happened_at desc) where is_deleted = false;

-- Notas
alter table public.notes add column space_id uuid references public.spaces(id);
update public.notes n set space_id = l.space_id
from (select s.created_by as user_id, s.id as space_id from public.spaces s where s.is_legacy) l where l.user_id = n.user_id;
alter table public.notes alter column space_id set not null;
comment on column public.notes.user_id is 'Autor da nota.';
create index notes_space_active_idx
  on public.notes(space_id, created_at desc) where is_deleted = false;

-- Tags: namespace por espaço
alter table public.tags add column space_id uuid references public.spaces(id);
update public.tags t set space_id = l.space_id
from (select s.created_by as user_id, s.id as space_id from public.spaces s where s.is_legacy) l where l.user_id = t.user_id;
alter table public.tags alter column space_id set not null;
alter table public.tags drop constraint if exists tags_user_id_name_key;
alter table public.tags add constraint tags_space_id_name_key unique (space_id, name);
comment on column public.tags.user_id is 'Quem criou a tag.';
create index tags_space_idx on public.tags(space_id);

-- Fotos: espaço derivado do encontro; registra quem enviou
alter table public.photos add column uploaded_by uuid references auth.users(id);
update public.photos p set uploaded_by = d.user_id
from public.dates d where d.id = p.date_id;
alter table public.photos alter column uploaded_by set not null;
alter table public.photos alter column uploaded_by set default auth.uid();
create index photos_storage_path_idx on public.photos(storage_path);

-- Datas especiais: compartilhadas -> espaço do casal; privadas -> espaço pessoal
alter table public.special_events add column space_id uuid references public.spaces(id);
update public.special_events e set space_id = e.couple_id where e.couple_id is not null;
update public.special_events e set space_id = l.space_id
from (select s.created_by as user_id, s.id as space_id from public.spaces s where s.is_legacy) l where e.couple_id is null and l.user_id = e.user_id;
alter table public.special_events alter column space_id set not null;
comment on column public.special_events.couple_id is 'Legado (modelo casal). Use space_id.';
create index special_events_space_active_idx
  on public.special_events(space_id, event_date) where is_deleted = false;

-- Interações semanais
alter table public.weekly_answers add column space_id uuid references public.spaces(id);
update public.weekly_answers set space_id = couple_id;
alter table public.weekly_answers alter column space_id set not null;
alter table public.weekly_answers alter column couple_id drop not null;
comment on column public.weekly_answers.couple_id is 'Legado (modelo casal). Use space_id.';
drop index if exists public.weekly_answers_active_unique;
create unique index weekly_answers_space_active_unique
  on public.weekly_answers(space_id, user_id, week_start) where is_deleted = false;
create index weekly_answers_space_week_idx
  on public.weekly_answers(space_id, week_start desc) where is_deleted = false;

alter table public.couple_comments add column space_id uuid references public.spaces(id);
update public.couple_comments set space_id = couple_id;
alter table public.couple_comments alter column space_id set not null;
alter table public.couple_comments alter column couple_id drop not null;
comment on column public.couple_comments.couple_id is 'Legado (modelo casal). Use space_id.';

-- Sonhos
alter table public.couple_dreams add column space_id uuid references public.spaces(id);
update public.couple_dreams set space_id = couple_id;
alter table public.couple_dreams alter column space_id set not null;
alter table public.couple_dreams alter column couple_id drop not null;
comment on column public.couple_dreams.couple_id is 'Legado (modelo casal). Use space_id.';
create index couple_dreams_space_active_idx
  on public.couple_dreams(space_id, status, created_at desc) where is_deleted = false;

-- =============================================================================
-- 6. Relatos individuais e histórico de edições
-- =============================================================================

create table public.memory_perspectives (
  id         uuid        primary key default gen_random_uuid(),
  date_id    uuid        not null references public.dates(id),
  space_id   uuid        not null references public.spaces(id),
  user_id    uuid        not null default auth.uid() references auth.users(id),
  content    text        not null check (char_length(btrim(content)) between 1 and 5000),
  is_deleted boolean     not null default false,
  deleted_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
comment on table public.memory_perspectives is
  'Lembrança individual de cada membro sobre um encontro. Todos os membros leem; só o autor edita.';
create unique index memory_perspectives_one_active_idx
  on public.memory_perspectives(date_id, user_id) where is_deleted = false;
create index memory_perspectives_date_idx
  on public.memory_perspectives(date_id) where is_deleted = false;

create trigger trg_memory_perspectives_updated_at
  before update on public.memory_perspectives
  for each row execute function public.set_updated_at();

create table public.memory_revisions (
  id         uuid        primary key default gen_random_uuid(),
  date_id    uuid        not null references public.dates(id),
  space_id   uuid        not null references public.spaces(id),
  changed_by uuid,
  changed_at timestamptz not null default now(),
  old_row    jsonb       not null
);
comment on table public.memory_revisions is
  'Versões anteriores de encontros editados. Sem policies: recuperação apenas administrativa.';
create index memory_revisions_date_idx on public.memory_revisions(date_id, changed_at desc);

-- =============================================================================
-- 7. Guardas de integridade (autor e espaço são imutáveis)
-- =============================================================================

-- Movimentações autorizadas (move_legacy_records) ligam esta flag na transação.
create function public.space_move_allowed()
returns boolean language sql stable set search_path = ''
as $$
  select coalesce(current_setting('memories.space_move', true), '') = 'on';
$$;

create function public.guard_dates_identity()
returns trigger language plpgsql set search_path = ''
as $$
begin
  if new.id is distinct from old.id
     or new.user_id is distinct from old.user_id
     or new.created_at is distinct from old.created_at
     or (new.space_id is distinct from old.space_id and not public.space_move_allowed()) then
    raise exception 'Não é permitido alterar autor ou espaço do encontro' using errcode = '42501';
  end if;
  return new;
end;
$$;
create trigger trg_dates_guard_identity
  before update on public.dates
  for each row execute function public.guard_dates_identity();

create function public.guard_notes_identity()
returns trigger language plpgsql set search_path = ''
as $$
begin
  if new.id is distinct from old.id
     or new.user_id is distinct from old.user_id
     or new.created_at is distinct from old.created_at
     or (new.space_id is distinct from old.space_id and not public.space_move_allowed()) then
    raise exception 'Não é permitido alterar autor ou espaço da nota' using errcode = '42501';
  end if;
  return new;
end;
$$;
create trigger trg_notes_guard_identity
  before update on public.notes
  for each row execute function public.guard_notes_identity();

create function public.guard_special_events_identity()
returns trigger language plpgsql set search_path = ''
as $$
begin
  if new.id is distinct from old.id
     or new.user_id is distinct from old.user_id
     or (new.space_id is distinct from old.space_id and not public.space_move_allowed()) then
    raise exception 'Não é permitido alterar autor ou espaço do evento' using errcode = '42501';
  end if;
  return new;
end;
$$;
create trigger trg_special_events_guard_identity
  before update on public.special_events
  for each row execute function public.guard_special_events_identity();

create function public.guard_tags_identity()
returns trigger language plpgsql set search_path = ''
as $$
begin
  if new.id is distinct from old.id
     or new.user_id is distinct from old.user_id
     or new.space_id is distinct from old.space_id then
    raise exception 'Não é permitido mover tags entre espaços' using errcode = '42501';
  end if;
  return new;
end;
$$;
create trigger trg_tags_guard_identity
  before update on public.tags
  for each row execute function public.guard_tags_identity();

create function public.guard_date_tags_identity()
returns trigger language plpgsql set search_path = ''
as $$
begin
  if new.id is distinct from old.id
     or new.date_id is distinct from old.date_id
     or (new.tag_id is distinct from old.tag_id and not public.space_move_allowed()) then
    raise exception 'Não é permitido mover associações de tags' using errcode = '42501';
  end if;
  return new;
end;
$$;
create trigger trg_date_tags_guard_identity
  before update on public.date_tags
  for each row execute function public.guard_date_tags_identity();

-- Fotos: caminho, encontro e autor do envio são imutáveis; novos caminhos
-- precisam estar na pasta do espaço do encontro ou nos rascunhos do usuário.
create function public.guard_photos()
returns trigger language plpgsql set search_path = ''
as $$
declare
  v_space uuid;
begin
  if tg_op = 'UPDATE' then
    if new.id is distinct from old.id
       or new.date_id is distinct from old.date_id
       or new.storage_path is distinct from old.storage_path
       or new.uploaded_by is distinct from old.uploaded_by then
      raise exception 'Não é permitido alterar origem da foto' using errcode = '42501';
    end if;
    return new;
  end if;

  -- auth.uid() nulo = operação administrativa (SQL Editor / service_role).
  if auth.uid() is null then
    return new;
  end if;
  if new.uploaded_by is distinct from auth.uid() then
    raise exception 'Foto deve ser enviada pelo próprio usuário' using errcode = '42501';
  end if;
  select d.space_id into v_space from public.dates d where d.id = new.date_id;
  if v_space is null
     or position('..' in new.storage_path) > 0
     or not (
       new.storage_path like 'spaces/' || v_space::text || '/%'
       or new.storage_path like 'drafts/' || auth.uid()::text || '/%'
     ) then
    raise exception 'Caminho de foto inválido para este espaço' using errcode = '42501';
  end if;
  return new;
end;
$$;
create trigger trg_photos_guard
  before insert or update on public.photos
  for each row execute function public.guard_photos();

-- Relato individual: espaço sempre derivado do encontro; autor imutável.
create function public.guard_memory_perspectives()
returns trigger language plpgsql set search_path = ''
as $$
begin
  if tg_op = 'INSERT' then
    select d.space_id into new.space_id from public.dates d where d.id = new.date_id;
    if new.space_id is null then
      raise exception 'Encontro não encontrado' using errcode = '42501';
    end if;
    return new;
  end if;
  if new.id is distinct from old.id
     or new.date_id is distinct from old.date_id
     or new.user_id is distinct from old.user_id
     or (new.space_id is distinct from old.space_id and not public.space_move_allowed()) then
    raise exception 'Não é permitido alterar autor ou encontro do relato' using errcode = '42501';
  end if;
  return new;
end;
$$;
create trigger trg_memory_perspectives_guard
  before insert or update on public.memory_perspectives
  for each row execute function public.guard_memory_perspectives();

-- Histórico: guarda a versão anterior a cada edição de conteúdo.
create function public.record_date_revision()
returns trigger language plpgsql security definer set search_path = ''
as $$
begin
  if (old.title, old.description, old.location, old.rating, old.happened_at, old.is_deleted)
     is distinct from
     (new.title, new.description, new.location, new.rating, new.happened_at, new.is_deleted) then
    insert into public.memory_revisions (date_id, space_id, changed_by, old_row)
    values (old.id, old.space_id, auth.uid(), to_jsonb(old));
  end if;
  return new;
end;
$$;
revoke all on function public.record_date_revision() from public, anon, authenticated;
create trigger trg_dates_record_revision
  after update on public.dates
  for each row execute function public.record_date_revision();

-- Recria guardas antigas incluindo space_id.
create or replace function public.protect_weekly_answer_identity()
returns trigger language plpgsql set search_path = ''
as $$
begin
  if new.user_id is distinct from old.user_id
     or new.couple_id is distinct from old.couple_id
     or new.space_id is distinct from old.space_id
     or new.week_start is distinct from old.week_start then
    raise exception 'Cannot move a weekly answer' using errcode = '42501';
  end if;
  return new;
end;
$$;

create or replace function public.protect_comment_identity()
returns trigger language plpgsql set search_path = ''
as $$
begin
  if new.user_id is distinct from old.user_id
     or new.couple_id is distinct from old.couple_id
     or new.space_id is distinct from old.space_id
     or new.answer_id is distinct from old.answer_id
     or new.parent_id is distinct from old.parent_id then
    raise exception 'Cannot move a comment' using errcode = '42501';
  end if;
  return new;
end;
$$;

create or replace function public.couple_dreams_guard()
returns trigger language plpgsql set search_path = ''
as $$
begin
  if tg_op = 'UPDATE' then
    if new.id is distinct from old.id
       or new.couple_id is distinct from old.couple_id
       or new.space_id is distinct from old.space_id
       or new.created_by is distinct from old.created_by then
      raise exception 'Cannot transfer or physically delete a dream through UPDATE'
        using errcode = '42501';
    end if;
    if new.status = 'realizado' and old.status <> 'realizado' then
      new.completed_at := now();
    elsif new.status <> 'realizado' then
      new.completed_at := null;
    else
      new.completed_at := old.completed_at;
    end if;
  else
    if new.is_deleted or new.deleted_at is not null then
      raise exception 'Cannot insert deleted dream' using errcode = '42501';
    end if;
    new.completed_at := case when new.status = 'realizado' then now() else null end;
  end if;
  return new;
end;
$$;

-- =============================================================================
-- 8. Mover registros antigos para um espaço (decisão explícita do autor)
-- =============================================================================

-- Interna: sem verificação de permissão. Só é chamada pela migration e por
-- move_legacy_records, que valida tudo antes.
create function public._space_move_records(
  p_user uuid, p_source uuid, p_target uuid,
  p_date_ids uuid[], p_note_ids uuid[], p_event_ids uuid[]
)
returns jsonb language plpgsql security definer set search_path = ''
as $$
declare
  v_dates uuid[];
  v_notes integer := 0;
  v_events integer := 0;
  v_link record;
  v_tag uuid;
begin
  perform set_config('memories.space_move', 'on', true);

  with moved as (
    update public.dates d set space_id = p_target
    where d.id = any(coalesce(p_date_ids, '{}'))
      and d.space_id = p_source and d.user_id = p_user
    returning d.id
  )
  select coalesce(array_agg(id), '{}') into v_dates from moved;

  -- Tags são por espaço: recria (ou reaproveita) pelo nome no destino.
  for v_link in
    select dt.id as link_id, t.name
    from public.date_tags dt
    join public.tags t on t.id = dt.tag_id
    where dt.date_id = any(v_dates) and t.space_id <> p_target
  loop
    insert into public.tags (space_id, user_id, name)
    values (p_target, p_user, v_link.name)
    on conflict (space_id, name) do update set name = public.tags.name
    returning id into v_tag;
    update public.date_tags set tag_id = v_tag where id = v_link.link_id;
  end loop;

  update public.memory_perspectives set space_id = p_target
  where date_id = any(v_dates);

  update public.notes set space_id = p_target
  where id = any(coalesce(p_note_ids, '{}'))
    and space_id = p_source and user_id = p_user;
  get diagnostics v_notes = row_count;

  update public.special_events set space_id = p_target
  where id = any(coalesce(p_event_ids, '{}'))
    and space_id = p_source and user_id = p_user;
  get diagnostics v_events = row_count;

  perform set_config('memories.space_move', 'off', true);

  return jsonb_build_object(
    'dates', coalesce(array_length(v_dates, 1), 0),
    'notes', v_notes,
    'events', v_events
  );
end;
$$;
revoke all on function public._space_move_records(uuid, uuid, uuid, uuid[], uuid[], uuid[])
  from public, anon, authenticated;

create function public.move_legacy_records(
  p_source uuid, p_target uuid,
  p_date_ids uuid[], p_note_ids uuid[], p_event_ids uuid[]
)
returns jsonb language plpgsql security definer set search_path = ''
as $$
declare
  v_user uuid := auth.uid();
begin
  if v_user is null then
    raise exception 'Authentication required' using errcode = '42501';
  end if;
  if p_source = p_target then
    raise exception 'Escolha um espaço de destino diferente' using errcode = '22023';
  end if;
  if not exists (
    select 1 from public.spaces s
    join public.space_members m on m.space_id = s.id
    where s.id = p_source and s.is_legacy and s.archived_at is null
      and m.user_id = v_user and m.left_at is null
  ) then
    raise exception 'Origem inválida' using errcode = '42501';
  end if;
  if not public.can_write_space(p_target)
     or exists (select 1 from public.spaces where id = p_target and is_legacy) then
    raise exception 'Destino inválido' using errcode = '42501';
  end if;
  return public._space_move_records(v_user, p_source, p_target, p_date_ids, p_note_ids, p_event_ids);
end;
$$;
revoke all on function public.move_legacy_records(uuid, uuid, uuid[], uuid[], uuid[])
  from public, anon, authenticated;
grant execute on function public.move_legacy_records(uuid, uuid, uuid[], uuid[], uuid[])
  to authenticated;
comment on function public.move_legacy_records(uuid, uuid, uuid[], uuid[], uuid[]) is
  'O autor move registros próprios de "Memórias anteriores" para um espaço em que participa.';

-- Quem autorizou o compartilhamento do histórico ao aceitar o convite do
-- casal (share_previous=true) tem seus registros antigos movidos agora.
do $$
declare
  r record;
begin
  for r in
    select cm.user_id, cm.couple_id, l.space_id as legacy_id
    from public.couple_members cm
    join (select s.created_by as user_id, s.id as space_id from public.spaces s where s.is_legacy) l on l.user_id = cm.user_id
    where cm.share_previous
  loop
    perform public._space_move_records(
      r.user_id, r.legacy_id, r.couple_id,
      array(select id from public.dates where space_id = r.legacy_id),
      array(select id from public.notes where space_id = r.legacy_id),
      array(select id from public.special_events where space_id = r.legacy_id)
    );
  end loop;
end $$;

-- =============================================================================
-- 9. Políticas RLS (remove todas as antigas das tabelas de conteúdo)
-- =============================================================================

do $$
declare
  p record;
begin
  for p in
    select policyname, tablename from pg_policies
    where schemaname = 'public'
      and tablename in ('dates', 'tags', 'date_tags', 'photos', 'notes',
                        'special_events', 'weekly_answers', 'couple_comments',
                        'couple_dreams')
  loop
    execute format('drop policy %I on public.%I', p.policyname, p.tablename);
  end loop;
end $$;

alter table public.spaces enable row level security;
alter table public.space_members enable row level security;
alter table public.space_invites enable row level security;
alter table public.memory_perspectives enable row level security;
alter table public.memory_revisions enable row level security;

-- Espaços e membros: leitura para membros ativos; escrita só por RPC.
create policy spaces_select_member on public.spaces
  for select to authenticated using (public.is_space_member(id));

create policy space_members_select on public.space_members
  for select to authenticated
  using (user_id = auth.uid() or public.is_space_member(space_id));
-- space_invites: sem policies (token_hash nunca é exposto); acesso por RPC.
-- memory_revisions: sem policies (somente administração).

-- Encontros
create policy dates_select_member on public.dates
  for select to authenticated
  using (is_deleted = false and public.is_space_member(space_id));
create policy dates_insert_member on public.dates
  for insert to authenticated
  with check (user_id = auth.uid() and is_deleted = false and public.can_write_space(space_id));
create policy dates_update_member on public.dates
  for update to authenticated
  using (is_deleted = false and public.can_write_space(space_id))
  with check (is_deleted = false and public.can_write_space(space_id));

-- Tags
create policy tags_select_member on public.tags
  for select to authenticated using (public.is_space_member(space_id));
create policy tags_insert_member on public.tags
  for insert to authenticated
  with check (user_id = auth.uid() and public.can_write_space(space_id));
create policy tags_update_member on public.tags
  for update to authenticated
  using (public.can_write_space(space_id))
  with check (public.can_write_space(space_id));

-- Associação encontro <-> tag (tag precisa ser do mesmo espaço)
create policy date_tags_select_member on public.date_tags
  for select to authenticated using (
    exists (
      select 1 from public.dates d
      where d.id = date_tags.date_id and d.is_deleted = false
        and public.is_space_member(d.space_id)
    )
  );
create policy date_tags_insert_member on public.date_tags
  for insert to authenticated with check (
    exists (
      select 1 from public.dates d
      join public.tags t on t.id = date_tags.tag_id and t.space_id = d.space_id
      where d.id = date_tags.date_id and d.is_deleted = false
        and public.can_write_space(d.space_id)
    )
  );
create policy date_tags_update_member on public.date_tags
  for update to authenticated
  using (
    exists (
      select 1 from public.dates d
      where d.id = date_tags.date_id and d.is_deleted = false
        and public.can_write_space(d.space_id)
    )
  )
  with check (
    exists (
      select 1 from public.dates d
      join public.tags t on t.id = date_tags.tag_id and t.space_id = d.space_id
      where d.id = date_tags.date_id and d.is_deleted = false
        and public.can_write_space(d.space_id)
    )
  );

-- Fotos
create policy photos_select_member on public.photos
  for select to authenticated using (
    is_deleted = false and exists (
      select 1 from public.dates d
      where d.id = photos.date_id and d.is_deleted = false
        and public.is_space_member(d.space_id)
    )
  );
create policy photos_insert_member on public.photos
  for insert to authenticated with check (
    uploaded_by = auth.uid() and is_deleted = false and exists (
      select 1 from public.dates d
      where d.id = photos.date_id and d.is_deleted = false
        and public.can_write_space(d.space_id)
    )
  );
create policy photos_update_member on public.photos
  for update to authenticated
  using (
    is_deleted = false and exists (
      select 1 from public.dates d
      where d.id = photos.date_id and d.is_deleted = false
        and public.can_write_space(d.space_id)
    )
  )
  with check (
    is_deleted = false and exists (
      select 1 from public.dates d
      where d.id = photos.date_id and d.is_deleted = false
        and public.can_write_space(d.space_id)
    )
  );

-- Notas (todos leem; autor edita; curtidas via RPC)
create policy notes_select_member on public.notes
  for select to authenticated
  using (is_deleted = false and public.is_space_member(space_id));
create policy notes_insert_member on public.notes
  for insert to authenticated
  with check (user_id = auth.uid() and is_deleted = false and public.can_write_space(space_id));
create policy notes_update_author on public.notes
  for update to authenticated
  using (user_id = auth.uid() and is_deleted = false and public.can_write_space(space_id))
  with check (user_id = auth.uid() and is_deleted = false and public.can_write_space(space_id));

-- Relatos individuais (todos leem; só o autor escreve)
create policy memory_perspectives_select_member on public.memory_perspectives
  for select to authenticated using (
    is_deleted = false and public.is_space_member(space_id) and exists (
      select 1 from public.dates d
      where d.id = memory_perspectives.date_id and d.is_deleted = false
    )
  );
create policy memory_perspectives_insert_author on public.memory_perspectives
  for insert to authenticated with check (
    user_id = auth.uid() and is_deleted = false and public.can_write_space(space_id)
    and exists (
      select 1 from public.dates d
      where d.id = memory_perspectives.date_id and d.space_id = memory_perspectives.space_id
        and d.is_deleted = false
    )
  );
create policy memory_perspectives_update_author on public.memory_perspectives
  for update to authenticated
  using (user_id = auth.uid() and is_deleted = false and public.can_write_space(space_id))
  with check (user_id = auth.uid() and is_deleted = false and public.can_write_space(space_id));

-- Datas especiais (todos leem; autor edita)
create policy special_events_select_member on public.special_events
  for select to authenticated
  using (is_deleted = false and public.is_space_member(space_id));
create policy special_events_insert_member on public.special_events
  for insert to authenticated
  with check (user_id = auth.uid() and is_deleted = false and public.can_write_space(space_id));
create policy special_events_update_author on public.special_events
  for update to authenticated
  using (user_id = auth.uid() and is_deleted = false and public.can_write_space(space_id))
  with check (user_id = auth.uid() and is_deleted = false and public.can_write_space(space_id));

-- Interações semanais
create policy weekly_answers_select_member on public.weekly_answers
  for select to authenticated
  using (is_deleted = false and public.is_space_member(space_id));
create policy weekly_answers_insert_member on public.weekly_answers
  for insert to authenticated
  with check (user_id = auth.uid() and is_deleted = false and public.can_write_space(space_id));
create policy weekly_answers_update_author on public.weekly_answers
  for update to authenticated
  using (user_id = auth.uid() and is_deleted = false and public.can_write_space(space_id))
  with check (user_id = auth.uid() and is_deleted = false and public.can_write_space(space_id));

create or replace function public.can_reply_in_space(
  p_parent_id uuid, p_answer_id uuid, p_space_id uuid
)
returns boolean language sql stable security definer set search_path = ''
as $$
  select public.can_write_space(p_space_id) and exists (
    select 1 from public.couple_comments p
    where p.id = p_parent_id
      and p.answer_id = p_answer_id
      and p.space_id = p_space_id
      and p.parent_id is null
      and p.is_deleted = false
  );
$$;
revoke all on function public.can_reply_in_space(uuid, uuid, uuid) from public, anon;
grant execute on function public.can_reply_in_space(uuid, uuid, uuid) to authenticated;

create policy couple_comments_select_member on public.couple_comments
  for select to authenticated using (
    is_deleted = false and public.is_space_member(space_id) and exists (
      select 1 from public.weekly_answers a
      where a.id = couple_comments.answer_id and a.space_id = couple_comments.space_id
        and a.is_deleted = false
    )
  );
create policy couple_comments_insert_member on public.couple_comments
  for insert to authenticated with check (
    user_id = auth.uid() and is_deleted = false and public.can_write_space(space_id)
    and exists (
      select 1 from public.weekly_answers a
      where a.id = couple_comments.answer_id and a.space_id = couple_comments.space_id
        and a.is_deleted = false
    )
    and (parent_id is null or public.can_reply_in_space(parent_id, answer_id, space_id))
  );
create policy couple_comments_update_author on public.couple_comments
  for update to authenticated
  using (user_id = auth.uid() and is_deleted = false and public.can_write_space(space_id))
  with check (user_id = auth.uid() and is_deleted = false and public.can_write_space(space_id));

-- Sonhos (todos os membros criam e atualizam; só o autor oculta)
create policy couple_dreams_select_member on public.couple_dreams
  for select to authenticated
  using (is_deleted = false and public.is_space_member(space_id));
create policy couple_dreams_insert_member on public.couple_dreams
  for insert to authenticated with check (
    created_by = auth.uid() and is_deleted = false and deleted_at is null
    and public.can_write_space(space_id)
  );
create policy couple_dreams_update_member on public.couple_dreams
  for update to authenticated
  using (is_deleted = false and public.can_write_space(space_id))
  with check (is_deleted = false and public.can_write_space(space_id));

-- =============================================================================
-- 10. Exclusões lógicas (recriadas com regras de espaço)
--     Só o autor oculta o próprio conteúdo: ninguém apaga sozinho o histórico
--     construído pelo outro. Nada é removido fisicamente.
-- =============================================================================

create or replace function public.soft_delete_my_date(p_date_id uuid)
returns boolean language plpgsql security definer set search_path = ''
as $$
declare v_rows integer;
begin
  if auth.uid() is null then
    raise exception 'Authentication required' using errcode = '42501';
  end if;
  update public.dates set is_deleted = true, deleted_at = now()
  where id = p_date_id and user_id = auth.uid() and is_deleted = false
    and public.can_write_space(space_id);
  get diagnostics v_rows = row_count;
  return v_rows = 1;
end;
$$;

create or replace function public.soft_delete_my_photo(p_photo_id uuid)
returns boolean language plpgsql security definer set search_path = ''
as $$
declare v_rows integer;
begin
  if auth.uid() is null then
    raise exception 'Authentication required' using errcode = '42501';
  end if;
  update public.photos as p
  set is_deleted = true, deleted_at = now(), is_cover = false
  from public.dates as d
  where p.id = p_photo_id and p.date_id = d.id
    and (p.uploaded_by = auth.uid() or d.user_id = auth.uid())
    and d.is_deleted = false and p.is_deleted = false
    and public.can_write_space(d.space_id);
  get diagnostics v_rows = row_count;
  return v_rows = 1;
end;
$$;

create or replace function public.soft_delete_my_note(p_note_id uuid)
returns boolean language plpgsql security definer set search_path = ''
as $$
declare v_rows integer;
begin
  if auth.uid() is null then
    raise exception 'Authentication required' using errcode = '42501';
  end if;
  update public.notes set is_deleted = true, deleted_at = now()
  where id = p_note_id and user_id = auth.uid() and is_deleted = false
    and public.can_write_space(space_id);
  get diagnostics v_rows = row_count;
  return v_rows = 1;
end;
$$;

create or replace function public.soft_delete_my_special_event(p_event_id uuid)
returns boolean language plpgsql security definer set search_path = ''
as $$
declare v_rows integer;
begin
  if auth.uid() is null then
    raise exception 'Authentication required' using errcode = '42501';
  end if;
  update public.special_events set is_deleted = true, deleted_at = now()
  where id = p_event_id and user_id = auth.uid() and is_deleted = false
    and public.can_write_space(space_id);
  get diagnostics v_rows = row_count;
  return v_rows = 1;
end;
$$;

create or replace function public.soft_delete_my_weekly_answer(p_answer_id uuid)
returns boolean language plpgsql security definer set search_path = ''
as $$
declare v_rows integer;
begin
  if auth.uid() is null then
    raise exception 'Authentication required' using errcode = '42501';
  end if;
  update public.weekly_answers set is_deleted = true, deleted_at = now()
  where id = p_answer_id and user_id = auth.uid() and is_deleted = false
    and public.can_write_space(space_id);
  get diagnostics v_rows = row_count;
  return v_rows = 1;
end;
$$;

create or replace function public.soft_delete_my_comment(p_comment_id uuid)
returns boolean language plpgsql security definer set search_path = ''
as $$
declare v_rows integer;
begin
  if auth.uid() is null then
    raise exception 'Authentication required' using errcode = '42501';
  end if;
  update public.couple_comments set is_deleted = true, deleted_at = now()
  where id = p_comment_id and user_id = auth.uid() and is_deleted = false
    and public.can_write_space(space_id);
  get diagnostics v_rows = row_count;
  return v_rows = 1;
end;
$$;

create or replace function public.soft_delete_couple_dream(p_dream_id uuid)
returns boolean language plpgsql security definer set search_path = ''
as $$
declare v_rows integer;
begin
  if auth.uid() is null then
    raise exception 'Authentication required' using errcode = '42501';
  end if;
  update public.couple_dreams set is_deleted = true, deleted_at = now()
  where id = p_dream_id and created_by = auth.uid() and is_deleted = false
    and public.can_write_space(space_id);
  get diagnostics v_rows = row_count;
  return v_rows = 1;
end;
$$;

create function public.soft_delete_my_perspective(p_perspective_id uuid)
returns boolean language plpgsql security definer set search_path = ''
as $$
declare v_rows integer;
begin
  if auth.uid() is null then
    raise exception 'Authentication required' using errcode = '42501';
  end if;
  update public.memory_perspectives set is_deleted = true, deleted_at = now()
  where id = p_perspective_id and user_id = auth.uid() and is_deleted = false
    and public.can_write_space(space_id);
  get diagnostics v_rows = row_count;
  return v_rows = 1;
end;
$$;
revoke all on function public.soft_delete_my_perspective(uuid) from public, anon, authenticated;
grant execute on function public.soft_delete_my_perspective(uuid) to authenticated;

-- Curtir nota de qualquer membro (sem permitir editar o conteúdo).
create function public.like_note(p_note_id uuid)
returns integer language plpgsql security definer set search_path = ''
as $$
declare v_count integer;
begin
  if auth.uid() is null then
    raise exception 'Authentication required' using errcode = '42501';
  end if;
  update public.notes set likes_count = likes_count + 1
  where id = p_note_id and is_deleted = false and public.can_write_space(space_id)
  returning likes_count into v_count;
  return v_count;
end;
$$;
revoke all on function public.like_note(uuid) from public, anon, authenticated;
grant execute on function public.like_note(uuid) to authenticated;

-- =============================================================================
-- 11. Criação de encontros e tags no espaço
-- =============================================================================

drop function if exists public.create_date_with_relations(
  text, text, text, smallint, timestamptz, text[], text[]
);

create function public.create_date_with_relations(
  p_space_id     uuid,
  p_title        text,
  p_description  text,
  p_location     text,
  p_rating       smallint,
  p_happened_at  timestamptz,
  p_tag_names    text[],
  p_photo_paths  text[]
)
returns uuid language plpgsql security invoker set search_path = ''
as $$
declare
  v_user_id  uuid := auth.uid();
  v_date_id  uuid;
  v_tag_id   uuid;
  v_tag_name text;
  v_path     text;
  v_position int := 0;
begin
  if v_user_id is null then
    raise exception 'Não autenticado.' using errcode = '42501';
  end if;
  if not public.can_write_space(p_space_id) then
    raise exception 'Sem permissão para escrever neste espaço.' using errcode = '42501';
  end if;

  insert into public.dates (space_id, user_id, title, description, location, rating, happened_at)
  values (p_space_id, v_user_id, p_title, p_description, p_location, p_rating,
          coalesce(p_happened_at, timezone('utc', now())))
  returning id into v_date_id;

  if p_tag_names is not null then
    foreach v_tag_name in array p_tag_names loop
      v_tag_name := trim(v_tag_name);
      continue when v_tag_name = '';
      insert into public.tags (space_id, user_id, name)
      values (p_space_id, v_user_id, v_tag_name)
      on conflict (space_id, name) do update set name = public.tags.name
      returning id into v_tag_id;
      insert into public.date_tags (date_id, tag_id)
      values (v_date_id, v_tag_id)
      on conflict (date_id, tag_id) do nothing;
    end loop;
  end if;

  if p_photo_paths is not null then
    foreach v_path in array p_photo_paths loop
      insert into public.photos (date_id, storage_path, position, uploaded_by)
      values (v_date_id, v_path, v_position, v_user_id);
      v_position := v_position + 1;
    end loop;
  end if;

  return v_date_id;
end;
$$;
revoke all on function public.create_date_with_relations(
  uuid, text, text, text, smallint, timestamptz, text[], text[]
) from public, anon;
grant execute on function public.create_date_with_relations(
  uuid, text, text, text, smallint, timestamptz, text[], text[]
) to authenticated;

-- Sincroniza as tags de um encontro (cria por nome no espaço do encontro,
-- reativa associações e oculta as removidas). Executa com RLS do chamador.
create function public.set_date_tags(p_date_id uuid, p_tag_names text[])
returns void language plpgsql security invoker set search_path = ''
as $$
declare
  v_space uuid;
  v_name text;
  v_tag uuid;
  v_keep uuid[] := '{}';
begin
  select d.space_id into v_space from public.dates d where d.id = p_date_id;
  if v_space is null or not public.can_write_space(v_space) then
    raise exception 'Encontro não encontrado ou sem permissão.' using errcode = '42501';
  end if;

  foreach v_name in array coalesce(p_tag_names, '{}') loop
    v_name := trim(v_name);
    continue when v_name = '';
    insert into public.tags (space_id, user_id, name)
    values (v_space, auth.uid(), v_name)
    on conflict (space_id, name) do update set name = public.tags.name
    returning id into v_tag;
    insert into public.date_tags (date_id, tag_id)
    values (p_date_id, v_tag)
    on conflict (date_id, tag_id) do update set is_deleted = false, deleted_at = null;
    v_keep := v_keep || v_tag;
  end loop;

  update public.date_tags set is_deleted = true, deleted_at = now()
  where date_id = p_date_id and is_deleted = false and not (tag_id = any(v_keep));
end;
$$;
revoke all on function public.set_date_tags(uuid, text[]) from public, anon;
grant execute on function public.set_date_tags(uuid, text[]) to authenticated;

-- =============================================================================
-- 12. Gerenciamento de espaços, membros e convites
-- =============================================================================

create function public.create_space(p_name text)
returns uuid language plpgsql security definer set search_path = ''
as $$
declare
  v_user uuid := auth.uid();
  v_id uuid;
begin
  if v_user is null then
    raise exception 'Authentication required' using errcode = '42501';
  end if;
  insert into public.spaces (name, created_by) values (btrim(p_name), v_user)
  returning id into v_id;
  insert into public.space_members (space_id, user_id, role) values (v_id, v_user, 'owner');
  return v_id;
end;
$$;

create function public.update_space(p_space_id uuid, p_name text, p_cover_path text)
returns boolean language plpgsql security definer set search_path = ''
as $$
begin
  if not public.can_write_space(p_space_id) then
    raise exception 'Sem permissão para editar este espaço' using errcode = '42501';
  end if;
  if p_cover_path is not null and (
       p_cover_path not like 'spaces/' || p_space_id::text || '/%'
       or position('..' in p_cover_path) > 0) then
    raise exception 'Capa inválida' using errcode = '22023';
  end if;
  update public.spaces set name = btrim(p_name), cover_path = p_cover_path
  where id = p_space_id;
  return true;
end;
$$;

-- Perfis (nome e foto) de quem participa ou participou de um espaço.
create function public.get_space_members(p_space_id uuid)
returns table (
  user_id uuid, full_name text, avatar_url text,
  role text, joined_at timestamptz, left_at timestamptz
)
language sql stable security definer set search_path = ''
as $$
  select m.user_id, p.full_name, p.avatar_url, m.role, m.joined_at, m.left_at
  from public.space_members m
  left join public.profiles p on p.id = m.user_id
  where m.space_id = p_space_id and public.is_space_member(p_space_id)
  order by m.joined_at;
$$;

create function public.create_space_invite(p_space_id uuid, p_token_hash text)
returns uuid language plpgsql security definer set search_path = ''
as $$
declare
  v_user uuid := auth.uid();
  v_id uuid;
begin
  if v_user is null then
    raise exception 'Authentication required' using errcode = '42501';
  end if;
  if p_token_hash !~ '^[a-f0-9]{64}$' then
    raise exception 'Invalid token hash' using errcode = '22023';
  end if;
  if not public.is_space_owner(p_space_id) then
    raise exception 'Apenas o responsável pelo espaço pode convidar' using errcode = '42501';
  end if;
  perform 1 from public.spaces where id = p_space_id for update;
  if exists (select 1 from public.spaces where id = p_space_id
             and (archived_at is not null or is_legacy)) then
    raise exception 'Este espaço não aceita convites' using errcode = '42501';
  end if;
  if (select count(*) from public.space_members
      where space_id = p_space_id and left_at is null) >= 2 then
    raise exception 'O espaço já tem duas pessoas' using errcode = '23514';
  end if;
  update public.space_invites set revoked_at = now()
  where space_id = p_space_id and accepted_at is null and revoked_at is null;
  insert into public.space_invites (space_id, created_by, token_hash, expires_at)
  values (p_space_id, v_user, p_token_hash, now() + interval '48 hours')
  returning id into v_id;
  return v_id;
end;
$$;

create function public.get_space_invite_preview(p_token_hash text)
returns table (space_name text, inviter_name text, is_valid boolean, already_member boolean)
language sql stable security definer set search_path = ''
as $$
  select s.name,
         coalesce(p.full_name, 'Alguém'),
         (i.accepted_at is null and i.revoked_at is null and i.expires_at > now()
          and s.archived_at is null),
         exists (select 1 from public.space_members m
                 where m.space_id = s.id and m.user_id = auth.uid() and m.left_at is null)
  from public.space_invites i
  join public.spaces s on s.id = i.space_id
  left join public.profiles p on p.id = i.created_by
  where i.token_hash = p_token_hash and auth.uid() is not null;
$$;

create function public.accept_space_invite(p_token_hash text)
returns uuid language plpgsql security definer set search_path = ''
as $$
declare
  v_user uuid := auth.uid();
  v_invite uuid;
  v_space uuid;
begin
  if v_user is null then
    raise exception 'Authentication required' using errcode = '42501';
  end if;
  if p_token_hash !~ '^[a-f0-9]{64}$' then
    raise exception 'Convite inválido' using errcode = '22023';
  end if;
  select id, space_id into v_invite, v_space from public.space_invites
  where token_hash = p_token_hash;
  if v_invite is null then
    raise exception 'Convite inválido' using errcode = '42501';
  end if;
  perform 1 from public.spaces where id = v_space for update;
  if not exists (
    select 1 from public.space_invites i join public.spaces s on s.id = i.space_id
    where i.id = v_invite and i.accepted_at is null and i.revoked_at is null
      and i.expires_at > now() and s.archived_at is null
  ) then
    raise exception 'Convite expirado ou já utilizado' using errcode = '42501';
  end if;
  if exists (select 1 from public.space_members
             where space_id = v_space and user_id = v_user and left_at is null) then
    raise exception 'Você já participa deste espaço' using errcode = '23505';
  end if;
  if (select count(*) from public.space_members
      where space_id = v_space and left_at is null) >= 2 then
    raise exception 'O espaço já tem duas pessoas' using errcode = '23514';
  end if;
  -- Um espaço com histórico de outra pessoa que saiu não recebe alguém novo:
  -- uma nova relação deve começar em um novo espaço.
  if exists (select 1 from public.space_members
             where space_id = v_space and left_at is not null and user_id <> v_user) then
    raise exception 'Este espaço guarda a história de outra pessoa. Crie um novo espaço.'
      using errcode = '42501';
  end if;

  insert into public.space_members (space_id, user_id, role)
  values (v_space, v_user, 'member')
  on conflict (space_id, user_id) do update
    set left_at = null, removed_by = null, role = 'member', joined_at = now();
  update public.space_invites set accepted_by = v_user, accepted_at = now()
  where id = v_invite;
  return v_space;
end;
$$;

create function public.list_space_invites(p_space_id uuid)
returns table (
  id uuid, created_at timestamptz, expires_at timestamptz,
  accepted_at timestamptz, revoked_at timestamptz, accepted_by uuid
)
language sql stable security definer set search_path = ''
as $$
  select i.id, i.created_at, i.expires_at, i.accepted_at, i.revoked_at, i.accepted_by
  from public.space_invites i
  where i.space_id = p_space_id and public.is_space_owner(p_space_id)
  order by i.created_at desc
  limit 20;
$$;

create function public.revoke_space_invite(p_invite_id uuid)
returns boolean language plpgsql security definer set search_path = ''
as $$
declare v_rows integer;
begin
  update public.space_invites i set revoked_at = now()
  where i.id = p_invite_id and i.accepted_at is null and i.revoked_at is null
    and public.is_space_owner(i.space_id);
  get diagnostics v_rows = row_count;
  return v_rows = 1;
end;
$$;

-- Sair: o conteúdo criado permanece no espaço. Se o responsável sair, a
-- responsabilidade passa para o outro membro ativo.
create function public.leave_space(p_space_id uuid)
returns boolean language plpgsql security definer set search_path = ''
as $$
declare
  v_user uuid := auth.uid();
  v_role text;
  v_next uuid;
begin
  if v_user is null then
    raise exception 'Authentication required' using errcode = '42501';
  end if;
  perform 1 from public.spaces where id = p_space_id for update;
  select role into v_role from public.space_members
  where space_id = p_space_id and user_id = v_user and left_at is null;
  if v_role is null then
    return false;
  end if;
  if v_role = 'owner' then
    select user_id into v_next from public.space_members
    where space_id = p_space_id and left_at is null and user_id <> v_user
    order by joined_at limit 1;
    if v_next is null then
      raise exception 'Você é a única pessoa no espaço. Arquive-o em vez de sair.'
        using errcode = '42501';
    end if;
    update public.space_members set role = 'member', left_at = now()
    where space_id = p_space_id and user_id = v_user;
    update public.space_members set role = 'owner'
    where space_id = p_space_id and user_id = v_next;
  else
    update public.space_members set left_at = now()
    where space_id = p_space_id and user_id = v_user;
  end if;
  update public.space_invites set revoked_at = now()
  where space_id = p_space_id and created_by = v_user
    and accepted_at is null and revoked_at is null;
  return true;
end;
$$;

-- Revogar acesso de outra pessoa (somente o responsável).
create function public.remove_space_member(p_space_id uuid, p_user_id uuid)
returns boolean language plpgsql security definer set search_path = ''
as $$
declare v_rows integer;
begin
  if not public.is_space_owner(p_space_id) or p_user_id = auth.uid() then
    raise exception 'Sem permissão' using errcode = '42501';
  end if;
  update public.space_members set left_at = now(), removed_by = auth.uid()
  where space_id = p_space_id and user_id = p_user_id and left_at is null;
  get diagnostics v_rows = row_count;
  return v_rows = 1;
end;
$$;

-- Arquivar: somente leitura para sempre; histórico preservado.
create function public.archive_space(p_space_id uuid)
returns boolean language plpgsql security definer set search_path = ''
as $$
declare v_rows integer;
begin
  if not public.is_space_owner(p_space_id) then
    raise exception 'Apenas o responsável pode arquivar o espaço' using errcode = '42501';
  end if;
  update public.spaces set archived_at = now(), archived_by = auth.uid()
  where id = p_space_id and archived_at is null;
  get diagnostics v_rows = row_count;
  update public.space_invites set revoked_at = now()
  where space_id = p_space_id and accepted_at is null and revoked_at is null;
  return v_rows = 1;
end;
$$;

do $$
declare
  f text;
begin
  foreach f in array array[
    'public.create_space(text)',
    'public.update_space(uuid, text, text)',
    'public.get_space_members(uuid)',
    'public.create_space_invite(uuid, text)',
    'public.get_space_invite_preview(text)',
    'public.accept_space_invite(text)',
    'public.list_space_invites(uuid)',
    'public.revoke_space_invite(uuid)',
    'public.leave_space(uuid)',
    'public.remove_space_member(uuid, uuid)',
    'public.archive_space(uuid)'
  ] loop
    execute format('revoke all on function %s from public, anon', f);
    execute format('grant execute on function %s to authenticated', f);
  end loop;
end $$;

-- RPCs do modelo antigo de casal deixam de ser usadas.
revoke execute on function public.create_my_couple() from authenticated;
revoke execute on function public.issue_couple_invite(text) from authenticated;
revoke execute on function public.accept_couple_invite(text, boolean) from authenticated;

-- =============================================================================
-- 13. Storage: acesso por espaço
--   * spaces/{space_id}/...      -> membros leem; quem pode escrever envia
--   * drafts/{user_id}/...       -> rascunhos do próprio usuário
--   * caminhos antigos {user_id}/... -> legíveis por membros do espaço do
--     encontro ao qual a foto pertence (o caminho é validado na inserção)
--   Sem UPDATE/DELETE: arquivos nunca são sobrescritos nem apagados pelo app.
-- =============================================================================

create function public.can_read_photo_object(p_name text)
returns boolean language sql stable security definer set search_path = ''
as $$
  select exists (
    select 1 from public.photos p
    join public.dates d on d.id = p.date_id
    where p.storage_path = p_name and p.is_deleted = false and d.is_deleted = false
      and public.is_space_member(d.space_id)
  ) or exists (
    select 1 from public.spaces s
    where s.cover_path = p_name and public.is_space_member(s.id)
  );
$$;
revoke all on function public.can_read_photo_object(text) from public, anon;
grant execute on function public.can_read_photo_object(text) to authenticated;

drop policy if exists memories_photos_select_own on storage.objects;
drop policy if exists memories_photos_insert_own on storage.objects;
drop policy if exists memories_photos_update_own on storage.objects;
drop policy if exists memories_photos_delete_own on storage.objects;

create policy memories_photos_select_space on storage.objects
  for select to authenticated using (
    bucket_id = 'memories-photos' and (
      public.is_space_member(public.space_id_from_path(name))
      or (split_part(name, '/', 1) = 'drafts' and split_part(name, '/', 2) = auth.uid()::text)
      or public.can_read_photo_object(name)
    )
  );

create policy memories_photos_insert_space on storage.objects
  for insert to authenticated with check (
    bucket_id = 'memories-photos' and position('..' in name) = 0 and (
      public.can_write_space(public.space_id_from_path(name))
      or (split_part(name, '/', 1) = 'drafts' and split_part(name, '/', 2) = auth.uid()::text)
    )
  );

-- =============================================================================
-- 14. Permissões de tabela para o papel autenticado
-- =============================================================================

grant select on public.spaces, public.space_members to authenticated;
grant select, insert, update on public.memory_perspectives to authenticated;
revoke all on public.space_invites, public.memory_revisions from anon, authenticated;

commit;
