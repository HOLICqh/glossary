import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it } from "vitest";

import { EntryRevisionConflict, FileGlossaryRepository } from "@/lib/repository";

it("permits just one save from a shared revision and accepts a reconciled save", async () => {
  const directory = await mkdtemp(join(tmpdir(), "glossary-revision-"));
  const repo = new FileGlossaryRepository(join(directory, "glossary.json"));
  try {
    const [first, second] = await repo.list();
    const firstDraft = { ...first, body_rich_text: "<p>First draft</p>" };
    const staleDraft = { ...first, body_rich_text: "<p>Second draft</p>" };
    const saved = repo.upsert(firstDraft, first.updated_at);
    const stale = repo.upsert(staleDraft, first.updated_at);
    const independent = repo.upsert({ ...second, body_rich_text: "<p>Independent</p>" }, second.updated_at);
    await expect(stale).rejects.toBeInstanceOf(EntryRevisionConflict);
    const revision = (await saved).updated_at;
    expect(await repo.getById(first.id)).toMatchObject({ body_rich_text: firstDraft.body_rich_text });
    await expect(independent).resolves.toMatchObject({ body_rich_text: "<p>Independent</p>" });
    await expect(repo.upsert(staleDraft, revision)).resolves.toMatchObject({ body_rich_text: staleDraft.body_rich_text });
    await repo.delete(first.id);
    await expect(repo.upsert(staleDraft, revision)).rejects.toBeInstanceOf(EntryRevisionConflict);
    expect(await repo.getById(first.id)).toBeNull();
  } finally {
    await rm(directory, { recursive: true });
  }
});
