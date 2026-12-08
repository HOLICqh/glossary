# Research staging

Research controls appear in Edit mode on the normal entry page when the server
has `GLOSSARY_RESEARCH_STAGING_URL` set to the exact value of
`NEXT_PUBLIC_SUPABASE_URL` and a Supabase server key is configured. Leave the
flag unset on production until cutover. Public readers can open the full
entry from search and view its attached passages and selected references.
The shared catalogue and all research writes still require an editor session.

Use a separate Supabase project for shared staging. Restore a glossary backup
there and apply the research schema before enabling the flag. The migration
preview script reports candidate passages and entries requiring review. Keep the
original glossary bodies for comparison and for the existing RTF export.

For an isolated local trial, put a copy of the backup entries in the development
JSON store of a separate checkout, with no Supabase credentials, and set
`GLOSSARY_RESEARCH_LOCAL_PILOT=true`. Run `scripts/serve-research-pilot.mjs` with
the disposable PGlite database directory and the PGlite package's `dist`
directory. The app uses that loopback service for research records and the
copied JSON for glossary entries. Entry IDs must come from the same backup.

The first stage shows attached passages and bibliography in the editor.
Original embedded attestations remain in entry bodies and exports. The later
reading-view cutover and production migration are separate steps.

## Rehearsing a cutover

Run `node scripts/rehearse-attestation-migration.mjs BACKUP.json.gz PGLITE_DIST`
with the fresh entries backup and the installed PGlite package's `dist`
directory. This creates a new private directory under the system temporary
directory. It restores and migrates the entries in a local database, verifies
the resulting passage fields and ordinal links, and writes a `review.json`
report and a migrated `glossary.json`. It does not connect to Supabase or
prepare a production write. Use separate loopback ports for an existing pilot
and a fresh rehearsal; set `GLOSSARY_RESEARCH_PILOT_PORT` on both the app and
the pilot service.

Before cutover, verify public rendering of migrated passages and keep write
operations editor-only. Apply the bibliography import migration on the
separate hosted staging project, then test preview, an in-place update of a
linked record, and rejection of a preview made stale by an intervening edit.
The import function compares the catalogue and applies the batch in the same
transaction. Confirm how migrated passage text should participate
in search and refresh affected search caches.

## Backup and restore

Install the snapshot migration alongside the research schema. The backup
script then saves version 2 archives containing entries, passages,
bibliography, and both link tables from a single database snapshot. If the
research table exists but the snapshot function is unavailable, the backup
fails rather than replacing a complete archive with an entries-only version.
The installed Mac job uses its own copy of the script; update that copy at
cutover and verify a successful run. Retention is unchanged at eight archives.

Run `node scripts/restore-glossary-local.mjs BACKUP.json.gz PGLITE_DIST` to
restore either archive version into a new, disposable local database. It
checks that the restored version 2 snapshot matches the archive, including
record IDs and links. It never connects to a hosted database. This archive
does not contain Supabase Auth accounts or project settings.

For the live switch, arrange an editing pause, take a fresh backup and rerun
the audit using `node scripts/prepare-attestation-cutover.mjs BACKUP.json.gz`.
It creates a private temporary directory containing the review report and
paired `apply.sql` and `rollback.sql` files. These files contain glossary
text and are not for Git or Vercel. Use a new pair from the final backup,
not the rehearsal artifacts.

1. Confirm both editors have stopped editing. Record the previous live
   deployment, take the final backup, and review the new audit counts.
2. Apply only the new research schema, snapshot, and bibliography-import
   migrations to the live database. Do not apply the staging fixture.
   Verify the new snapshot archive and update the Mac backup job's script
   and migrations before relying on its next scheduled run.
3. Deploy the tested app against the live project with research enabled.
   Apply the reviewed forward SQL in the same editing window. It locks
   the affected tables, checks backed-up source revisions, and either
   commits all passage links and body changes or none. Review entries and
   their inline text are untouched. Existing search caches are preserved
   during cutover so previously searchable passage terms still match.
4. Check a migrated and a review entry as a visitor and as an editor.
   Verify bibliography import with a non-production fixture on staging
   and check live RTF output before reopening editing.
5. If rolling back during the editing pause, use the matching rollback
   SQL before serving the old deployment. It restores original bodies
   and removes only this batch's passages and links. It refuses to run
   if the migrated bodies, passages, or links changed in the meantime.
   A deployment rollback alone cannot restore removed text.
