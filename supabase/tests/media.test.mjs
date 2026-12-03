// Mídias, armazenamento, cotas, lixeira e auditoria (migration 20261206120000).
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
const MB = 1024 * 1024;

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
  try { await as(u, sql, p); return null; } catch (e) { return e.message; }
}
const admin = async (sql, p) => (await db.query(sql, p)).rows;
/** Simula um arquivo enviado ao Storage (com metadados de tamanho). */
const put = (u, bucket, name, size, mime = "image/webp") =>
  as(u, `insert into storage.objects (bucket_id, name, metadata) values ($1, $2, $3)`,
    [bucket, name, JSON.stringify({ size, mimetype: mime })]);

await db.exec(readFileSync(join(here, "supabase-stubs.sql"), "utf8"));
for (const f of readdirSync(migrationsDir).filter((f) => f.endsWith(".sql")).sort()) {
  await db.exec(readFileSync(join(migrationsDir, f), "utf8"));
}
for (const [id, name] of [[A, "Ana Souza"], [B, "Bruno Lima"], [C, "Carla"]]) {
  await admin(`insert into auth.users (id, email, raw_user_meta_data) values ($1, $2, $3)`,
    [id, `${id}@x.test`, JSON.stringify({ full_name: name })]);
}
const S = await one(A, `select create_space('Nosso espaço')`);
await as(A, `select create_space_invite($1, $2)`, [S, "a".repeat(64)]);
await as(B, `select accept_space_invite($1)`, ["a".repeat(64)]);
const SC = await one(C, `select create_space('Só meu')`);

// --- Fotos: metadados confiáveis -------------------------------------------
const D1 = await one(A, `select create_date_with_relations($1,'Praia',null,null,null::smallint,now(),'{}','{}')`, [S]);
const main1 = `spaces/${S}/${D1}/f1.webp`;
const thumb1 = `spaces/${S}/${D1}/f1.thumb.webp`;
await put(A, "memories-photos", main1, 400_000);
await put(A, "memories-photos", thumb1, 30_000);
const hash = "a".repeat(64);
const P1 = await one(A, `insert into photos (date_id, storage_path, thumb_path, size_bytes, original_size_bytes, content_hash, width, height)
  values ($1,$2,$3, 1, 3000000, $4, 1920, 1280) returning id`, [D1, main1, thumb1, hash]);
const p1 = (await admin(`select size_bytes, thumb_size_bytes, mime_type from photos where id=$1`, [P1]))[0];
check("photos: stored size comes from Storage, not from the client",
  Number(p1.size_bytes) === 400_000 && Number(p1.thumb_size_bytes) === 30_000 && p1.mime_type === "image/webp", JSON.stringify(p1));
check("photos: thumbnail must live in the photo's folder",
  !!(await fails(A, `insert into photos (date_id, storage_path, thumb_path) values ($1,$2,$3)`,
    [D1, `spaces/${S}/${D1}/f2.webp`, `spaces/${S}/outra/f2.thumb.webp`])));
check("photos: metadata is immutable once set",
  !!(await fails(A, `update photos set content_hash=$2 where id=$1`, [P1, "b".repeat(64)]))
  && !!(await fails(A, `update photos set thumb_path=$2 where id=$1`, [P1, `spaces/${S}/${D1}/x.webp`])));
check("photos: members read thumbnails, outsiders do not",
  (await rows(B, `select name from storage.objects where name=$1`, [thumb1])).length === 1
  && (await rows(C, `select name from storage.objects where name=$1`, [thumb1])).length === 0);

// Rascunho (drafts/) recebe miniatura depois da criação da memória.
const draft = `drafts/${B}/d1.webp`;
await put(B, "memories-photos", draft, 200_000);
await put(B, "memories-photos", `drafts/${B}/d1.thumb.webp`, 20_000);
const D2 = await one(B, `select create_date_with_relations($1,'Jantar',null,null,null::smallint,now(),'{}',$2)`, [S, [draft]]);
check("photos: uploader fills the draft thumbnail once",
  (await rows(B, `update photos set thumb_path=$2 where date_id=$1 returning id`, [D2, `drafts/${B}/d1.thumb.webp`])).length === 1
  && (await rows(A, `select name from storage.objects where name=$1`, [`drafts/${B}/d1.thumb.webp`])).length === 1);

