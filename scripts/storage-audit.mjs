#!/usr/bin/env node
/**
 * Auditoria de armazenamento — SOMENTE LEITURA (dry-run). Nunca apaga nada.
 *
 * Uso (na sua máquina, nunca no frontend nem na Vercel):
 *   SUPABASE_URL=https://xxx.supabase.co SUPABASE_SERVICE_ROLE_KEY=... node scripts/storage-audit.mjs
 *   ... node scripts/storage-audit.mjs --hours 48 --retention 30 --csv auditoria.csv
 *   ... node scripts/storage-audit.mjs --inventory
 *
 * A chave service_role fica só na variável de ambiente desta execução. Não
 * coloque essa chave em .env.local com prefixo NEXT_PUBLIC_ nem em código.
 *
 * O CSV contém caminhos de arquivos privados: guarde-o localmente e apague
 * quando terminar. Nada é enviado para fora além das chamadas ao seu Supabase.
 */
import { writeFileSync } from "node:fs";

const args = process.argv.slice(2);
const opt = (name, fallback) => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 && args[i + 1] ? args[i + 1] : fallback;
};

const url = (process.env.SUPABASE_URL ?? process.env.NEXT_PUBLIC_SUPABASE_URL ?? "").replace(/\/$/, "");
const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
if (!url || !key) {
  console.error("Defina SUPABASE_URL e SUPABASE_SERVICE_ROLE_KEY nesta execução (não no código).");
  process.exit(1);
}

async function rpc(fn, body) {
  const res = await fetch(`${url}/rest/v1/rpc/${fn}`, {
    method: "POST",
    headers: { apikey: key, Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  if (!res.ok) throw new Error(`${fn}: HTTP ${res.status} ${await res.text()}`);
  return res.json();
}

const fmt = (n) => (n >= 1024 ** 3 ? `${(n / 1024 ** 3).toFixed(2)} GB`
  : n >= 1024 ** 2 ? `${(n / 1024 ** 2).toFixed(1)} MB` : `${Math.round(n / 1024)} KB`);

if (args.includes("--inventory")) {
  const target = Number(opt("target", 614400));
  const rows = await rpc("storage_inventory", { p_target_bytes: target });
  console.log(`Inventário (meta por arquivo: ${fmt(target)})\n`);
  console.table(rows.map((r) => ({
    bucket: r.bucket, tipo: r.mimetype, arquivos: r.files, total: fmt(Number(r.bytes)),
    media: fmt(Number(r.avg_bytes)), acima_da_meta: r.files_over_target,
    excedente: fmt(Number(r.bytes_over_target)),
  })));
  process.exit(0);
}

const hours = Number(opt("hours", 48));
const retention = Number(opt("retention", 30));
const rows = await rpc("storage_audit", { p_abandoned_hours: hours, p_retention_days: retention });

const groups = new Map();
for (const r of rows) {
  const g = groups.get(r.classification) ?? { arquivos: 0, bytes: 0, elegiveis: 0 };
  g.arquivos++;
  g.bytes += Number(r.bytes);
  if (r.eligible) g.elegiveis++;
  groups.set(r.classification, g);
}

console.log(`Auditoria (DRY-RUN): abandono após ${hours} h, retenção de ${retention} dias.\n`);
console.table([...groups].map(([k, g]) => ({ classificacao: k, arquivos: g.arquivos, total: fmt(g.bytes), candidatos: g.elegiveis })));
const eligible = rows.filter((r) => r.eligible);
console.log(`\nCandidatos a limpeza: ${eligible.length} arquivo(s), ${fmt(eligible.reduce((s, r) => s + Number(r.bytes), 0))}.`);
console.log("Nenhum arquivo foi apagado. A exclusão definitiva exige uma decisão explícita e um procedimento separado.");

const csv = opt("csv", null);
if (csv) {
  const esc = (v) => `"${String(v ?? "").replace(/"/g, '""')}"`;
  const header = ["bucket", "name", "bytes", "created_at", "age_hours", "classification", "reason", "refs", "eligible"];
  writeFileSync(csv, [header.join(","), ...rows.map((r) => header.map((h) => esc(r[h])).join(","))].join("\n"));
  console.log(`CSV gravado em ${csv} (contém caminhos privados: apague depois de usar).`);
}
