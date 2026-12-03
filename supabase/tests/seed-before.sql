-- Data as it exists in production BEFORE the spaces migration (couple model).
-- A = account owner, B = girlfriend (accepted invite, chose "keep private"),
-- C = unrelated user, D = future new partner, E/F = another couple where F
-- authorized sharing history (share_previous = true).
insert into auth.users (id, email, raw_user_meta_data) values
 ('aaaaaaaa-0000-0000-0000-000000000000', 'a@x.test', '{"full_name":"Augusto"}'),
 ('bbbbbbbb-0000-0000-0000-000000000000', 'b@x.test', '{"full_name":"Bia"}'),
 ('cccccccc-0000-0000-0000-000000000000', 'c@x.test', '{"full_name":"Carlos"}'),
 ('dddddddd-0000-0000-0000-000000000000', 'd@x.test', '{"full_name":"Duda"}'),
 ('eeeeeeee-0000-0000-0000-000000000000', 'e@x.test', '{"full_name":"Eva"}'),
 ('ffffffff-0000-0000-0000-000000000000', 'f@x.test', '{"full_name":"Fabio"}');

insert into storage.buckets (id, name, public) values ('memories-photos', 'memories-photos', false)
on conflict do nothing;

-- A's memories
insert into public.dates (id, user_id, title, happened_at) values
 ('a1000000-0000-0000-0000-000000000000', 'aaaaaaaa-0000-0000-0000-000000000000', 'Primeiro encontro', '2026-02-14'),
 ('a2000000-0000-0000-0000-000000000000', 'aaaaaaaa-0000-0000-0000-000000000000', 'Viagem antiga', '2024-05-01');
insert into public.tags (id, user_id, name) values
 ('a7000000-0000-0000-0000-000000000000', 'aaaaaaaa-0000-0000-0000-000000000000', 'romântico');
insert into public.date_tags (date_id, tag_id) values
 ('a1000000-0000-0000-0000-000000000000', 'a7000000-0000-0000-0000-000000000000');
insert into public.photos (id, date_id, storage_path, position) values
 ('a9000000-0000-0000-0000-000000000000', 'a1000000-0000-0000-0000-000000000000',
  'aaaaaaaa-0000-0000-0000-000000000000/a1000000-0000-0000-0000-000000000000/p1.jpg', 0),
 ('a9100000-0000-0000-0000-000000000000', 'a2000000-0000-0000-0000-000000000000',
  'aaaaaaaa-0000-0000-0000-000000000000/a2000000-0000-0000-0000-000000000000/p2.jpg', 0);
insert into storage.objects (bucket_id, name, owner) values
 ('memories-photos', 'aaaaaaaa-0000-0000-0000-000000000000/a1000000-0000-0000-0000-000000000000/p1.jpg', 'aaaaaaaa-0000-0000-0000-000000000000'),
 ('memories-photos', 'aaaaaaaa-0000-0000-0000-000000000000/a2000000-0000-0000-0000-000000000000/p2.jpg', 'aaaaaaaa-0000-0000-0000-000000000000');
insert into public.notes (id, user_id, content) values
 ('a3000000-0000-0000-0000-000000000000', 'aaaaaaaa-0000-0000-0000-000000000000', 'Saudade');
insert into public.special_events (id, user_id, title, event_date) values
 ('a4000000-0000-0000-0000-000000000000', 'aaaaaaaa-0000-0000-0000-000000000000', 'Aniversário da mãe', '2026-08-10');

-- A + B couple (both kept history private)
insert into public.couples (id, created_by) values
 ('11111111-0000-0000-0000-000000000000', 'aaaaaaaa-0000-0000-0000-000000000000');
insert into public.couple_members (couple_id, user_id, share_previous) values
 ('11111111-0000-0000-0000-000000000000', 'aaaaaaaa-0000-0000-0000-000000000000', false),
 ('11111111-0000-0000-0000-000000000000', 'bbbbbbbb-0000-0000-0000-000000000000', false);
insert into public.special_events (id, user_id, couple_id, title, event_date) values
 ('a5000000-0000-0000-0000-000000000000', 'aaaaaaaa-0000-0000-0000-000000000000',
  '11111111-0000-0000-0000-000000000000', 'Nosso aniversário', '2026-02-14');
insert into public.couple_dreams (id, couple_id, created_by, title) values
 ('a6000000-0000-0000-0000-000000000000', '11111111-0000-0000-0000-000000000000',
  'bbbbbbbb-0000-0000-0000-000000000000', 'Ir a Paris');
insert into public.weekly_answers (id, couple_id, user_id, week_start, content) values
 ('b5000000-0000-0000-0000-000000000000', '11111111-0000-0000-0000-000000000000',
  'bbbbbbbb-0000-0000-0000-000000000000', '2026-11-30', 'Resposta da Bia');
insert into public.couple_comments (couple_id, answer_id, user_id, content) values
 ('11111111-0000-0000-0000-000000000000', 'b5000000-0000-0000-0000-000000000000',
  'aaaaaaaa-0000-0000-0000-000000000000', 'Comentário do Augusto');

-- B's private records
insert into public.dates (id, user_id, title) values
 ('b1000000-0000-0000-0000-000000000000', 'bbbbbbbb-0000-0000-0000-000000000000', 'Diário da Bia');
insert into public.notes (id, user_id, content) values
 ('b3000000-0000-0000-0000-000000000000', 'bbbbbbbb-0000-0000-0000-000000000000', 'Nota privada da Bia');

-- C (outsider)
insert into public.dates (id, user_id, title) values
 ('c1000000-0000-0000-0000-000000000000', 'cccccccc-0000-0000-0000-000000000000', 'Encontro do Carlos');

-- E + F couple; F authorized sharing history
insert into public.dates (id, user_id, title) values
 ('e1000000-0000-0000-0000-000000000000', 'eeeeeeee-0000-0000-0000-000000000000', 'Antigo da Eva'),
 ('f1000000-0000-0000-0000-000000000000', 'ffffffff-0000-0000-0000-000000000000', 'Antigo do Fabio');
insert into public.tags (id, user_id, name) values
 ('f7000000-0000-0000-0000-000000000000', 'ffffffff-0000-0000-0000-000000000000', 'praia');
insert into public.date_tags (date_id, tag_id) values
 ('f1000000-0000-0000-0000-000000000000', 'f7000000-0000-0000-0000-000000000000');
insert into public.notes (id, user_id, content) values
 ('f3000000-0000-0000-0000-000000000000', 'ffffffff-0000-0000-0000-000000000000', 'Nota do Fabio');
insert into public.couples (id, created_by) values
 ('22222222-0000-0000-0000-000000000000', 'eeeeeeee-0000-0000-0000-000000000000');
insert into public.couple_members (couple_id, user_id, share_previous) values
 ('22222222-0000-0000-0000-000000000000', 'eeeeeeee-0000-0000-0000-000000000000', false),
 ('22222222-0000-0000-0000-000000000000', 'ffffffff-0000-0000-0000-000000000000', true);

-- D created a couple alone and has a pending invite link
insert into public.couples (id, created_by) values
 ('33333333-0000-0000-0000-000000000000', 'dddddddd-0000-0000-0000-000000000000');
insert into public.couple_members (couple_id, user_id) values
 ('33333333-0000-0000-0000-000000000000', 'dddddddd-0000-0000-0000-000000000000');
insert into public.couple_invites (couple_id, created_by, token_hash, expires_at) values
 ('33333333-0000-0000-0000-000000000000', 'dddddddd-0000-0000-0000-000000000000',
  repeat('d', 64), now() + interval '1 day');
