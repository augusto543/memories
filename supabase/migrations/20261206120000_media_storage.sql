-- =============================================================================
-- Mídias, armazenamento por espaço, lixeira e auditoria de arquivos
--
-- Aplicar DEPOIS de 20261204120000_capsules_recap_home.sql.
-- Não apaga nem reescreve arquivos ou registros existentes: só acrescenta
-- colunas, funções e políticas. Os tamanhos das fotos já existentes são
-- preenchidos a partir dos metadados do próprio Storage (não destrutivo).
--
--   1. Planos: novas chaves de limite (cota desligada por padrão)
--   2. Metadados de fotos (miniatura, tamanhos, hash, autoria da exclusão)
--   3. Contabilização de armazenamento por espaço + reservas de upload
--   4. Alertas de 75% / 90% / 100%
--   5. Cápsulas: miniaturas, estados de processamento, cota unificada
--   6. Storage: miniaturas, limpeza segura de rascunhos e envios falhos
--   7. Lixeira (restaurar memórias e fotos)
--   8. Auditoria de arquivos órfãos e inventário (somente administração)
--   9. Métricas de upload
-- =============================================================================

begin;

do $$
begin
  if to_regclass('public.time_capsules') is null then
    raise exception 'Aplique antes a migration 20261204120000_capsules_recap_home.sql.';
  end if;
  if exists (
    select 1 from information_schema.columns
    where table_schema = 'public' and table_name = 'photos' and column_name = 'thumb_path'
  ) then
    raise exception 'Esta migration (20261206120000_media_storage) já foi aplicada.';
  end if;
end;
$$;

-- =============================================================================
-- 1. Planos
-- =============================================================================
-- storage_enforced = 0: a cota é calculada e exibida, mas não bloqueia ninguém
-- (nenhuma restrição nova para quem já usa o app). Basta mudar para 1 no plano.

update public.plans set limits = limits || jsonb_build_object(
  'storage_mb', 2048,
  'storage_enforced', 0,
  'photo_max_px', 1920,
  'video_max_height', 720,
  'video_max_seconds', 300,
  'audio_max_seconds', 600,
  'keep_originals', 0,
  'trash_retention_days', 30
) where id = 'free';

update public.plans set limits = limits || jsonb_build_object(
  'storage_mb', 20480,
  'storage_enforced', 0,
  'photo_max_px', 1920,
  'video_max_height', 1080,
  'video_max_seconds', 900,
  'audio_max_seconds', 1800,
  'keep_originals', 1,
  'trash_retention_days', 30
) where id = 'premium';

insert into public.plans (id, name, is_default, limits)
select 'premium_plus', 'Premium Plus', false, p.limits || jsonb_build_object(
  'storage_mb', 102400, 'video_max_height', 1080, 'video_max_seconds', 1800,
  'audio_max_seconds', 3600, 'keep_originals', 1, 'capsule_video_mb', 50)
from public.plans p where p.id = 'premium'
on conflict (id) do nothing;

-- =============================================================================
-- 2. Metadados de fotos
-- =============================================================================

alter table public.photos
  add column thumb_path          text   check (thumb_path is null or char_length(thumb_path) between 1 and 500),
  add column mime_type           text   check (mime_type is null or char_length(mime_type) <= 100),
  add column size_bytes          bigint check (size_bytes is null or size_bytes >= 0),
  add column thumb_size_bytes    bigint check (thumb_size_bytes is null or thumb_size_bytes >= 0),
  add column original_size_bytes bigint check (original_size_bytes is null or original_size_bytes >= 0),
  add column content_hash        text   check (content_hash is null or content_hash ~ '^[0-9a-f]{64}$'),
  add column deleted_by          uuid   references auth.users(id);
alter table public.dates add column deleted_by uuid references auth.users(id);

comment on column public.photos.thumb_path is 'Miniatura (WebP, até 400 px) na mesma pasta do arquivo principal.';
comment on column public.photos.size_bytes is 'Tamanho armazenado, lido dos metadados do Storage (não do cliente).';
comment on column public.photos.original_size_bytes is 'Tamanho do arquivo escolhido pelo usuário antes da otimização (apenas metadado).';
comment on column public.photos.content_hash is 'SHA-256 do arquivo original: deduplicação dentro do mesmo espaço.';

create index if not exists photos_storage_path_idx on public.photos(storage_path);
create index photos_thumb_path_idx on public.photos(thumb_path) where thumb_path is not null;
create index photos_content_hash_idx on public.photos(content_hash) where content_hash is not null;

-- Tamanho real de um objeto, segundo o Storage.
create function public._object_size(p_bucket text, p_name text)
returns bigint language sql stable security definer set search_path = ''
as $$
  select nullif(o.metadata ->> 'size', '')::bigint
  from storage.objects o where o.bucket_id = p_bucket and o.name = p_name;
$$;
revoke all on function public._object_size(text, text) from public, anon, authenticated;

-- Pasta do arquivo (tudo antes da última barra).
create function public._folder_of(p_name text)
returns text language sql immutable set search_path = ''
as $$ select regexp_replace(p_name, '/[^/]*$', ''); $$;

