import { JSDOM } from "jsdom";
import { splitPassageCitation } from "./passage-citation.mjs";

function textOf(block) {
  return block.textContent.replace(/\s+/g, " ").trim();
}

function sectionBounds(blocks) {
  const start = blocks.findIndex((block) => /^textual attestations?\s*:?\s*$/i.test(textOf(block)));
  if (start < 0) return null;
  const boundary = blocks.findIndex((block, index) => index > start &&
    /^(?:#|%%|passage (?:locations|citations)\b|bibliography\b|references\b)/i.test(textOf(block)));
  return { start, end: boundary < 0 ? blocks.length : boundary };
}

export function projectLegacyAttestations(html, expectedCount) {
  const audit = inspectAttestations([{ id: "", headword_pinyin: "", body_rich_text: html }]);
  if (audit.candidates[0]?.passages.length !== expectedCount) return null;
  const { window } = new JSDOM();
  try {
    const template = window.document.createElement("template");
    template.innerHTML = html;
    const blocks = Array.from(template.content.children);
    const { start, end } = sectionBounds(blocks);
    const legacy = blocks.slice(start, end);
    for (const block of legacy) block.remove();
    return { body: template.innerHTML, legacy: legacy.map((block) => block.outerHTML).join("") };
  } finally {
    window.close();
  }
}

export function inspectAttestations(entries) {
  const { window } = new JSDOM();
  const candidates = [];
  const review = [];
  let sections = 0;
  try {
    const fragment = window.document.createElement("template");
    for (const entry of entries) {
      fragment.innerHTML = entry.body_rich_text;
      const blocks = Array.from(fragment.content.children);
      const bounds = sectionBounds(blocks);
      if (!bounds) continue;

      sections++;
      const section = blocks.slice(bounds.start + 1, bounds.end).filter((block) => textOf(block));

      // Only import complete pairs whose boundaries can be identified without guessing.
      const pairs = [];
      for (let i = 0; i + 1 < section.length; i += 2) {
        const [quotation, translation] = section.slice(i, i + 2);
        if (!/^《[^》]+》\s*[:：]\s*\p{Script=Han}/u.test(textOf(quotation)) ||
            !/^[‘“'"]\s*[\p{Script=Latin}[\p{Script=Han}]/u.test(textOf(translation))) break;
        pairs.push({
          ...splitPassageCitation(quotation.outerHTML, window.document),
          translationHtml: translation.outerHTML
        });
      }

      const identity = { entryId: entry.id, headword: entry.headword_pinyin };
      if (!pairs.length || pairs.length * 2 !== section.length) {
        review.push({ ...identity, reason: "Section is not entirely alternating source and translation paragraphs", paragraphs: section.length });
      } else {
        candidates.push({ ...identity, passages: pairs });
      }
    }
  } finally {
    window.close();
  }
  return { entries: entries.length, sections, candidates, review };
}
