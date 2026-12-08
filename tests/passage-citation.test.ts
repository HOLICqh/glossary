import { expect, it } from "vitest";

import { splitPassageCitation } from "@/lib/passage-citation.mjs";
import { projectLegacyAttestations } from "@/lib/attestation-migration.mjs";

it("projects only a complete migrated block, leaving the body and editorial tail intact", () => {
  const legacy = "<p><u>Textual attestations</u></p><p>《莊子》：馬有卵。</p><p>‘Horses have eggs.’</p>";
  const html = "<p>Body.</p>" + legacy + "<p>#text</p><p>%% Note.</p>";
  expect(projectLegacyAttestations(html, 1)).toEqual({ body: "<p>Body.</p><p>#text</p><p>%% Note.</p>", legacy });
  expect(projectLegacyAttestations(html, 2)).toBeNull();
});

it("separates a locator without losing its formatting or the quotation", () => {
  expect(splitPassageCitation("<p>《莊子·天下》：馬有卵。 <i>GQF</i>: 1105–1106.</p>", document))
    .toEqual({ quotationHtml: "<p>《莊子·天下》：馬有卵。 </p>", citationHtml: "<p><i>GQF</i>: 1105–1106.</p>" });
});

it("keeps a prose annotation with the quotation for review", () => {
  const html = "<p>《呂氏春秋·察傳》：故狗似玃。 Context for Gù’s interpretation.</p>";
  expect(splitPassageCitation(html, document)).toEqual({ quotationHtml: html, citationHtml: "" });
});