-- Miniatura e metadados: a miniatura fica na mesma pasta do arquivo
-- principal (mesmas regras de leitura). Tamanhos vêm do Storage. Depois de
-- definidos, só a administração altera (exceto o preenchimento inicial).
create function public.guard_photo_media()
returns trigger language plpgsql security definer set search_path = ''
as $$
begin
  if tg_op = 'UPDATE' and auth.uid() is not null then
    if old.thumb_path is not null and new.thumb_path is distinct from old.thumb_path
       or old.content_hash is not null and new.content_hash is distinct from old.content_hash
       or old.original_size_bytes is not null and new.original_size_bytes is distinct from old.original_size_bytes
       or new.size_bytes is distinct from old.size_bytes and old.size_bytes is not null
       or (new.deleted_by is distinct from old.deleted_by and new.is_deleted = old.is_deleted) then
      raise exception 'Metadados da foto não podem ser alterados' using errcode = '42501';
    end if;
    if old.thumb_path is null and new.thumb_path is not null and new.uploaded_by is distinct from auth.uid() then
      raise exception 'Só quem enviou a foto define a miniatura' using errcode = '42501';
    end if;
  end if;

  if new.thumb_path is not null and (tg_op = 'INSERT' or new.thumb_path is distinct from old.thumb_path) then
    if position('..' in new.thumb_path) > 0
       or new.thumb_path = new.storage_path
       or public._folder_of(new.thumb_path) <> public._folder_of(new.storage_path) then
      raise exception 'Miniatura deve ficar na mesma pasta da foto' using errcode = '42501';
    end if;
  end if;

  -- Tamanhos confiáveis: sempre os do Storage quando o arquivo existe.
  if tg_op = 'INSERT' or new.size_bytes is null then
    new.size_bytes := coalesce(public._object_size('memories-photos', new.storage_path), case when auth.uid() is null then new.size_bytes end);
  end if;
  if new.thumb_path is not null and (tg_op = 'INSERT' or new.thumb_size_bytes is null) then
    new.thumb_size_bytes := coalesce(public._object_size('memories-photos', new.thumb_path), case when auth.uid() is null then new.thumb_size_bytes end);
  end if;
  if new.mime_type is null or tg_op = 'INSERT' then
    new.mime_type := coalesce(
      (select o.metadata ->> 'mimetype' from storage.objects o
       where o.bucket_id = 'memories-photos' and o.name = new.storage_path),
      new.mime_type);
  end if;
  return new;
end;
$$;
create trigger trg_photos_media
  before insert or update on public.photos
  for each row execute function public.guard_photo_media();

-- Preenche tamanhos das fotos já existentes (somente leitura dos metadados).
update public.photos p set
  size_bytes = public._object_size('memories-photos', p.storage_path),
  mime_type  = (select o.metadata ->> 'mimetype' from storage.objects o
                where o.bucket_id = 'memories-photos' and o.name = p.storage_path)
where p.size_bytes is null;

-- Quem enxerga a foto enxerga a miniatura.
create or replace function public.can_read_photo_object(p_name text)
returns boolean language sql stable security definer set search_path = ''
as $$
  select exists (
    select 1 from public.photos p
    join public.dates d on d.id = p.date_id
    where (p.storage_path = p_name or p.thumb_path = p_name)
      and p.is_deleted = false and d.is_deleted = false
      and public.is_space_member(d.space_id)
  ) or exists (
    select 1 from public.spaces s
    where s.cover_path = p_name and public.is_space_member(s.id)
  );
$$;

-- Deduplicação: procura a mesma foto (hash do original) já guardada NESTE
-- espaço. Nunca olha outros espaços nem cápsulas.
create function public.find_space_photo_by_hash(p_space_id uuid, p_hash text)
returns table (
  photo_id uuid, date_id uuid, storage_path text, thumb_path text,
  width integer, height integer, size_bytes bigint
)
language sql stable security definer set search_path = ''
as $$
  select p.id, p.date_id, p.storage_path, p.thumb_path, p.width, p.height, p.size_bytes
  from public.photos p
  join public.dates d on d.id = p.date_id
  where public.is_space_member(p_space_id)
    and d.space_id = p_space_id
    and p_hash ~ '^[0-9a-f]{64}$'
    and p.content_hash = p_hash
    and p.is_deleted = false and d.is_deleted = false
    and p.storage_path like 'spaces/' || p_space_id::text || '/%'
  order by p.created_at
  limit 1;
$$;

-- =============================================================================
-- 3. Armazenamento por espaço
-- =============================================================================

create table public.storage_reservations (
  id         uuid        primary key default gen_random_uuid(),
  space_id   uuid        not null references public.spaces(id),
  user_id    uuid        not null default auth.uid() references auth.users(id),
  bytes      bigint      not null check (bytes > 0 and bytes <= 5368709120),
  kind       text        not null check (kind in ('photo', 'video', 'audio', 'cover', 'other')),
  created_at timestamptz not null default now(),
  expires_at timestamptz not null default now() + interval '2 hours'
);
comment on table public.storage_reservations is
  'Espaço reservado para envios em andamento: evita que envios simultâneos ultrapassem a cota.';
create index storage_reservations_space_idx on public.storage_reservations(space_id, expires_at);
create index storage_reservations_user_idx on public.storage_reservations(user_id, created_at desc);
alter table public.storage_reservations enable row level security;
revoke all on public.storage_reservations from anon, authenticated;

-- Todos os objetos de um espaço, cada um uma única vez (arquivos
-- reaproveitados pela deduplicação não contam duas vezes).
create function public._space_objects(p_space_id uuid)
returns table (bucket text, name text, bytes bigint, mimetype text, created_at timestamptz)
language sql stable security definer set search_path = ''
as $$
  with refs as (
    select p.storage_path as path from public.photos p join public.dates d on d.id = p.date_id where d.space_id = p_space_id
    union
    select p.thumb_path from public.photos p join public.dates d on d.id = p.date_id
    where d.space_id = p_space_id and p.thumb_path is not null
    union
    select s.cover_path from public.spaces s where s.id = p_space_id and s.cover_path is not null
  )
  select o.bucket_id, o.name, coalesce(nullif(o.metadata ->> 'size', '')::bigint, 0), o.metadata ->> 'mimetype', o.created_at
  from storage.objects o
  where (o.bucket_id = 'memories-photos'
         and (o.name like 'spaces/' || p_space_id::text || '/%' or o.name in (select path from refs)))
     or (o.bucket_id = 'capsule-media' and o.name like 'capsules/' || p_space_id::text || '/%');
