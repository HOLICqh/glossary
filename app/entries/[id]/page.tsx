import { notFound } from "next/navigation";

import { AppShell } from "@/components/app-shell";
import { EntryWorkspace } from "@/components/entry-workspace";
import { getUserRole } from "@/lib/auth";
import { containsPlaceholderTag, omitEditorialNote } from "@/lib/body";
import { getRepository } from "@/lib/repository";
import { migratedPassageCount, passageNumberingEnabled, researchEnabled } from "@/lib/research-store";
import { projectLegacyAttestations } from "@/lib/attestation-migration.mjs";

export const dynamic = "force-dynamic";

export default async function EntryPage({
  params,
  searchParams
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ edit?: string; back?: string }>;
}) {
  const { id } = await params;
  const query = await searchParams;
  const repo = getRepository();
  const entry = await repo.getById(id);
  const headingOptions = await repo.listHeadingOptions();
  if (!entry) {
    notFound();
  }

  const role = await getUserRole();
  const showResearch = researchEnabled() && (role === "editor" || !containsPlaceholderTag(entry.body_rich_text));
  const migratedCount = showResearch ? await migratedPassageCount(entry.id) : undefined;
  const projection = migratedCount ? projectLegacyAttestations(entry.body_rich_text, migratedCount) : null;
  return (
    <AppShell editor={role === "editor"}>
      <EntryWorkspace
        key={entry.id}
        entry={role === "editor" ? entry : omitEditorialNote({ ...entry, body_rich_text: projection?.body ?? entry.body_rich_text })}
        canEdit={role === "editor"}
        initiallyEditing={role === "editor" ? query.edit !== "0" : false}
        backHref={query.back || "/"}
        headingOptions={headingOptions}
        showResearch={showResearch}
        previewPassageRenumbering={passageNumberingEnabled()}
        bodyProjection={role === "editor" ? projection ?? undefined : undefined}
      />
    </AppShell>
  );
}
