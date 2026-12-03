-- =============================================================================
-- Migration: capsules_recap_home
-- Purpose:   Nova etapa do Memories:
--   * Home emocional: data de início do relacionamento (spaces.started_on) e
--     aniversário dos participantes (profiles.birthday).
--   * Cápsulas do tempo multimídia com abertura garantida pelo horário do
--     servidor (RLS + Storage), modalidades "para mim", "para meu parceiro" e
--     "para nós", contribuições secretas e notificações sem conteúdo.
--   * Retrospectiva e cards: consentimento para uso externo de relatos e fotos,
--     presets de personalização por usuário.
--   * Comercialização: planos com limites configuráveis e métricas de uso sem
--     conteúdo íntimo.
--
-- Nenhum dado existente é alterado: só são criadas tabelas, colunas com
-- valor padrão, funções e policies novas. Executa numa única transação e
-- recusa reaplicação.
-- =============================================================================

begin;

do $$
begin
  if to_regclass('public.spaces') is null then
    raise exception 'Aplique antes a migration de espaços (20261203120000_spaces.sql).';
  end if;
  if to_regclass('public.time_capsules') is not null then
    raise exception 'A migration de cápsulas já foi aplicada (public.time_capsules existe).';
  end if;
end $$;

-- =============================================================================
-- 1. Planos e limites (preparação comercial; nada é bloqueado por pagamento)
-- =============================================================================

create table public.plans (
  id          text    primary key check (id ~ '^[a-z0-9_]{1,30}$'),
  name        text    not null,
  limits      jsonb   not null check (jsonb_typeof(limits) = 'object'),
  is_default  boolean not null default false,
  created_at  timestamptz not null default now()
);
comment on table public.plans is
  'Planos e seus limites. Alterar valores aqui muda os limites sem deploy. Pagamentos ainda não existem.';

-- Limites do plano gratuito propositalmente generosos: a etapa atual não
-- restringe funcionalidades, só prepara a estrutura.
insert into public.plans (id, name, is_default, limits) values
  ('free', 'Gratuito', true, jsonb_build_object(
    'storage_mb', 2048,
    'capsule_image_mb', 10,
    'capsule_video_mb', 50,
    'capsule_audio_mb', 25,
    'max_items_per_capsule', 60,
    'max_pending_capsules', 100,
    'premium_templates', 1,
    'export_max_px', 1920
  )),
  ('premium', 'Premium', false, jsonb_build_object(
    'storage_mb', 51200,
    'capsule_image_mb', 20,
    'capsule_video_mb', 50,
    'capsule_audio_mb', 50,
    'max_items_per_capsule', 200,
    'max_pending_capsules', 1000,
    'premium_templates', 1,
    'export_max_px', 3840
  ));

alter table public.spaces
  add column plan_id text not null default 'free' references public.plans(id);
comment on column public.spaces.plan_id is
  'Plano do espaço (cotas compartilhadas pelos participantes).';

alter table public.plans enable row level security;
create policy plans_select_all on public.plans for select to authenticated using (true);
grant select on public.plans to authenticated;
revoke insert, update, delete on public.plans from anon, authenticated;

-- Valor numérico de um limite do plano do espaço (null = sem limite).
create function public.space_plan_limit(p_space_id uuid, p_key text)
returns numeric language sql stable security definer set search_path = ''
as $$
  select (p.limits ->> p_key)::numeric
  from public.spaces s join public.plans p on p.id = s.plan_id
  where s.id = p_space_id;
$$;
revoke all on function public.space_plan_limit(uuid, text) from public, anon;
grant execute on function public.space_plan_limit(uuid, text) to authenticated;

-- =============================================================================
-- 2. Identidade do espaço e dos participantes
-- =============================================================================

alter table public.spaces
  add column started_on date check (started_on is null or started_on between date '1900-01-01' and date '2200-01-01');
comment on column public.spaces.started_on is
  'Início do relacionamento (opcional; espaços individuais podem deixar vazio).';

alter table public.profiles
  add column birthday date check (birthday is null or birthday between date '1900-01-01' and date '2100-01-01');
comment on column public.profiles.birthday is
  'Aniversário do usuário. Visível para quem participa dos mesmos espaços (contagem regressiva na Home).';

create function public.set_space_started_on(p_space_id uuid, p_started_on date)
returns boolean language plpgsql security definer set search_path = ''
as $$
begin
  if not public.can_write_space(p_space_id) then
    raise exception 'Sem permissão para editar este espaço' using errcode = '42501';
  end if;
  if p_started_on is not null and p_started_on > current_date + 1 then
    raise exception 'A data de início não pode estar no futuro' using errcode = '22023';
  end if;
  update public.spaces set started_on = p_started_on where id = p_space_id;
  return true;
end;
$$;
revoke all on function public.set_space_started_on(uuid, date) from public, anon;
grant execute on function public.set_space_started_on(uuid, date) to authenticated;

-- Agora também devolve o aniversário (para membros do mesmo espaço).
drop function public.get_space_members(uuid);
create function public.get_space_members(p_space_id uuid)
returns table (
  user_id uuid, full_name text, avatar_url text,
  role text, joined_at timestamptz, left_at timestamptz, birthday date
)
language sql stable security definer set search_path = ''
as $$
  select m.user_id, p.full_name, p.avatar_url, m.role, m.joined_at, m.left_at,
         case when m.left_at is null then p.birthday end
  from public.space_members m
  left join public.profiles p on p.id = m.user_id
  where m.space_id = p_space_id and public.is_space_member(p_space_id)
  order by m.joined_at;
$$;
revoke all on function public.get_space_members(uuid) from public, anon;
grant execute on function public.get_space_members(uuid) to authenticated;

-- =============================================================================
-- 3. Consentimento para uso externo (cards compartilháveis)
-- =============================================================================

alter table public.memory_perspectives
  add column allow_external_share boolean not null default false;
comment on column public.memory_perspectives.allow_external_share is
  'O autor autoriza usar este relato em cards exportados por outra pessoa do espaço.';

alter table public.photos
  add column share_externally boolean not null default true;
comment on column public.photos.share_externally is
  'Quem enviou a foto permite que ela apareça em cards exportados por outras pessoas do espaço.';

-- Só quem enviou a foto muda a autorização de uso externo dela.
create function public.guard_photo_share_flag()
returns trigger language plpgsql set search_path = ''
as $$
begin
  if new.share_externally is distinct from old.share_externally
     and auth.uid() is not null and old.uploaded_by is distinct from auth.uid() then
    raise exception 'Só quem enviou a foto decide sobre o uso externo' using errcode = '42501';
  end if;
  return new;
end;
$$;
create trigger trg_photos_guard_share_flag
  before update on public.photos
  for each row execute function public.guard_photo_share_flag();

