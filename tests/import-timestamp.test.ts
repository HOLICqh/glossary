import { expect, it } from "vitest";
import { splitEditorialNote, renderViewBodyHtml } from "@/lib/body";
import { planBibliographyImport } from "@/lib/bibliography-import.mjs";
import { importTimestampTag, stampImportedHtml } from "@/lib/import-timestamp.mjs";

it("timestamps the batch in Shanghai time, including midnight rollover", () => {
  expect(importTimestampTag(new Date("2026-12-11T16:02:59Z"))).toBe("#import2612120002");
});

it("places the tag after the main text but before editorial notes", () => {
  const tag = "#import2612120002";
  const result = stampImportedHtml("<p><em>Text.</em> %% private note</p>", tag);
  expect(splitEditorialNote(result).body).toContain(`</em> </p><p>${tag}</p>`);
  expect(splitEditorialNote(result).note).toContain("%% private note");
  expect(renderViewBodyHtml(result)).not.toContain(tag);
  expect(stampImportedHtml(result, tag)).toBe(result);
});

it("does not present identical stamped bibliography records as updates", () => {
  const source = "Graham, Angus. *Later Mohist Logic*. Hong Kong, 1978.";
  const [item] = planBibliographyImport(source, []);
  if (!item.html) throw new Error("Missing parsed reference");
  const existing = [{ id: "record", citation_key: item.key, reference_html: stampImportedHtml(item.html, "#import2612120002") }];
  expect(planBibliographyImport(source, existing)[0].status).toBe("unchanged");
  expect(existing[0].reference_html).toContain("<em>Later Mohist Logic</em>");
});
