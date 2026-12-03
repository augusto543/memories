-- Desfaz uma aplicação PARCIAL da migration 20261203120000_spaces.sql
-- (quando o SQL Editor executou os primeiros comandos e parou no erro
-- "relation _legacy_space does not exist").
-- Só remove o que foi criado antes do erro: as tabelas de espaços (que até
-- ali continham apenas cópias dos casais) e as funções auxiliares. Nenhum
-- dado original (casais, encontros, fotos, notas...) é tocado.
-- Recusa executar se encontrar qualquer coisa além disso.
begin;

do $$
begin
  if to_regclass('public.spaces') is null then
    raise exception 'Nada a desfazer: public.spaces não existe. Rode a migration corrigida diretamente.';
  end if;
  if exists (select 1 from public.spaces where id not in (select id from public.couples)) then
    raise exception 'public.spaces tem espaços que não vieram de casais. Não é uma aplicação parcial; pare e peça ajuda.';
  end if;
  if exists (select 1 from information_schema.columns
             where table_schema = 'public' and table_name = 'dates' and column_name = 'space_id') then
    raise exception 'A migration avançou além do esperado (dates.space_id existe). Pare e peça ajuda.';
  end if;
end $$;

drop table public.space_invites;
drop table public.space_members;
drop table public.spaces;
drop function public.is_space_member(uuid);
drop function public.can_write_space(uuid);
drop function public.is_space_owner(uuid);
drop function public.space_id_from_path(text);

commit;