-- =============================================================================
-- 4. Cápsulas do tempo
-- =============================================================================

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'capsule-media', 'capsule-media', false,
  50 * 1024 * 1024,
  array[
    'image/jpeg', 'image/png', 'image/webp',
    'video/mp4', 'video/webm', 'video/quicktime',
    'audio/mpeg', 'audio/mp4', 'audio/x-m4a', 'audio/aac', 'audio/webm', 'audio/ogg', 'audio/wav'
  ]
)
on conflict (id) do nothing;

create table public.time_capsules (
  id                     uuid        primary key default gen_random_uuid(),
  space_id               uuid        not null references public.spaces(id),
  created_by             uuid        not null default auth.uid() references auth.users(id),
  title                  text        not null check (char_length(btrim(title)) between 1 and 120),
  description            text        check (description is null or char_length(description) <= 2000),
  cover_path             text        check (cover_path is null or char_length(cover_path) <= 500),
  mode                   text        not null check (mode in ('self', 'partner', 'together')),
  recipient_id           uuid        references auth.users(id),
  secret_contributions   boolean     not null default true,
  status                 text        not null default 'draft'
                         check (status in ('draft', 'collecting', 'sealed', 'opened', 'archived', 'cancelled')),
  opens_at               timestamptz not null,
  notify_days_before     smallint    not null default 7 check (notify_days_before between 0 and 365),
  notify_on_contribution boolean     not null default true,
  sealed_at              timestamptz,
  first_opened_at        timestamptz,
  archived_at            timestamptz,
  cancelled_at           timestamptz,
  cancelled_by           uuid        references auth.users(id),
  created_at             timestamptz not null default now(),
  updated_at             timestamptz not null default now(),
  constraint time_capsules_recipient_mode check ((mode = 'partner') = (recipient_id is not null)),
  constraint time_capsules_recipient_not_author check (recipient_id is distinct from created_by)
);
comment on table public.time_capsules is
  'Cápsula do tempo. O conteúdo só é legível depois de selada e de opens_at (horário do servidor).';
comment on column public.time_capsules.status is
  'draft/collecting = em preparação; sealed = fechada (disponível quando now() >= opens_at); opened; archived; cancelled.';

create index time_capsules_space_status_idx on public.time_capsules(space_id, status, opens_at);
create index time_capsules_recipient_idx on public.time_capsules(recipient_id) where recipient_id is not null;

create trigger trg_time_capsules_updated_at
  before update on public.time_capsules
  for each row execute function public.set_updated_at();

create table public.time_capsule_items (
  id               uuid        primary key default gen_random_uuid(),
  capsule_id       uuid        not null references public.time_capsules(id),
  space_id         uuid        not null references public.spaces(id),
  author_id        uuid        not null default auth.uid() references auth.users(id),
  kind             text        not null check (kind in ('text', 'letter', 'photo', 'video', 'audio', 'memory')),
  body             text        check (body is null or char_length(body) <= 20000),
  storage_path     text        check (storage_path is null or char_length(storage_path) <= 500),
  mime_type        text        check (mime_type is null or char_length(mime_type) <= 100),
  size_bytes       bigint      check (size_bytes is null or size_bytes >= 0),
  duration_seconds numeric     check (duration_seconds is null or duration_seconds >= 0),
  date_id          uuid        references public.dates(id),
  position         integer     not null default 0,
  allow_memory_use boolean     not null default false,
  withdrawn_at     timestamptz,
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now()
);
comment on table public.time_capsule_items is
  'Conteúdo de uma cápsula. Cada item mantém o autor. Itens retirados (withdrawn_at) nunca são exibidos.';
comment on column public.time_capsule_items.allow_memory_use is
  'O autor autoriza transformar este item numa memória do espaço depois da abertura.';

create index time_capsule_items_capsule_idx on public.time_capsule_items(capsule_id, position);
create index time_capsule_items_path_idx on public.time_capsule_items(storage_path) where storage_path is not null;

create trigger trg_time_capsule_items_updated_at
  before update on public.time_capsule_items
  for each row execute function public.set_updated_at();

create table public.time_capsule_openings (
  capsule_id         uuid        not null references public.time_capsules(id),
  user_id            uuid        not null references auth.users(id),
  opened_at          timestamptz not null default now(),
  feeling            text        check (feeling is null or char_length(feeling) <= 1000),
  feeling_updated_at timestamptz,
  primary key (capsule_id, user_id)
);
comment on table public.time_capsule_openings is
  'Quem abriu a cápsula, quando, e como se sentiu ao abrir.';

-- Mudanças de estado só acontecem dentro das RPCs, que ligam esta flag.
create function public.capsule_tx_allowed()
returns boolean language sql stable set search_path = ''
as $$
  select coalesce(current_setting('memories.capsule_tx', true), '') = 'on';
$$;

-- -----------------------------------------------------------------------------
-- 4.1 Regras de acesso
-- -----------------------------------------------------------------------------

-- Quem enxerga a existência da cápsula (título, capa, data de abertura).
create function public.can_see_capsule(p_capsule_id uuid)
returns boolean language sql stable security definer set search_path = ''
as $$
  select exists (
    select 1 from public.time_capsules c
    where c.id = p_capsule_id
      and public.is_space_member(c.space_id)
      and (
        c.created_by = auth.uid()
        or c.mode = 'together'
        or (c.mode = 'partner' and c.recipient_id = auth.uid()
            and c.status in ('sealed', 'opened', 'archived'))
      )
  );
$$;

-- Destinatários do conteúdo depois da abertura.
create function public.is_capsule_reader(p_capsule_id uuid)
returns boolean language sql stable security definer set search_path = ''
as $$
  select exists (
    select 1 from public.time_capsules c
    where c.id = p_capsule_id
      and public.is_space_member(c.space_id)
      and (
        c.created_by = auth.uid()
        or (c.mode = 'partner' and c.recipient_id = auth.uid())
        or c.mode = 'together'
      )
  );
$$;

-- Cápsula fechada cujo horário de abertura (do servidor) já chegou.
create function public.capsule_is_open(p_capsule_id uuid)
returns boolean language sql stable security definer set search_path = ''
as $$
  select exists (
    select 1 from public.time_capsules c
    where c.id = p_capsule_id
      and c.status in ('sealed', 'opened', 'archived')
      and c.opens_at <= now()
  );
$$;

-- Pode adicionar ou editar conteúdo (antes de selar, em espaço ativo).
create function public.can_contribute_capsule(p_capsule_id uuid)
returns boolean language sql stable security definer set search_path = ''
as $$
  select exists (
    select 1 from public.time_capsules c
    where c.id = p_capsule_id
      and public.can_write_space(c.space_id)
      and (
        (c.status = 'draft' and c.created_by = auth.uid())
        or (c.status = 'collecting' and c.mode = 'together')
      )
  );
$$;

-- Estado atual da cápsula (para policies avaliadas na própria linha do item).
create function public.capsule_status(p_capsule_id uuid)
returns text language sql stable security definer set search_path = ''
as $$
  select c.status from public.time_capsules c where c.id = p_capsule_id;
