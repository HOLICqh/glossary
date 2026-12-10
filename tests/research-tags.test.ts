import { expect, it } from "vitest";
import { matchesResearchSearch, researchReadingHtml } from "@/lib/research-tags";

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
