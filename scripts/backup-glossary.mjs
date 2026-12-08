import { mkdir, readFile, readdir, rename, unlink, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";
import { gzipSync } from "node:zlib";

const directory = join(homedir(), "Library", "Application Support", "Chinese Logic Glossary", "Backups");
const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
const key = process.env.SUPABASE_SECRET_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY;
if (!url || !key) throw new Error("Supabase backup configuration is missing.");

const request = (path) => fetch(new URL("/rest/v1/" + path, url), {
  headers: { apikey: key, ...(key.startsWith("eyJ") ? { Authorization: `Bearer ${key}` } : {}), Prefer: "count=exact" },
  signal: AbortSignal.timeout(30_000)
});
const failed = () => new Error("Supabase returned an empty, incomplete, or failed glossary read. Existing backups were kept.");
const snapshot = await request("rpc/glossary_backup_snapshot");
const payload = await snapshot.json().catch(() => null);
let version, data;
if (snapshot.ok) {
  if (!["entries", "passages", "bibliography", "entryPassages", "entryReferences"]
    .every((field) => Array.isArray(payload?.[field])) || !payload.entries.length) throw failed();
  version = 2;
  data = payload;
} else {
  if (payload?.code !== "PGRST202") throw failed();
  // Never silently omit research records when the research schema exists.
  const probe = await request("glossary_passages?select=id&limit=1");
  if ((await probe.json().catch(() => null))?.code !== "PGRST205") throw failed();
  const response = await request("glossary_entries?select=*&order=id");
  const entries = response.ok ? await response.json() : null;
  const count = Number(response.headers.get("content-range")?.split("/").at(-1));
  if (!Array.isArray(entries) || entries.length !== count || entries.length === 0) throw failed();
  version = 1;
  data = { entries };
}

const migrationsDirectory = new URL("../supabase/migrations/", import.meta.url);
const migrations = {};
for (const name of (await readdir(migrationsDirectory)).filter((name) => name.endsWith(".sql")).sort()) {
  migrations[name] = await readFile(new URL(name, migrationsDirectory), "utf8");
}

const createdAt = new Date().toISOString();
const archive = gzipSync(JSON.stringify({ ...data, version, createdAt, migrations }));
const filename = `glossary-${createdAt.replace(/[:.]/g, "-")}.json.gz`;
await mkdir(directory, { recursive: true, mode: 0o700 });
const output = join(directory, filename);
await writeFile(`${output}.partial`, archive, { mode: 0o600, flag: "wx" });
await rename(`${output}.partial`, output);
const backups = (await readdir(directory))
  .filter((name) => /^glossary-\d{4}-\d{2}-\d{2}T[\d-]+Z\.json\.gz$/.test(name))
  .sort().reverse();
for (const oldBackup of backups.slice(8)) await unlink(join(directory, oldBackup));
console.log(`${createdAt}: ${data.entries.length} entries${version === 2 ? `, ${data.passages.length} passages, ${data.bibliography.length} references` : ""}, ${archive.length} bytes, ${output}`);