$$;

-- Leitura compartilhada (por quem não é o autor do item): contribuições não
-- secretas durante a coleta, ou qualquer conteúdo depois da abertura.
create function public.can_read_capsule_shared(p_capsule_id uuid)
returns boolean language sql stable security definer set search_path = ''
as $$
  select exists (
    select 1 from public.time_capsules c
    where c.id = p_capsule_id
      and public.is_space_member(c.space_id)
      and (
        (c.status = 'collecting' and c.mode = 'together' and not c.secret_contributions)
        or (c.status in ('sealed', 'opened', 'archived') and c.opens_at <= now()
            and public.is_capsule_reader(c.id))
      )
  );
$$;

-- Leitura de um item: o próprio autor antes de selar; contribuições abertas
-- (não secretas) enquanto a cápsula "para nós" recebe conteúdo; e todos os
-- destinatários somente depois da data de abertura. Depois de selada, nem o
-- autor lê antes da hora.
create function public.can_read_capsule_item(p_item_id uuid)
returns boolean language sql stable security definer set search_path = ''
as $$
  select exists (
    select 1 from public.time_capsule_items i
    join public.time_capsules c on c.id = i.capsule_id
    where i.id = p_item_id
      and i.withdrawn_at is null
      and public.is_space_member(c.space_id)
      and (
        (i.author_id = auth.uid() and c.status in ('draft', 'collecting', 'cancelled'))
        or public.can_read_capsule_shared(c.id)
      )
  );
$$;

-- Leitura de um arquivo do bucket capsule-media.
--   capsules/{space_id}/{capsule_id}/{author_id}/{arquivo}
create function public.can_read_capsule_object(p_name text)
returns boolean language sql stable security definer set search_path = ''
as $$
  select
    -- capa: visível para quem enxerga a cápsula
    exists (
      select 1 from public.time_capsules c
      where c.cover_path = p_name and public.can_see_capsule(c.id)
    )
    -- arquivo de um item legível
    or exists (
      select 1 from public.time_capsule_items i
      where i.storage_path = p_name and public.can_read_capsule_item(i.id)
    )
    -- envio recém-feito pelo próprio autor, antes de selar (pré-visualização)
    or (
      split_part(p_name, '/', 1) = 'capsules'
      and split_part(p_name, '/', 4) = auth.uid()::text
      and exists (
        select 1 from public.time_capsules c
        where c.id::text = split_part(p_name, '/', 3)
          and c.space_id::text = split_part(p_name, '/', 2)
          and c.status in ('draft', 'collecting', 'cancelled')
          and public.is_space_member(c.space_id)
      )
    );
$$;

-- -----------------------------------------------------------------------------
-- 4.2 Guardas de integridade
-- -----------------------------------------------------------------------------

-- SECURITY DEFINER: as verificações precisam enxergar itens secretos dos
-- outros (contagens e cotas), que o RLS esconde de quem está editando.
create function public.guard_time_capsules()
returns trigger language plpgsql security definer set search_path = ''
as $$
declare
  v_pending integer;
  v_limit numeric;
begin
  if tg_op = 'INSERT' then
    if auth.uid() is not null and new.created_by is distinct from auth.uid() then
      raise exception 'A cápsula deve ser criada pelo próprio usuário' using errcode = '42501';
    end if;
    if new.opens_at <= now() + interval '1 minute' then
      raise exception 'A data de abertura precisa estar no futuro' using errcode = '22023';
    end if;
    if new.mode = 'partner' and not exists (
      select 1 from public.space_members m
      where m.space_id = new.space_id and m.user_id = new.recipient_id and m.left_at is null
    ) then
      raise exception 'O destinatário precisa participar do espaço' using errcode = '22023';
    end if;
    -- Estado inicial controlado pelo banco.
    new.status := case when new.mode = 'together' then 'collecting' else 'draft' end;
    new.sealed_at := null;
    new.first_opened_at := null;
    new.archived_at := null;
    new.cancelled_at := null;
    new.cancelled_by := null;
    if new.mode <> 'together' then
      new.secret_contributions := true;
    end if;
    if new.cover_path is not null then
      raise exception 'Envie a capa depois de criar a cápsula' using errcode = '22023';
    end if;

    select count(*) into v_pending from public.time_capsules c
    where c.space_id = new.space_id and c.status in ('draft', 'collecting', 'sealed');
    v_limit := public.space_plan_limit(new.space_id, 'max_pending_capsules');
    if v_limit is not null and v_pending >= v_limit then
      raise exception 'Limite de cápsulas em andamento do plano atingido' using errcode = 'P0001';
    end if;
    return new;
  end if;

  -- UPDATE
  if new.id is distinct from old.id
     or new.space_id is distinct from old.space_id
     or new.created_by is distinct from old.created_by
     or new.mode is distinct from old.mode
     or new.recipient_id is distinct from old.recipient_id
     or new.created_at is distinct from old.created_at then
    raise exception 'Não é permitido alterar autor, espaço ou modalidade da cápsula' using errcode = '42501';
  end if;

  if not public.capsule_tx_allowed() then
    if new.status is distinct from old.status
       or new.sealed_at is distinct from old.sealed_at
       or new.first_opened_at is distinct from old.first_opened_at
       or new.archived_at is distinct from old.archived_at
       or new.cancelled_at is distinct from old.cancelled_at
       or new.cancelled_by is distinct from old.cancelled_by then
      raise exception 'Use as ações da cápsula para mudar o estado' using errcode = '42501';
    end if;
    if old.status not in ('draft', 'collecting') then
      raise exception 'Cápsula selada não pode ser alterada' using errcode = '42501';
    end if;
    if new.opens_at is distinct from old.opens_at and new.opens_at <= now() + interval '1 minute' then
      raise exception 'A data de abertura precisa estar no futuro' using errcode = '22023';
    end if;
    if new.cover_path is distinct from old.cover_path and new.cover_path is not null and (
         new.cover_path not like 'capsules/' || old.space_id::text || '/' || old.id::text || '/' || old.created_by::text || '/%'
         or position('..' in new.cover_path) > 0) then
      raise exception 'Capa inválida' using errcode = '22023';
    end if;
    -- Desligar o segredo revelaria o que o outro já guardou.
    if old.secret_contributions and not new.secret_contributions and exists (
      select 1 from public.time_capsule_items i
      where i.capsule_id = old.id and i.author_id <> old.created_by and i.withdrawn_at is null
    ) then
      raise exception 'Já existem contribuições secretas: o segredo não pode ser desligado' using errcode = '42501';
    end if;
    if new.mode <> 'together' then
      new.secret_contributions := true;
    end if;
  end if;
  return new;
end;
$$;
create trigger trg_time_capsules_guard
  before insert or update on public.time_capsules
  for each row execute function public.guard_time_capsules();