$$;
revoke all on function public._space_objects(uuid) from public, anon, authenticated;

create function public.space_storage_used(p_space_id uuid)
returns bigint language sql stable security definer set search_path = ''
as $$ select coalesce(sum(bytes), 0)::bigint from public._space_objects(p_space_id); $$;
revoke all on function public.space_storage_used(uuid) from public, anon, authenticated;

create function public._space_reserved(p_space_id uuid)
returns bigint language sql stable security definer set search_path = ''
as $$
  select coalesce(sum(r.bytes), 0)::bigint from public.storage_reservations r
  where r.space_id = p_space_id and r.expires_at > now();
$$;
revoke all on function public._space_reserved(uuid) from public, anon, authenticated;

create function public._space_limit_bytes(p_space_id uuid)
returns bigint language sql stable security definer set search_path = ''
as $$ select (public.space_plan_limit(p_space_id, 'storage_mb') * 1024 * 1024)::bigint; $$;
revoke all on function public._space_limit_bytes(uuid) from public, anon, authenticated;

create function public.space_storage_enforced(p_space_id uuid)
returns boolean language sql stable security definer set search_path = ''
as $$ select coalesce(public.space_plan_limit(p_space_id, 'storage_enforced'), 0) >= 1; $$;
revoke all on function public.space_storage_enforced(uuid) from public, anon, authenticated;

-- Espaço acima da cota (só quando a cota está ativa): bloqueia novos envios,
-- nunca a leitura do que já existe.
create function public.space_over_quota(p_space_id uuid)
returns boolean language sql stable security definer set search_path = ''
as $$
  select p_space_id is not null
    and public.space_storage_enforced(p_space_id)
    and public.space_storage_used(p_space_id) >= public._space_limit_bytes(p_space_id);
$$;

-- Reserva espaço antes de um envio (o servidor do app chama antes de
-- entregar o caminho de upload). Bloqueio por espaço evita corrida entre
-- envios simultâneos.
create function public.reserve_storage(p_space_id uuid, p_bytes bigint, p_kind text)
returns jsonb language plpgsql security definer set search_path = ''
as $$
declare
  v_used bigint;
  v_reserved bigint;
  v_limit bigint;
  v_enforced boolean;
  v_id uuid;
  v_recent integer;
begin
  if auth.uid() is null or not public.can_write_space(p_space_id) then
    raise exception 'Sem permissão para enviar arquivos neste espaço' using errcode = '42501';
  end if;
  if p_bytes is null or p_bytes <= 0 or p_bytes > 5368709120 then
    raise exception 'Tamanho de arquivo inválido' using errcode = '22023';
  end if;
  -- Proteção contra abuso: no máximo 300 reservas por pessoa a cada 10 minutos.
  select count(*) into v_recent from public.storage_reservations r
  where r.user_id = auth.uid() and r.created_at > now() - interval '10 minutes';
  if v_recent >= 300 then
    raise exception 'Muitos envios em pouco tempo. Aguarde alguns minutos.' using errcode = 'P0001';
  end if;

  perform 1 from public.spaces s where s.id = p_space_id for update;
  delete from public.storage_reservations r where r.space_id = p_space_id and r.expires_at <= now();

  v_used := public.space_storage_used(p_space_id);
  v_reserved := public._space_reserved(p_space_id);
  v_limit := public._space_limit_bytes(p_space_id);
  v_enforced := public.space_storage_enforced(p_space_id);

  if v_enforced and v_limit is not null and v_used + v_reserved + p_bytes > v_limit then
    return jsonb_build_object('ok', false, 'reason', 'quota',
      'used', v_used, 'reserved', v_reserved, 'limit', v_limit);
  end if;

  insert into public.storage_reservations (space_id, user_id, bytes, kind)
  values (p_space_id, auth.uid(), p_bytes, coalesce(p_kind, 'other'))
  returning id into v_id;
  return jsonb_build_object('ok', true, 'reservation_id', v_id,
    'used', v_used, 'reserved', v_reserved + p_bytes, 'limit', v_limit, 'enforced', v_enforced);
end;
$$;

create function public.release_storage_reservation(p_id uuid)
returns void language sql security definer set search_path = ''
as $$ delete from public.storage_reservations where id = p_id and user_id = auth.uid(); $$;

-- Resumo para a tela "Armazenamento do espaço". Conteúdo de cápsulas que a
-- pessoa ainda não pode ver entra só no total ("conteúdo protegido"), sem
-- revelar tipo nem quantidade de itens.
create function public.space_storage_summary(p_space_id uuid)
returns jsonb language plpgsql stable security definer set search_path = ''
as $$
declare
  v_categories jsonb;
  v_used bigint;
  v_limit bigint;
  v_reserved bigint;
