import { expect, it } from "vitest";
import { publicEntryResearch } from "@/lib/public-research";

it("returns only attached public passages and references selected by visible citations or manual links", () => {
  const passages = [{
    id: "visible", ordinal: 2, quotation_html: "<p>狗。 <em>Zhuāngzǐ</em>: 1105</p>",
    translation_html: "<p>A dog. #draft %% private translation note</p>", citation_html: ""
  }, {
    id: "hidden", ordinal: 3, quotation_html: "<p>#placeholder</p>",
    translation_html: "unpublished", citation_html: "Hidden (1982)"
  }];
  const bibliography = [
    ["title", "Zhuāngzǐ"], ["body", "Graham (1978)"], ["manual", "Manual (1981)"],
    ["note", "Hidden (1982)"], ["other", "Other (1983)"]
  ].map(([id, citation_key]) => ({ id, citation_key, reference_html: `<p>${id}. %% private reference note</p>` }));
  const result = publicEntryResearch({ passages, bibliography, manualReferences: ["manual"] },
    "<p>Graham (1978: 403). %% Hidden (1982)</p>");
  expect(result.passages).toHaveLength(1);
  expect(result.passages[0]).toMatchObject({ ordinal: 2, citation_html: expect.stringContaining("<em>Zhuāngzǐ</em>") });
  expect(result.bibliography.map(({ id }) => id)).toEqual(["title", "body", "manual"]);
  expect(JSON.stringify(result)).not.toMatch(/private|unpublished|#draft/);
});
