// Applies every migration to an embedded Postgres with Supabase stand-ins,
// seeds pre-migration data, applies the spaces migration and checks the
// acceptance scenarios as different authenticated users.
// Usage: npm run test:db   (no Supabase project or Docker needed)
import { PGlite } from "@electric-sql/pglite";
import { pgcrypto } from "@electric-sql/pglite/contrib/pgcrypto";
import { citext } from "@electric-sql/pglite/contrib/citext";
import { readFileSync, readdirSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const migrationsDir = process.argv[2] ?? join(here, "..", "migrations");
const SPACES = "20261203120000_spaces.sql";

const U = {
  A: "aaaaaaaa-0000-0000-0000-000000000000",
  B: "bbbbbbbb-0000-0000-0000-000000000000",
  C: "cccccccc-0000-0000-0000-000000000000",
  D: "dddddddd-0000-0000-0000-000000000000",
  E: "eeeeeeee-0000-0000-0000-000000000000",
  F: "ffffffff-0000-0000-0000-000000000000",
};
const K1 = "11111111-0000-0000-0000-000000000000";
const K2 = "22222222-0000-0000-0000-000000000000";
const A1 = "a1000000-0000-0000-0000-000000000000";
const A2 = "a2000000-0000-0000-0000-000000000000";
const PHOTO_A1 = `${U.A}/${A1}/p1.jpg`;
const PHOTO_A2 = `${U.A}/${A2}/p2.jpg`;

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
async function rows(user, sql, params) {
  return (await as(user, sql, params)).rows;
}
async function fails(user, sql, params) {
  try {
    await as(user, sql, params);
    return null;
  } catch (e) {
    return e.message;
  }
}
async function one(user, sql, params) {
  const r = await rows(user, sql, params);
  return r[0] ? Object.values(r[0])[0] : undefined;
}
const admin = async (sql, params) => (await db.query(sql, params)).rows;

await db.exec(readFileSync(join(here, "supabase-stubs.sql"), "utf8"));
const files = readdirSync(migrationsDir).filter((f) => f.endsWith(".sql")).sort();
for (const f of files.filter((f) => f < SPACES)) {
  await db.exec(readFileSync(join(migrationsDir, f), "utf8"));
}
await db.exec(readFileSync(join(here, "seed-before.sql"), "utf8"));

const countsBefore = await admin(`select
  (select count(*) from dates) d, (select count(*) from photos) p, (select count(*) from notes) n,
  (select count(*) from tags) t, (select count(*) from special_events) e,
  (select count(*) from couple_dreams) dr, (select count(*) from weekly_answers) w,
  (select count(*) from couple_comments) cc`);

await db.exec(readFileSync(join(migrationsDir, SPACES), "utf8"));
for (const f of files.filter((f) => f > SPACES)) {
  await db.exec(readFileSync(join(migrationsDir, f), "utf8"));
}
console.log("migrations applied:", files.length);

// --- 9. Existing data survives the migration --------------------------------
const countsAfter = await admin(`select
  (select count(*) from dates) d, (select count(*) from photos) p, (select count(*) from notes) n,
  (select count(*) from tags) t, (select count(*) from special_events) e,
  (select count(*) from couple_dreams) dr, (select count(*) from weekly_answers) w,
  (select count(*) from couple_comments) cc`);
const tagsCreatedByMove = 1; // F's "praia" re-created inside the E+F space
check("9. no rows lost or duplicated",
  JSON.stringify({ ...countsBefore[0], t: Number(countsBefore[0].t) + tagsCreatedByMove })
    === JSON.stringify({ ...countsAfter[0], t: Number(countsAfter[0].t) }),
  JSON.stringify({ before: countsBefore[0], after: countsAfter[0] }));
check("9. couple K1 became space with same id and both members",
  (await admin(`select count(*)::int c from space_members where space_id=$1 and left_at is null`, [K1]))[0].c === 2);
check("9. couple creator is owner",
  (await admin(`select role from space_members where space_id=$1 and user_id=$2`, [K1, U.A]))[0].role === "owner");
check("9. shared calendar/dream/answer/comment kept in K1",
  (await admin(`select (select count(*) from special_events where space_id=$1)
     + (select count(*) from couple_dreams where space_id=$1)
     + (select count(*) from weekly_answers where space_id=$1)
     + (select count(*) from couple_comments where space_id=$1) as c`, [K1]))[0].c == 4);
check("9. pending invite still exists for D's space",
  (await admin(`select count(*)::int c from space_invites where token_hash=$1 and accepted_at is null`, ["d".repeat(64)]))[0].c === 1);
const legacyA = (await admin(`select s.id from spaces s join space_members m on m.space_id=s.id
  where s.is_legacy and m.user_id=$1`, [U.A]))[0].id;
check("9. A's private records went to A's personal legacy space (not shared)",
  (await admin(`select count(*)::int c from dates where user_id=$1 and space_id=$2`, [U.A, legacyA]))[0].c === 2);
check("9. A's private calendar event stays private",
  (await admin(`select space_id from special_events where id='a4000000-0000-0000-0000-000000000000'`))[0].space_id === legacyA);
check("9. F (share_previous=true) history moved into E+F space with tag remapped",
  (await admin(`select count(*)::int c from dates d join date_tags dt on dt.date_id=d.id join tags t on t.id=dt.tag_id
     where d.id='f1000000-0000-0000-0000-000000000000' and d.space_id=$1 and t.space_id=$1`, [K2]))[0].c === 1);
check("9. E (share_previous=false) history NOT moved",
  (await admin(`select space_id from dates where id='e1000000-0000-0000-0000-000000000000'`))[0].space_id !== K2);
check("9. A still sees all own memories",
  (await rows(U.A, `select id from dates`)).length === 2);
check("9. legacy photo readable by A via storage policy",
  (await rows(U.A, `select name from storage.objects where name=$1`, [PHOTO_A1])).length === 1);
check("9. migration cannot be applied twice",
  await db.exec(readFileSync(join(migrationsDir, SPACES), "utf8")).then(() => false, () => true));
await db.query("rollback").catch(() => {});

// --- 2. Before A decides, B sees no private memory of A -----------------------
check("2. B does not see A's legacy memories before A moves them",
  (await rows(U.B, `select id from dates where user_id=$1`, [U.A])).length === 0);
check("2. B sees shared space content (dream, events)",
  (await rows(U.B, `select id from couple_dreams where space_id=$1`, [K1])).length === 1
  && (await rows(U.B, `select id from special_events where space_id=$1`, [K1])).length === 1);

// A moves only the relationship memory (not the one with an ex)
const moved = await one(U.A, `select move_legacy_records($1,$2,$3,'{}','{}')`, [legacyA, K1, [A1]]);
check("2. A moves selected memory into the shared space", moved?.dates === 1, JSON.stringify(moved));
check("2. B now sees moved memory, its tag and photo",
  (await rows(U.B, `select d.id from dates d where d.id=$1`, [A1])).length === 1
  && (await rows(U.B, `select t.name from date_tags dt join tags t on t.id=dt.tag_id where dt.date_id=$1`, [A1]))[0]?.name === "romântico"
  && (await rows(U.B, `select id from photos where date_id=$1`, [A1])).length === 1);
check("2. B can read moved photo file (signed URL permission)",
  (await rows(U.B, `select name from storage.objects where name=$1`, [PHOTO_A1])).length === 1);
check("2. B still cannot see A's unselected memory or its file",
  (await rows(U.B, `select id from dates where id=$1`, [A2])).length === 0
  && (await rows(U.B, `select name from storage.objects where name=$1`, [PHOTO_A2])).length === 0);
check("2. B cannot move records from A's legacy space",
  !!(await fails(U.B, `select move_legacy_records($1,$2,$3,'{}','{}')`, [legacyA, K1, [A2]])));

// --- 3. Both create and edit shared memories ---------------------------------
const bDate = await one(U.B, `select create_date_with_relations($1,'Cinema','', null, 8::smallint, now(), array['filme','romântico'], '{}')`, [K1]);
check("3. B creates memory in shared space", !!bDate);
check("3. A sees B's new memory", (await rows(U.A, `select id from dates where id=$1`, [bDate])).length === 1);
check("3. B edits A's memory",
  (await rows(U.B, `update dates set title='Primeiro encontro ❤️' where id=$1 returning id`, [A1])).length === 1);
check("3. A edits B's memory",
  (await rows(U.A, `update dates set location='Shopping' where id=$1 returning id`, [bDate])).length === 1);
check("3. edits are versioned",
  (await admin(`select count(*)::int c from memory_revisions where date_id in ($1,$2)`, [A1, bDate]))[0].c === 2);
check("3. shared tag reused (no duplicate 'romântico')",
  (await admin(`select count(*)::int c from tags where space_id=$1 and name='romântico'`, [K1]))[0].c === 1);
await as(U.A, `select set_date_tags($1, array['filme','pipoca'])`, [bDate]);
check("3. A updates tags of B's memory",
  (await rows(U.B, `select t.name from date_tags dt join tags t on t.id=dt.tag_id where dt.date_id=$1 and not dt.is_deleted order by 1`, [bDate]))
    .map((r) => r.name).join(",") === "filme,pipoca");
check("3. B cannot change author of a memory",
  !!(await fails(U.B, `update dates set user_id=$2 where id=$1`, [A1, U.B])));
check("3. B cannot move a memory to another space by UPDATE",
  !!(await fails(U.B, `update dates set space_id=$2 where id=$1`, [A1, legacyA])));
check("3. B cannot soft-delete A's memory (author only)",
  (await one(U.B, `select soft_delete_my_date($1)`, [A1])) === false);
// B uploads a photo to A's memory
check("3. B uploads file into shared space folder",
  !(await fails(U.B, `insert into storage.objects(bucket_id,name) values ('memories-photos', $1)`, [`spaces/${K1}/${A1}/b.jpg`])));
check("3. B attaches photo to A's memory",
  (await rows(U.B, `insert into photos(date_id, storage_path) values ($1,$2) returning id`, [A1, `spaces/${K1}/${A1}/b.jpg`])).length === 1);

// --- 4/5. Individual perspectives --------------------------------------------
await as(U.A, `insert into memory_perspectives(date_id, content) values ($1,'Estava nervoso')`, [A1]);
await as(U.B, `insert into memory_perspectives(date_id, content) values ($1,'Conversamos por horas')`, [A1]);
check("4. both perspectives visible to both",
  (await rows(U.A, `select user_id from memory_perspectives where date_id=$1`, [A1])).length === 2
  && (await rows(U.B, `select user_id from memory_perspectives where date_id=$1`, [A1])).length === 2);
check("4. one active perspective per person per memory",
  !!(await fails(U.B, `insert into memory_perspectives(date_id, content) values ($1,'dup')`, [A1])));
check("5. B cannot edit A's perspective",
  (await rows(U.B, `update memory_perspectives set content='hack' where date_id=$1 and user_id=$2 returning id`, [A1, U.A])).length === 0
  && (await admin(`select content from memory_perspectives where date_id=$1 and user_id=$2`, [A1, U.A]))[0].content === "Estava nervoso");
check("5. B cannot write a perspective as A",
  !!(await fails(U.B, `insert into memory_perspectives(date_id, user_id, content) values ($1,$2,'fake')`, [A2, U.A])));
const aPersp = (await admin(`select id from memory_perspectives where date_id=$1 and user_id=$2`, [A1, U.A]))[0].id;
check("5. B cannot delete A's perspective",
  (await one(U.B, `select soft_delete_my_perspective($1)`, [aPersp])) === false);
check("5. A edits own perspective",
  (await rows(U.A, `update memory_perspectives set content='Estava muito nervoso' where id=$1 returning id`, [aPersp])).length === 1);
check("5. perspective space cannot be forged",
  (await rows(U.B, `insert into memory_perspectives(date_id, space_id, content) values ($1,$2,'x') returning space_id`, [bDate, legacyA]))[0]?.space_id === K1);

// --- 6. New empty space ------------------------------------------------------
const S2 = await one(U.A, `select create_space('Novo começo')`);
check("6. A creates a second space", !!S2);
check("6. new space starts empty",
  (await rows(U.A, `select id from dates where space_id=$1 union all select id from notes where space_id=$1
     union all select id from tags where space_id=$1 union all select id from special_events where space_id=$1`, [S2])).length === 0);

// --- 7. New partner sees nothing from previous spaces ------------------------
const tokenHash = "a".repeat(64);
await as(U.A, `select create_space_invite($1,$2)`, [S2, tokenHash]);
const preview = (await rows(U.D, `select * from get_space_invite_preview($1)`, [tokenHash]))[0];
check("7. invite preview shows space name to invitee", preview?.space_name === "Novo começo" && preview?.is_valid === true);
check("7. D accepts invite to the new space", (await one(U.D, `select accept_space_invite($1)`, [tokenHash])) === S2);
check("7. D sees no memory from K1 or A's legacy space",
  (await rows(U.D, `select id from dates where user_id=$1 or space_id in ($2,$3)`, [U.A, K1, legacyA])).length === 0);
check("7. D sees no notes, tags, events, dreams, answers, perspectives from other spaces",
  (await rows(U.D, `select id from notes where space_id<>$1 union all select id from tags where space_id<>$1
     union all select id from special_events where space_id<>$1 union all select id from couple_dreams
     union all select id from weekly_answers union all select id from memory_perspectives`, [S2])).length === 0);
check("7. D cannot read A's photo files by path (legacy and space folders)",
  (await rows(U.D, `select name from storage.objects where name in ($1,$2,$3)`, [PHOTO_A1, PHOTO_A2, `spaces/${K1}/${A1}/b.jpg`])).length === 0);
check("7. D cannot list K1 members or spaces",
  (await rows(U.D, `select * from get_space_members($1)`, [K1])).length === 0
  && (await rows(U.D, `select id from spaces where id=$1`, [K1])).length === 0);
check("7. D cannot write into K1",
  !!(await fails(U.D, `insert into dates(space_id,user_id,title) values ($1,$2,'x')`, [K1, U.D]))
  && !!(await fails(U.D, `select create_date_with_relations($1,'x',null,null,null,now(),'{}','{}')`, [K1]))
  && !!(await fails(U.D, `insert into storage.objects(bucket_id,name) values ('memories-photos',$1)`, [`spaces/${K1}/x/y.jpg`])));
const dDate = await one(U.D, `select create_date_with_relations($1,'Nosso dia',null,null,null,now(),'{}','{}')`, [S2]);
check("7. D cannot attach someone else's file path to gain access",
  !!(await fails(U.D, `insert into photos(date_id, storage_path) values ($1,$2)`, [dDate, PHOTO_A1]))
  && !!(await fails(U.D, `insert into photos(date_id, storage_path) values ($1,$2)`, [dDate, `drafts/${U.A}/x.jpg`])));
check("7. D cannot tag own memory with another space's tag",
  !!(await fails(U.D, `insert into date_tags(date_id, tag_id) values ($1,'a7000000-0000-0000-0000-000000000000')`, [dDate])));

// Former-member rule: a space with someone else's history does not admit new people.
await as(U.A, `select remove_space_member($1,$2)`, [S2, U.D]);
check("7. removed member loses access immediately",
  (await rows(U.D, `select id from dates where id=$1`, [dDate])).length === 0);
await as(U.A, `select create_space_invite($1,$2)`, [S2, "b".repeat(64)]);
check("7. a different new person cannot join a space holding someone else's history",
  !!(await fails(U.C, `select accept_space_invite($1)`, ["b".repeat(64)])));
check("7. the former member can rejoin",
  (await one(U.D, `select accept_space_invite($1)`, ["b".repeat(64)])) === S2);

// --- 8. Archiving -------------------------------------------------------------
check("8. only the owner archives", !!(await fails(U.B, `select archive_space($1)`, [K1])));
check("8. owner archives K1", (await one(U.A, `select archive_space($1)`, [K1])) === true);
check("8. history still readable after archive",
  (await rows(U.B, `select id from dates where space_id=$1`, [K1])).length === 2
  && (await rows(U.B, `select id from memory_perspectives where date_id=$1`, [A1])).length === 2);
check("8. archived space is read-only",
  (await rows(U.B, `update dates set title='x' where id=$1 returning id`, [A1])).length === 0
  && !!(await fails(U.B, `select create_date_with_relations($1,'x',null,null,null,now(),'{}','{}')`, [K1]))
  && !!(await fails(U.B, `insert into notes(space_id,user_id,content) values ($1,$2,'x')`, [K1, U.B]))
  && (await one(U.A, `select soft_delete_my_date($1)`, [A1])) === false);
check("8. archived space rejects invites",
  !!(await fails(U.A, `select create_space_invite($1,$2)`, [K1, "c".repeat(64)])));

// --- 10. Unauthorized users -----------------------------------------------------
check("10. outsider C sees only own data",
  (await rows(U.C, `select user_id from dates`)).every((r) => r.user_id === U.C)
  && (await rows(U.C, `select id from spaces`)).length === 1);
check("10. anonymous sees nothing",
  (await rows(null, `select id from dates`)).length === 0);
check("10. old couple RPCs are disabled",
  !!(await fails(U.C, `select accept_couple_invite($1,false)`, ["d".repeat(64)])));
check("10. invite token hashes are not readable",
  !!(await fails(U.A, `select token_hash from space_invites`)));
check("10. revisions are admin-only",
  !!(await fails(U.A, `select * from memory_revisions`)));

// --- Leaving keeps content, hands over ownership --------------------------------
const S3 = await one(U.E, `select create_space('Teste saída')`);
check("leave: sole member must archive instead of leaving", !!(await fails(U.E, `select leave_space($1)`, [S3])));
check("leave: member leaves K2, content preserved, ownership kept by E",
  (await one(U.F, `select leave_space($1)`, [K2])) === true
  && (await rows(U.E, `select id from dates where id='f1000000-0000-0000-0000-000000000000'`)).length === 1
  && (await rows(U.F, `select id from dates where id='f1000000-0000-0000-0000-000000000000'`)).length === 0);

console.log(`\n${passed} passed, ${failures.length} failed`);
if (failures.length) {
  console.log(failures.map((f) => ` - ${f}`).join("\n"));
  process.exit(1);
}