begin
  if not public.is_space_member(p_space_id) then
    raise exception 'Espaço não encontrado' using errcode = '42501';
  end if;

  with objs as (select * from public._space_objects(p_space_id)),
  classified as (
    select o.bytes,
      case
        when o.bucket = 'capsule-media' then (
          select case
            when i.id is null then
              case when exists (select 1 from public.time_capsules c where c.cover_path = o.name and public.can_see_capsule(c.id))
                   then 'other' else 'protected' end
            when not (public.can_read_capsule_item(i.id) or i.author_id = auth.uid()) then 'protected'
            when o.name = i.thumb_path then 'thumbnails'
            when i.kind = 'video' then 'videos'
            when i.kind = 'audio' then 'audios'
            else 'photos'
          end
          from (select 1) x
          left join public.time_capsule_items i
            on (i.storage_path = o.name or i.thumb_path = o.name) and i.withdrawn_at is null
          limit 1)
        when exists (select 1 from public.spaces s where s.id = p_space_id and s.cover_path = o.name) then 'other'
        when exists (
          select 1 from public.photos p join public.dates d on d.id = p.date_id
          where d.space_id = p_space_id and p.thumb_path = o.name and not p.is_deleted and not d.is_deleted) then 'thumbnails'
        when exists (
          select 1 from public.photos p join public.dates d on d.id = p.date_id
          where d.space_id = p_space_id and p.storage_path = o.name and not p.is_deleted and not d.is_deleted) then 'photos'
        when exists (
          select 1 from public.photos p join public.dates d on d.id = p.date_id
          where d.space_id = p_space_id and (p.storage_path = o.name or p.thumb_path = o.name)) then 'trash'
        else 'temporary'
      end as category
    from objs o
  )
  select coalesce(jsonb_object_agg(category, jsonb_build_object('bytes', bytes, 'files', files)), '{}'::jsonb),
         coalesce(sum(bytes), 0)
  into v_categories, v_used
  from (select category, sum(bytes)::bigint as bytes, count(*)::bigint as files from classified group by category) g;

  v_limit := public._space_limit_bytes(p_space_id);
  v_reserved := public._space_reserved(p_space_id);
  return jsonb_build_object(
    'used', v_used,
    'limit', v_limit,
    'reserved', v_reserved,
    'enforced', public.space_storage_enforced(p_space_id),
    'plan', (select s.plan_id from public.spaces s where s.id = p_space_id),
    'categories', v_categories,
    'trash_retention_days', public.space_plan_limit(p_space_id, 'trash_retention_days')
  );
end;
$$;

-- Maiores fotos do espaço (somente fotos de memórias, que todos os membros
-- já enxergam; nunca conteúdo de cápsulas).
create function public.space_largest_photos(p_space_id uuid, p_limit integer default 10)
returns table (photo_id uuid, date_id uuid, date_title text, bytes bigint, created_at timestamptz)
language sql stable security definer set search_path = ''
as $$
  select p.id, d.id, d.title,
    coalesce(p.size_bytes, 0) + coalesce(p.thumb_size_bytes, 0), p.created_at
  from public.photos p join public.dates d on d.id = p.date_id
  where public.is_space_member(p_space_id) and d.space_id = p_space_id
    and not p.is_deleted and not d.is_deleted
  order by coalesce(p.size_bytes, 0) + coalesce(p.thumb_size_bytes, 0) desc
  limit least(greatest(coalesce(p_limit, 10), 1), 50);
$$;

-- =============================================================================
-- 4. Alertas de armazenamento
-- =============================================================================

alter table public.notifications drop constraint if exists notifications_kind_check;
alter table public.notifications add constraint notifications_kind_check check (kind in (
  'capsule_invite', 'capsule_sealed', 'capsule_soon',
  'capsule_available', 'capsule_contribution', 'capsule_cancelled', 'storage_warning'));

create function public._storage_alert(p_space_id uuid)
returns void language plpgsql security definer set search_path = ''
as $$
declare
  v_limit bigint := public._space_limit_bytes(p_space_id);
  v_used bigint;
  v_pct numeric;
  v_level integer;
  m record;
begin
  if v_limit is null or v_limit <= 0 then return; end if;
  v_used := public.space_storage_used(p_space_id);
  v_pct := v_used * 100.0 / v_limit;
  v_level := case when v_pct >= 100 then 100 when v_pct >= 90 then 90 when v_pct >= 75 then 75 end;
  if v_level is null then return; end if;
  for m in select sm.user_id from public.space_members sm where sm.space_id = p_space_id and sm.left_at is null loop
    perform public._notify(m.user_id, p_space_id, 'storage_warning', null,
      case v_level when 100 then 'O armazenamento do espaço está cheio'
                   else 'O espaço já usa ' || v_level || '% do armazenamento' end,
      'Suas memórias continuam disponíveis. Veja o que ocupa mais espaço.',
      '/spaces/' || p_space_id::text,
      'storage:' || p_space_id::text || ':' || v_level || ':' || to_char(now(), 'YYYY-MM'));
  end loop;
end;
$$;
revoke all on function public._storage_alert(uuid) from public, anon, authenticated;

create function public.after_media_insert()
returns trigger language plpgsql security definer set search_path = ''
as $$
declare v_space uuid;
begin
  if tg_table_name = 'photos' then
    select d.space_id into v_space from public.dates d where d.id = new.date_id;
  else
    v_space := new.space_id;
    if new.storage_path is null then return null; end if;
  end if;
  if v_space is not null then
    perform public._storage_alert(v_space);
  end if;
  return null;
end;
$$;
create trigger trg_photos_storage_alert
  after insert on public.photos
  for each row execute function public.after_media_insert();

-- Cota no momento de registrar a foto (defesa contra quem pule a reserva).
create function public.enforce_photo_quota()
returns trigger language plpgsql security definer set search_path = ''
as $$
declare v_space uuid;
begin
  if auth.uid() is null then return new; end if;
  select d.space_id into v_space from public.dates d where d.id = new.date_id;
  if public.space_storage_enforced(v_space)
     and public.space_storage_used(v_space) > public._space_limit_bytes(v_space) then
    raise exception 'Espaço de armazenamento do plano esgotado' using errcode = 'P0001';
  end if;
  return new;
end;
$$;
create trigger trg_photos_quota
  before insert on public.photos
  for each row execute function public.enforce_photo_quota();

-- =============================================================================
-- 5. Cápsulas: miniaturas, estados e cota unificada
-- =============================================================================

