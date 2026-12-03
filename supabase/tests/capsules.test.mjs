// Cápsulas do tempo, notificações, métricas e consentimentos (migration
// 20261204120000). Aplica todas as migrations num Postgres embutido e testa
// como usuários diferentes que o banco garante as regras sozinho.
// Usage: npm run test:db
import { PGlite } from "@electric-sql/pglite";
import { pgcrypto } from "@electric-sql/pglite/contrib/pgcrypto";
import { citext } from "@electric-sql/pglite/contrib/citext";
import { readFileSync, readdirSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const migrationsDir = join(here, "..", "migrations");

const A = "aaaaaaaa-0000-0000-0000-00000000000a";
const B = "bbbbbbbb-0000-0000-0000-00000000000b";
const C = "cccccccc-0000-0000-0000-00000000000c";

const db = new PGlite({ extensions: { pgcrypto, citext } });
let passed = 0;
const failures = [];

function check(name, cond, detail = "") {
  if (cond) passed++;
  else failures.push(`${name}${detail ? ` — ${detail}` : ""}`);
  console.log(`${cond ? "ok  " : "FAIL"} ${name}${!cond && detail ? ` — ${detail}` : ""}`);
}
async function as(user, sql, params = []) {
  await db.query("reset role");
  await db.query("select set_config('request.jwt.claim.sub', $1, false)", [user ?? ""]);
  await db.query("set role authenticated");
  try {
    return await db.query(sql, params);
  } finally {
    await db.query("reset role");
  }
}
const rows = async (u, sql, p) => (await as(u, sql, p)).rows;
const one = async (u, sql, p) => {
  const r = await rows(u, sql, p);
  return r[0] ? Object.values(r[0])[0] : undefined;
};
async function fails(u, sql, p) {
  try {
    await as(u, sql, p);
    return null;
  } catch (e) {
    return e.message;
  }
}
const admin = async (sql, p) => (await db.query(sql, p)).rows;
// Simula a passagem do tempo: só o administrador do banco consegue.
async function timeTravel(capsuleId) {
  await db.exec(`begin; select set_config('memories.capsule_tx','on',true);
    update time_capsules set opens_at = now() - interval '1 second' where id = '${capsuleId}'; commit;`);
}

await db.exec(readFileSync(join(here, "supabase-stubs.sql"), "utf8"));
for (const f of readdirSync(migrationsDir).filter((f) => f.endsWith(".sql")).sort()) {
  await db.exec(readFileSync(join(migrationsDir, f), "utf8"));
}
for (const [id, name] of [[A, "Ana Souza"], [B, "Bruno Lima"], [C, "Carla"]]) {
  await admin(`insert into auth.users (id, email, raw_user_meta_data) values ($1, $2, $3)`,
    [id, `${id}@x.test`, JSON.stringify({ full_name: name })]);
}

// Espaço compartilhado A+B e espaço individual de C.
const S = await one(A, `select create_space('Nosso espaço')`);
await as(A, `select create_space_invite($1, $2)`, [S, "a".repeat(64)]);
await as(B, `select accept_space_invite($1)`, ["a".repeat(64)]);
const SC = await one(C, `select create_space('Só meu')`);
const future = `now() + interval '30 days'`;

// --- Identidade do espaço ----------------------------------------------------
check("home: member sets relationship start date",
  (await one(B, `select set_space_started_on($1, '2022-02-14')`, [S])) === true);
check("home: outsider cannot set start date",
  !!(await fails(C, `select set_space_started_on($1, '2020-01-01')`, [S])));
check("home: start date cannot be in the future",
  !!(await fails(A, `select set_space_started_on($1, current_date + 30)`, [S])));
await as(B, `update profiles set birthday = '1995-06-10' where id = $1`, [B]);
check("home: members see each other's birthday",
  (await rows(A, `select birthday from get_space_members($1) where user_id = $2`, [S, B]))[0]?.birthday != null);
check("home: outsider gets no members",
  (await rows(C, `select * from get_space_members($1)`, [S])).length === 0);

// --- Cápsula "para meu parceiro" --------------------------------------------
const P1 = await one(A, `insert into time_capsules (space_id, title, mode, recipient_id, opens_at)
  values ($1, 'Surpresa', 'partner', $2, ${future}) returning id`, [S, B]);
check("capsule: partner capsule starts as draft",
  (await admin(`select status from time_capsules where id=$1`, [P1]))[0].status === "draft");
check("capsule: recipient does not see a draft surprise",
  (await rows(B, `select id from time_capsules where id=$1`, [P1])).length === 0);
const secretText = "Texto secreto que ninguém pode ler antes";
const I1 = await one(A, `insert into time_capsule_items (capsule_id, kind, body) values ($1, 'letter', $2) returning id`, [P1, secretText]);
check("capsule: author reads own draft item",
  (await rows(A, `select body from time_capsule_items where id=$1`, [I1]))[0]?.body === secretText);
check("capsule: recipient cannot add to someone else's draft",
  !!(await fails(B, `insert into time_capsule_items (capsule_id, kind, body) values ($1, 'text', 'oi')`, [P1])));
check("capsule: cannot create capsule opening in the past",
  !!(await fails(A, `insert into time_capsules (space_id, title, mode, opens_at) values ($1, 'x', 'self', now())`, [S])));
check("capsule: recipient must be a member",
  !!(await fails(A, `insert into time_capsules (space_id, title, mode, recipient_id, opens_at) values ($1, 'x', 'partner', $2, ${future})`, [S, C])));
check("capsule: status cannot be forced via UPDATE",
  !!(await fails(A, `update time_capsules set status='sealed' where id=$1`, [P1])));
// Arquivo do autor (pré-visualização antes de selar)
const P1photo = `capsules/${S}/${P1}/${A}/foto.jpg`;
await as(A, `insert into storage.objects (bucket_id, name) values ('capsule-media', $1)`, [P1photo]);
await as(A, `insert into time_capsule_items (capsule_id, kind, storage_path, mime_type, size_bytes) values ($1,'photo',$2,'image/jpeg',1000)`, [P1, P1photo]);
check("storage: author previews own upload before sealing",
  (await rows(A, `select name from storage.objects where name=$1`, [P1photo])).length === 1);
check("storage: cannot upload into another author's folder",
  !!(await fails(B, `insert into storage.objects (bucket_id, name) values ('capsule-media', $1)`, [`capsules/${S}/${P1}/${A}/b.jpg`])));
check("storage: cannot upload into a capsule you cannot contribute to",
  !!(await fails(B, `insert into storage.objects (bucket_id, name) values ('capsule-media', $1)`, [`capsules/${S}/${P1}/${B}/b.jpg`])));
check("capsule: item path must be inside the capsule/author folder",
  !!(await fails(A, `insert into time_capsule_items (capsule_id, kind, storage_path, mime_type, size_bytes) values ($1,'photo',$2,'image/jpeg',10)`, [P1, `capsules/${SC}/x/${A}/f.jpg`])));
check("capsule: file larger than plan limit is refused",
  !!(await fails(A, `insert into time_capsule_items (capsule_id, kind, storage_path, mime_type, size_bytes) values ($1,'video',$2,'video/mp4',$3)`, [P1, `capsules/${S}/${P1}/${A}/v.mp4`, 500 * 1024 * 1024])));

check("capsule: only the creator seals", !!(await fails(B, `select seal_capsule($1)`, [P1])));
check("capsule: creator seals", (await one(A, `select seal_capsule($1)`, [P1])) === true);
check("capsule: after sealing, not even the author reads the content",
  (await rows(A, `select id from time_capsule_items where capsule_id=$1`, [P1])).length === 0);
check("capsule: recipient now sees the sealed surprise (metadata only)",
  (await rows(B, `select id from time_capsules where id=$1`, [P1])).length === 1
  && (await rows(B, `select id from time_capsule_items where capsule_id=$1`, [P1])).length === 0);
check("storage: sealed file not readable by anyone before opening",
  (await rows(A, `select name from storage.objects where name=$1`, [P1photo])).length === 0
  && (await rows(B, `select name from storage.objects where name=$1`, [P1photo])).length === 0);
check("capsule: content summary shows kinds without content",
  (await rows(B, `select kind, items from capsule_content_summary($1) order by kind`, [P1])).map((r) => r.kind).join() === "letter,photo");
check("capsule: sealed capsule cannot be edited",
  !!(await fails(A, `update time_capsules set title='x', opens_at=now()+interval '1 day' where id=$1`, [P1]))
  || (await admin(`select title from time_capsules where id=$1`, [P1]))[0].title === "Surpresa");
check("capsule: sealed capsule accepts no new items",
  !!(await fails(A, `insert into time_capsule_items (capsule_id, kind, body) values ($1,'text','mais')`, [P1])));
check("capsule: opening before the server date is refused",
  !!(await fails(B, `select open_capsule($1)`, [P1])));
check("capsule: outsider sees nothing",
  (await rows(C, `select id from time_capsules where id=$1`, [P1])).length === 0
  && (await rows(C, `select * from capsule_content_summary($1)`, [P1])).length === 0
  && !!(await fails(C, `select open_capsule($1)`, [P1])));
const notesB = await rows(B, `select title, coalesce(body,'') body from notifications`);
check("notifications: recipient was told about the surprise without content",
  notesB.some((n) => n.title.includes("surpresa"))
  && notesB.every((n) => !n.title.includes("Surpresa") && !n.body.includes("secreto")));

await timeTravel(P1);
check("capsule: available notification created with server time",
  (await one(B, `select sync_capsule_notifications()`)) >= 1
  && (await rows(B, `select title from notifications where kind='capsule_available'`)).every((n) => !n.title.includes("Surpresa"))
  && (await rows(B, `select id from notifications where kind='capsule_available'`)).length === 1);
check("capsule: recipient opens after the server date",
  (await one(B, `select open_capsule($1) is not null`, [P1])) === true);
check("capsule: recipient reads content after opening",
  (await rows(B, `select body from time_capsule_items where id=$1`, [I1]))[0]?.body === secretText);
check("storage: file readable after opening, still not by outsiders",
  (await rows(B, `select name from storage.objects where name=$1`, [P1photo])).length === 1
  && (await rows(C, `select name from storage.objects where name=$1`, [P1photo])).length === 0);
await as(B, `select set_capsule_feeling($1, 'Chorei de alegria')`, [P1]);
check("capsule: feelings are shared between readers",
  (await rows(A, `select feeling from time_capsule_openings where capsule_id=$1`, [P1]))[0]?.feeling === "Chorei de alegria");
check("capsule: opened content cannot be removed",
  !!(await fails(A, `select remove_capsule_item($1)`, [I1])));
check("capsule: author authorizes memory use after opening",
  (await rows(A, `update time_capsule_items set allow_memory_use = true where id=$1 returning id`, [I1])).length === 1);

// --- Cápsula "para nós" com contribuições secretas ---------------------------
const T1 = await one(A, `insert into time_capsules (space_id, title, mode, opens_at) values ($1, 'Nós em 2030', 'together', ${future}) returning id`, [S]);
check("together: starts collecting and invites the other member",
  (await admin(`select status from time_capsules where id=$1`, [T1]))[0].status === "collecting"
  && (await rows(B, `select id from notifications where kind='capsule_invite' and capsule_id=$1`, [T1])).length === 1);
const TB = await one(B, `insert into time_capsule_items (capsule_id, kind, body) values ($1,'text','segredo do B') returning id`, [T1]);
const TA = await one(A, `insert into time_capsule_items (capsule_id, kind, body) values ($1,'text','segredo da A') returning id`, [T1]);
check("together: secret contributions hidden from each other",
  (await rows(A, `select id from time_capsule_items where id=$1`, [TB])).length === 0
  && (await rows(B, `select id from time_capsule_items where id=$1`, [TA])).length === 0);
check("together: each author keeps reading own contribution",
  (await rows(B, `select id from time_capsule_items where id=$1`, [TB])).length === 1);
check("together: secrecy cannot be switched off after contributions",
  !!(await fails(A, `update time_capsules set secret_contributions=false where id=$1`, [T1])));
check("together: author cannot edit another member's item",
  (await rows(A, `update time_capsule_items set body='x' where id=$1 returning id`, [TB])).length === 0);
const TBfile = `capsules/${S}/${T1}/${B}/audio.webm`;
check("storage: member uploads into own folder of a collecting capsule",
  !(await fails(B, `insert into storage.objects (bucket_id, name) values ('capsule-media', $1)`, [TBfile])));
check("storage: other member cannot read the secret upload",
  (await rows(A, `select name from storage.objects where name=$1`, [TBfile])).length === 0);
check("storage: orphan upload can be deleted by its author only",
  (await rows(A, `delete from storage.objects where name=$1 returning name`, [TBfile])).length === 0
  && (await rows(B, `delete from storage.objects where name=$1 returning name`, [TBfile])).length === 1);

const T2 = await one(A, `insert into time_capsules (space_id, title, mode, opens_at, secret_contributions) values ($1, 'Aberta', 'together', ${future}, false) returning id`, [S]);
const T2B = await one(B, `insert into time_capsule_items (capsule_id, kind, body) values ($1,'text','visível') returning id`, [T2]);
check("together (not secret): contributions visible while collecting",
  (await rows(A, `select id from time_capsule_items where id=$1`, [T2B])).length === 1);
check("together (not secret): contribution notification has no content",
  (await rows(A, `select title, body from notifications where kind='capsule_contribution' and capsule_id=$1`, [T2]))
    .every((n) => !n.title.includes("visível") && !(n.body ?? "").includes("visível")));

await as(A, `select seal_capsule($1)`, [T1]);
const T1extra = await rows(B, `select id from time_capsule_items where capsule_id=$1`, [T1]);
check("together: sealed content hidden from its own author too", T1extra.length === 0);
check("together: privacy withdrawal after sealing (own item only)",
  !!(await fails(A, `select remove_capsule_item($1)`, [TB]))
  && (await one(B, `select cardinality(remove_capsule_item($1)) = 0`, [TB])) === true);
await timeTravel(T1);
await as(A, `select open_capsule($1)`, [T1]);
check("together: after opening both read, withdrawn item stays hidden",
  (await rows(A, `select id from time_capsule_items where capsule_id=$1`, [T1])).map((r) => r.id).join() === TA
  && (await rows(B, `select id from time_capsule_items where id=$1`, [TA])).length === 1);

const W1 = await one(A, `insert into time_capsules (space_id, title, mode, opens_at) values ($1,'W','together',${future}) returning id`, [S]);
await as(B, `insert into time_capsule_items (capsule_id, kind, body) values ($1,'text','b1'), ($1,'text','b2')`, [W1]);
await as(A, `insert into time_capsule_items (capsule_id, kind, body) values ($1,'text','a1')`, [W1]);
await as(A, `select seal_capsule($1)`, [W1]);
await as(B, `select withdraw_my_capsule_items($1)`, [W1]);
check("together: withdraw-all removes only the caller's items",
  (await admin(`select count(*)::int c from time_capsule_items where capsule_id=$1 and withdrawn_at is null`, [W1]))[0].c === 1);

// --- Cápsula "para mim" ------------------------------------------------------
const M1 = await one(A, `insert into time_capsules (space_id, title, mode, opens_at) values ($1, 'Para mim', 'self', ${future}) returning id`, [S]);
await as(A, `insert into time_capsule_items (capsule_id, kind, body) values ($1,'letter','querida eu')`, [M1]);
check("self: invisible to the other member",
  (await rows(B, `select id from time_capsules where id=$1`, [M1])).length === 0);
await as(A, `select seal_capsule($1)`, [M1]);
await timeTravel(M1);
check("self: other member cannot open it even after the date",
  !!(await fails(B, `select open_capsule($1)`, [M1])));

// --- Cancelamento ------------------------------------------------------------
const P2 = await one(A, `insert into time_capsules (space_id, title, mode, recipient_id, opens_at) values ($1,'Cancelada','partner',$2,${future}) returning id`, [S, B]);
const P2I = await one(A, `insert into time_capsule_items (capsule_id, kind, body) values ($1,'text','nunca lido') returning id`, [P2]);
await as(A, `select seal_capsule($1)`, [P2]);
check("cancel: only the creator cancels", !!(await fails(B, `select cancel_capsule($1)`, [P2])));
await as(A, `select cancel_capsule($1)`, [P2]);
check("cancel: recipient never reads, author keeps own content for removal",
  (await rows(B, `select id from time_capsule_items where id=$1`, [P2I])).length === 0
  && (await rows(A, `select id from time_capsule_items where id=$1`, [P2I])).length === 1);

// --- Saída de participante ---------------------------------------------------
const P3 = await one(A, `insert into time_capsules (space_id, title, mode, recipient_id, opens_at) values ($1,'Para B','partner',$2,${future}) returning id`, [S, B]);
await as(A, `insert into time_capsule_items (capsule_id, kind, body) values ($1,'text','oi')`, [P3]);
await as(A, `select seal_capsule($1)`, [P3]);
const T3 = await one(A, `insert into time_capsules (space_id, title, mode, opens_at) values ($1,'Pendente','together',${future}) returning id`, [S]);
const T3B = await one(B, `insert into time_capsule_items (capsule_id, kind, body) values ($1,'text','de B') returning id`, [T3]);
await as(B, `select leave_space($1)`, [S]);
check("leave: surprise addressed to who left is cancelled",
  (await admin(`select status from time_capsules where id=$1`, [P3]))[0].status === "cancelled");
check("leave: contributions of who left are withdrawn from pending capsules",
  (await admin(`select withdrawn_at from time_capsule_items where id=$1`, [T3B]))[0].withdrawn_at !== null);
check("leave: opened capsules stay as history",
  (await admin(`select status from time_capsules where id=$1`, [P1]))[0].status === "opened");
check("leave: who left loses access to every capsule of the space",
  (await rows(B, `select id from time_capsules where space_id=$1`, [S])).length === 0
  && (await rows(B, `select id from time_capsule_items where space_id=$1`, [S])).length === 0);
check("leave: who left stops seeing notifications of that space",
  (await rows(B, `select id from notifications where space_id=$1`, [S])).length === 0);

// --- Espaço arquivado ---------------------------------------------------------
const CX = await one(C, `insert into time_capsules (space_id, title, mode, opens_at) values ($1,'Rascunho','self',${future}) returning id`, [SC]);
await as(C, `insert into time_capsule_items (capsule_id, kind, body) values ($1,'text','x')`, [CX]);
await as(C, `select archive_space($1)`, [SC]);
check("archived space: drafts freeze (no new items, no sealing)",
  !!(await fails(C, `insert into time_capsule_items (capsule_id, kind, body) values ($1,'text','y')`, [CX]))
  && !!(await fails(C, `select seal_capsule($1)`, [CX])));

// --- Consentimento para cards e presets -------------------------------------
const D1 = await one(A, `select create_date_with_relations($1,'Praia',null,null,null::smallint,now(),'{}',$2)`, [S, [`spaces/${S}/d/p.jpg`]]);
const PH = await one(A, `select id from photos where date_id=$1`, [D1]);
await as(A, `select create_space_invite($1, $2)`, [S, "c".repeat(64)]);
// (C não pode entrar: espaço com histórico de alguém que saiu.)
check("consent: photo shareable by default; only uploader changes it",
  (await admin(`select share_externally from photos where id=$1`, [PH]))[0].share_externally === true
  && (await rows(A, `update photos set share_externally=false where id=$1 returning id`, [PH])).length === 1);
check("consent: perspectives are not shareable externally by default",
  (await rows(A, `insert into memory_perspectives (date_id, content) values ($1,'meu relato') returning allow_external_share`, [D1]))[0].allow_external_share === false);
{
  const byB = await fails(B, `update photos set share_externally=true where id=$1`, [PH])
    ? [] : await rows(B, `select id from photos where id=$1 and share_externally`, [PH]);
  check("consent: another member cannot change someone else's photo flag", byB.length === 0);
}
check("consent: author can authorize own perspective for cards",
  (await rows(A, `update memory_perspectives set allow_external_share=true where date_id=$1 returning id`, [D1])).length === 1);
check("consent: another member cannot authorize someone else's perspective",
  (await rows(B, `update memory_perspectives set allow_external_share=false where date_id=$1 and user_id=$2 returning id`, [D1, A])).length === 0
  && (await admin(`select allow_external_share from memory_perspectives where date_id=$1`, [D1]))[0].allow_external_share === true);
check("plans: every limit is numeric (premium_templates included)",
  Number(await one(A, `select space_plan_limit($1, 'premium_templates')`, [S])) === 1
  && Number(await one(A, `select space_plan_limit($1, 'export_max_px')`, [S])) === 1920);
await as(A, `insert into card_presets (name, template_id, config) values ('Meu estilo','editorial','{"bg":"#000"}')`);
check("presets: private to their owner",
  (await rows(A, `select id from card_presets`)).length === 1
  && (await rows(C, `select id from card_presets`)).length === 0);

// --- Métricas -----------------------------------------------------------------
await as(A, `select track_event('card_exported', $1, '{"template":"editorial","format":"story","title":"Nosso segredo"}'::jsonb)`, [S]);
await as(A, `select track_event('hack_event', $1, '{}'::jsonb)`, [S]);
await as(C, `select track_event('card_exported', $1, '{}'::jsonb)`, [S]);
const events = await admin(`select user_id, event, props from usage_events`);
check("metrics: content keys are dropped, technical labels kept",
  events.length === 1 && events[0].props.template === "editorial" && !("title" in events[0].props),
  JSON.stringify(events));
check("metrics: users cannot read usage events",
  !!(await fails(A, `select * from usage_events`)));
await as(A, `select track_event('home_view', $1, '{}'::jsonb)`, [S]);
await as(A, `select track_event('home_view', $1, '{}'::jsonb)`, [S]);
check("storage: orphan view is service-only and lists date",
  !!(await fails(A, `select * from capsule_orphan_objects`))
  && Array.isArray(await admin(`select name, created_at from capsule_orphan_objects`)));
check("metrics: home views are deduplicated",
  (await admin(`select count(*)::int c from usage_events where event='home_view'`))[0].c === 1);

console.log(`\n${passed} passed, ${failures.length} failed`);
if (failures.length) {
  console.log(failures.map((f) => " - " + f).join("\n"));
  process.exit(1);
}