create function public.guard_time_capsule_items()
returns trigger language plpgsql security definer set search_path = ''
as $$
declare
  v_capsule public.time_capsules%rowtype;
  v_limit numeric;
  v_count integer;
  v_used numeric;
  v_mb_key text;
begin
  if tg_op = 'UPDATE' then
    if new.id is distinct from old.id
       or new.capsule_id is distinct from old.capsule_id
       or new.space_id is distinct from old.space_id
       or new.author_id is distinct from old.author_id
       or new.kind is distinct from old.kind
       or new.created_at is distinct from old.created_at then
      raise exception 'Não é permitido alterar origem do conteúdo' using errcode = '42501';
    end if;
    if not public.capsule_tx_allowed() then
      if new.storage_path is distinct from old.storage_path
         or new.mime_type is distinct from old.mime_type
         or new.size_bytes is distinct from old.size_bytes
         or new.withdrawn_at is distinct from old.withdrawn_at then
        raise exception 'Arquivo do conteúdo não pode ser trocado' using errcode = '42501';
      end if;
      -- Depois de selada, o autor só decide sobre o uso em memória (após abrir).
      if not public.can_contribute_capsule(old.capsule_id) then
        if new.body is distinct from old.body
           or new.date_id is distinct from old.date_id
           or new.position is distinct from old.position
           or new.duration_seconds is distinct from old.duration_seconds then
          raise exception 'Cápsula selada não pode ser alterada' using errcode = '42501';
        end if;
        if new.allow_memory_use is distinct from old.allow_memory_use
           and not public.capsule_is_open(old.capsule_id) then
          raise exception 'Disponível depois da abertura' using errcode = '42501';
        end if;
      end if;
    end if;
    return new;
  end if;

  -- INSERT
  select * into v_capsule from public.time_capsules c where c.id = new.capsule_id;
  if v_capsule.id is null then
    raise exception 'Cápsula não encontrada' using errcode = '42501';
  end if;
  new.space_id := v_capsule.space_id;
  new.withdrawn_at := null;
  if auth.uid() is not null then
    if new.author_id is distinct from auth.uid() then
      raise exception 'Conteúdo deve ser enviado pelo próprio usuário' using errcode = '42501';
    end if;
    if not public.can_contribute_capsule(new.capsule_id) then
      raise exception 'Esta cápsula não aceita novos conteúdos' using errcode = '42501';
    end if;
  end if;

  if new.kind in ('text', 'letter') then
    if new.body is null or char_length(btrim(new.body)) = 0 then
      raise exception 'Escreva o texto' using errcode = '22023';
    end if;
    new.storage_path := null; new.mime_type := null; new.size_bytes := null; new.date_id := null;
  elsif new.kind = 'memory' then
    if new.date_id is null or not exists (
      select 1 from public.dates d
      where d.id = new.date_id and d.space_id = v_capsule.space_id and d.is_deleted = false
    ) then
      raise exception 'Memória inválida para este espaço' using errcode = '22023';
    end if;
    new.storage_path := null; new.mime_type := null; new.size_bytes := null;
  else
    if new.storage_path is null
       or position('..' in new.storage_path) > 0
       or new.storage_path not like 'capsules/' || v_capsule.space_id::text || '/' || v_capsule.id::text || '/' || new.author_id::text || '/%' then
      raise exception 'Caminho de arquivo inválido' using errcode = '42501';
    end if;
    if new.size_bytes is null or new.mime_type is null then
      raise exception 'Informe tipo e tamanho do arquivo' using errcode = '22023';
    end if;
    if (new.kind = 'photo' and new.mime_type not like 'image/%')
       or (new.kind = 'video' and new.mime_type not like 'video/%')
       or (new.kind = 'audio' and new.mime_type not like 'audio/%') then
      raise exception 'Formato não corresponde ao tipo do conteúdo' using errcode = '22023';
    end if;
    v_mb_key := case new.kind when 'photo' then 'capsule_image_mb' when 'video' then 'capsule_video_mb' else 'capsule_audio_mb' end;
    v_limit := public.space_plan_limit(v_capsule.space_id, v_mb_key);
    if v_limit is not null and new.size_bytes > v_limit * 1024 * 1024 then
      raise exception 'Arquivo maior que o limite do plano' using errcode = 'P0001';
    end if;
    select coalesce(sum(i.size_bytes), 0) into v_used from public.time_capsule_items i
    where i.space_id = v_capsule.space_id and i.withdrawn_at is null;
    v_limit := public.space_plan_limit(v_capsule.space_id, 'storage_mb');
    if v_limit is not null and v_used + new.size_bytes > v_limit * 1024 * 1024 then
      raise exception 'Espaço de armazenamento do plano esgotado' using errcode = 'P0001';
    end if;
  end if;

  select count(*) into v_count from public.time_capsule_items i
  where i.capsule_id = new.capsule_id and i.withdrawn_at is null;
  v_limit := public.space_plan_limit(v_capsule.space_id, 'max_items_per_capsule');
  if v_limit is not null and v_count >= v_limit then
    raise exception 'Limite de conteúdos por cápsula atingido' using errcode = 'P0001';
  end if;
  new.allow_memory_use := false;
  return new;
end;
$$;
create trigger trg_time_capsule_items_guard
  before insert or update on public.time_capsule_items
  for each row execute function public.guard_time_capsule_items();

-- -----------------------------------------------------------------------------
-- 4.3 RLS
-- -----------------------------------------------------------------------------

alter table public.time_capsules enable row level security;
alter table public.time_capsule_items enable row level security;
alter table public.time_capsule_openings enable row level security;

-- Mesma regra de can_see_capsule, escrita sobre a própria linha (funciona
-- também no RETURNING de um INSERT).
create policy time_capsules_select on public.time_capsules
  for select to authenticated using (
    public.is_space_member(space_id) and (
      created_by = auth.uid()
      or mode = 'together'
      or (mode = 'partner' and recipient_id = auth.uid() and status in ('sealed', 'opened', 'archived'))
    )
  );
create policy time_capsules_insert on public.time_capsules
  for insert to authenticated with check (
    created_by = auth.uid() and public.can_write_space(space_id)
  );
create policy time_capsules_update_author on public.time_capsules
  for update to authenticated
  using (created_by = auth.uid() and status in ('draft', 'collecting') and public.can_write_space(space_id))
  with check (created_by = auth.uid() and status in ('draft', 'collecting') and public.can_write_space(space_id));

create policy time_capsule_items_select on public.time_capsule_items
  for select to authenticated using (
    withdrawn_at is null and public.is_space_member(space_id) and (
      (author_id = auth.uid() and public.capsule_status(capsule_id) in ('draft', 'collecting', 'cancelled'))
      or public.can_read_capsule_shared(capsule_id)
    )
  );
create policy time_capsule_items_insert on public.time_capsule_items
  for insert to authenticated with check (
    author_id = auth.uid() and public.can_contribute_capsule(capsule_id)
  );