alter table public.time_capsule_items
  add column thumb_path text check (thumb_path is null or char_length(thumb_path) <= 500),
  add column processing_status text not null default 'ready'
    check (processing_status in ('pending_processing', 'processing', 'ready', 'failed')),
  add column transcoded boolean not null default false;
comment on column public.time_capsule_items.thumb_path is
  'Miniatura (pôster do vídeo ou foto reduzida). Mesmas regras de leitura do arquivo principal.';
comment on column public.time_capsule_items.processing_status is
  'ready = disponível. pending_processing/processing/failed ficam para um processador de vídeo futuro.';
comment on column public.time_capsule_items.transcoded is
  'true quando o arquivo foi recodificado por um processador; false = arquivo como foi enviado.';
create index time_capsule_items_thumb_idx on public.time_capsule_items(thumb_path) where thumb_path is not null;

create or replace function public.guard_time_capsule_items()
returns trigger language plpgsql security definer set search_path = ''
as $$
declare
  v_capsule public.time_capsules%rowtype;
  v_limit numeric;
  v_count integer;
  v_mb_key text;
  v_folder text;
  v_size bigint;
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
    if not public.capsule_tx_allowed() and auth.uid() is not null then
      if new.storage_path is distinct from old.storage_path
         or new.thumb_path is distinct from old.thumb_path
         or new.mime_type is distinct from old.mime_type
         or new.size_bytes is distinct from old.size_bytes
         or new.withdrawn_at is distinct from old.withdrawn_at
         or new.processing_status is distinct from old.processing_status
         or new.transcoded is distinct from old.transcoded then
        raise exception 'Arquivo do conteúdo não pode ser trocado' using errcode = '42501';
      end if;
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
    -- Processamento só pode ser marcado pela administração / processador.
    new.processing_status := 'ready';
    new.transcoded := false;
  end if;

  if new.kind in ('text', 'letter') then
    if new.body is null or char_length(btrim(new.body)) = 0 then
      raise exception 'Escreva o texto' using errcode = '22023';
    end if;
    new.storage_path := null; new.thumb_path := null; new.mime_type := null; new.size_bytes := null; new.date_id := null;
  elsif new.kind = 'memory' then
    if new.date_id is null or not exists (
      select 1 from public.dates d
      where d.id = new.date_id and d.space_id = v_capsule.space_id and d.is_deleted = false
    ) then
      raise exception 'Memória inválida para este espaço' using errcode = '22023';
    end if;
    new.storage_path := null; new.thumb_path := null; new.mime_type := null; new.size_bytes := null;
  else
    v_folder := 'capsules/' || v_capsule.space_id::text || '/' || v_capsule.id::text || '/' || new.author_id::text || '/';
    if new.storage_path is null
       or position('..' in new.storage_path) > 0
       or new.storage_path not like v_folder || '%' then
      raise exception 'Caminho de arquivo inválido' using errcode = '42501';
    end if;
    if new.thumb_path is not null and (
         position('..' in new.thumb_path) > 0
         or new.thumb_path not like v_folder || '%'
         or new.thumb_path = new.storage_path) then
      raise exception 'Caminho da miniatura inválido' using errcode = '42501';
    end if;
    -- Tamanho real, segundo o Storage (o valor do cliente só vale se o
    -- arquivo ainda não estiver registrado lá).
    v_size := public._object_size('capsule-media', new.storage_path);
    if v_size is not null then
      new.size_bytes := v_size;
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
    v_limit := public.space_plan_limit(v_capsule.space_id,
      case new.kind when 'video' then 'video_max_seconds' when 'audio' then 'audio_max_seconds' end);
    if v_limit is not null and new.duration_seconds is not null and new.duration_seconds > v_limit + 1 then
      raise exception 'Duração maior que o limite do plano' using errcode = 'P0001';
    end if;
    if public.space_storage_enforced(v_capsule.space_id)
       and public.space_storage_used(v_capsule.space_id) > public._space_limit_bytes(v_capsule.space_id) then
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

create trigger trg_capsule_items_storage_alert
  after insert on public.time_capsule_items
  for each row execute function public.after_media_insert();

-- Miniaturas seguem exatamente a regra de leitura do item.
create or replace function public.can_read_capsule_object(p_name text)
returns boolean language sql stable security definer set search_path = ''
as $$
  select
    exists (
      select 1 from public.time_capsules c
      where c.cover_path = p_name and public.can_see_capsule(c.id)
    )
    or exists (
      select 1 from public.time_capsule_items i
      where (i.storage_path = p_name or i.thumb_path = p_name)
        and i.withdrawn_at is null
        and public.can_read_capsule_item(i.id)
    )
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

-- Retirar um item devolve todos os arquivos dele (principal e miniatura).
drop function public.remove_capsule_item(uuid);
create function public.remove_capsule_item(p_item_id uuid)
returns text[] language plpgsql security definer set search_path = ''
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
    return '{}'::text[];
  end if;
  select c.status into v_status from public.time_capsules c where c.id = i.capsule_id;
  if v_status in ('opened', 'archived') then
    raise exception 'Cápsulas abertas fazem parte da história e não perdem conteúdo' using errcode = '22023';
  end if;
  perform set_config('memories.capsule_tx', 'on', true);
  update public.time_capsule_items
  set withdrawn_at = now(), body = null, storage_path = null, thumb_path = null, date_id = null
  where id = i.id;
  perform set_config('memories.capsule_tx', '', true);
  return array_remove(array[i.storage_path, i.thumb_path], null);
end;
$$;
grant execute on function public.remove_capsule_item(uuid) to authenticated;