// --- Deduplicação ----------------------------------------------------------
check("dedup: finds the same photo inside the space",
  (await rows(B, `select * from find_space_photo_by_hash($1,$2)`, [S, hash]))[0]?.storage_path === main1);
check("dedup: never looks into other spaces",
  (await rows(C, `select * from find_space_photo_by_hash($1,$2)`, [SC, hash])).length === 0
  && (await rows(C, `select * from find_space_photo_by_hash($1,$2)`, [S, hash])).length === 0);
const D3 = await one(A, `select create_date_with_relations($1,'Outra',null,null,null::smallint,now(),'{}','{}')`, [S]);
const P1dup = await one(A, `insert into photos (date_id, storage_path, thumb_path, content_hash) values ($1,$2,$3,$4) returning id`, [D3, main1, thumb1, hash]);
const summary1 = await one(A, `select space_storage_summary($1)`, [S]);
check("storage: reused files are counted once",
  Number(summary1.used) === 400_000 + 30_000 + 200_000 + 20_000, JSON.stringify(summary1));

// --- Lixeira ---------------------------------------------------------------
await as(A, `select soft_delete_my_photo($1)`, [P1dup]);
check("trash: deleting records who deleted",
  (await admin(`select deleted_by from photos where id=$1`, [P1dup]))[0].deleted_by === A);
check("trash: shared file stays counted as active while another memory uses it",
  (await one(A, `select space_storage_summary($1)`, [S])).categories.photos.bytes >= 400_000);
await as(B, `select soft_delete_my_date($1)`, [D2]);
const trashA = await rows(A, `select kind, id, can_restore, deleted_by_name from list_space_trash($1)`, [S]);
check("trash: members see removed items; only the author restores",
  trashA.some((t) => t.id === D2 && t.kind === "memory" && t.can_restore === false && t.deleted_by_name === "Bruno")
  && trashA.some((t) => t.id === P1dup && t.can_restore === true));
check("trash: outsiders cannot list it",
  !!(await fails(C, `select * from list_space_trash($1)`, [S])) || (await rows(C, `select * from list_space_trash($1)`, [S])).length === 0);
check("trash: someone else cannot restore my memory",
  (await one(A, `select restore_my_date($1)`, [D2])) === false);
check("trash: author restores within retention",
  (await one(B, `select restore_my_date($1)`, [D2])) === true
  && (await rows(A, `select id from dates where id=$1`, [D2])).length === 1);
await admin(`update photos set deleted_at = now() - interval '40 days' where id=$1`, [P1dup]);
check("trash: no restore after the retention period",
  (await one(A, `select restore_photo($1)`, [P1dup])) === false);
await admin(`update photos set deleted_at = now() - interval '1 day' where id=$1`, [P1dup]);
check("trash: photo restore works for the uploader",
  (await one(A, `select restore_photo($1)`, [P1dup])) === true);

// --- Storage: limpeza segura ------------------------------------------------
await put(A, "memories-photos", `drafts/${A}/abandonado.webp`, 10_000);
check("cleanup: own unreferenced draft can be removed by the app",
  (await rows(A, `delete from storage.objects where name=$1 returning name`, [`drafts/${A}/abandonado.webp`])).length === 1);
check("cleanup: referenced files can never be removed",
  (await rows(A, `delete from storage.objects where name=$1 returning name`, [main1])).length === 0
  && (await rows(B, `delete from storage.objects where name=$1 returning name`, [draft])).length === 0);
await put(A, "memories-photos", `spaces/${S}/${D1}/falhou.webp`, 10_000);
check("cleanup: failed registration can be cleaned only by its uploader",
  (await rows(B, `delete from storage.objects where name=$1 returning name`, [`spaces/${S}/${D1}/falhou.webp`])).length === 0
  && (await rows(A, `delete from storage.objects where name=$1 returning name`, [`spaces/${S}/${D1}/falhou.webp`])).length === 1);

// --- Cotas e reservas -------------------------------------------------------
const r1 = await one(A, `select reserve_storage($1, $2, 'photo')`, [S, 5 * MB]);
check("quota: off by default — reservations never block existing users",
  r1.ok === true && r1.enforced === false, JSON.stringify(r1));