create policy time_capsule_items_update_author on public.time_capsule_items
  for update to authenticated
  using (author_id = auth.uid() and withdrawn_at is null and public.is_space_member(space_id))
  with check (author_id = auth.uid() and withdrawn_at is null and public.is_space_member(space_id));

create policy time_capsule_openings_select on public.time_capsule_openings
  for select to authenticated using (
    public.capsule_is_open(capsule_id) and public.is_capsule_reader(capsule_id)
  );

grant select, insert, update on public.time_capsules, public.time_capsule_items to authenticated;
grant select on public.time_capsule_openings to authenticated;
revoke delete on public.time_capsules, public.time_capsule_items, public.time_capsule_openings from anon, authenticated;
revoke insert, update on public.time_capsule_openings from anon, authenticated;
revoke all on public.time_capsules, public.time_capsule_items, public.time_capsule_openings from anon;

-- -----------------------------------------------------------------------------
-- 4.4 Notificações (in-app, nunca com conteúdo da cápsula)
-- -----------------------------------------------------------------------------

create table public.notifications (
  id          uuid        primary key default gen_random_uuid(),
  user_id     uuid        not null references auth.users(id),
  space_id    uuid        references public.spaces(id),
  kind        text        not null check (kind in (
                'capsule_invite', 'capsule_sealed', 'capsule_soon',
                'capsule_available', 'capsule_contribution', 'capsule_cancelled')),
  capsule_id  uuid        references public.time_capsules(id),
  title       text        not null check (char_length(title) <= 200),
  body        text        check (body is null or char_length(body) <= 300),
  link        text        check (link is null or link ~ '^/[A-Za-z0-9/_-]*$'),
  dedupe_key  text,
  created_at  timestamptz not null default now(),
  read_at     timestamptz,
  unique (user_id, dedupe_key)
);
comment on table public.notifications is
  'Avisos no app. Nunca contêm textos, imagens ou conteúdo secreto de cápsulas.';
create index notifications_user_unread_idx on public.notifications(user_id, created_at desc);

alter table public.notifications enable row level security;
create policy notifications_select_own on public.notifications
  for select to authenticated using (
    user_id = auth.uid() and (space_id is null or public.is_space_member(space_id))
  );
grant select on public.notifications to authenticated;
revoke insert, update, delete on public.notifications from anon, authenticated;

create function public._notify(
  p_user uuid, p_space uuid, p_kind text, p_capsule uuid,
  p_title text, p_body text, p_link text, p_dedupe text
) returns void language sql security definer set search_path = ''
as $$
  insert into public.notifications (user_id, space_id, kind, capsule_id, title, body, link, dedupe_key)
  values (p_user, p_space, p_kind, p_capsule, left(p_title, 200), left(p_body, 300), p_link, p_dedupe)
  on conflict (user_id, dedupe_key) do nothing;
$$;
revoke all on function public._notify(uuid, uuid, text, uuid, text, text, text, text) from public, anon, authenticated;

create function public._display_name(p_user uuid)
returns text language sql stable security definer set search_path = ''
as $$
  select coalesce(
    (select nullif(btrim(split_part(p.full_name, ' ', 1)), '') from public.profiles p where p.id = p_user),
    'Alguém');
$$;
revoke all on function public._display_name(uuid) from public, anon, authenticated;

-- Convite para contribuir: ao criar uma cápsula "para nós".
create function public.notify_capsule_created()
returns trigger language plpgsql security definer set search_path = ''
as $$
declare r record;
begin
  if new.mode = 'together' then
    for r in select m.user_id from public.space_members m
             where m.space_id = new.space_id and m.left_at is null and m.user_id <> new.created_by
    loop
      perform public._notify(r.user_id, new.space_id, 'capsule_invite', new.id,
        public._display_name(new.created_by) || ' convidou você para uma cápsula do tempo',
        'Guarde algo para vocês abrirem juntos no futuro.',
        '/capsules/' || new.id, 'invite:' || new.id);
    end loop;
  end if;
  return new;
end;
$$;
create trigger trg_time_capsules_notify_created
  after insert on public.time_capsules
  for each row execute function public.notify_capsule_created();

-- Nova contribuição visível (somente se não for secreta e se permitido).
create function public.notify_capsule_contribution()
returns trigger language plpgsql security definer set search_path = ''
as $$
declare
  v_capsule public.time_capsules%rowtype;
  r record;
begin
  select * into v_capsule from public.time_capsules where id = new.capsule_id;
  if v_capsule.mode = 'together' and not v_capsule.secret_contributions
     and v_capsule.notify_on_contribution then
    for r in select m.user_id from public.space_members m
             where m.space_id = v_capsule.space_id and m.left_at is null and m.user_id <> new.author_id
    loop
      perform public._notify(r.user_id, v_capsule.space_id, 'capsule_contribution', v_capsule.id,
        public._display_name(new.author_id) || ' adicionou algo a uma cápsula',
        'Abra a cápsula para ver o que já foi guardado.',
        '/capsules/' || v_capsule.id,
        'contribution:' || v_capsule.id || ':' || r.user_id || ':' || to_char(now(), 'YYYYMMDDHH24'));
    end loop;
  end if;
  return new;
end;
$$;
create trigger trg_time_capsule_items_notify
  after insert on public.time_capsule_items
  for each row execute function public.notify_capsule_contribution();

-- -----------------------------------------------------------------------------
-- 4.5 Ciclo de vida (RPCs)
-- -----------------------------------------------------------------------------

create function public.seal_capsule(p_capsule_id uuid)
returns boolean language plpgsql security definer set search_path = ''
as $$
declare
  v public.time_capsules%rowtype;
  r record;
begin
  select * into v from public.time_capsules where id = p_capsule_id for update;
  if v.id is null or v.created_by <> auth.uid() then
    raise exception 'Somente quem criou a cápsula pode selá-la' using errcode = '42501';
  end if;
  if v.status not in ('draft', 'collecting') then
    raise exception 'Esta cápsula já foi selada ou cancelada' using errcode = '22023';
  end if;
  if not public.can_write_space(v.space_id) then
    raise exception 'Espaço somente leitura' using errcode = '42501';
  end if;
  if v.opens_at <= now() + interval '1 minute' then
    raise exception 'Escolha uma data de abertura no futuro antes de selar' using errcode = '22023';
  end if;
  if not exists (select 1 from public.time_capsule_items i where i.capsule_id = v.id and i.withdrawn_at is null) then
    raise exception 'Adicione ao menos um conteúdo antes de selar' using errcode = '22023';
  end if;
  if v.mode = 'partner' and not exists (
    select 1 from public.space_members m
    where m.space_id = v.space_id and m.user_id = v.recipient_id and m.left_at is null
  ) then
    raise exception 'O destinatário não participa mais do espaço' using errcode = '22023';
  end if;

  perform set_config('memories.capsule_tx', 'on', true);
  update public.time_capsules set status = 'sealed', sealed_at = now() where id = v.id;
  perform set_config('memories.capsule_tx', '', true);

  perform public._notify(v.created_by, v.space_id, 'capsule_sealed', v.id,
    'Sua cápsula foi selada', 'Ela ficará guardada até a data de abertura.',
    '/capsules/' || v.id, 'sealed:' || v.id);
  if v.mode = 'partner' then
    perform public._notify(v.recipient_id, v.space_id, 'capsule_sealed', v.id,
      public._display_name(v.created_by) || ' preparou uma surpresa para você',
      'Uma cápsula do tempo foi guardada. Ela abre numa data especial.',
      '/capsules/' || v.id, 'sealed:' || v.id);
  elsif v.mode = 'together' then
    for r in select m.user_id from public.space_members m
             where m.space_id = v.space_id and m.left_at is null and m.user_id <> v.created_by
    loop
      perform public._notify(r.user_id, v.space_id, 'capsule_sealed', v.id,
        'A cápsula "' || left(v.title, 60) || '" foi selada',
        'Agora é esperar pela data de abertura.',
        '/capsules/' || v.id, 'sealed:' || v.id);
    end loop;
  end if;
  return true;