create or replace function public.withdraw_my_capsule_items(p_capsule_id uuid)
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
  select coalesce(array_agg(p) filter (where p is not null), '{}')
  into v_paths
  from public.time_capsule_items i, unnest(array[i.storage_path, i.thumb_path]) as p
  where i.capsule_id = p_capsule_id and i.author_id = auth.uid() and i.withdrawn_at is null;
  perform set_config('memories.capsule_tx', 'on', true);
  update public.time_capsule_items
  set withdrawn_at = now(), body = null, storage_path = null, thumb_path = null, date_id = null
  where capsule_id = p_capsule_id and author_id = auth.uid() and withdrawn_at is null;
  perform set_config('memories.capsule_tx', '', true);
  return v_paths;
end;
$$;

-- Saída de participante também limpa miniaturas das contribuições retiradas.
-- (O trigger existente zera storage_path; a miniatura acompanha.)
create function public.clear_withdrawn_capsule_thumb()
returns trigger language plpgsql set search_path = ''
as $$
begin
  if new.withdrawn_at is not null and old.withdrawn_at is null then
    new.thumb_path := null;
  end if;
  return new;
end;
$$;
create trigger trg_capsule_items_clear_thumb
  before update on public.time_capsule_items
  for each row execute function public.clear_withdrawn_capsule_thumb();

-- =============================================================================
-- 6. Storage
-- =============================================================================

-- Envios para espaços acima da cota (quando ativa) são recusados no próprio
-- Storage; a leitura nunca é bloqueada.
drop policy if exists memories_photos_insert_space on storage.objects;
create policy memories_photos_insert_space on storage.objects
  for insert to authenticated with check (
    bucket_id = 'memories-photos' and position('..' in name) = 0 and (
      (public.can_write_space(public.space_id_from_path(name))
        and not public.space_over_quota(public.space_id_from_path(name)))
      or (split_part(name, '/', 1) = 'drafts' and split_part(name, '/', 2) = auth.uid()::text)
    )
  );

-- Limpeza segura feita pelo próprio app:
--  * rascunho do próprio usuário que nunca virou foto de memória;
--  * envio do próprio usuário nas últimas 24 h cujo registro falhou.
-- Nunca apaga arquivo referenciado por qualquer foto (ativa ou na lixeira)
-- nem capa de espaço.
create function public.photo_object_unreferenced(p_name text)
returns boolean language sql stable security definer set search_path = ''
as $$
  select not exists (select 1 from public.photos p where p.storage_path = p_name or p.thumb_path = p_name)
     and not exists (select 1 from public.spaces s where s.cover_path = p_name);
$$;

create policy memories_photos_delete_own_unused on storage.objects
  for delete to authenticated using (
    bucket_id = 'memories-photos'
    and public.photo_object_unreferenced(name)
    and (
      (split_part(name, '/', 1) = 'drafts' and split_part(name, '/', 2) = auth.uid()::text)
      or (split_part(name, '/', 1) = 'spaces'
          and (owner = auth.uid() or owner_id = auth.uid()::text)
          and created_at > now() - interval '24 hours')
    )
  );

drop policy if exists capsule_media_delete_own_unused on storage.objects;
create policy capsule_media_delete_own_unused on storage.objects
  for delete to authenticated using (
    bucket_id = 'capsule-media'
    and split_part(name, '/', 1) = 'capsules'
    and split_part(name, '/', 4) = auth.uid()::text
    and not exists (
      select 1 from public.time_capsule_items i
      where (i.storage_path = storage.objects.name or i.thumb_path = storage.objects.name)
        and i.withdrawn_at is null
    )
    and not exists (
      select 1 from public.time_capsules c
      where c.cover_path = storage.objects.name and c.status <> 'cancelled'
    )
  );

drop policy if exists capsule_media_insert on storage.objects;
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
        and not public.space_over_quota(c.space_id)
    )
  );

-- =============================================================================
-- 7. Lixeira
-- =============================================================================

create or replace function public.soft_delete_my_date(p_date_id uuid)
returns boolean language plpgsql security definer set search_path = ''
as $$
declare v_rows integer;
begin
  if auth.uid() is null then
    raise exception 'Authentication required' using errcode = '42501';
  end if;
  update public.dates set is_deleted = true, deleted_at = now(), deleted_by = auth.uid()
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
  set is_deleted = true, deleted_at = now(), is_cover = false, deleted_by = auth.uid()
  from public.dates as d
  where p.id = p_photo_id and p.date_id = d.id
    and (p.uploaded_by = auth.uid() or d.user_id = auth.uid())
    and d.is_deleted = false and p.is_deleted = false
    and public.can_write_space(d.space_id);
  get diagnostics v_rows = row_count;
  return v_rows = 1;
end;
$$;

create function public._trash_retention(p_space_id uuid)
returns interval language sql stable security definer set search_path = ''
as $$ select make_interval(days => coalesce(public.space_plan_limit(p_space_id, 'trash_retention_days'), 30)::integer); $$;
revoke all on function public._trash_retention(uuid) from public, anon, authenticated;

-- Itens removidos do espaço. Todos os membros veem o que já viam antes;
-- só quem removeu (ou quem criou / enviou) pode restaurar.
create function public.list_space_trash(p_space_id uuid)
returns table (
  kind text, id uuid, date_id uuid, title text, thumb_path text,
  deleted_at timestamptz, deleted_by uuid, deleted_by_name text,
  restore_until timestamptz, can_restore boolean
)
language sql stable security definer set search_path = ''
as $$
  select 'memory', d.id, d.id, d.title, null::text,
    d.deleted_at, coalesce(d.deleted_by, d.user_id), public._display_name(coalesce(d.deleted_by, d.user_id)),
    d.deleted_at + public._trash_retention(p_space_id),
    d.user_id = auth.uid() and public.can_write_space(p_space_id)
      and d.deleted_at + public._trash_retention(p_space_id) > now()
  from public.dates d
  where public.is_space_member(p_space_id) and d.space_id = p_space_id and d.is_deleted
  union all
  select 'photo', p.id, d.id, d.title,
    case when p.storage_path like 'spaces/' || p_space_id::text || '/%' then coalesce(p.thumb_path, p.storage_path) end,
    p.deleted_at, p.deleted_by, case when p.deleted_by is not null then public._display_name(p.deleted_by) end,
    p.deleted_at + public._trash_retention(p_space_id),
    (p.uploaded_by = auth.uid() or d.user_id = auth.uid()) and public.can_write_space(p_space_id)
      and p.deleted_at + public._trash_retention(p_space_id) > now()
  from public.photos p join public.dates d on d.id = p.date_id
  where public.is_space_member(p_space_id) and d.space_id = p_space_id
    and p.is_deleted and not d.is_deleted
  order by 6 desc nulls last
  limit 300;