check("quota: only writers of the space can reserve",
  !!(await fails(C, `select reserve_storage($1, 100, 'photo')`, [S])));
await admin(`update plans set limits = limits || '{"storage_enforced":1,"storage_mb":0.5}'::jsonb where id='free'`);
const r2 = await one(A, `select reserve_storage($1, $2, 'photo')`, [S, 600_000]);
check("quota: when enforced, concurrent reservations count against the limit",
  r2.ok === false && r2.reason === "quota", JSON.stringify(r2));
await as(A, `select release_storage_reservation($1)`, [r1.reservation_id]);
check("quota: uploads to a space over the limit are refused by Storage",
  !!(await fails(A, `insert into storage.objects (bucket_id, name, metadata) values ('memories-photos', $1, '{"size":1}')`, [`spaces/${S}/${D1}/extra.webp`])));
check("quota: reading is never blocked",
  (await rows(B, `select name from storage.objects where name=$1`, [main1])).length === 1);
await admin(`update plans set limits = limits || '{"storage_enforced":0,"storage_mb":2048}'::jsonb where id='free'`);

// --- Alertas ----------------------------------------------------------------
await admin(`update plans set limits = limits || '{"storage_mb":0.5}'::jsonb where id='free'`);
await put(A, "memories-photos", `spaces/${S}/${D1}/alerta.webp`, 10_000);
await as(A, `insert into photos (date_id, storage_path) values ($1,$2)`, [D1, `spaces/${S}/${D1}/alerta.webp`]);
await as(A, `insert into photos (date_id, storage_path) values ($1,$2)`, [D1, `spaces/${S}/${D1}/alerta.webp`]);
const alerts = await rows(B, `select title, body from notifications where kind='storage_warning'`);
check("alerts: members are warned once per level, without content",
  alerts.length === 1 && alerts[0].title.includes("cheio") && !alerts[0].body.includes("Praia"), JSON.stringify(alerts));
await admin(`update plans set limits = limits || '{"storage_mb":2048}'::jsonb where id='free'`);

// --- Cápsulas: miniaturas e privacidade ---------------------------------------
const T = await one(A, `insert into time_capsules (space_id, title, mode, opens_at) values ($1,'Nós','together', now() + interval '30 days') returning id`, [S]);
const vid = `capsules/${S}/${T}/${B}/v.mp4`;
const poster = `capsules/${S}/${T}/${B}/v.poster.webp`;
await put(B, "capsule-media", vid, 20 * MB, "video/mp4");
await put(B, "capsule-media", poster, 40_000);
check("capsules: poster must be in the author's folder",
  !!(await fails(B, `insert into time_capsule_items (capsule_id, kind, storage_path, thumb_path, mime_type, size_bytes) values ($1,'video',$2,$3,'video/mp4',1)`,
    [T, vid, `capsules/${S}/${T}/${A}/x.webp`])));
const IV = await one(B, `insert into time_capsule_items (capsule_id, kind, storage_path, thumb_path, mime_type, size_bytes, duration_seconds)
  values ($1,'video',$2,$3,'video/mp4', 1, 42) returning id`, [T, vid, poster]);
check("capsules: item size comes from Storage",
  Number((await admin(`select size_bytes from time_capsule_items where id=$1`, [IV]))[0].size_bytes) === 20 * MB);
check("capsules: video duration limit from the plan",
  !!(await fails(B, `insert into time_capsule_items (capsule_id, kind, storage_path, mime_type, size_bytes, duration_seconds) values ($1,'video',$2,'video/mp4',1,999)`,
    [T, `capsules/${S}/${T}/${B}/longo.mp4`])));
check("capsules: secret video poster is unreadable by the partner",
  (await rows(A, `select name from storage.objects where name in ($1,$2)`, [vid, poster])).length === 0);
const sumA = await one(A, `select space_storage_summary($1)`, [S]);
check("storage: secret capsule content is only 'protected' in the summary",
  !sumA.categories.videos && Number(sumA.categories.protected?.bytes) === 20 * MB + 40_000, JSON.stringify(sumA.categories));
check("storage: the author sees their own contribution by type",
  Number((await one(B, `select space_storage_summary($1)`, [S])).categories.videos?.bytes) === 20 * MB);