end;
$$;

-- Abertura: validada pelo horário do servidor, nunca pelo dispositivo.
create function public.open_capsule(p_capsule_id uuid)
returns timestamptz language plpgsql security definer set search_path = ''
as $$
declare
  v public.time_capsules%rowtype;
  v_opened timestamptz;
begin
  select * into v from public.time_capsules where id = p_capsule_id for update;
  if v.id is null or not public.is_capsule_reader(v.id) then
    raise exception 'Cápsula não encontrada' using errcode = '42501';
  end if;
  if v.status not in ('sealed', 'opened', 'archived') or v.opens_at > now() then
    raise exception 'Ainda não chegou a hora de abrir esta cápsula' using errcode = '42501';
  end if;
  insert into public.time_capsule_openings (capsule_id, user_id)
  values (v.id, auth.uid())
  on conflict (capsule_id, user_id) do nothing;
  select o.opened_at into v_opened from public.time_capsule_openings o
  where o.capsule_id = v.id and o.user_id = auth.uid();
  if v.status = 'sealed' then
    perform set_config('memories.capsule_tx', 'on', true);
    update public.time_capsules set status = 'opened', first_opened_at = now() where id = v.id;
    perform set_config('memories.capsule_tx', '', true);
  end if;
  return v_opened;
end;
$$;

create function public.set_capsule_feeling(p_capsule_id uuid, p_feeling text)
returns boolean language plpgsql security definer set search_path = ''
as $$
declare v_rows integer;
begin
  if p_feeling is not null and char_length(p_feeling) > 1000 then
    raise exception 'Texto muito longo' using errcode = '22023';
  end if;
  update public.time_capsule_openings
  set feeling = nullif(btrim(p_feeling), ''), feeling_updated_at = now()
  where capsule_id = p_capsule_id and user_id = auth.uid()
    and public.is_capsule_reader(p_capsule_id);
  get diagnostics v_rows = row_count;
  return v_rows = 1;
end;
$$;

-- Cancelar: quem criou, antes da abertura. O conteúdo do outro continua
-- ilegível (cada autor só enxerga e pode apagar o que é seu).
create function public.cancel_capsule(p_capsule_id uuid)
returns boolean language plpgsql security definer set search_path = ''
as $$
declare
  v public.time_capsules%rowtype;
  r record;
begin
  select * into v from public.time_capsules where id = p_capsule_id for update;
  if v.id is null or v.created_by <> auth.uid() or not public.is_space_member(v.space_id) then
    raise exception 'Somente quem criou a cápsula pode cancelá-la' using errcode = '42501';
  end if;
  if v.status not in ('draft', 'collecting', 'sealed') or v.first_opened_at is not null then
    raise exception 'Esta cápsula não pode mais ser cancelada' using errcode = '22023';
  end if;
  perform set_config('memories.capsule_tx', 'on', true);
  update public.time_capsules
  set status = 'cancelled', cancelled_at = now(), cancelled_by = auth.uid()
  where id = v.id;
  perform set_config('memories.capsule_tx', '', true);
  if v.mode = 'together' or (v.mode = 'partner' and v.status = 'sealed') then
    for r in select m.user_id from public.space_members m
             where m.space_id = v.space_id and m.left_at is null and m.user_id <> v.created_by
               and (v.mode = 'together' or m.user_id = v.recipient_id)
    loop
      perform public._notify(r.user_id, v.space_id, 'capsule_cancelled', v.id,
        'Uma cápsula do tempo foi cancelada',
        'O conteúdo não será aberto. O que você guardou continua visível só para você.',
        '/capsules', 'cancelled:' || v.id);
    end loop;
  end if;
  return true;
end;
$$;

-- Arquivar uma cápsula já aberta (sai da lista principal; nada é apagado).
create function public.archive_capsule(p_capsule_id uuid)
returns boolean language plpgsql security definer set search_path = ''
as $$
declare v public.time_capsules%rowtype;
begin
  select * into v from public.time_capsules where id = p_capsule_id for update;
  if v.id is null or not public.is_capsule_reader(v.id) then
    raise exception 'Cápsula não encontrada' using errcode = '42501';
  end if;
  if v.status <> 'opened' then
    raise exception 'Só cápsulas abertas podem ser arquivadas' using errcode = '22023';
  end if;
  perform set_config('memories.capsule_tx', 'on', true);
  update public.time_capsules set status = 'archived', archived_at = now() where id = v.id;
  perform set_config('memories.capsule_tx', '', true);
  return true;
end;
$$;

-- Remover um conteúdo próprio. Antes de selar, o item some; depois de selado
-- (privacidade), o autor retira o próprio conteúdo sem ler o dos outros.
-- Devolve o caminho do arquivo para o app apagá-lo do Storage.
create function public.remove_capsule_item(p_item_id uuid)
returns text language plpgsql security definer set search_path = ''
as $$
declare
  i public.time_capsule_items%rowtype;
  v_status text;
begin
  select * into i from public.time_capsule_items where id = p_item_id for update;
  if i.id is null or i.author_id <> auth.uid() or not public.is_space_member(i.space_id) then
    raise exception 'Somente o autor pode remover este conteúdo' using errcode = '42501';
  end if;
  if i.withdrawn_at is not null then
    return null;
  end if;
  select c.status into v_status from public.time_capsules c where c.id = i.capsule_id;
  if v_status in ('opened', 'archived') then
    raise exception 'Cápsulas abertas fazem parte da história e não perdem conteúdo' using errcode = '22023';
  end if;
  perform set_config('memories.capsule_tx', 'on', true);
  update public.time_capsule_items
  set withdrawn_at = now(), body = null, storage_path = null, date_id = null
  where id = i.id;
  perform set_config('memories.capsule_tx', '', true);
  return i.storage_path;
end;
$$;

