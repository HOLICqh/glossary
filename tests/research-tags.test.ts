import { expect, it } from "vitest";
import { matchesResearchSearch, researchReadingHtml } from "@/lib/research-tags";
import { editResearchTag } from "@/lib/research-tag-edit";

it("combines text search with included and excluded tags", () => {
  const fields = ["<p>狗</p>", "<p>A <em>dog</em> #draft #animals</p>"];
  expect(matchesResearchSearch("dog #animals -#final", fields)).toBe(true);
  expect(matchesResearchSearch("dog -#draft", fields)).toBe(false);
  expect(matchesResearchSearch("#animal", fields)).toBe(false);
});

it("adds one tag per research record and removes it from every field without editing notes", () => {
  const passage = { id: "p", quotation_html: "<p>狗 #draft</p>", translation_html: "<p><em>Dog</em> #draft</p>", citation_html: "<p>Source. %% private #draft</p>" };
  expect(editResearchTag(passage, "add", "#draft")).toBe(passage);
  const added = editResearchTag(passage, "add", "#review");
  expect(added.citation_html).toContain("#review");
  expect(added.quotation_html).toBe(passage.quotation_html);
  const removed = editResearchTag(added, "remove", "#draft");
  expect(removed.quotation_html).not.toContain("#draft");
  expect(removed.translation_html).toContain("<em>Dog</em>");
  expect(removed.translation_html).not.toContain("#draft");
  expect(removed.citation_html).toContain("%% private #draft");
  const reference = { id: "r", citation_key: "Author (1952)", reference_html: "<p><em>Title</em>.</p>" };
  expect(editResearchTag(reference, "add", "#draft")).toMatchObject({
    citation_key: reference.citation_key, reference_html: "<p><em>Title</em>.</p><p>#draft</p>"
  });
});

it("finds exact research tags across rich-text fields without exposing them in previews", () => {
  const fields = ["<p>狗</p>", "<p>A <em>dog</em>#draft</p>", "<p>Example (1922: 5) #réview</p>"];
  expect(matchesResearchSearch("#REVIEW", fields)).toBe(true);
  expect(matchesResearchSearch("#rev", fields)).toBe(false);
  expect(matchesResearchSearch("#draft", fields)).toBe(true);
  expect(matchesResearchSearch("dog", fields)).toBe(true);
  expect(researchReadingHtml(fields[1])).toBe("<p>A <em>dog</em></p>");
  expect(researchReadingHtml("<p>#draft</p>")).toBe("<p></p>");
  expect(fields[1]).toContain("#draft");
});
