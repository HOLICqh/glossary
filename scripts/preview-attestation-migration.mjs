import { readFile } from "node:fs/promises";
import { gunzipSync } from "node:zlib";

import { inspectAttestations } from "../lib/attestation-migration.mjs";

const archive = process.argv[2];
if (!archive) throw new Error("Usage: node scripts/preview-attestation-migration.mjs BACKUP.json.gz");
const { entries } = JSON.parse(gunzipSync(await readFile(archive)));
if (!Array.isArray(entries)) throw new Error("The archive has no glossary entries.");
const { candidates, review, ...counts } = inspectAttestations(entries);
console.log(JSON.stringify({
  ...counts,
  readyEntries: candidates.length,
  readyPassages: candidates.reduce((total, entry) => total + entry.passages.length, 0),
  review
}, null, 2));