-- Retirar todas as minhas contribuições de uma cápsula ainda não aberta
-- (privacidade), sem precisar ler nada. Devolve os caminhos dos arquivos.
create function public.withdraw_my_capsule_items(p_capsule_id uuid)
returns text[] language plpgsql security definer set search_path = ''
as $$
declare
  v_status text;
  v_paths text[];
begin
  select c.status into v_status from public.time_capsules c
  where c.id = p_capsule_id and public.is_space_member(c.space_id);
  if v_status is null then
    raise exception 'Cápsula não encontrada' using errcode = '42501';
  end if;
  if v_status in ('opened', 'archived') then
    raise exception 'Cápsulas abertas fazem parte da história e não perdem conteúdo' using errcode = '22023';
  end if;
  select coalesce(array_agg(i.storage_path) filter (where i.storage_path is not null), '{}')
  into v_paths
  from public.time_capsule_items i
  where i.capsule_id = p_capsule_id and i.author_id = auth.uid() and i.withdrawn_at is null;
  perform set_config('memories.capsule_tx', 'on', true);
  update public.time_capsule_items
  set withdrawn_at = now(), body = null, storage_path = null, date_id = null
  where capsule_id = p_capsule_id and author_id = auth.uid() and withdrawn_at is null;
  perform set_config('memories.capsule_tx', '', true);
  return v_paths;
end;
$$;

-- Resumo sem conteúdo: tipos guardados e quem contribuiu (para a contagem
-- regressiva e os indicadores visuais da cápsula fechada).
create function public.capsule_content_summary(p_capsule_id uuid)
returns table (kind text, author_id uuid, items integer)
language sql stable security definer set search_path = ''
as $$
  select i.kind, i.author_id, count(*)::integer
  from public.time_capsule_items i
  where i.capsule_id = p_capsule_id and i.withdrawn_at is null
    and public.can_see_capsule(p_capsule_id)
  group by i.kind, i.author_id;
$$;

-- Gera avisos de "abre em breve" e "disponível" com o horário do servidor.
-- Idempotente; chamado quando o usuário abre o app (e pronto para pg_cron).
create function public.sync_capsule_notifications()
returns integer language plpgsql security definer set search_path = ''
as $$
declare
  r record;
  v_count integer := 0;
  v_secret boolean;
begin
  if auth.uid() is null then
    return 0;
  end if;
  for r in
    select c.* from public.time_capsules c
    join public.space_members m on m.space_id = c.space_id and m.user_id = auth.uid() and m.left_at is null
    where c.status in ('sealed', 'opened')
      and (c.created_by = auth.uid() or c.mode = 'together' or c.recipient_id = auth.uid())
      and c.opens_at <= now() + make_interval(days => c.notify_days_before)
      and not exists (
        select 1 from public.time_capsule_openings o
        where o.capsule_id = c.id and o.user_id = auth.uid()
      )
  loop
    v_secret := r.mode = 'partner' and r.recipient_id = auth.uid();
    if r.opens_at <= now() then
      perform public._notify(auth.uid(), r.space_id, 'capsule_available', r.id,
        case when v_secret then 'Sua surpresa já pode ser aberta'
             else 'A cápsula "' || left(r.title, 60) || '" já pode ser aberta' end,
        'Chegou o dia. Abra com calma.', '/capsules/' || r.id, 'available:' || r.id);
    elsif r.notify_days_before > 0 then
      perform public._notify(auth.uid(), r.space_id, 'capsule_soon', r.id,
        case when v_secret then 'Uma surpresa para você abre em breve'
             else 'A cápsula "' || left(r.title, 60) || '" abre em breve' end,
        'Falta pouco para a data de abertura.', '/capsules/' || r.id, 'soon:' || r.id);
    end if;
    v_count := v_count + 1;
  end loop;
  return v_count;
end;
$$;

create function public.mark_notifications_read(p_ids uuid[])
returns integer language plpgsql security definer set search_path = ''
as $$
declare v_rows integer;
begin
  update public.notifications set read_at = now()
  where user_id = auth.uid() and read_at is null
    and (p_ids is null or id = any (p_ids));
  get diagnostics v_rows = row_count;
  return v_rows;
end;
$$;

-- -----------------------------------------------------------------------------
-- 4.6 Saída de participantes
--   * cápsulas ainda não abertas criadas por quem saiu: canceladas (ninguém
--     lê o conteúdo; nada vai para outro relacionamento);
--   * surpresas destinadas a quem saiu: canceladas;
--   * contribuições de quem saiu em cápsulas "para nós" não abertas: retiradas;
--   * cápsulas "para mim" continuam guardadas e inacessíveis até a pessoa
--     voltar ao espaço;
--   * cápsulas já abertas permanecem como história do espaço.
-- -----------------------------------------------------------------------------

create function public.capsules_on_member_left()
returns trigger language plpgsql security definer set search_path = ''
as $$
begin
  if old.left_at is null and new.left_at is not null then
    perform set_config('memories.capsule_tx', 'on', true);
    update public.time_capsules c
    set status = 'cancelled', cancelled_at = now(), cancelled_by = new.user_id
    where c.space_id = new.space_id
      and c.status in ('draft', 'collecting', 'sealed')
      and c.first_opened_at is null
      and c.mode <> 'self'
      and (c.created_by = new.user_id or c.recipient_id = new.user_id);
    update public.time_capsule_items i
    set withdrawn_at = now()
    from public.time_capsules c
    where c.id = i.capsule_id and c.space_id = new.space_id
      and c.mode = 'together' and c.first_opened_at is null
      and c.status in ('collecting', 'sealed')
      and i.author_id = new.user_id and i.withdrawn_at is null;
    perform set_config('memories.capsule_tx', '', true);
  end if;
  return new;
end;
$$;
create trigger trg_space_members_capsules_on_left
  after update of left_at on public.space_members
  for each row execute function public.capsules_on_member_left();

-- -----------------------------------------------------------------------------
-- 4.7 Storage do bucket capsule-media
--   Envio: pasta do próprio autor numa cápsula que aceita conteúdo.
--   Leitura: can_read_capsule_object (data de abertura do servidor).
--   Exclusão: só arquivos do próprio autor que não estão mais em uso
--   (removidos, retirados ou órfãos de um envio interrompido).
-- -----------------------------------------------------------------------------

create policy capsule_media_select on storage.objects
  for select to authenticated using (
    bucket_id = 'capsule-media' and public.can_read_capsule_object(name)
  );

create policy capsule_media_insert on storage.objects
  for insert to authenticated with check (
    bucket_id = 'capsule-media'
    and position('..' in name) = 0
    and split_part(name, '/', 1) = 'capsules'
    and split_part(name, '/', 4) = auth.uid()::text
    and split_part(name, '/', 5) <> ''
    and exists (
      select 1 from public.time_capsules c
      where c.id::text = split_part(name, '/', 3)
        and c.space_id::text = split_part(name, '/', 2)
        and public.can_contribute_capsule(c.id)
    )
  );