$$;

create function public.restore_my_date(p_date_id uuid)
returns boolean language plpgsql security definer set search_path = ''
as $$
declare v_rows integer;
begin
  if auth.uid() is null then
    raise exception 'Authentication required' using errcode = '42501';
  end if;
  update public.dates d set is_deleted = false, deleted_at = null, deleted_by = null
  where d.id = p_date_id and d.is_deleted and d.user_id = auth.uid()
    and public.can_write_space(d.space_id)
    and d.deleted_at + public._trash_retention(d.space_id) > now();
  get diagnostics v_rows = row_count;
  return v_rows = 1;
end;
$$;

create function public.restore_photo(p_photo_id uuid)
returns boolean language plpgsql security definer set search_path = ''
as $$
declare
  v_rows integer;
  v_date uuid;
begin
  if auth.uid() is null then
    raise exception 'Authentication required' using errcode = '42501';
  end if;
  select p.date_id into v_date from public.photos p where p.id = p_photo_id;
  if (select count(*) from public.photos p where p.date_id = v_date and not p.is_deleted) >= 30 then
    raise exception 'Limite de 30 fotos por encontro atingido.' using errcode = 'P0001';
  end if;
  update public.photos p set is_deleted = false, deleted_at = null, deleted_by = null
  from public.dates d
  where p.id = p_photo_id and p.date_id = d.id and p.is_deleted and not d.is_deleted
    and (p.uploaded_by = auth.uid() or d.user_id = auth.uid())
    and public.can_write_space(d.space_id)
    and p.deleted_at + public._trash_retention(d.space_id) > now();
  get diagnostics v_rows = row_count;
  return v_rows = 1;
end;
$$;

-- =============================================================================
-- 8. Auditoria (somente administração; NÃO apaga nada)
-- =============================================================================

-- Classifica cada arquivo dos buckets do app. Só "abandoned_upload" e
-- "capsule_orphan" são candidatos a limpeza: sem nenhuma referência e mais
-- antigos que o prazo. Arquivos de itens na lixeira continuam referenciados.
create function public.storage_audit(p_abandoned_hours integer default 48, p_retention_days integer default 30)
returns table (
  bucket text, name text, bytes bigint, created_at timestamptz, age_hours numeric,
  classification text, reason text, refs integer, eligible boolean
)
language sql stable security definer set search_path = ''
as $$
  with o as (
    select o.bucket_id, o.name, coalesce(nullif(o.metadata ->> 'size', '')::bigint, 0) as bytes, o.created_at,
      round(extract(epoch from (now() - o.created_at)) / 3600, 1) as age_hours
    from storage.objects o where o.bucket_id in ('memories-photos', 'capsule-media')
  ),
  r as (
    select o.*,
      (select count(*) from public.photos p join public.dates d on d.id = p.date_id
        where (p.storage_path = o.name or p.thumb_path = o.name) and not p.is_deleted and not d.is_deleted)::integer as active_refs,
      (select count(*) from public.photos p join public.dates d on d.id = p.date_id
        where (p.storage_path = o.name or p.thumb_path = o.name) and (p.is_deleted or d.is_deleted))::integer as deleted_refs,
      (select max(greatest(p.deleted_at, d.deleted_at)) from public.photos p join public.dates d on d.id = p.date_id
        where (p.storage_path = o.name or p.thumb_path = o.name) and (p.is_deleted or d.is_deleted)) as last_deleted,
      (select count(*) from public.spaces s where s.cover_path = o.name)::integer as cover_refs,
      (select count(*) from public.time_capsule_items i
        where (i.storage_path = o.name or i.thumb_path = o.name) and i.withdrawn_at is null)::integer as capsule_refs,
      (select count(*) from public.time_capsules c where c.cover_path = o.name and c.status <> 'cancelled')::integer as capsule_cover_refs
    from o
  )
  select bucket_id, name, bytes, created_at, age_hours,
    case
      when active_refs + cover_refs + capsule_refs + capsule_cover_refs > 0 then 'referenced'
      when deleted_refs > 0 and last_deleted > now() - make_interval(days => p_retention_days) then 'trash_in_retention'
      when deleted_refs > 0 then 'trash_retention_expired'
      when bucket_id = 'capsule-media' and age_hours < p_abandoned_hours then 'capsule_upload_in_progress'
      when bucket_id = 'capsule-media' then 'capsule_orphan'
      when split_part(name, '/', 1) = 'drafts' and age_hours < p_abandoned_hours then 'draft_recent'
      when age_hours < p_abandoned_hours then 'upload_in_progress'
      else 'abandoned_upload'
    end,
    case
      when active_refs + cover_refs + capsule_refs + capsule_cover_refs > 0 then 'Usado por memória, capa ou cápsula'
      when deleted_refs > 0 and last_deleted > now() - make_interval(days => p_retention_days) then 'Na lixeira, ainda pode ser restaurado'
      when deleted_refs > 0 then 'Na lixeira além do prazo: exclusão definitiva exige aprovação explícita'
      when age_hours < p_abandoned_hours then 'Envio recente sem registro (pode estar em andamento)'
      else 'Sem nenhuma referência há mais de ' || p_abandoned_hours || ' h'
    end,
    active_refs + deleted_refs + cover_refs + capsule_refs + capsule_cover_refs,
    active_refs + deleted_refs + cover_refs + capsule_refs + capsule_cover_refs = 0 and age_hours >= p_abandoned_hours
  from r;