check("capsules: processing status cannot be forged by users",
  (await admin(`select processing_status, transcoded from time_capsule_items where id=$1`, [IV]))[0].processing_status === "ready"
  && !!(await fails(B, `update time_capsule_items set transcoded=true where id=$1`, [IV])));
await as(A, `select seal_capsule($1)`, [T]);
check("capsules: sealed poster unreadable even by its author",
  (await rows(B, `select name from storage.objects where name=$1`, [poster])).length === 0);
await db.exec(`begin; select set_config('memories.capsule_tx','on',true);
  update time_capsules set opens_at = now() - interval '1 second' where id = '${T}'; commit;`);
await as(A, `select open_capsule($1)`, [T]);
check("capsules: after opening, readers get the poster",
  (await rows(A, `select name from storage.objects where name=$1`, [poster])).length === 1);

// Retirada devolve todos os arquivos (principal + miniatura).
const T2 = await one(A, `insert into time_capsules (space_id, title, mode, opens_at) values ($1,'Outra','together', now() + interval '30 days') returning id`, [S]);
const a2 = `capsules/${S}/${T2}/${A}/a.jpg`;
await put(A, "capsule-media", a2, 1000, "image/jpeg");
await put(A, "capsule-media", `capsules/${S}/${T2}/${A}/a.thumb.webp`, 100);
const I2 = await one(A, `insert into time_capsule_items (capsule_id, kind, storage_path, thumb_path, mime_type, size_bytes) values ($1,'photo',$2,$3,'image/jpeg',1) returning id`,
  [T2, a2, `capsules/${S}/${T2}/${A}/a.thumb.webp`]);
const removed = await one(A, `select remove_capsule_item($1)`, [I2]);
check("capsules: removing an item returns main file and thumbnail",
  Array.isArray(removed) && removed.length === 2, JSON.stringify(removed));

// --- Auditoria (administração) ------------------------------------------------
await admin(`insert into storage.objects (bucket_id, name, metadata, created_at) values
  ('memories-photos', $1, '{"size":5000}', now() - interval '3 days'),
  ('memories-photos', $2, '{"size":5000}', now() - interval '1 hour')`,
  [`drafts/${A}/velho.webp`, `drafts/${A}/novo.webp`]);
const audit = await admin(`select name, classification, eligible from storage_audit(48, 30)`);
const cls = (n) => audit.find((a) => a.name === n);
check("audit: abandoned old draft is eligible, recent draft is not",
  cls(`drafts/${A}/velho.webp`)?.classification === "abandoned_upload" && cls(`drafts/${A}/velho.webp`)?.eligible === true
  && cls(`drafts/${A}/novo.webp`)?.classification === "draft_recent" && cls(`drafts/${A}/novo.webp`)?.eligible === false);
check("audit: never marks referenced files (incl. trash and capsules) as eligible",
  cls(main1)?.classification === "referenced" && cls(poster)?.classification === "referenced"
  && audit.filter((a) => a.eligible).every((a) => a.name.endsWith("velho.webp") || a.classification.endsWith("orphan") || a.classification === "abandoned_upload"));
check("audit: users cannot run it",
  !!(await fails(A, `select * from storage_audit(48, 30)`)) && !!(await fails(A, `select * from storage_inventory()`)));
check("audit: inventory reports totals without touching files",
  (await admin(`select * from storage_inventory()`)).length > 0
  && (await admin(`select count(*)::int c from storage.objects`))[0].c >= 10);

// --- Métricas -----------------------------------------------------------------
await as(A, `select track_event('upload_completed', $1, '{"kind":"photo","bytes":412000,"original_bytes":3000000,"ms":850,"name":"praia.jpg"}'::jsonb)`, [S]);
const ev = (await admin(`select props from usage_events where event='upload_completed'`))[0]?.props;
check("metrics: upload sizes recorded, file names dropped",
  ev?.bytes === 412000 && ev?.original_bytes === 3000000 && !("name" in ev), JSON.stringify(ev));

console.log(`\n${passed} passed, ${failures.length} failed`);
if (failures.length) {
  console.log(failures.map((f) => ` - ${f}`).join("\n"));
  process.exit(1);
}