create policy capsule_media_delete_own_unused on storage.objects
  for delete to authenticated using (
    bucket_id = 'capsule-media'
    and split_part(name, '/', 1) = 'capsules'
    and split_part(name, '/', 4) = auth.uid()::text
    and not exists (
      select 1 from public.time_capsule_items i
      where i.storage_path = storage.objects.name and i.withdrawn_at is null
    )
    and not exists (
      select 1 from public.time_capsules c
      where c.cover_path = storage.objects.name and c.status <> 'cancelled'
    )
  );

-- Visão administrativa (service_role) de arquivos sem uso, para limpeza.
create view public.capsule_orphan_objects
with (security_invoker = true) as
  select o.name, o.created_at
  from storage.objects o
  where o.bucket_id = 'capsule-media'
    and not exists (select 1 from public.time_capsule_items i where i.storage_path = o.name and i.withdrawn_at is null)
    and not exists (select 1 from public.time_capsules c where c.cover_path = o.name and c.status <> 'cancelled');
revoke all on public.capsule_orphan_objects from public, anon, authenticated;

-- =============================================================================
-- 5. Presets de cards (personalização salva por usuário)
-- =============================================================================

create table public.card_presets (
  id          uuid        primary key default gen_random_uuid(),
  user_id     uuid        not null default auth.uid() references auth.users(id),
  name        text        not null check (char_length(btrim(name)) between 1 and 60),
  template_id text        not null check (template_id ~ '^[a-z0-9-]{1,40}$'),
  config      jsonb       not null check (jsonb_typeof(config) = 'object' and pg_column_size(config) <= 16000),
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);
comment on table public.card_presets is
  'Estilos de card salvos pelo usuário (cores, fontes, modelo). Não guarda fotos nem textos das memórias.';
create index card_presets_user_idx on public.card_presets(user_id, created_at desc);
create trigger trg_card_presets_updated_at
  before update on public.card_presets
  for each row execute function public.set_updated_at();

alter table public.card_presets enable row level security;
create policy card_presets_select_own on public.card_presets
  for select to authenticated using (user_id = auth.uid());
create policy card_presets_insert_own on public.card_presets
  for insert to authenticated with check (user_id = auth.uid());
create policy card_presets_update_own on public.card_presets
  for update to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());
create policy card_presets_delete_own on public.card_presets
  for delete to authenticated using (user_id = auth.uid());
grant select, insert, update, delete on public.card_presets to authenticated;
revoke all on public.card_presets from anon;

-- =============================================================================
-- 6. Métricas de uso (sem conteúdo íntimo)
-- =============================================================================

create table public.usage_events (
  id         bigint      generated always as identity primary key,
  user_id    uuid        not null references auth.users(id),
  space_id   uuid        references public.spaces(id),
  event      text        not null check (event in (
               'home_view', 'quick_memory_created',
               'capsule_created', 'capsule_item_added', 'capsule_sealed', 'capsule_opened',
               'recap_generated', 'card_customized', 'card_exported',
               'share_triggered', 'share_completed', 'caption_copied', 'card_preset_saved')),
  props      jsonb       not null default '{}'::jsonb
             check (jsonb_typeof(props) = 'object' and pg_column_size(props) <= 1000),
  created_at timestamptz not null default now()
);
comment on table public.usage_events is
  'Eventos de uso para métricas de produto. Somente rótulos técnicos (modelo, formato, tipo); nunca textos, fotos ou relatos. '
  'share_triggered = menu de compartilhamento aberto; share_completed = o sistema confirmou o envio (não garante publicação).';
create index usage_events_event_time_idx on public.usage_events(event, created_at desc);

alter table public.usage_events enable row level security;
-- Sem policies: o app só grava pela RPC; leitura apenas administrativa.
revoke all on public.usage_events from anon, authenticated;

create function public.track_event(p_event text, p_space_id uuid, p_props jsonb)
returns void language plpgsql security definer set search_path = ''
as $$
declare
  v_props jsonb := '{}'::jsonb;
  k text;
  val jsonb;
  allowed text[] := array['template', 'format', 'kind', 'mode', 'source', 'count', 'quality', 'recap', 'method', 'items'];
begin
  if auth.uid() is null then
    return;
  end if;
  if p_space_id is not null and not public.is_space_member(p_space_id) then
    return;
  end if;
  -- Só chaves conhecidas, valores curtos e escalares: nada de conteúdo.
  if p_props is not null and jsonb_typeof(p_props) = 'object' then
    for k, val in select * from jsonb_each(p_props) loop
      if k = any (allowed) and (
           (jsonb_typeof(val) = 'string' and char_length(val #>> '{}') <= 40 and (val #>> '{}') ~ '^[A-Za-z0-9_:.-]*$')
           or jsonb_typeof(val) in ('number', 'boolean')) then
        v_props := v_props || jsonb_build_object(k, val);
      end if;
    end loop;
  end if;
  -- Visitas à Home: no máximo uma por usuário/espaço a cada 30 minutos.
  if p_event = 'home_view' and exists (
    select 1 from public.usage_events e
    where e.user_id = auth.uid() and e.event = 'home_view'
      and e.space_id is not distinct from p_space_id
      and e.created_at > now() - interval '30 minutes'
  ) then
    return;
  end if;
  insert into public.usage_events (user_id, space_id, event, props)
  values (auth.uid(), p_space_id, p_event, v_props);
exception when check_violation then
  return; -- evento desconhecido: ignora sem quebrar a experiência
end;
$$;

-- =============================================================================
-- 7. Permissões das funções
-- =============================================================================

do $$
declare f text;
begin
  foreach f in array array[
    'public.can_see_capsule(uuid)',
    'public.is_capsule_reader(uuid)',
    'public.capsule_is_open(uuid)',
    'public.can_contribute_capsule(uuid)',
    'public.can_read_capsule_item(uuid)',
    'public.capsule_status(uuid)',
    'public.can_read_capsule_shared(uuid)',
    'public.can_read_capsule_object(text)',
    'public.seal_capsule(uuid)',
    'public.open_capsule(uuid)',
    'public.set_capsule_feeling(uuid, text)',
    'public.cancel_capsule(uuid)',
    'public.archive_capsule(uuid)',
    'public.remove_capsule_item(uuid)',
    'public.withdraw_my_capsule_items(uuid)',
    'public.capsule_content_summary(uuid)',
    'public.sync_capsule_notifications()',
    'public.mark_notifications_read(uuid[])',
    'public.track_event(text, uuid, jsonb)'
  ] loop
    execute format('revoke all on function %s from public, anon', f);
    execute format('grant execute on function %s to authenticated', f);
  end loop;
end $$;

revoke all on function public.capsules_on_member_left() from public, anon, authenticated;
revoke all on function public.notify_capsule_created() from public, anon, authenticated;
revoke all on function public.notify_capsule_contribution() from public, anon, authenticated;

commit;