$$;
revoke all on function public.storage_audit(integer, integer) from public, anon, authenticated;
grant execute on function public.storage_audit(integer, integer) to service_role;

-- Inventário para planejar a otimização das fotos antigas (somente leitura).
create function public.storage_inventory(p_target_bytes bigint default 614400)
returns table (bucket text, mimetype text, files bigint, bytes bigint, avg_bytes bigint, files_over_target bigint, bytes_over_target bigint)
language sql stable security definer set search_path = ''
as $$
  select o.bucket_id, coalesce(o.metadata ->> 'mimetype', 'desconhecido'),
    count(*), coalesce(sum((o.metadata ->> 'size')::bigint), 0),
    coalesce(avg((o.metadata ->> 'size')::bigint), 0)::bigint,
    count(*) filter (where (o.metadata ->> 'size')::bigint > p_target_bytes),
    coalesce(sum((o.metadata ->> 'size')::bigint - p_target_bytes) filter (where (o.metadata ->> 'size')::bigint > p_target_bytes), 0)
  from storage.objects o where o.bucket_id in ('memories-photos', 'capsule-media')
  group by 1, 2 order by 4 desc;
$$;
revoke all on function public.storage_inventory(bigint) from public, anon, authenticated;
grant execute on function public.storage_inventory(bigint) to service_role;

-- Métricas operacionais por mês (somente administração).
create view public.storage_monthly_metrics with (security_invoker = true) as
  select date_trunc('month', o.created_at)::date as month, o.bucket_id as bucket,
    split_part(coalesce(o.metadata ->> 'mimetype', 'other/unknown'), '/', 1) as media,
    count(*) as files,
    coalesce(sum((o.metadata ->> 'size')::bigint), 0) as bytes,
    coalesce(avg((o.metadata ->> 'size')::bigint), 0)::bigint as avg_bytes
  from storage.objects o where o.bucket_id in ('memories-photos', 'capsule-media')
  group by 1, 2, 3;
revoke all on public.storage_monthly_metrics from public, anon, authenticated;

create view public.photo_compression_metrics with (security_invoker = true) as
  select date_trunc('month', p.created_at)::date as month,
    count(*) as photos,
    sum(p.original_size_bytes) as original_bytes,
    sum(coalesce(p.size_bytes, 0) + coalesce(p.thumb_size_bytes, 0)) as stored_bytes,
    sum(p.original_size_bytes) - sum(coalesce(p.size_bytes, 0) + coalesce(p.thumb_size_bytes, 0)) as saved_bytes
  from public.photos p where p.original_size_bytes is not null
  group by 1;
revoke all on public.photo_compression_metrics from public, anon, authenticated;

-- =============================================================================
-- 9. Métricas de upload (sem conteúdo)
-- =============================================================================

alter table public.usage_events drop constraint if exists usage_events_event_check;
alter table public.usage_events add constraint usage_events_event_check check (event in (
  'home_view', 'quick_memory_created',
  'capsule_created', 'capsule_item_added', 'capsule_sealed', 'capsule_opened',
  'recap_generated', 'card_customized', 'card_exported',
  'share_triggered', 'share_completed', 'caption_copied', 'card_preset_saved',
  'upload_completed', 'upload_failed', 'upload_resumed', 'upload_deduplicated',
  'storage_viewed', 'trash_restored'));

create or replace function public.track_event(p_event text, p_space_id uuid, p_props jsonb)
returns void language plpgsql security definer set search_path = ''
as $$
declare
  v_props jsonb := '{}'::jsonb;
  k text;
  val jsonb;
  allowed text[] := array['template', 'format', 'kind', 'mode', 'source', 'count', 'quality', 'recap', 'method', 'items',
                          'bytes', 'original_bytes', 'ms', 'reason', 'width', 'height'];
begin
  if auth.uid() is null then
    return;
  end if;
  if p_space_id is not null and not public.is_space_member(p_space_id) then
    return;
  end if;
  if p_props is not null and jsonb_typeof(p_props) = 'object' then
    for k, val in select * from jsonb_each(p_props) loop
      if k = any (allowed) and (
           (jsonb_typeof(val) = 'string' and char_length(val #>> '{}') <= 40 and (val #>> '{}') ~ '^[A-Za-z0-9_:.-]*$')
           or jsonb_typeof(val) in ('number', 'boolean')) then
        v_props := v_props || jsonb_build_object(k, val);
      end if;
    end loop;
  end if;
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
  return;
end;
$$;

-- =============================================================================
-- 10. Permissões das funções
-- =============================================================================

do $$
declare f text;
begin
  foreach f in array array[
    'public.find_space_photo_by_hash(uuid, text)',
    'public.space_over_quota(uuid)',
    'public.reserve_storage(uuid, bigint, text)',
    'public.release_storage_reservation(uuid)',
    'public.space_storage_summary(uuid)',
    'public.space_largest_photos(uuid, integer)',
    'public.photo_object_unreferenced(text)',
    'public.list_space_trash(uuid)',
    'public.restore_my_date(uuid)',
    'public.restore_photo(uuid)',
    'public.remove_capsule_item(uuid)'
  ] loop
    execute format('revoke all on function %s from public, anon', f);
    execute format('grant execute on function %s to authenticated', f);
  end loop;
end;
$$;

commit;
